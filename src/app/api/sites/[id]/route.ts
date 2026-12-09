import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";

const patchSchema = z.object({
  name: z.string().min(2).max(180).optional(),
  city: z.string().min(2).max(100).optional(),
  address: z.string().min(4).optional(),
  contactName: z.string().min(2).max(160).optional(),
  contactPhone: z.string().min(7).max(32).optional(),
  accessNotes: z.string().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const { id } = await context.params;
    const body = patchSchema.parse(await req.json());

    const res = await query(
      `UPDATE sites
          SET name = COALESCE($2, name),
              city = COALESCE($3, city),
              address = COALESCE($4, address),
              contact_name = COALESCE($5, contact_name),
              contact_phone = COALESCE($6, contact_phone),
              access_notes = COALESCE($7, access_notes),
              updated_at = NOW()
        WHERE id = $1
        RETURNING id, customer_id AS "customerId", name, city, address, contact_name AS "contactName", contact_phone AS "contactPhone", access_notes AS "accessNotes"`,
      [
        id,
        body.name?.trim() ?? null,
        body.city?.trim() ?? null,
        body.address?.trim() ?? null,
        body.contactName?.trim() ?? null,
        body.contactPhone?.trim() ?? null,
        body.accessNotes?.trim() ?? null,
      ]
    );

    if (res.rowCount === 0) {
      throw new ApiError(404, "Site not found", "NOT_FOUND");
    }

    await recordAuditLog(null, {
      actor,
      entityType: "SITE",
      entityId: id,
      action: "SITE_UPDATED",
      metadata: body,
    });

    return NextResponse.json({ site: res.rows[0] });
  } catch (err) {
    return handleApiError(err);
  }
}
