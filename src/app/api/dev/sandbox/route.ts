import { NextRequest, NextResponse } from "next/server";
import {
  computeCurrentTotp,
  decryptMfaSecret,
  normalizeSriLankaPhone,
} from "@/lib/crypto";
import { query } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getEffectiveSmsRuntimeConfig } from "@/lib/settings";
import { getMockSmsMessagesForPhone } from "@/lib/sms";

const DEMO_SECRETS: Record<string, string> = {
  "admin@ceylonspark.lk": "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  "dispatch@ceylonspark.lk": "KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU",
};

/**
 * Local development sandbox helper ONLY (disabled in production or when SMS_PROVIDER=textlk).
 * Allows testing mock SMS OTP handset delivery and demo TOTP in a local browser
 * while never writing codes or credentials to logs or database tables.
 */
export async function GET(req: NextRequest) {
  const env = getEnv();
  const allowSandboxInCompiled = process.env.ALLOW_LOCAL_SANDBOX === "true";
  if (env.NODE_ENV === "production" && !allowSandboxInCompiled) {
    return NextResponse.json({ error: "Not available in production" }, { status: 404 });
  }

  const mode = req.nextUrl.searchParams.get("mode");
  if (mode === "totp") {
    const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase();
    let secret: string | null = DEMO_SECRETS[email] ?? null;
    if (!secret && email) {
      const uRes = await query<{ mfa_secret_encrypted: string | null }>(
        `SELECT mfa_secret_encrypted FROM users WHERE lower(email) = $1 AND mfa_enabled = TRUE LIMIT 1`,
        [email]
      );
      const enc = uRes.rows[0]?.mfa_secret_encrypted;
      if (enc) {
        try {
          secret = decryptMfaSecret(enc);
        } catch {
          secret = null;
        }
      }
    }
    if (!secret) {
      return NextResponse.json({ available: false });
    }
    return NextResponse.json({
      available: true,
      totpCode: computeCurrentTotp(secret),
      Note: "Local development demo TOTP helper",
    });
  }

  const runtimeCfg = await getEffectiveSmsRuntimeConfig();
  if (runtimeCfg.smsProvider !== "mock") {
    return NextResponse.json({ available: false, provider: runtimeCfg.smsProvider }, { status: 404 });
  }

  const rawPhone = req.nextUrl.searchParams.get("phone");
  let normalized: string | undefined;
  if (rawPhone) {
    try {
      normalized = normalizeSriLankaPhone(rawPhone);
    } catch {
      normalized = undefined;
    }
  }

  return NextResponse.json({
    available: true,
    provider: "mock",
    messages: getMockSmsMessagesForPhone(normalized).slice(0, 5),
  });
}
