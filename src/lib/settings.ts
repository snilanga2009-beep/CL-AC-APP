import { recordAuditLog } from "./audit";
import { decryptMfaSecret, encryptMfaSecret } from "./crypto";
import { query } from "./db";
import { getEnv } from "./env";
import { AuthenticatedUser } from "./types";

export interface SystemSmsSettingsView {
  smsProvider: "mock" | "textlk";
  textlkApiUrl: string;
  textlkSenderId: string;
  hasTextlkToken: boolean;
  maskedTextlkToken: string | null;
  tokenSource: "database" | "env" | "none";
  requireOfficeMfa: boolean;
  updatedAtIso: string | null;
}

export interface EffectiveSmsRuntimeConfig {
  smsProvider: "mock" | "textlk";
  textlkApiUrl: string;
  textlkApiToken: string;
  textlkSenderId: string;
  requireOfficeMfa: boolean;
}

function maskSecretToken(token: string): string {
  const clean = token.trim();
  if (!clean) return "";
  if (clean.length <= 6) return "••••••";
  return `${clean.slice(0, 4)}••••••${clean.slice(-4)}`;
}

export async function getEffectiveSmsRuntimeConfig(): Promise<EffectiveSmsRuntimeConfig> {
  const env = getEnv();
  try {
    const res = await query<{
      sms_provider: "mock" | "textlk";
      textlk_api_url: string;
      textlk_api_token_encrypted: string | null;
      textlk_sender_id: string;
      require_office_mfa: boolean;
    }>(
      `SELECT sms_provider, textlk_api_url, textlk_api_token_encrypted, textlk_sender_id, require_office_mfa
         FROM system_settings
        WHERE id = 1`
    );

    if ((res.rowCount ?? 0) > 0) {
      const row = res.rows[0];
      let dbToken = "";
      if (row.textlk_api_token_encrypted) {
        try {
          dbToken = decryptMfaSecret(row.textlk_api_token_encrypted);
        } catch {
          dbToken = "";
        }
      }
      return {
        smsProvider: row.sms_provider || env.SMS_PROVIDER,
        textlkApiUrl: row.textlk_api_url || env.TEXTLK_API_URL,
        textlkApiToken: dbToken || env.TEXTLK_API_TOKEN || "",
        textlkSenderId: row.textlk_sender_id || env.TEXTLK_SENDER_ID,
        requireOfficeMfa: Boolean(row.require_office_mfa),
      };
    }
  } catch {
    // Fallback gracefully to env if table doesn't exist yet during early boot
  }

  return {
    smsProvider: env.SMS_PROVIDER,
    textlkApiUrl: env.TEXTLK_API_URL,
    textlkApiToken: env.TEXTLK_API_TOKEN,
    textlkSenderId: env.TEXTLK_SENDER_ID,
    requireOfficeMfa: false,
  };
}

export async function getSystemSettingsForAdmin(): Promise<SystemSmsSettingsView> {
  const env = getEnv();
  const res = await query<{
    sms_provider: "mock" | "textlk";
    textlk_api_url: string;
    textlk_api_token_encrypted: string | null;
    textlk_sender_id: string;
    require_office_mfa: boolean;
    updated_at: Date;
  }>(
    `SELECT sms_provider, textlk_api_url, textlk_api_token_encrypted, textlk_sender_id, require_office_mfa, updated_at
       FROM system_settings
      WHERE id = 1`
  );

  if (res.rowCount === 0) {
    const envTok = env.TEXTLK_API_TOKEN.trim();
    return {
      smsProvider: env.SMS_PROVIDER,
      textlkApiUrl: env.TEXTLK_API_URL,
      textlkSenderId: env.TEXTLK_SENDER_ID,
      hasTextlkToken: Boolean(envTok),
      maskedTextlkToken: envTok ? maskSecretToken(envTok) : null,
      tokenSource: envTok ? "env" : "none",
      requireOfficeMfa: false,
      updatedAtIso: null,
    };
  }

  const row = res.rows[0];
  let dbToken = "";
  if (row.textlk_api_token_encrypted) {
    try {
      dbToken = decryptMfaSecret(row.textlk_api_token_encrypted);
    } catch {
      dbToken = "";
    }
  }
  const envToken = env.TEXTLK_API_TOKEN.trim();
  const effectiveToken = dbToken || envToken;

  return {
    smsProvider: row.sms_provider,
    textlkApiUrl: row.textlk_api_url,
    textlkSenderId: row.textlk_sender_id,
    hasTextlkToken: Boolean(effectiveToken),
    maskedTextlkToken: effectiveToken ? maskSecretToken(effectiveToken) : null,
    tokenSource: dbToken ? "database" : envToken ? "env" : "none",
    requireOfficeMfa: Boolean(row.require_office_mfa),
    updatedAtIso: new Date(row.updated_at).toISOString(),
  };
}

