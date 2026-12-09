import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { hashPassword, normalizeSriLankaPhone } from "@/lib/crypto";
import { withTransaction } from "@/lib/db";

const updatePartnerWorkerSchema = z.object({
  fullName: z.string().min(2).max(160).optional(),
  phone: z.string().min(9).max(24).optional(),
  password: z.string().min(6).optional().or(z.literal("")),
  role: z.enum(["CLEANER", "TECHNICIAN"]).optional(),
  skills: z.array(z.string().min(1)).optional(),
  workingHours: z
    .object({
      start: z.string().regex(/^\d{2}:\d{2}$/),
      end: z.string().regex(/^\d{2}:\d{2}$/),
      days: z.array(z.number().int().min(0).max(6)).min(1),
    })
    .optional(),
  timeOffRanges: z
    .array(
      z.object({
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        reason: z.string().max(160).optional(),
      })
    )
    .optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRoles(req, ["PARTNER_ADMIN"], "partner");
    if (!actor.partnerCompanyId) {
      throw new ApiError(403, "Partner company link required", "FORBIDDEN");
    }

    const { id } = await context.params;
    const body = updatePartnerWorkerSchema.parse(await req.json());

    let phoneE164: string | undefined;
    if (body.phone !== undefined) {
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

    const worker = await withTransaction(async (client) => {
      const targetRes = await client.query<{
        id: string;
        partner_company_id: string | null;
        role: string;
        is_active: boolean;
      }>(
        `SELECT id, partner_company_id, role, is_active FROM users WHERE id = $1 FOR UPDATE`,
        [id]
      );

      if (targetRes.rowCount === 0) {
        throw new ApiError(404, "Worker not found", "USER_NOT_FOUND");
      }

      const target = targetRes.rows[0];
      if (
        target.partner_company_id !== actor.partnerCompanyId ||
        !["CLEANER", "TECHNICIAN"].includes(target.role)
      ) {
        throw new ApiError(
          403,
          "You can only edit workers belonging to your partner company",
          "FORBIDDEN"
        );
      }

      const nextPwHash =
        body.password && body.password.trim()
          ? hashPassword(body.password.trim())
          : null;

      const upd = await client.query<{
        id: string;
        full_name: string;
        role: string;
        phone_e164: string;
        avatar_color: string;
        skills: string[];
        working_hours: unknown;
        time_off_ranges: unknown;
        is_active: boolean;
      }>(
        `UPDATE users
            SET full_name = COALESCE($2, full_name),
                phone_e164 = COALESCE($3, phone_e164),
                role = COALESCE($4, role),
                skills = COALESCE($5::text[], skills),
                working_hours = COALESCE($6::jsonb, working_hours),
                time_off_ranges = COALESCE($7::jsonb, time_off_ranges),
                is_active = COALESCE($8, is_active),
                password_hash = COALESCE($9, password_hash),
                updated_at = NOW()
          WHERE id = $1
          RETURNING id, full_name, role, phone_e164, avatar_color, skills, working_hours, time_off_ranges, is_active`,
        [
          id,
          body.fullName?.trim() ?? null,
          phoneE164 ?? null,
          body.role ?? null,
          body.skills ?? null,
          body.workingHours ? JSON.stringify(body.workingHours) : null,
          body.timeOffRanges ? JSON.stringify(body.timeOffRanges) : null,
          body.isActive ?? null,
          nextPwHash,
        ]
      );

      if (body.isActive === false) {
        await client.query(
          `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
          [id]
        );
      }

      const row = upd.rows[0];
      await recordAuditLog(client, {
        actor,
        entityType: "USER",
        entityId: id,
        action: "PARTNER_WORKER_UPDATED",
        fromStatus: target.is_active ? "ACTIVE" : "INACTIVE",
        toStatus: row.is_active ? "ACTIVE" : "INACTIVE",
        metadata: { partnerCompanyId: actor.partnerCompanyId },
      });

      return {
        id: row.id,
        fullName: row.full_name,
        role: row.role,
        phoneE164: row.phone_e164,
        avatarColor: row.avatar_color,
        skills: row.skills ?? [],
        workingHours: row.working_hours,
        timeOffRanges: row.time_off_ranges ?? [],
        isActive: row.is_active,
        partnerCompanyId: actor.partnerCompanyId,
      };
    });

    return NextResponse.json({ worker });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid worker update", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRoles(req, ["PARTNER_ADMIN"], "partner");
    if (!actor.partnerCompanyId) {
      throw new ApiError(403, "Partner company link required", "FORBIDDEN");
    }

    const { id } = await context.params;

    await withTransaction(async (client) => {
      const targetRes = await client.query<{
        id: string;
        full_name: string;
        partner_company_id: string | null;
        role: string;
      }>(
        `SELECT id, full_name, partner_company_id, role FROM users WHERE id = $1 FOR UPDATE`,
        [id]
      );
      if (targetRes.rowCount === 0) {
        throw new ApiError(404, "Worker not found", "USER_NOT_FOUND");
      }

      const target = targetRes.rows[0];
      if (
        target.partner_company_id !== actor.partnerCompanyId ||
        !["CLEANER", "TECHNICIAN"].includes(target.role)
      ) {
        throw new ApiError(
          403,
          "You can only delete workers belonging to your partner company",
          "FORBIDDEN"
        );
      }

      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1`,
        [id]
      );
      await client.query(`DELETE FROM job_assignments WHERE user_id = $1`, [id]);
      await client.query(`DELETE FROM users WHERE id = $1`, [id]);

      await recordAuditLog(client, {
        actor,
        entityType: "USER",
        entityId: id,
        action: "PARTNER_WORKER_DELETED",
        metadata: {
          partnerCompanyId: actor.partnerCompanyId,
          deletedName: target.full_name,
        },
      });
    });

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
