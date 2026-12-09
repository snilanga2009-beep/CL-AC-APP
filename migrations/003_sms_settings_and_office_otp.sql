-- 003_sms_settings_and_office_otp.sql
-- Adds DB-backed Text.lk SMS gateway settings, office MFA toggle/removal, and OTP purpose for Forgot Password

CREATE TABLE IF NOT EXISTS system_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sms_provider VARCHAR(24) NOT NULL DEFAULT 'mock' CHECK (sms_provider IN ('mock', 'textlk')),
  textlk_api_url TEXT NOT NULL DEFAULT 'https://app.text.lk/api/v3/sms/send',
  textlk_api_token_encrypted TEXT,
  textlk_sender_id VARCHAR(32) NOT NULL DEFAULT 'CLSService',
  require_office_mfa BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_settings (id, sms_provider, textlk_api_url, textlk_sender_id, require_office_mfa)
VALUES (1, 'mock', 'https://app.text.lk/api/v3/sms/send', 'CLSService', FALSE)
ON CONFLICT (id) DO NOTHING;

-- Allow distinguishing Field Login OTPs from Office Forgot-Password OTPs
ALTER TABLE otp_challenges
  ADD COLUMN IF NOT EXISTS purpose VARCHAR(32) NOT NULL DEFAULT 'FIELD_LOGIN'
  CHECK (purpose IN ('FIELD_LOGIN', 'PASSWORD_RESET'));

-- Remove mandatory MFA default from office accounts per admin preference
ALTER TABLE users
  ALTER COLUMN mfa_enabled SET DEFAULT FALSE;

UPDATE users
   SET mfa_enabled = FALSE
 WHERE role IN ('ADMIN', 'DISPATCHER');

-- Ensure demo Admin & Dispatcher have Sri Lankan mobile numbers for Forgot Password SMS OTP
UPDATE users
   SET phone_e164 = '+94770001122'
 WHERE lower(email) = 'admin@ceylonspark.lk'
   AND phone_e164 IS NULL;

UPDATE users
   SET phone_e164 = '+94770003344'
 WHERE lower(email) = 'dispatch@ceylonspark.lk'
   AND phone_e164 IS NULL;
