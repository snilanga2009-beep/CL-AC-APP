import { toTextLkRecipient } from "./crypto";
import { getEnv } from "./env";
import { getEffectiveSmsRuntimeConfig } from "./settings";

export class SmsDeliveryError extends Error {
  public readonly provider: string;
  public readonly statusCode?: number;

  constructor(message: string, provider: string, statusCode?: number) {
    super(message);
    this.name = "SmsDeliveryError";
    this.provider = provider;
    this.statusCode = statusCode;
  }
}

export interface SmsSendRequest {
  recipientPhoneE164: string;
  message: string;
  purpose?: "OTP" | "NOTIFICATION";
  otpCodeForMockDevOnly?: string;
}

export interface SmsSendResult {
  provider: "mock" | "textlk";
  externalId?: string;
  sentAtIso: string;
}

export interface MockSmsRecord {
  id: string;
  recipientPhoneE164: string;
  recipientTextLk: string;
  senderId: string;
  messagePreview: string;
  otpCode?: string;
  sentAtIso: string;
}

declare global {
  // eslint-disable-next-line no-var
  var __clsMockSmsInbox: MockSmsRecord[] | undefined;
  // eslint-disable-next-line no-var
  var __clsMockSmsFailNext: boolean | undefined;
  // eslint-disable-next-line no-var
  var __clsMockSmsFailPhones: Set<string> | undefined;
}

function getMockInbox(): MockSmsRecord[] {
  if (!global.__clsMockSmsInbox) {
    global.__clsMockSmsInbox = [];
  }
  return global.__clsMockSmsInbox;
}

export function setMockSmsFailure(options: {
  failAll?: boolean;
  failPhoneE164?: string;
  clear?: boolean;
}) {
  if (options.clear) {
    global.__clsMockSmsFailNext = false;
    global.__clsMockSmsFailPhones?.clear();
    return;
  }
  if (typeof options.failAll === "boolean") {
    global.__clsMockSmsFailNext = options.failAll;
  }
  if (options.failPhoneE164) {
    if (!global.__clsMockSmsFailPhones) {
      global.__clsMockSmsFailPhones = new Set();
    }
    global.__clsMockSmsFailPhones.add(options.failPhoneE164);
  }
}

export function getMockSmsMessagesForPhone(phoneE164?: string): MockSmsRecord[] {
  const list = getMockInbox();
  if (!phoneE164) return [...list];
  return list.filter((m) => m.recipientPhoneE164 === phoneE164);
}

export function clearMockSmsInbox() {
  global.__clsMockSmsInbox = [];
}

/**
 * Redacts any 6-digit codes or Bearer tokens from unexpected error strings so secrets never enter logs.
 */
export function redactSensitiveSmsText(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/\b\d{6}\b/g, "[REDACTED_CODE]");
}

/**
 * Documented Text.lk v3 OAuth 2.0 Bearer-Token Send Endpoint:
 * POST https://app.text.lk/api/v3/sms/send
 * Headers: Authorization: Bearer <TOKEN>, Content-Type: application/json, Accept: application/json
 * Body: { recipient: "947XXXXXXXX", sender_id: "<SENDER_ID>", type: "plain", message: "..." }
 */
async function sendViaTextLk(
  req: SmsSendRequest,
  customFetch: typeof fetch = fetch,
  runtimeCfg?: Awaited<ReturnType<typeof getEffectiveSmsRuntimeConfig>>
): Promise<SmsSendResult> {
  const cfg = runtimeCfg ?? (await getEffectiveSmsRuntimeConfig());
  const env = getEnv();
  // Allow process.env override if DB token is unset (or during unit tests overriding env directly)
  const token = (env.TEXTLK_API_TOKEN.trim() || cfg.textlkApiToken).trim();
  const senderId = (cfg.textlkSenderId || env.TEXTLK_SENDER_ID).trim();
  const endpoint = (cfg.textlkApiUrl || env.TEXTLK_API_URL).trim();

  if (!token || !senderId) {
    throw new SmsDeliveryError(
      "Text.lk SMS credentials (API Bearer Token / Sender ID) are not configured. Set them in Admin → SMS Gateway Settings or server environment variables.",
      "textlk"
    );
  }

  const recipient = toTextLkRecipient(req.recipientPhoneE164);

  let response: Response;
  try {
    response = await customFetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        recipient,
        sender_id: senderId,
        type: "plain",
        message: req.message,
      }),
    });
  } catch (err) {
    const safeMsg = redactSensitiveSmsText(
      err instanceof Error ? err.message : "Network error contacting Text.lk"
    );
    throw new SmsDeliveryError(
      `Text.lk network failure: ${safeMsg}`,
      "textlk"
    );
  }

  let bodyJson: Record<string, unknown> | null = null;
  try {
    bodyJson = (await response.json()) as Record<string, unknown>;
  } catch {
    bodyJson = null;
  }

  const apiStatus =
    bodyJson && typeof bodyJson.status === "string"
      ? bodyJson.status.toLowerCase()
      : null;

  if (!response.ok || apiStatus === "error") {
    const rawApiMsg =
      bodyJson && typeof bodyJson.message === "string"
        ? bodyJson.message
        : `HTTP ${response.status}`;
    throw new SmsDeliveryError(
      `Text.lk rejected SMS dispatch: ${redactSensitiveSmsText(rawApiMsg)}`,
      "textlk",
      response.status
    );
  }

  const dataObj =
    bodyJson && typeof bodyJson.data === "object" && bodyJson.data !== null
      ? (bodyJson.data as Record<string, unknown>)
      : null;
  const uid =
    dataObj && typeof dataObj.uid === "string" ? dataObj.uid : undefined;

  return {
    provider: "textlk",
    externalId: uid,
    sentAtIso: new Date().toISOString(),
  };
}

async function sendViaMock(req: SmsSendRequest): Promise<SmsSendResult> {
  if (
    global.__clsMockSmsFailNext ||
    global.__clsMockSmsFailPhones?.has(req.recipientPhoneE164)
  ) {
    throw new SmsDeliveryError(
      "Simulated SMS gateway delivery failure in mock provider",
      "mock",
      502
    );
  }

  const env = getEnv();
  const inbox = getMockInbox();
  const id = `mock-sms-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const sentAtIso = new Date().toISOString();

  // Keep in bounded in-memory sandbox (never logged to console/stdout!)
  inbox.unshift({
    id,
    recipientPhoneE164: req.recipientPhoneE164,
    recipientTextLk: toTextLkRecipient(req.recipientPhoneE164),
    senderId: env.TEXTLK_SENDER_ID || "CLSService",
    messagePreview: redactSensitiveSmsText(req.message),
    otpCode:
      env.NODE_ENV !== "production" || process.env.ALLOW_LOCAL_SANDBOX === "true"
        ? req.otpCodeForMockDevOnly
        : undefined,
    sentAtIso,
  });
  if (inbox.length > 50) {
    inbox.length = 50;
  }

  return {
    provider: "mock",
    externalId: id,
    sentAtIso,
  };
}

export async function dispatchSms(
  req: SmsSendRequest,
  options?: { providerOverride?: "mock" | "textlk"; fetchImpl?: typeof fetch }
): Promise<SmsSendResult> {
  const cfg = await getEffectiveSmsRuntimeConfig();
  const provider = options?.providerOverride ?? cfg.smsProvider;
  if (provider === "textlk") {
    return sendViaTextLk(req, options?.fetchImpl ?? fetch, cfg);
  }
  return sendViaMock(req);
}
