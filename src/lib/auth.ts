import { NextRequest, NextResponse } from "next/server";
import { PoolClient } from "pg";
import { recordAuditLog } from "./audit";
import {
  computeOtpHmac,
  decryptMfaSecret,
  generateRandomToken,
  generateSixDigitOtp,
  hashPassword,
  hashToken,
  normalizeSriLankaPhone,
  verifyOtpHmac,
  verifyPassword,
  verifyTotpCode,
} from "./crypto";
import { query, withTransaction } from "./db";
import { getEnv } from "./env";
import { getEffectiveSmsRuntimeConfig } from "./settings";
import { redactSensitiveSmsText } from "./sms";
import { AuthenticatedUser, UserRole } from "./types";
import { enqueueAndProcessOtpSmsTask } from "@/worker/processor";

export const OFFICE_SESSION_COOKIE = "cls_office_session";
export const FIELD_SESSION_COOKIE = "cls_field_session";
export const PARTNER_SESSION_COOKIE = "cls_partner_session";

export function shouldUseSecureCookies(req: NextRequest): boolean {
  const forwarded = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwarded || req.nextUrl.protocol;
  return proto.startsWith("https");
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, message: string, code = "API_ERROR") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

function extractTokensFromRequest(
  req: NextRequest,
  preferredRealm?: "office" | "field" | "partner"
): string[] {
  const tokens: string[] = [];
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) tokens.push(bearer);
  }

  const officeCookie = req.cookies.get(OFFICE_SESSION_COOKIE)?.value;
  const fieldCookie = req.cookies.get(FIELD_SESSION_COOKIE)?.value;
  const partnerCookie = req.cookies.get(PARTNER_SESSION_COOKIE)?.value;

  if (preferredRealm === "field") {
    if (fieldCookie) tokens.push(fieldCookie);
    if (partnerCookie) tokens.push(partnerCookie);
    if (officeCookie) tokens.push(officeCookie);
  } else if (preferredRealm === "partner") {
    if (partnerCookie) tokens.push(partnerCookie);
    if (officeCookie) tokens.push(officeCookie);
    if (fieldCookie) tokens.push(fieldCookie);
  } else {
    if (officeCookie) tokens.push(officeCookie);
    if (partnerCookie) tokens.push(partnerCookie);
    if (fieldCookie) tokens.push(fieldCookie);
  }
  return tokens;
}

export async function getUserBySessionToken(
  rawToken: string
): Promise<AuthenticatedUser | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const res = await query<{
    session_id: string;
    user_id: string;
    email: string | null;
    phone_e164: string | null;
    full_name: string;
    role: UserRole;
    avatar_color: string;
    is_active: boolean;
    partner_company_id: string | null;
    partner_company_name: string | null;
  }>(
    `SELECT
       s.id AS session_id,
       u.id AS user_id,
       u.email,
       u.phone_e164,
       u.full_name,
       u.role,
       u.avatar_color,
       u.is_active,
       u.partner_company_id,
       pc.name AS partner_company_name
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN partner_companies pc ON pc.id = u.partner_company_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()
       AND u.is_active = TRUE
       AND (u.partner_company_id IS NULL OR pc.status = 'ACTIVE')
     LIMIT 1`,
    [tokenHash]
  );

  if (res.rowCount === 0) return null;
  const row = res.rows[0];
  return {
    id: row.user_id,
    email: row.email,
    phoneE164: row.phone_e164,
    fullName: row.full_name,
    role: row.role,
    avatarColor: row.avatar_color,
    isActive: row.is_active,
    partnerCompanyId: row.partner_company_id,
    partnerCompanyName: row.partner_company_name,
    sessionId: row.session_id,
  };
}

export async function getAuthenticatedUser(
  req: NextRequest,
  preferredRealm?: "office" | "field" | "partner"
): Promise<AuthenticatedUser | null> {
  const tokens = extractTokensFromRequest(req, preferredRealm);
  for (const token of tokens) {
    const user = await getUserBySessionToken(token);
    if (user) {
      if (
        preferredRealm === "office" &&
        user.role !== "ADMIN" &&
        user.role !== "DISPATCHER"
      ) {
        continue;
      }
      if (preferredRealm === "partner" && user.role !== "PARTNER_ADMIN") {
        continue;
      }
      if (
        preferredRealm === "field" &&
        user.role !== "CLEANER" &&
        user.role !== "TECHNICIAN"
      ) {
        continue;
      }
      return user;
    }
  }
  return null;
}

export async function requireRoles(
  req: NextRequest,
  allowedRoles: UserRole[],
  preferredRealm?: "office" | "field" | "partner"
): Promise<AuthenticatedUser> {
  const tokens = extractTokensFromRequest(req, preferredRealm);
  if (tokens.length === 0) {
    throw new ApiError(401, "Authentication required", "UNAUTHENTICATED");
  }

  let matchedAnySession: AuthenticatedUser | null = null;
  for (const token of tokens) {
    const user = await getUserBySessionToken(token);
    if (!user) continue;
    matchedAnySession = user;
    if (allowedRoles.includes(user.role)) {
      return user;
    }
  }

  if (!matchedAnySession) {
    throw new ApiError(
      401,
      "Session expired or invalid. Please sign in again.",
      "SESSION_EXPIRED"
    );
  }

  throw new ApiError(
    403,
    `Role '${matchedAnySession.role}' does not have permission for this action`,
    "FORBIDDEN"
  );
}

// ---------- OFFICE & PARTNER AUTH: PASSWORD + SMS OTP VERIFICATION ----------

export type OfficeLoginOutcome =
  | {
      mfaRequired: true;
      otpRequired: false;
      mfaToken: string;
      expiresAtIso: string;
      email: string;
      role: UserRole;
    }
  | {
      mfaRequired: false;
      otpRequired: true;
      challengeId: string;
      phoneE164: string;
      maskedPhone: string;
      expiresAtIso: string;
      resendAvailableInSeconds: number;
      email: string;
      role: UserRole;
    }
  | {
      mfaRequired: false;
      otpRequired: false;
      sessionToken: string;
      expiresAtIso: string;
      user: AuthenticatedUser;
    };

export function maskPhoneNumber(phoneE164: string): string {
  return `${phoneE164.slice(0, 5)}••••${phoneE164.slice(-3)}`;
}

