import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { hashPassword, normalizeSriLankaPhone } from "@/lib/crypto";
import { withTransaction } from "@/lib/db";

const patchPartnerAdminSchema = z.object({
  fullName: z.string().min(2).max(160).optional(),
  email: z.string().email().optional(),
  phone: z.string().min(9).max(24).optional().or(z.literal("")),
  password: z.string().min(8).optional().or(z.literal("")),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string; adminId: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const { id: partnerId, adminId } = await context.params;
    const body = patchPartnerAdminSchema.parse(await req.json());

    let phoneE164: string | null | undefined;
    if (body.phone !== undefined && body.phone.trim()) {
      try {
        phoneE164 = normalizeSriLankaPhone(body.phone);
      } catch (err) {
        throw new ApiError(
          400,
          err instanceof Error ? err.message : "Invalid Sri Lankan phone number",
          "INVALID_PHONE"
        );
      }
    }

    const updated = await withTransaction(async (client) => {
      const existing = await client.query<{ id: string }>(
        `SELECT id FROM users
          WHERE id = $1 AND partner_company_id = $2 AND role = 'PARTNER_ADMIN'
          FOR UPDATE`,
        [adminId, partnerId]
      );
      if (existing.rowCount === 0) {
        throw new ApiError(404, "Partner admin not found", "USER_NOT_FOUND");
      }

      const nextPwHash =
        body.password && body.password.trim()
          ? hashPassword(body.password.trim())
          : null;

      const upd = await client.query<{
        id: string;
        full_name: string;
        email: string | null;
        phone_e164: string | null;
        is_active: boolean;
      }>(
        `UPDATE users
            SET full_name = COALESCE($2, full_name),
                email = COALESCE($3, email),
                phone_e164 = COALESCE($4, phone_e164),
                password_hash = COALESCE($5, password_hash),
                is_active = COALESCE($6, is_active),
                updated_at = NOW()
          WHERE id = $1
          RETURNING id, full_name, email, phone_e164, is_active`,
        [
          adminId,
          body.fullName?.trim() ?? null,
          body.email ? body.email.trim().toLowerCase() : null,
          phoneE164 ?? null,
          nextPwHash,
          body.isActive ?? null,
        ]
      );

      if (body.isActive === false) {
        await client.query(
          `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
          [adminId]
        );
      }

      await recordAuditLog(client, {
        actor,
        entityType: "USER",
        entityId: adminId,
        action: "PARTNER_ADMIN_UPDATED",
        metadata: { partnerCompanyId: partnerId },
      });

      const r = upd.rows[0];
      return {
        id: r.id,
        fullName: r.full_name,
        email: r.email,
        phoneE164: r.phone_e164,
        isActive: r.is_active,
      };
    });

    return NextResponse.json({ user: updated });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid partner admin update", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string; adminId: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const { id: partnerId, adminId } = await context.params;

    await withTransaction(async (client) => {
      const existing = await client.query<{ id: string; full_name: string }>(
        `SELECT id, full_name FROM users
          WHERE id = $1 AND partner_company_id = $2 AND role = 'PARTNER_ADMIN'
          FOR UPDATE`,
        [adminId, partnerId]
      );
      if (existing.rowCount === 0) {
        throw new ApiError(404, "Partner admin not found", "USER_NOT_FOUND");
      }

      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1`,
        [adminId]
      );
      await client.query(`DELETE FROM users WHERE id = $1`, [adminId]);

      await recordAuditLog(client, {
        actor,
        entityType: "USER",
        entityId: adminId,
        action: "PARTNER_ADMIN_DELETED",
        metadata: {
          partnerCompanyId: partnerId,
          deletedName: existing.rows[0].full_name,
        },
      });
    });

    return NextResponse.json({ deleted: true, id: adminId });
  } catch (err) {
    return handleApiError(err);
  }
}
