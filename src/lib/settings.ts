import { recordAuditLog } from "./audit";
import { decryptMfaSecret, encryptMfaSecret } from "./crypto";
import { query } from "./db";
import { getEnv } from "./env";
import { AuthenticatedUser } from "./types";

export interface SystemBrandingSettings {
  businessName: string;
  appName: string;
  tagline: string;
  logoUrl: string | null;
  adminLoginBgUrl: string | null;
  businessPhone: string;
  businessEmail: string;
  businessAddress: string;
  invoiceCurrency: string;
  updatedAtIso: string | null;
}

export const DEFAULT_BRANDING: SystemBrandingSettings = {
  businessName: "Ceylon Spark & Cool",
  appName: "CLS Field",
  tagline: "Cleaning & AC Operations Platform · Asia/Colombo (UTC+05:30)",
  logoUrl: null,
  adminLoginBgUrl: null,
  businessPhone: "+94 11 234 5678",
  businessEmail: "billing@ceylonspark.lk",
  businessAddress: "Colombo, Sri Lanka",
  invoiceCurrency: "LKR",
  updatedAtIso: null,
};

export async function getBrandingSettings(): Promise<SystemBrandingSettings> {
  try {
    const res = await query<{
      business_name: string | null;
      app_name: string | null;
      tagline: string | null;
      logo_url: string | null;
      admin_login_bg_url: string | null;
      business_phone: string | null;
      business_email: string | null;
      business_address: string | null;
      invoice_currency: string | null;
      updated_at: Date | null;
    }>(
      `SELECT business_name, app_name, tagline, logo_url, admin_login_bg_url,
              business_phone, business_email, business_address, invoice_currency, updated_at
         FROM system_settings
        WHERE id = 1`
    );

    if ((res.rowCount ?? 0) > 0) {
      const row = res.rows[0];
      return {
        businessName: row.business_name?.trim() || DEFAULT_BRANDING.businessName,
        appName: row.app_name?.trim() || DEFAULT_BRANDING.appName,
        tagline: row.tagline?.trim() || DEFAULT_BRANDING.tagline,
        logoUrl: row.logo_url?.trim() || null,
        adminLoginBgUrl: row.admin_login_bg_url?.trim() || null,
        businessPhone: row.business_phone?.trim() || DEFAULT_BRANDING.businessPhone,
        businessEmail: row.business_email?.trim() || DEFAULT_BRANDING.businessEmail,
        businessAddress: row.business_address?.trim() || DEFAULT_BRANDING.businessAddress,
        invoiceCurrency: row.invoice_currency?.trim() || DEFAULT_BRANDING.invoiceCurrency,
        updatedAtIso: row.updated_at ? new Date(row.updated_at).toISOString() : null,
      };
    }
  } catch {
    // Graceful fallback during early boot / before migration 007
  }
  return { ...DEFAULT_BRANDING };
}

export async function updateBrandingSettings(
  input: {
    businessName?: string;
    appName?: string;
    tagline?: string;
    logoUrl?: string | null;
    adminLoginBgUrl?: string | null;
    businessPhone?: string;
    businessEmail?: string;
    businessAddress?: string;
    invoiceCurrency?: string;
  },
  actor: AuthenticatedUser
): Promise<SystemBrandingSettings> {
  const cur = await getBrandingSettings();

  const nextBusinessName =
    input.businessName !== undefined
      ? input.businessName.trim() || DEFAULT_BRANDING.businessName
      : cur.businessName;
  const nextAppName =
    input.appName !== undefined
      ? input.appName.trim() || DEFAULT_BRANDING.appName
      : cur.appName;
  const nextTagline =
    input.tagline !== undefined
      ? input.tagline.trim() || DEFAULT_BRANDING.tagline
      : cur.tagline;
  const nextLogoUrl =
    input.logoUrl !== undefined
      ? input.logoUrl?.trim() || null
      : cur.logoUrl;
  const nextAdminLoginBgUrl =
    input.adminLoginBgUrl !== undefined
      ? input.adminLoginBgUrl?.trim() || null
      : cur.adminLoginBgUrl;
  const nextBusinessPhone =
    input.businessPhone !== undefined
      ? input.businessPhone.trim() || DEFAULT_BRANDING.businessPhone
      : cur.businessPhone;
  const nextBusinessEmail =
    input.businessEmail !== undefined
      ? input.businessEmail.trim() || DEFAULT_BRANDING.businessEmail
      : cur.businessEmail;
  const nextBusinessAddress =
    input.businessAddress !== undefined
      ? input.businessAddress.trim() || DEFAULT_BRANDING.businessAddress
      : cur.businessAddress;
  const nextInvoiceCurrency =
    input.invoiceCurrency !== undefined
      ? input.invoiceCurrency.trim().toUpperCase() || DEFAULT_BRANDING.invoiceCurrency
      : cur.invoiceCurrency;

  await query(
    `INSERT INTO system_settings (
       id, business_name, app_name, tagline, logo_url, admin_login_bg_url,
       business_phone, business_email, business_address, invoice_currency,
       updated_by, updated_at
     ) VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
     ON CONFLICT (id) DO UPDATE
       SET business_name = EXCLUDED.business_name,
           app_name = EXCLUDED.app_name,
           tagline = EXCLUDED.tagline,
           logo_url = EXCLUDED.logo_url,
           admin_login_bg_url = EXCLUDED.admin_login_bg_url,
           business_phone = EXCLUDED.business_phone,
           business_email = EXCLUDED.business_email,
           business_address = EXCLUDED.business_address,
           invoice_currency = EXCLUDED.invoice_currency,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
    [
      nextBusinessName,
      nextAppName,
      nextTagline,
      nextLogoUrl,
      nextAdminLoginBgUrl,
      nextBusinessPhone,
      nextBusinessEmail,
      nextBusinessAddress,
      nextInvoiceCurrency,
      actor.id,
    ]
  );

  await recordAuditLog(null, {
    actor,
    entityType: "SYSTEM_SETTINGS",
    entityId: "1",
    action: "BRANDING_SETTINGS_UPDATED",
    metadata: {
      businessName: nextBusinessName,
      appName: nextAppName,
      hasLogo: Boolean(nextLogoUrl),
      hasAdminLoginBg: Boolean(nextAdminLoginBgUrl),
      invoiceCurrency: nextInvoiceCurrency,
    },
  });

  return getBrandingSettings();
}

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