async function createAndSendSmsOtpChallenge(params: {
  userId: string;
  phoneE164: string;
  purpose: "FIELD_LOGIN" | "PARTNER_LOGIN" | "PASSWORD_RESET";
  enforceCooldown?: boolean;
  options?: RequestOtpOptions;
}): Promise<{
  challengeId: string;
  phoneE164: string;
  maskedPhone: string;
  expiresAtIso: string;
  resendAvailableInSeconds: number;
}> {
  const env = getEnv();
  const { userId, phoneE164, purpose, options } = params;

  const recentRes = await query<{ created_at: Date }>(
    `SELECT created_at
       FROM otp_challenges
      WHERE phone_e164 = $1
        AND purpose = $2
        AND created_at > NOW() - INTERVAL '15 minutes'
        AND delivery_status <> 'FAILED'
      ORDER BY created_at DESC`,
    [phoneE164, purpose]
  );

  if (params.enforceCooldown !== false && (recentRes.rowCount ?? 0) > 0) {
    const latestMs = new Date(recentRes.rows[0].created_at).getTime();
    const elapsedSec = Math.floor((Date.now() - latestMs) / 1000);
    if (elapsedSec < env.OTP_RESEND_COOLDOWN_SECONDS) {
      const waitSec = env.OTP_RESEND_COOLDOWN_SECONDS - elapsedSec;
      throw new ApiError(
        429,
        `Please wait ${waitSec}s before requesting another OTP code.`,
        "OTP_COOLDOWN"
      );
    }
  }

  if ((recentRes.rowCount ?? 0) >= env.OTP_MAX_SENDS_PER_15M) {
    throw new ApiError(
      429,
      "Too many OTP requests in the last 15 minutes. Please try again shortly.",
      "OTP_RATE_LIMITED"
    );
  }

  const otpCode = generateSixDigitOtp();
  const expiresAt = new Date(Date.now() + env.OTP_TTL_SECONDS * 1000);

  const challengeId = await withTransaction(async (client) => {
    await client.query(
      `UPDATE otp_challenges
          SET invalidated_at = NOW()
        WHERE phone_e164 = $1
          AND purpose = $2
          AND consumed_at IS NULL
          AND invalidated_at IS NULL`,
      [phoneE164, purpose]
    );

    const idRes = await client.query<{ id: string }>(
      `SELECT gen_random_uuid() AS id`
    );
    const newChallengeId = idRes.rows[0].id;
    const codeHmac = computeOtpHmac(newChallengeId, phoneE164, otpCode);

    await client.query(
      `INSERT INTO otp_challenges (
         id, user_id, phone_e164, purpose, code_hmac, attempt_count, max_attempts, expires_at, delivery_status
       ) VALUES ($1, $2, $3, $4, $5, 0, $6, $7, 'QUEUED')`,
      [
        newChallengeId,
        userId,
        phoneE164,
        purpose,
        codeHmac,
        env.OTP_MAX_ATTEMPTS,
        expiresAt.toISOString(),
      ]
    );

    return newChallengeId;
  });

  try {
    await enqueueAndProcessOtpSmsTask({
      challengeId,
      phoneE164,
      otpCode,
      ttlMinutes: Math.round(env.OTP_TTL_SECONDS / 60),
      purpose,
      providerOverride: options?.providerOverride,
      fetchImpl: options?.fetchImpl,
    });
  } catch (err) {
    const safeError = redactSensitiveSmsText(
      err instanceof Error ? err.message : "SMS delivery failed"
    );
    await query(
      `UPDATE otp_challenges
          SET delivery_status = 'FAILED',
              delivery_error = $2,
              invalidated_at = NOW()
        WHERE id = $1`,
      [challengeId, safeError]
    );
    throw new ApiError(
      502,
      `Unable to deliver SMS verification code: ${safeError}`,
      "SMS_DELIVERY_FAILED"
    );
  }

  return {
    challengeId,
    phoneE164,
    maskedPhone: maskPhoneNumber(phoneE164),
    expiresAtIso: expiresAt.toISOString(),
    resendAvailableInSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
  };
}

