import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import {
  buildTotpUri,
  encryptMfaSecret,
  generateTotpSecret,
  hashPassword,
  normalizeSriLankaPhone,
} from "@/lib/crypto";
import { isPgUniqueViolation, query } from "@/lib/db";
import { getEffectiveSmsRuntimeConfig } from "@/lib/settings";

const createUserSchema = z.object({
  fullName: z.string().min(2).max(160),
  role: z.enum(["ADMIN", "DISPATCHER", "CLEANER", "TECHNICIAN"]),
  email: z.string().email().optional().or(z.literal("")),
  password: z.string().min(6).optional().or(z.literal("")),
  phone: z.string().optional().or(z.literal("")),
  avatarColor: z.string().optional(),
  skills: z.array(z.string()).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const roleFilter = req.nextUrl.searchParams.get("role");
    const fieldOnly = req.nextUrl.searchParams.get("fieldOnly") === "true";
    const includePartners = req.nextUrl.searchParams.get("includePartners") === "true";

    const clauses: string[] = ["1=1"];
    const params: unknown[] = [];

    if (roleFilter) {
      params.push(roleFilter);
      clauses.push(`u.role = $${params.length}`);
    }
    if (fieldOnly) {
      clauses.push(`u.role IN ('CLEANER', 'TECHNICIAN')`);
      if (!includePartners) {
        clauses.push(`u.partner_company_id IS NULL`);
      }
    }

    const res = await query(
      `SELECT
         u.id,
         u.email,
         u.phone_e164 AS "phoneE164",
         u.full_name AS "fullName",
         u.role,
         u.avatar_color AS "avatarColor",
         u.skills,
         u.partner_company_id AS "partnerCompanyId",
         pc.name AS "partnerCompanyName",
         u.mfa_enabled AS "mfaEnabled",
         u.is_active AS "isActive",
         u.created_at AS "createdAt",
         (
           SELECT COUNT(*)::int
           FROM job_assignments ja
           JOIN jobs j ON j.id = ja.job_id
           WHERE ja.user_id = u.id AND j.status = 'COMPLETED'
         ) AS "completedJobsCount"
       FROM users u
       LEFT JOIN partner_companies pc ON pc.id = u.partner_company_id
       WHERE ${clauses.join(" AND ")}
       ORDER BY
         CASE u.role
           WHEN 'ADMIN' THEN 1
           WHEN 'DISPATCHER' THEN 2
           WHEN 'TECHNICIAN' THEN 3
           ELSE 4
         END,
         u.full_name ASC`,
      params
    );

    return NextResponse.json({ users: res.rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const body = createUserSchema.parse(await req.json());

    const isOffice = body.role === "ADMIN" || body.role === "DISPATCHER";
    let email: string | null = null;
    let passwordHash: string | null = null;
    let mfaEncrypted: string | null = null;
    let totpProvisioning: { secret: string; uri: string } | null = null;
    let phoneE164: string | null = null;
    let mfaEnabled = false;

    if (isOffice) {
      if (!body.email || !body.password || body.password.length < 8) {
        throw new ApiError(
          400,
          "Office accounts require both an email address and password (min 8 characters)",
          "VALIDATION_ERROR"
        );
      }
      email = body.email.trim().toLowerCase();
      passwordHash = hashPassword(body.password);
      if (body.phone && body.phone.trim()) {
        phoneE164 = normalizeSriLankaPhone(body.phone);
      }
      const runtimeCfg = await getEffectiveSmsRuntimeConfig();
      mfaEnabled = runtimeCfg.requireOfficeMfa;
      if (mfaEnabled) {
        const plainTotp = generateTotpSecret();
        mfaEncrypted = encryptMfaSecret(plainTotp);
        totpProvisioning = {
          secret: plainTotp,
          uri: buildTotpUri(email, plainTotp),
        };
      }
    } else {
      if (!body.phone) {
        throw new ApiError(
          400,
          "Field worker accounts require a Sri Lankan mobile number for SMS OTP / app login",
          "VALIDATION_ERROR"
        );
      }
      phoneE164 = normalizeSriLankaPhone(body.phone);
      if (body.password && body.password.trim()) {
        passwordHash = hashPassword(body.password.trim());
      }
      if (body.email && body.email.trim()) {
        email = body.email.trim().toLowerCase();
      }
    }

    const palette = ["#10b981", "#0ea5e9", "#f59e0b", "#8b5cf6", "#ec4899", "#14b8a6"];
    const avatarColor =
      body.avatarColor || palette[Math.floor(Math.random() * palette.length)];

    try {
      const res = await query(
        `INSERT INTO users (
           email, password_hash, mfa_secret_encrypted, mfa_enabled,
           phone_e164, full_name, role, avatar_color, skills
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, email, phone_e164 AS "phoneE164", full_name AS "fullName", role, avatar_color AS "avatarColor", skills, mfa_enabled AS "mfaEnabled", is_active AS "isActive"`,
        [
          email,
          passwordHash,
          mfaEncrypted,
          mfaEnabled,
          phoneE164,
          body.fullName.trim(),
          body.role,
          avatarColor,
          body.skills ?? [],
        ]
      );

      await recordAuditLog(null, {
        actor,
        entityType: "USER",
        entityId: String(res.rows[0].id),
        action: "USER_CREATED",
        metadata: { role: body.role, fullName: body.fullName.trim() },
      });

      return NextResponse.json(
        {
          user: res.rows[0],
          totpProvisioning,
        },
        { status: 201 }
      );
    } catch (dbErr) {
      if (isPgUniqueViolation(dbErr)) {
        throw new ApiError(
          409,
          "A user with that email or mobile number already exists",
          "DUPLICATE_USER"
        );
      }
      throw dbErr;
    }
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid user data", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
