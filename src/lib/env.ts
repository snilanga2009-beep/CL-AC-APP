import fs from "fs";
import path from "path";

let loaded = false;

export function ensureEnvLoaded() {
  if (loaded) return;
  loaded = true;
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

export function getEnv() {
  ensureEnvLoaded();
  return {
    DATABASE_URL:
      process.env.DATABASE_URL ||
      "postgresql://cls_user:cls_password@127.0.0.1:5439/cls_scheduling",
    APP_TIMEZONE: "Asia/Colombo" as const,
    SESSION_SECRET:
      process.env.SESSION_SECRET ||
      "dev-local-session-secret-ceylon-spark-cool-2026-secure-key",
    OTP_HMAC_SECRET:
      process.env.OTP_HMAC_SECRET ||
      "dev-local-otp-hmac-secret-ceylon-spark-cool-2026-secure-key",
    MFA_ENCRYPTION_KEY:
      process.env.MFA_ENCRYPTION_KEY ||
      "dev-local-mfa-secret-key-ceylon-spark-cool-2026-secure",
    RECURRING_WINDOW_DAYS: Number(process.env.RECURRING_WINDOW_DAYS || "90"),
    WORKER_POLL_INTERVAL_MS: Number(process.env.WORKER_POLL_INTERVAL_MS || "2500"),
    SMS_PROVIDER: (process.env.SMS_PROVIDER || "mock") as "mock" | "textlk",
    TEXTLK_API_URL:
      process.env.TEXTLK_API_URL || "https://app.text.lk/api/v3/sms/send",
    TEXTLK_API_TOKEN: process.env.TEXTLK_API_TOKEN || "",
    TEXTLK_SENDER_ID: process.env.TEXTLK_SENDER_ID || "CLSService",
    OTP_TTL_SECONDS: Number(process.env.OTP_TTL_SECONDS || "300"),
    OTP_MAX_ATTEMPTS: Number(process.env.OTP_MAX_ATTEMPTS || "5"),
    OTP_RESEND_COOLDOWN_SECONDS: Number(
      process.env.OTP_RESEND_COOLDOWN_SECONDS || "60"
    ),
    OTP_MAX_SENDS_PER_15M: Number(process.env.OTP_MAX_SENDS_PER_15M || "5"),
    NODE_ENV: process.env.NODE_ENV || "development",
  };
}