export async function updateSystemSettings(
  input: {
    smsProvider?: "mock" | "textlk";
    textlkApiUrl?: string;
    textlkApiToken?: string; // omit or empty string to keep existing token; pass clearToken:true to wipe
    clearTextlkToken?: boolean;
    textlkSenderId?: string;
    requireOfficeMfa?: boolean;
  },
  actor: AuthenticatedUser
): Promise<SystemSmsSettingsView> {
  const existingRes = await query<{
    sms_provider: "mock" | "textlk";
    textlk_api_url: string;
    textlk_api_token_encrypted: string | null;
    textlk_sender_id: string;
    require_office_mfa: boolean;
  }>(
    `SELECT sms_provider, textlk_api_url, textlk_api_token_encrypted, textlk_sender_id, require_office_mfa
       FROM system_settings WHERE id = 1`
  );

  const cur = existingRes.rows[0];
  const nextProvider = input.smsProvider ?? cur?.sms_provider ?? "mock";
  const nextUrl =
    input.textlkApiUrl?.trim() ||
    cur?.textlk_api_url ||
    "https://app.text.lk/api/v3/sms/send";
  const nextSender =
    input.textlkSenderId?.trim() || cur?.textlk_sender_id || "CLSService";
  const nextMfa =
    input.requireOfficeMfa !== undefined
      ? input.requireOfficeMfa
      : Boolean(cur?.require_office_mfa ?? false);

  let nextEncryptedToken = cur?.textlk_api_token_encrypted ?? null;
  if (input.clearTextlkToken) {
    nextEncryptedToken = null;
  } else if (input.textlkApiToken && input.textlkApiToken.trim().length > 0) {
    nextEncryptedToken = encryptMfaSecret(input.textlkApiToken.trim());
  }

  await query(
    `INSERT INTO system_settings (
       id, sms_provider, textlk_api_url, textlk_api_token_encrypted,
       textlk_sender_id, require_office_mfa, updated_by, updated_at
     ) VALUES (1, $1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (id) DO UPDATE
       SET sms_provider = EXCLUDED.sms_provider,
           textlk_api_url = EXCLUDED.textlk_api_url,
           textlk_api_token_encrypted = EXCLUDED.textlk_api_token_encrypted,
           textlk_sender_id = EXCLUDED.textlk_sender_id,
           require_office_mfa = EXCLUDED.require_office_mfa,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
    [nextProvider, nextUrl, nextEncryptedToken, nextSender, nextMfa, actor.id]
  );

  // If Admin disables system-wide office MFA, ensure office accounts don't remain forced
  if (input.requireOfficeMfa === false) {
    await query(
      `UPDATE users SET mfa_enabled = FALSE WHERE role IN ('ADMIN', 'DISPATCHER')`
    );
  }

  await recordAuditLog(null, {
    actor,
    entityType: "SYSTEM_SETTINGS",
    entityId: "1",
    action: "SMS_AND_SECURITY_SETTINGS_UPDATED",
    metadata: {
      smsProvider: nextProvider,
      textlkSenderId: nextSender,
      requireOfficeMfa: nextMfa,
      tokenUpdated: Boolean(input.textlkApiToken?.trim()),
    },
  });

  return getSystemSettingsForAdmin();
}
