import crypto from "crypto";
import { getEnv } from "./env";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// 1. Password Hashing (scrypt + random 16-byte salt)
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

// 2. Token SHA-256 Digest
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

// 3. Keyed HMAC-SHA256 Digest for Single-Use OTP Codes
export function computeOtpHmac(
  challengeId: string,
  phoneE164: string,
  otpCode: string
): string {
  const { OTP_HMAC_SECRET } = getEnv();
  return crypto
    .createHmac("sha256", OTP_HMAC_SECRET)
    .update(`${challengeId}:${phoneE164}:${otpCode.trim()}`, "utf8")
    .digest("hex");
}

export function verifyOtpHmac(
  challengeId: string,
  phoneE164: string,
  otpCode: string,
  storedHmac: string
): boolean {
  const candidate = Buffer.from(
    computeOtpHmac(challengeId, phoneE164, otpCode),
    "hex"
  );
  const expected = Buffer.from(storedHmac, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function generateSixDigitOtp(): string {
  const num = crypto.randomInt(0, 1_000_000);
  return String(num).padStart(6, "0");
}

// 4. Symmetric Encryption for MFA Secrets (AES-256-GCM)
function getMfaKey(): Buffer {
  const { MFA_ENCRYPTION_KEY } = getEnv();
  return crypto.createHash("sha256").update(MFA_ENCRYPTION_KEY, "utf8").digest();
}

export function encryptMfaSecret(plainBase32: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getMfaKey(), iv);
  const enc = Buffer.concat([
    cipher.update(plainBase32, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

export function decryptMfaSecret(cipherText: string): string {
  const [ivHex, tagHex, dataHex] = cipherText.split(":");
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error("Malformed encrypted MFA secret");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getMfaKey(),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return dec.toString("utf8");
}

// 5. RFC 6238 TOTP Implementation (Base32, SHA-1, 6 digits, 30s period)
export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error("Invalid Base32 character in TOTP secret");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(bytes = 20): string {
  return base32Encode(crypto.randomBytes(bytes));
}

export function computeTotpAtStep(base32Secret: string, step: number): string {
  const key = base32Decode(base32Secret);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % 1_000_000;
  return String(otp).padStart(6, "0");
}

export function computeCurrentTotp(
  base32Secret: string,
  nowMs = Date.now()
): string {
  const step = Math.floor(nowMs / 30_000);
  return computeTotpAtStep(base32Secret, step);
}

export function verifyTotpCode(
  base32Secret: string,
  code: string,
  lastUsedStep: number | null,
  nowMs = Date.now()
): { valid: boolean; matchedStep: number | null } {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) return { valid: false, matchedStep: null };
  const currentStep = Math.floor(nowMs / 30_000);
  for (const delta of [0, -1, 1]) {
    const step = currentStep + delta;
    if (lastUsedStep !== null && step <= lastUsedStep) {
      continue;
    }
    const expected = computeTotpAtStep(base32Secret, step);
    if (
      crypto.timingSafeEqual(
        Buffer.from(clean, "utf8"),
        Buffer.from(expected, "utf8")
      )
    ) {
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false, matchedStep: null };
}

export function buildTotpUri(
  email: string,
  base32Secret: string,
  issuer = "CeylonSparkCool"
): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(
    email
  )}?secret=${base32Secret}&issuer=${encodeURIComponent(
    issuer
  )}&algorithm=SHA1&digits=6&period=30`;
}

// 6. Sri Lanka Phone Number Normalization (+947XXXXXXXX)
export function normalizeSriLankaPhone(raw: string): string {
  const digitsAndPlus = raw.trim().replace(/[\s\-()]/g, "");
  if (/^\+947\d{8}$/.test(digitsAndPlus)) {
    return digitsAndPlus;
  }
  if (/^947\d{8}$/.test(digitsAndPlus)) {
    return `+${digitsAndPlus}`;
  }
  if (/^07\d{8}$/.test(digitsAndPlus)) {
    return `+94${digitsAndPlus.slice(1)}`;
  }
  if (/^7\d{8}$/.test(digitsAndPlus)) {
    return `+94${digitsAndPlus}`;
  }
  throw new Error(
    "Enter a valid Sri Lankan mobile number (e.g. 0771234567 or +94771234567)"
  );
}

export function toTextLkRecipient(phoneE164: string): string {
  return normalizeSriLankaPhone(phoneE164).replace(/^\+/, "");
}
