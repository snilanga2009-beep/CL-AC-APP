-- 005_partner_sms_otp.sql
-- Replace Partner Admin TOTP MFA requirement with SMS OTP verification ('PARTNER_LOGIN')

ALTER TABLE otp_challenges
  DROP CONSTRAINT IF EXISTS otp_challenges_purpose_check;

ALTER TABLE otp_challenges
  ADD CONSTRAINT otp_challenges_purpose_check
  CHECK (purpose IN ('FIELD_LOGIN', 'PASSWORD_RESET', 'PARTNER_LOGIN'));

-- Disable TOTP MFA flag on Partner Admins so they verify via SMS OTP instead
UPDATE users
   SET mfa_enabled = FALSE
 WHERE role = 'PARTNER_ADMIN';