export async function initiateOfficeLogin(
  emailRaw: string,
  password: string,
  userAgent?: string
): Promise<OfficeLoginOutcome> {
  const email = emailRaw.trim().toLowerCase();
  const res = await query<{
    id: string;
    email: string;
    phone_e164: string | null;
    password_hash: string | null;
    mfa_secret_encrypted: string | null;
    mfa_enabled: boolean;
    full_name: string;
    role: UserRole;
    avatar_color: string;
    is_active: boolean;
    partner_company_id: string | null;
    partner_company_name: string | null;
    partner_status: string | null;
    partner_phone_e164: string | null;
  }>(
    `SELECT u.id, u.email, u.phone_e164, u.password_hash, u.mfa_secret_encrypted, u.mfa_enabled,
            u.full_name, u.role, u.avatar_color, u.is_active,
            u.partner_company_id, pc.name AS partner_company_name, pc.status AS partner_status,
            pc.phone_e164 AS partner_phone_e164
     FROM users u
     LEFT JOIN partner_companies pc ON pc.id = u.partner_company_id
     WHERE lower(u.email) = $1
     LIMIT 1`,
    [email]
  );

  if (res.rowCount === 0) {
    throw new ApiError(401, "Invalid email or password", "INVALID_CREDENTIALS");
  }

  const user = res.rows[0];
  if (!user.is_active) {
    throw new ApiError(403, "Account is deactivated", "ACCOUNT_DISABLED");
  }
  if (
    user.role !== "ADMIN" &&
    user.role !== "DISPATCHER" &&
    user.role !== "PARTNER_ADMIN"
  ) {
    throw new ApiError(
      403,
      "Field staff must sign in via the /app mobile portal using SMS OTP",
      "WRONG_PORTAL"
    );
  }
  if (user.partner_company_id && user.partner_status === "SUSPENDED") {
    throw new ApiError(
      403,
      "Your partner company account is currently suspended. Contact main office.",
      "PARTNER_SUSPENDED"
    );
  }
  if (!user.password_hash || !verifyPassword(password, user.password_hash)) {
    throw new ApiError(401, "Invalid email or password", "INVALID_CREDENTIALS");
  }

  // All Office & Partner Admins sign in directly with Email + Password (SMS OTP is reserved for Field Staff login & Forgot Password reset)
  const runtimeCfg = await getEffectiveSmsRuntimeConfig();
  const requiresMfa =
    user.role !== "PARTNER_ADMIN" &&
    runtimeCfg.requireOfficeMfa &&
    user.mfa_enabled &&
    Boolean(user.mfa_secret_encrypted);

  if (requiresMfa) {
    const rawMfaToken = generateRandomToken(32);
    const tokenHash = hashToken(rawMfaToken);
    const expiresAt = new Date(Date.now() + 5 * 60_000);

    await query(
      `INSERT INTO mfa_challenges (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, tokenHash, expiresAt.toISOString()]
    );

    return {
      mfaRequired: true,
      otpRequired: false,
      mfaToken: rawMfaToken,
      expiresAtIso: expiresAt.toISOString(),
      email: user.email,
      role: user.role,
    };
  }

  // Direct Password Session (when MFA disabled / Office password-only)
  const sessionToken = generateRandomToken(32);
  const sessionHash = hashToken(sessionToken);
  const expiresAt = new Date(Date.now() + 12 * 3600_000);

  const sessRes = await query<{ id: string }>(
    `INSERT INTO user_sessions (user_id, token_hash, auth_method, expires_at, user_agent)
     VALUES ($1, $2, 'PASSWORD_MFA', $3, $4)
     RETURNING id`,
    [user.id, sessionHash, expiresAt.toISOString(), userAgent ?? null]
  );

  const authUser: AuthenticatedUser = {
    id: user.id,
    email: user.email,
    phoneE164: user.phone_e164,
    fullName: user.full_name,
    role: user.role,
    avatarColor: user.avatar_color,
    isActive: user.is_active,
    partnerCompanyId: user.partner_company_id,
    partnerCompanyName: user.partner_company_name,
    sessionId: sessRes.rows[0].id,
  };

  await recordAuditLog(null, {
    actor: authUser,
    entityType: "AUTH",
    entityId: authUser.id,
    action: "OFFICE_LOGIN_PASSWORD_SUCCESS",
    metadata: { role: authUser.role },
  });

  return {
    mfaRequired: false,
    otpRequired: false,
    sessionToken,
    expiresAtIso: expiresAt.toISOString(),
    user: authUser,
  };
}

export async function completeOfficeMfaLogin(
  rawMfaToken: string,
  totpCode: string,
  userAgent?: string
): Promise<{
  sessionToken: string;
  expiresAtIso: string;
  user: AuthenticatedUser;
}> {
  const tokenHash = hashToken(rawMfaToken);

  return withTransaction(async (client: PoolClient) => {
    const chRes = await client.query<{
      challenge_id: string;
      user_id: string;
      attempt_count: number;
      max_attempts: number;
      expires_at: Date;
      consumed_at: Date | null;
      email: string | null;
      phone_e164: string | null;
      full_name: string;
      role: UserRole;
      avatar_color: string;
      is_active: boolean;
      partner_company_id: string | null;
      partner_company_name: string | null;
      partner_status: string | null;
      mfa_secret_encrypted: string | null;
      mfa_last_used_step: string | null;
    }>(
      `SELECT
         c.id AS challenge_id,
         c.user_id,
         c.attempt_count,
         c.max_attempts,
         c.expires_at,
         c.consumed_at,
         u.email,
         u.phone_e164,
         u.full_name,
         u.role,
         u.avatar_color,
         u.is_active,
         u.partner_company_id,
         pc.name AS partner_company_name,
         pc.status AS partner_status,
         u.mfa_secret_encrypted,
         u.mfa_last_used_step
       FROM mfa_challenges c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN partner_companies pc ON pc.id = u.partner_company_id
       WHERE c.token_hash = $1
       FOR UPDATE OF c, u`,
      [tokenHash]
    );

    if (chRes.rowCount === 0) {
      throw new ApiError(401, "Invalid MFA challenge", "INVALID_MFA_TOKEN");
    }

    const row = chRes.rows[0];
    if (row.consumed_at) {
      throw new ApiError(
        401,
        "MFA challenge was already used. Sign in again.",
        "MFA_CHALLENGE_USED"
      );
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      throw new ApiError(
        401,
        "MFA challenge expired. Sign in again.",
        "MFA_CHALLENGE_EXPIRED"
      );
    }
    if (row.attempt_count >= row.max_attempts) {
      throw new ApiError(
        429,
        "Too many failed MFA attempts. Sign in again.",
        "MFA_MAX_ATTEMPTS"
      );
    }
    if (!row.is_active || !row.mfa_secret_encrypted) {
      throw new ApiError(403, "Account inactive or MFA disabled", "FORBIDDEN");
    }
    if (row.partner_company_id && row.partner_status === "SUSPENDED") {
      throw new ApiError(
        403,
        "Partner company account is currently suspended.",
        "PARTNER_SUSPENDED"
      );
    }

    const secret = decryptMfaSecret(row.mfa_secret_encrypted);
    const lastStep =
      row.mfa_last_used_step !== null ? Number(row.mfa_last_used_step) : null;
    const verification = verifyTotpCode(secret, totpCode, lastStep);

    if (!verification.valid || verification.matchedStep === null) {
      await client.query(
        `UPDATE mfa_challenges SET attempt_count = attempt_count + 1 WHERE id = $1`,
        [row.challenge_id]
      );
      // Commit attempt increment outside rollback by not throwing before explicit commit?
      // Note: inside withTransaction throwing rolls back; let's use separate pool update on failure!
      return { failedAttempts: row.attempt_count + 1, challengeId: row.challenge_id } as unknown as never;
    }

    await client.query(
      `UPDATE mfa_challenges SET consumed_at = NOW() WHERE id = $1`,
      [row.challenge_id]
    );
    await client.query(
      `UPDATE users SET mfa_last_used_step = $1, updated_at = NOW() WHERE id = $2`,
      [verification.matchedStep, row.user_id]
    );

    const sessionToken = generateRandomToken(32);
    const sessionHash = hashToken(sessionToken);
    const expiresAt = new Date(Date.now() + 12 * 3600_000);

    const sessRes = await client.query<{ id: string }>(
      `INSERT INTO user_sessions (user_id, token_hash, auth_method, expires_at, user_agent)
       VALUES ($1, $2, 'PASSWORD_MFA', $3, $4)
       RETURNING id`,
      [row.user_id, sessionHash, expiresAt.toISOString(), userAgent ?? null]
    );

    const user: AuthenticatedUser = {
      id: row.user_id,
      email: row.email,
      phoneE164: row.phone_e164,
      fullName: row.full_name,
      role: row.role,
      avatarColor: row.avatar_color,
      isActive: row.is_active,
      partnerCompanyId: row.partner_company_id,
      partnerCompanyName: row.partner_company_name,
      sessionId: sessRes.rows[0].id,
    };

    await recordAuditLog(client, {
      actor: user,
      entityType: "AUTH",
      entityId: user.id,
      action: "OFFICE_LOGIN_MFA_SUCCESS",
      metadata: { role: user.role },
    });

    return {
      sessionToken,
      expiresAtIso: expiresAt.toISOString(),
      user,
    };
  }).then(async (res) => {
    if ("failedAttempts" in (res as unknown as Record<string, unknown>)) {
      throw new ApiError(
        401,
        "Invalid or already-used 6-digit authenticator code",
        "INVALID_TOTP"
      );
    }
    return res;
  });
}

// ---------- FIELD WORKER AUTH: PRE-REGISTERED MOBILE + TEXT.LK SMS OTP ----------

export interface RequestOtpOptions {
  providerOverride?: "mock" | "textlk";
  fetchImpl?: typeof fetch;
}

export async function requestFieldWorkerOtp(
  rawPhone: string,
  options?: RequestOtpOptions
): Promise<{
  challengeId: string;
  phoneE164: string;
  expiresAtIso: string;
  resendAvailableInSeconds: number;
}> {
  let phoneE164: string;
  try {
    phoneE164 = normalizeSriLankaPhone(rawPhone);
  } catch (err) {
    throw new ApiError(
      400,
      err instanceof Error ? err.message : "Invalid mobile number",
      "INVALID_PHONE"
    );
  }

  const env = getEnv();

  // 1. Verify mobile number is pre-registered to an active CLEANER or TECHNICIAN
  const userRes = await query<{
    id: string;
    full_name: string;
    role: UserRole;
    is_active: boolean;
    partner_company_id: string | null;
    partner_status: string | null;
  }>(
    `SELECT u.id, u.full_name, u.role, u.is_active, u.partner_company_id, pc.status AS partner_status
     FROM users u
     LEFT JOIN partner_companies pc ON pc.id = u.partner_company_id
     WHERE u.phone_e164 = $1
     LIMIT 1`,
    [phoneE164]
  );

  if (userRes.rowCount === 0) {
    throw new ApiError(
      403,
      "This mobile number is not pre-registered. Ask an administrator to register your staff number.",
      "PHONE_NOT_REGISTERED"
    );
  }

  const user = userRes.rows[0];
  if (!user.is_active) {
    throw new ApiError(
      403,
      "Your staff account is inactive. Contact the office administrator.",
      "ACCOUNT_DISABLED"
    );
  }
  if (user.partner_company_id && user.partner_status === "SUSPENDED") {
    throw new ApiError(
      403,
      "Your partner company account is currently suspended.",
      "PARTNER_SUSPENDED"
    );
  }
  if (user.role !== "CLEANER" && user.role !== "TECHNICIAN") {
    throw new ApiError(
      403,
      "Office staff must sign in at /admin with password and MFA.",
      "WRONG_PORTAL"
    );
  }

  // 2. Enforce resend throttling (cooldown + 15-minute window cap)
  const recentRes = await query<{
    created_at: Date;
  }>(
    `SELECT created_at
     FROM otp_challenges
     WHERE phone_e164 = $1
       AND purpose = 'FIELD_LOGIN'
       AND created_at > NOW() - INTERVAL '15 minutes'
       AND delivery_status <> 'FAILED'
     ORDER BY created_at DESC`,
    [phoneE164]
  );

  if ((recentRes.rowCount ?? 0) > 0) {
    const latestMs = new Date(recentRes.rows[0].created_at).getTime();
    const elapsedSec = Math.floor((Date.now() - latestMs) / 1000);
    if (elapsedSec < env.OTP_RESEND_COOLDOWN_SECONDS) {
      const waitSec = env.OTP_RESEND_COOLDOWN_SECONDS - elapsedSec;
      throw new ApiError(
        429,
        `Please wait ${waitSec}s before requesting another OTP code.`,
        "OTP_COOLDOWN"
      );
    }
  }

  if ((recentRes.rowCount ?? 0) >= env.OTP_MAX_SENDS_PER_15M) {
    throw new ApiError(
      429,
      "Too many OTP requests in the last 15 minutes. Please try again shortly.",
      "OTP_RATE_LIMITED"
    );
  }

  // 3. Generate single-use 6-digit OTP and store ONLY keyed HMAC-SHA256 digest
  const otpCode = generateSixDigitOtp();
  const expiresAt = new Date(Date.now() + env.OTP_TTL_SECONDS * 1000);

  const challengeId = await withTransaction(async (client) => {
    // Invalidate any prior open challenges for this phone so only the latest code is active
    await client.query(
      `UPDATE otp_challenges
          SET invalidated_at = NOW()
        WHERE phone_e164 = $1
          AND purpose = 'FIELD_LOGIN'
          AND consumed_at IS NULL
          AND invalidated_at IS NULL`,
      [phoneE164]
    );

    const idRes = await client.query<{ id: string }>(
      `SELECT gen_random_uuid() AS id`
    );
    const newChallengeId = idRes.rows[0].id;
    const codeHmac = computeOtpHmac(newChallengeId, phoneE164, otpCode);

    await client.query(
      `INSERT INTO otp_challenges (
         id, user_id, phone_e164, purpose, code_hmac, attempt_count, max_attempts, expires_at, delivery_status
       ) VALUES ($1, $2, $3, 'FIELD_LOGIN', $4, 0, $5, $6, 'QUEUED')`,
      [
        newChallengeId,
        user.id,
        phoneE164,
        codeHmac,
        env.OTP_MAX_ATTEMPTS,
        expiresAt.toISOString(),
      ]
    );

    return newChallengeId;
  });

  // 4. Enqueue and process via PostgreSQL background_tasks worker (without storing OTP in DB!)
  try {
    await enqueueAndProcessOtpSmsTask({
      challengeId,
      phoneE164,
      otpCode,
      ttlMinutes: Math.round(env.OTP_TTL_SECONDS / 60),
      providerOverride: options?.providerOverride,
      fetchImpl: options?.fetchImpl,
    });
  } catch (err) {
    const safeError = redactSensitiveSmsText(
      err instanceof Error ? err.message : "SMS delivery failed"
    );
    await query(
      `UPDATE otp_challenges
          SET delivery_status = 'FAILED',
              delivery_error = $2,
              invalidated_at = NOW()
        WHERE id = $1`,
      [challengeId, safeError]
    );
    throw new ApiError(
      502,
      `Unable to deliver SMS verification code: ${safeError}`,
      "SMS_DELIVERY_FAILED"
    );
  }

  return {
    challengeId,
    phoneE164,
    expiresAtIso: expiresAt.toISOString(),
    resendAvailableInSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
  };
}

export async function requestPartnerLoginOtpResend(
  emailRaw: string,
  options?: RequestOtpOptions
) {
  const email = emailRaw.trim().toLowerCase();
  const res = await query<{
    id: string;
    phone_e164: string | null;
    partner_phone_e164: string | null;
    role: UserRole;
    is_active: boolean;
    partner_status: string | null;
  }>(
    `SELECT u.id, u.phone_e164, pc.phone_e164 AS partner_phone_e164, u.role, u.is_active, pc.status AS partner_status
       FROM users u
       LEFT JOIN partner_companies pc ON pc.id = u.partner_company_id
      WHERE lower(u.email) = $1
      LIMIT 1`,
    [email]
  );

  if (res.rowCount === 0 || res.rows[0].role !== "PARTNER_ADMIN") {
    throw new ApiError(404, "Partner admin account not found", "USER_NOT_FOUND");
  }

  const u = res.rows[0];
  if (!u.is_active) {
    throw new ApiError(403, "Account is inactive", "ACCOUNT_DISABLED");
  }
  if (u.partner_status === "SUSPENDED") {
    throw new ApiError(403, "Partner company account is currently suspended.", "PARTNER_SUSPENDED");
  }

  const targetPhone = u.phone_e164 || u.partner_phone_e164;
  if (!targetPhone) {
    throw new ApiError(400, "No mobile number registered for Partner Admin", "PHONE_NOT_REGISTERED");
  }

  return createAndSendSmsOtpChallenge({
    userId: u.id,
    phoneE164: targetPhone,
    purpose: "PARTNER_LOGIN",
    enforceCooldown: true,
    options,
  });
}

async function verifyAndConsumeLoginOtp(params: {
  whereSql: string;
  whereParam: string;
  purpose: "FIELD_LOGIN" | "PARTNER_LOGIN";
  otpCodeRaw: string;
  sessionTtlMs: number;
  auditAction: string;
  userAgent?: string;
}): Promise<{
  sessionToken: string;
  expiresAtIso: string;
  user: AuthenticatedUser;
}> {
  const otpCode = params.otpCodeRaw.trim();
  if (!/^\d{6}$/.test(otpCode)) {
    throw new ApiError(400, "Enter a 6-digit verification code", "INVALID_OTP_FORMAT");
  }

  const outcome = await withTransaction(async (client) => {
    const chRes = await client.query<{
      id: string;
      user_id: string;
      phone_e164: string;
      code_hmac: string;
      attempt_count: number;
      max_attempts: number;
      expires_at: Date;
      consumed_at: Date | null;
      invalidated_at: Date | null;
      delivery_status: string;
      email: string | null;
      full_name: string;
      role: UserRole;
      avatar_color: string;
      is_active: boolean;
      partner_company_id: string | null;
      partner_company_name: string | null;
      partner_status: string | null;
    }>(
      `SELECT
         c.id,
         c.user_id,
         c.phone_e164,
         c.code_hmac,
         c.attempt_count,
         c.max_attempts,
         c.expires_at,
         c.consumed_at,
         c.invalidated_at,
         c.delivery_status,
         u.email,
         u.full_name,
         u.role,
         u.avatar_color,
         u.is_active,
         u.partner_company_id,
         pc.name AS partner_company_name,
         pc.status AS partner_status
       FROM otp_challenges c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN partner_companies pc ON pc.id = u.partner_company_id
       WHERE ${params.whereSql}
         AND c.purpose = $2
       ORDER BY c.created_at DESC
       LIMIT 1
       FOR UPDATE OF c`,
      [params.whereParam, params.purpose]
    );

    if (chRes.rowCount === 0) {
      return { ok: false as const, status: 401, code: "NO_OTP_CHALLENGE", message: "Request a verification code first." };
    }

    const ch = chRes.rows[0];

    if (ch.consumed_at !== null) {
      return { ok: false as const, status: 401, code: "OTP_ALREADY_USED", message: "This verification code has already been used. Request a new code." };
    }
    if (ch.invalidated_at !== null || ch.delivery_status === "FAILED") {
      return { ok: false as const, status: 401, code: "OTP_INVALIDATED", message: "This verification code is no longer active. Request a new code." };
    }
    if (new Date(ch.expires_at).getTime() <= Date.now()) {
      await client.query(`UPDATE otp_challenges SET invalidated_at = NOW() WHERE id = $1`, [ch.id]);
      return { ok: false as const, status: 401, code: "OTP_EXPIRED", message: "Verification code expired (5-minute limit). Request a new code." };
    }
    if (ch.attempt_count >= ch.max_attempts) {
      return { ok: false as const, status: 429, code: "OTP_MAX_ATTEMPTS", message: "Maximum verification attempts reached. Request a new code." };
    }

    const isMatch = verifyOtpHmac(ch.id, ch.phone_e164, otpCode, ch.code_hmac);
    if (!isMatch) {
      const nextAttempts = ch.attempt_count + 1;
      await client.query(
        `UPDATE otp_challenges
            SET attempt_count = $2,
                invalidated_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE invalidated_at END
          WHERE id = $1`,
        [ch.id, nextAttempts]
      );
      const remaining = Math.max(0, ch.max_attempts - nextAttempts);
      return {
        ok: false as const,
        status: remaining === 0 ? 429 : 401,
        code: remaining === 0 ? "OTP_MAX_ATTEMPTS" : "OTP_WRONG_CODE",
        message:
          remaining === 0
            ? "Too many incorrect codes. Request a new verification code."
            : `Incorrect verification code (${remaining} attempt${remaining === 1 ? "" : "s"} left).`,
      };
    }

    const consumeRes = await client.query(
      `UPDATE otp_challenges
          SET consumed_at = NOW()
        WHERE id = $1
          AND consumed_at IS NULL
          AND invalidated_at IS NULL
          AND expires_at > NOW()
        RETURNING id`,
      [ch.id]
    );
    if (consumeRes.rowCount === 0) {
      return { ok: false as const, status: 401, code: "OTP_ALREADY_USED", message: "Verification code was already consumed." };
    }

    if (!ch.is_active) {
      return { ok: false as const, status: 403, code: "ACCOUNT_DISABLED", message: "Staff account is inactive." };
    }
    if (ch.partner_company_id && ch.partner_status === "SUSPENDED") {
      return { ok: false as const, status: 403, code: "PARTNER_SUSPENDED", message: "Partner company account is currently suspended." };
    }

    const sessionToken = generateRandomToken(32);
    const sessionHash = hashToken(sessionToken);
    const expiresAt = new Date(Date.now() + params.sessionTtlMs);

    const sessRes = await client.query<{ id: string }>(
      `INSERT INTO user_sessions (user_id, token_hash, auth_method, expires_at, user_agent)
       VALUES ($1, $2, 'SMS_OTP', $3, $4)
       RETURNING id`,
      [ch.user_id, sessionHash, expiresAt.toISOString(), params.userAgent ?? null]
    );

    const user: AuthenticatedUser = {
      id: ch.user_id,
      email: ch.email,
      phoneE164: ch.phone_e164,
      fullName: ch.full_name,
      role: ch.role,
      avatarColor: ch.avatar_color,
      isActive: ch.is_active,
      partnerCompanyId: ch.partner_company_id,
      partnerCompanyName: ch.partner_company_name,
      sessionId: sessRes.rows[0].id,
    };

    await recordAuditLog(client, {
      actor: user,
      entityType: "AUTH",
      entityId: user.id,
      action: params.auditAction,
      metadata: { role: user.role },
    });

    return {
      ok: true as const,
      sessionToken,
      expiresAtIso: expiresAt.toISOString(),
      user,
    };
  });

  if (!outcome.ok) {
    throw new ApiError(outcome.status, outcome.message, outcome.code);
  }

  return {
    sessionToken: outcome.sessionToken,
    expiresAtIso: outcome.expiresAtIso,
    user: outcome.user,
  };
}

export async function verifyPartnerLoginOtp(
  emailOrPhoneRaw: string,
  otpCodeRaw: string,
  userAgent?: string
) {
  const clean = emailOrPhoneRaw.trim();
  if (clean.includes("@")) {
    return verifyAndConsumeLoginOtp({
      whereSql: "lower(u.email) = $1 AND u.role = 'PARTNER_ADMIN'",
      whereParam: clean.toLowerCase(),
      purpose: "PARTNER_LOGIN",
      otpCodeRaw,
      sessionTtlMs: 12 * 3600_000,
      auditAction: "PARTNER_LOGIN_OTP_SUCCESS",
      userAgent,
    });
  }

  let phoneE164: string;
  try {
    phoneE164 = normalizeSriLankaPhone(clean);
  } catch (err) {
    throw new ApiError(
      400,
      err instanceof Error ? err.message : "Enter a valid partner email or mobile number",
      "INVALID_IDENTIFIER"
    );
  }

  return verifyAndConsumeLoginOtp({
    whereSql: "c.phone_e164 = $1 AND u.role = 'PARTNER_ADMIN'",
    whereParam: phoneE164,
    purpose: "PARTNER_LOGIN",
    otpCodeRaw,
    sessionTtlMs: 12 * 3600_000,
    auditAction: "PARTNER_LOGIN_OTP_SUCCESS",
    userAgent,
  });
}

export async function verifyFieldWorkerOtp(
  rawPhone: string,
  otpCodeRaw: string,
  userAgent?: string
): Promise<{
  sessionToken: string;
  expiresAtIso: string;
  user: AuthenticatedUser;
}> {
  let phoneE164: string;
  try {
    phoneE164 = normalizeSriLankaPhone(rawPhone);
  } catch (err) {
    throw new ApiError(
      400,
      err instanceof Error ? err.message : "Invalid mobile number",
      "INVALID_PHONE"
    );
  }

  return verifyAndConsumeLoginOtp({
    whereSql: "c.phone_e164 = $1",
    whereParam: phoneE164,
    purpose: "FIELD_LOGIN",
    otpCodeRaw,
    sessionTtlMs: 30 * 24 * 3600_000,
    auditAction: "FIELD_LOGIN_OTP_SUCCESS",
    userAgent,
  });
}

export async function loginFieldWorkerWithPassword(
  identifierRaw: string,
  password: string,
  userAgent?: string
): Promise<{
  sessionToken: string;
  expiresAtIso: string;
  user: AuthenticatedUser;
}> {
  const clean = identifierRaw.trim();
  if (!clean || !password) {
    throw new ApiError(
      400,
      "Enter your mobile number or name and password",
      "VALIDATION_ERROR"
    );
  }

  let normalizedPhone: string | null = null;
  if (/^[+\d\s-]+$/.test(clean)) {
    try {
      normalizedPhone = normalizeSriLankaPhone(clean);
    } catch {
      normalizedPhone = null;
    }
  }

  const res = await query<{
    id: string;
    email: string | null;
    phone_e164: string | null;
    password_hash: string | null;
    full_name: string;
    role: UserRole;
    avatar_color: string;
    is_active: boolean;
    partner_company_id: string | null;
    partner_company_name: string | null;
    partner_status: string | null;
  }>(
    `SELECT u.id, u.email, u.phone_e164, u.password_hash, u.full_name, u.role,
            u.avatar_color, u.is_active, u.partner_company_id,
            pc.name AS partner_company_name, pc.status AS partner_status
       FROM users u
       LEFT JOIN partner_companies pc ON pc.id = u.partner_company_id
      WHERE u.role IN ('CLEANER', 'TECHNICIAN')
        AND (
          ($1::text IS NOT NULL AND u.phone_e164 = $1)
          OR lower(u.email) = lower($2)
          OR lower(u.full_name) = lower($2)
          OR lower(split_part(u.full_name, ' ', 1)) = lower($2)
        )
      ORDER BY
        CASE WHEN u.phone_e164 = $1 THEN 0 WHEN lower(u.full_name) = lower($2) THEN 1 ELSE 2 END
      LIMIT 1`,
    [normalizedPhone, clean]
  );

  if (res.rowCount === 0) {
    throw new ApiError(
      401,
      "Invalid mobile number/username or password",
      "INVALID_CREDENTIALS"
    );
  }

  const u = res.rows[0];
  if (!u.is_active) {
    throw new ApiError(403, "Your staff account is inactive.", "ACCOUNT_DISABLED");
  }
  if (u.partner_company_id && u.partner_status === "SUSPENDED") {
    throw new ApiError(
      403,
      "Your partner company account is currently suspended.",
      "PARTNER_SUSPENDED"
    );
  }
  if (!u.password_hash || !verifyPassword(password, u.password_hash)) {
    throw new ApiError(
      401,
      "Invalid mobile number/username or password",
      "INVALID_CREDENTIALS"
    );
  }

  const sessionToken = generateRandomToken(32);
  const sessionHash = hashToken(sessionToken);
  const expiresAt = new Date(Date.now() + 30 * 24 * 3600_000);

  const sessRes = await query<{ id: string }>(
    `INSERT INTO user_sessions (user_id, token_hash, auth_method, expires_at, user_agent)
     VALUES ($1, $2, 'PASSWORD_MFA', $3, $4)
     RETURNING id`,
    [u.id, sessionHash, expiresAt.toISOString(), userAgent ?? null]
  );

  const authUser: AuthenticatedUser = {
    id: u.id,
    email: u.email,
    phoneE164: u.phone_e164,
    fullName: u.full_name,
    role: u.role,
    avatarColor: u.avatar_color,
    isActive: u.is_active,
    partnerCompanyId: u.partner_company_id,
    partnerCompanyName: u.partner_company_name,
    sessionId: sessRes.rows[0].id,
  };

  await recordAuditLog(null, {
    actor: authUser,
    entityType: "AUTH",
    entityId: authUser.id,
    action: "FIELD_LOGIN_PASSWORD_SUCCESS",
    metadata: { role: authUser.role },
  });

  return {
    sessionToken,
    expiresAtIso: expiresAt.toISOString(),
    user: authUser,
  };
}

export async function revokeCurrentSession(rawToken?: string | null) {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await query(
    `UPDATE user_sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [tokenHash]
  );
}

// ---------- OFFICE FORGOT PASSWORD (SMS OTP) & CHANGE PASSWORD ----------

async function resolveOfficeUserByEmailOrPhone(identifierRaw: string): Promise<{
  id: string;
  email: string | null;
  phone_e164: string | null;
  full_name: string;
  role: UserRole;
  is_active: boolean;
}> {
  const clean = identifierRaw.trim();
  if (clean.includes("@")) {
    const res = await query<{
      id: string;
      email: string | null;
      phone_e164: string | null;
      full_name: string;
      role: UserRole;
      is_active: boolean;
    }>(
      `SELECT id, email, phone_e164, full_name, role, is_active
         FROM users
        WHERE lower(email) = $1
        LIMIT 1`,
      [clean.toLowerCase()]
    );
    if (res.rowCount === 0) {
      throw new ApiError(404, "No office account found for that email address", "USER_NOT_FOUND");
    }
    return res.rows[0];
  }

  let phoneE164: string;
  try {
    phoneE164 = normalizeSriLankaPhone(clean);
  } catch (err) {
    throw new ApiError(
      400,
      err instanceof Error ? err.message : "Enter a valid office email or Sri Lankan mobile number",
      "INVALID_IDENTIFIER"
    );
  }

  const res = await query<{
    id: string;
    email: string | null;
    phone_e164: string | null;
    full_name: string;
    role: UserRole;
    is_active: boolean;
  }>(
    `SELECT id, email, phone_e164, full_name, role, is_active
       FROM users
      WHERE phone_e164 = $1
        AND role IN ('ADMIN', 'DISPATCHER', 'PARTNER_ADMIN')
      LIMIT 1`,
    [phoneE164]
  );
  if (res.rowCount === 0) {
    throw new ApiError(404, "No office or partner admin account found with that mobile number", "USER_NOT_FOUND");
  }
  return res.rows[0];
}

export async function requestOfficeForgotPasswordOtp(
  identifierRaw: string,
  options?: RequestOtpOptions
): Promise<{
  challengeId: string;
  maskedPhone: string;
  phoneE164: string;
  expiresAtIso: string;
  resendAvailableInSeconds: number;
}> {
  const user = await resolveOfficeUserByEmailOrPhone(identifierRaw);
  if (!user.is_active) {
    throw new ApiError(403, "Account is inactive", "ACCOUNT_DISABLED");
  }
  if (
    user.role !== "ADMIN" &&
    user.role !== "DISPATCHER" &&
    user.role !== "PARTNER_ADMIN"
  ) {
    throw new ApiError(403, "Only Admin, Dispatcher, and Partner Admin accounts use passwords", "WRONG_PORTAL");
  }
  if (!user.phone_e164) {
    throw new ApiError(
      400,
      "No Sri Lankan mobile number is registered on this office account. Ask an Admin to add your mobile number in Staff & Users.",
      "PHONE_NOT_REGISTERED"
    );
  }

  const phoneE164 = user.phone_e164;
  const env = getEnv();

  const recentRes = await query<{ created_at: Date }>(
    `SELECT created_at
       FROM otp_challenges
      WHERE phone_e164 = $1
        AND purpose = 'PASSWORD_RESET'
        AND created_at > NOW() - INTERVAL '15 minutes'
        AND delivery_status <> 'FAILED'
      ORDER BY created_at DESC`,
    [phoneE164]
  );

  if ((recentRes.rowCount ?? 0) > 0) {
    const latestMs = new Date(recentRes.rows[0].created_at).getTime();
    const elapsedSec = Math.floor((Date.now() - latestMs) / 1000);
    if (elapsedSec < env.OTP_RESEND_COOLDOWN_SECONDS) {
      const waitSec = env.OTP_RESEND_COOLDOWN_SECONDS - elapsedSec;
      throw new ApiError(
        429,
        `Please wait ${waitSec}s before requesting another password reset OTP.`,
        "OTP_COOLDOWN"
      );
    }
  }

  if ((recentRes.rowCount ?? 0) >= env.OTP_MAX_SENDS_PER_15M) {
    throw new ApiError(
      429,
      "Too many password reset OTP requests in 15 minutes. Try again shortly.",
      "OTP_RATE_LIMITED"
    );
  }

  const otpCode = generateSixDigitOtp();
  const expiresAt = new Date(Date.now() + env.OTP_TTL_SECONDS * 1000);

  const challengeId = await withTransaction(async (client) => {
    await client.query(
      `UPDATE otp_challenges
          SET invalidated_at = NOW()
        WHERE user_id = $1
          AND purpose = 'PASSWORD_RESET'
          AND consumed_at IS NULL
          AND invalidated_at IS NULL`,
      [user.id]
    );

    const idRes = await client.query<{ id: string }>(`SELECT gen_random_uuid() AS id`);
    const newId = idRes.rows[0].id;
    const codeHmac = computeOtpHmac(newId, phoneE164, otpCode);

    await client.query(
      `INSERT INTO otp_challenges (
         id, user_id, phone_e164, purpose, code_hmac, attempt_count, max_attempts, expires_at, delivery_status
       ) VALUES ($1, $2, $3, 'PASSWORD_RESET', $4, 0, $5, $6, 'QUEUED')`,
      [newId, user.id, phoneE164, codeHmac, env.OTP_MAX_ATTEMPTS, expiresAt.toISOString()]
    );

    return newId;
  });

  try {
    await enqueueAndProcessOtpSmsTask({
      challengeId,
      phoneE164,
      otpCode,
      ttlMinutes: Math.round(env.OTP_TTL_SECONDS / 60),
      purpose: "PASSWORD_RESET",
      providerOverride: options?.providerOverride,
      fetchImpl: options?.fetchImpl,
    });
  } catch (err) {
    const safeError = redactSensitiveSmsText(
      err instanceof Error ? err.message : "SMS delivery failed"
    );
    await query(
      `UPDATE otp_challenges
          SET delivery_status = 'FAILED',
              delivery_error = $2,
              invalidated_at = NOW()
        WHERE id = $1`,
      [challengeId, safeError]
    );
    throw new ApiError(
      502,
      `Unable to deliver password reset SMS OTP: ${safeError}`,
      "SMS_DELIVERY_FAILED"
    );
  }

  const maskedPhone = `${phoneE164.slice(0, 5)}••••${phoneE164.slice(-3)}`;

  return {
    challengeId,
    maskedPhone,
    phoneE164,
    expiresAtIso: expiresAt.toISOString(),
    resendAvailableInSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
  };
}

export async function resetOfficePasswordWithOtp(
  identifierRaw: string,
  otpCodeRaw: string,
  newPassword: string
): Promise<{ email: string | null; resetAtIso: string }> {
  if (newPassword.length < 8) {
    throw new ApiError(400, "New password must be at least 8 characters long", "WEAK_PASSWORD");
  }

  const otpCode = otpCodeRaw.trim();
  if (!/^\d{6}$/.test(otpCode)) {
    throw new ApiError(400, "Enter a 6-digit OTP code", "INVALID_OTP_FORMAT");
  }

  const targetUser = await resolveOfficeUserByEmailOrPhone(identifierRaw);
  if (!targetUser.phone_e164) {
    throw new ApiError(400, "Account has no registered mobile number", "PHONE_NOT_REGISTERED");
  }

  const outcome = await withTransaction(async (client) => {
    const chRes = await client.query<{
      id: string;
      user_id: string;
      phone_e164: string;
      code_hmac: string;
      attempt_count: number;
      max_attempts: number;
      expires_at: Date;
      consumed_at: Date | null;
      invalidated_at: Date | null;
      delivery_status: string;
    }>(
      `SELECT id, user_id, phone_e164, code_hmac, attempt_count, max_attempts,
              expires_at, consumed_at, invalidated_at, delivery_status
         FROM otp_challenges
        WHERE user_id = $1
          AND purpose = 'PASSWORD_RESET'
        ORDER BY created_at DESC
        LIMIT 1
        FOR UPDATE`,
      [targetUser.id]
    );

    if (chRes.rowCount === 0) {
      return { ok: false as const, status: 401, code: "NO_OTP_CHALLENGE", message: "Request a password reset OTP first." };
    }

    const ch = chRes.rows[0];
    if (ch.consumed_at !== null) {
      return { ok: false as const, status: 401, code: "OTP_ALREADY_USED", message: "This OTP has already been used. Request a new code." };
    }
    if (ch.invalidated_at !== null || ch.delivery_status === "FAILED") {
      return { ok: false as const, status: 401, code: "OTP_INVALIDATED", message: "This OTP is no longer active. Request a new code." };
    }
    if (new Date(ch.expires_at).getTime() <= Date.now()) {
      await client.query(`UPDATE otp_challenges SET invalidated_at = NOW() WHERE id = $1`, [ch.id]);
      return { ok: false as const, status: 401, code: "OTP_EXPIRED", message: "OTP expired (5-minute limit). Request a new code." };
    }
    if (ch.attempt_count >= ch.max_attempts) {
      return { ok: false as const, status: 429, code: "OTP_MAX_ATTEMPTS", message: "Maximum attempts reached. Request a new OTP." };
    }

    const isMatch = verifyOtpHmac(ch.id, ch.phone_e164, otpCode, ch.code_hmac);
    if (!isMatch) {
      const nextAttempts = ch.attempt_count + 1;
      await client.query(
        `UPDATE otp_challenges
            SET attempt_count = $2,
                invalidated_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE invalidated_at END
          WHERE id = $1`,
        [ch.id, nextAttempts]
      );
      const remaining = Math.max(0, ch.max_attempts - nextAttempts);
      return {
        ok: false as const,
        status: remaining === 0 ? 429 : 401,
        code: remaining === 0 ? "OTP_MAX_ATTEMPTS" : "OTP_WRONG_CODE",
        message:
          remaining === 0
            ? "Too many incorrect codes. Request a new OTP."
            : `Incorrect OTP (${remaining} attempt${remaining === 1 ? "" : "s"} left).`,
      };
    }

    const consumeRes = await client.query(
      `UPDATE otp_challenges
          SET consumed_at = NOW()
        WHERE id = $1
          AND consumed_at IS NULL
          AND invalidated_at IS NULL
          AND expires_at > NOW()
        RETURNING id`,
      [ch.id]
    );
    if (consumeRes.rowCount === 0) {
      return { ok: false as const, status: 401, code: "OTP_ALREADY_USED", message: "OTP was already consumed." };
    }

    const nextHash = hashPassword(newPassword);
    await client.query(
      `UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1`,
      [targetUser.id, nextHash]
    );

    // Revoke existing sessions after password reset
    await client.query(
      `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
      [targetUser.id]
    );

    await recordAuditLog(client, {
      actor: {
        id: targetUser.id,
        fullName: targetUser.full_name,
        role: targetUser.role,
      },
      entityType: "AUTH",
      entityId: targetUser.id,
      action: "OFFICE_PASSWORD_RESET_OTP",
      metadata: { email: targetUser.email },
    });

    return { ok: true as const };
  });

  if (!outcome.ok) {
    throw new ApiError(outcome.status, outcome.message, outcome.code);
  }

  return {
    email: targetUser.email,
    resetAtIso: new Date().toISOString(),
  };
}

export async function changeOfficePassword(
  actor: AuthenticatedUser,
  currentPassword: string,
  newPassword: string
): Promise<{ changedAtIso: string }> {
  if (newPassword.length < 8) {
    throw new ApiError(400, "New password must be at least 8 characters long", "WEAK_PASSWORD");
  }
  if (currentPassword === newPassword) {
    throw new ApiError(400, "New password must be different from your current password", "SAME_PASSWORD");
  }

  const res = await query<{ password_hash: string | null }>(
    `SELECT password_hash FROM users WHERE id = $1 LIMIT 1`,
    [actor.id]
  );
  if (res.rowCount === 0 || !res.rows[0].password_hash) {
    throw new ApiError(404, "User account not found", "USER_NOT_FOUND");
  }
  if (!verifyPassword(currentPassword, res.rows[0].password_hash)) {
    throw new ApiError(401, "Current password is incorrect", "INVALID_CURRENT_PASSWORD");
  }

  const nextHash = hashPassword(newPassword);
  await query(
    `UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1`,
    [actor.id, nextHash]
  );

  await recordAuditLog(null, {
    actor,
    entityType: "AUTH",
    entityId: actor.id,
    action: "OFFICE_PASSWORD_CHANGED",
    metadata: { email: actor.email },
  });

  return { changedAtIso: new Date().toISOString() };
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.status }
    );
  }
  const safeMsg = redactSensitiveSmsText(
    err instanceof Error ? err.message : "Internal server error"
  );
  console.error("Unhandled API Error:", safeMsg);
  return NextResponse.json(
    { error: safeMsg, code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
