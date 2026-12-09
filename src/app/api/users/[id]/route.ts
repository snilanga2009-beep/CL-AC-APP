import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import {
  ApiError,
  getAuthenticatedUser,
  handleApiError,
  requireRoles,
} from "@/lib/auth";
import { hashPassword, normalizeSriLankaPhone } from "@/lib/crypto";
import { query } from "@/lib/db";
import { listHydratedJobs } from "@/lib/queries";

const patchUserSchema = z.object({
  fullName: z.string().min(2).max(160).optional(),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().optional().or(z.literal("")),
  password: z.string().min(6).optional().or(z.literal("")),
  isActive: z.boolean().optional(),
  mfaEnabled: z.boolean().optional(),
  skills: z.array(z.string()).optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const actor = await getAuthenticatedUser(req);
    if (!actor) {
      throw new ApiError(401, "Authentication required", "UNAUTHENTICATED");
    }

    if (
      actor.role !== "ADMIN" &&
      actor.role !== "DISPATCHER" &&
      actor.id !== id
    ) {
      throw new ApiError(
        403,
        "Field staff can only view their own work history",
        "FORBIDDEN"
      );
    }

    const search = req.nextUrl.searchParams.get("search") ?? undefined;
    const status = req.nextUrl.searchParams.get("status") ?? undefined;

    const userRes = await query(
      `SELECT id, email, phone_e164 AS "phoneE164", full_name AS "fullName", role, avatar_color AS "avatarColor", skills, is_active AS "isActive"
       FROM users WHERE id = $1`,
      [id]
    );
    if (userRes.rowCount === 0) {
      throw new ApiError(404, "User not found", "NOT_FOUND");
    }

    const history = await listHydratedJobs({
      workerId: id,
      search,
      status,
      limit: 250,
    });

    return NextResponse.json({
      user: userRes.rows[0],
      history,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const { id } = await context.params;
    const body = patchUserSchema.parse(await req.json());

    const phoneE164 =
      body.phone && body.phone.trim()
        ? normalizeSriLankaPhone(body.phone)
        : undefined;
    const nextEmail =
      body.email && body.email.trim()
        ? body.email.trim().toLowerCase()
        : undefined;
    const nextPasswordHash =
      body.password && body.password.trim()
        ? hashPassword(body.password.trim())
        : null;

    const res = await query(
      `UPDATE users
          SET full_name = COALESCE($2, full_name),
              phone_e164 = COALESCE($3, phone_e164),
              is_active = COALESCE($4, is_active),
              mfa_enabled = COALESCE($5, mfa_enabled),
              mfa_secret_encrypted = CASE WHEN $5 = FALSE THEN NULL ELSE mfa_secret_encrypted END,
              skills = COALESCE($6, skills),
              password_hash = COALESCE($7, password_hash),
              email = COALESCE($8, email),
              updated_at = NOW()
        WHERE id = $1
        RETURNING id, email, phone_e164 AS "phoneE164", full_name AS "fullName", role, avatar_color AS "avatarColor", skills, mfa_enabled AS "mfaEnabled", is_active AS "isActive"`,
      [
        id,
        body.fullName?.trim() ?? null,
        phoneE164 ?? null,
        body.isActive ?? null,
        body.mfaEnabled ?? null,
        body.skills ?? null,
        nextPasswordHash,
        nextEmail ?? null,
      ]
    );

    if (res.rowCount === 0) {
      throw new ApiError(404, "User not found", "NOT_FOUND");
    }

    await recordAuditLog(null, {
      actor,
      entityType: "USER",
      entityId: id,
      action: "USER_UPDATED",
      metadata: body,
    });

    return NextResponse.json({ user: res.rows[0] });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const { id } = await context.params;
    if (actor.id === id) {
      throw new ApiError(
        400,
        "You cannot delete your own active Super Admin account",
        "CANNOT_DELETE_SELF"
      );
    }

    const existing = await query<{ id: string; full_name: string; role: string }>(
      `SELECT id, full_name, role FROM users WHERE id = $1`,
      [id]
    );
    if (existing.rowCount === 0) {
      throw new ApiError(404, "User not found", "NOT_FOUND");
    }

    await query(`UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1`, [id]);
    await query(`DELETE FROM job_assignments WHERE user_id = $1`, [id]);
    await query(`DELETE FROM users WHERE id = $1`, [id]);

    await recordAuditLog(null, {
      actor,
      entityType: "USER",
      entityId: id,
      action: "USER_DELETED",
      metadata: {
        deletedName: existing.rows[0].full_name,
        deletedRole: existing.rows[0].role,
      },
    });

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
