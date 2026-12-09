import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";

const patchSchema = z.object({
  assetTag: z.string().min(2).max(64).optional(),
  brand: z.string().min(1).max(100).optional(),
  model: z.string().min(1).max(120).optional(),
  serialNumber: z.string().min(2).max(120).optional(),
  btuCapacity: z.number().int().optional(),
  refrigerantType: z.string().optional(),
  installationLocation: z.string().optional(),
  status: z
    .enum(["OPERATIONAL", "NEEDS_ATTENTION", "UNDER_REPAIR", "DECOMMISSIONED"])
    .optional(),
  notes: z.string().optional(),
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
      `UPDATE ac_units
          SET asset_tag = COALESCE($2, asset_tag),
              brand = COALESCE($3, brand),
              model = COALESCE($4, model),
              serial_number = COALESCE($5, serial_number),
              btu_capacity = COALESCE($6, btu_capacity),
              refrigerant_type = COALESCE($7, refrigerant_type),
              installation_location = COALESCE($8, installation_location),
              status = COALESCE($9, status),
              notes = COALESCE($10, notes),
              updated_at = NOW()
        WHERE id = $1
        RETURNING id, site_id AS "siteId", asset_tag AS "assetTag", brand, model, serial_number AS "serialNumber", installation_location AS "installationLocation", status, notes`,
      [
        id,
        body.assetTag?.trim() ?? null,
        body.brand?.trim() ?? null,
        body.model?.trim() ?? null,
        body.serialNumber?.trim() ?? null,
        body.btuCapacity ?? null,
        body.refrigerantType?.trim() ?? null,
        body.installationLocation?.trim() ?? null,
        body.status ?? null,
        body.notes?.trim() ?? null,
      ]
    );

    if (res.rowCount === 0) {
      throw new ApiError(404, "AC unit not found", "NOT_FOUND");
    }

    await recordAuditLog(null, {
      actor,
      entityType: "AC_UNIT",
      entityId: id,
      action: "AC_UNIT_UPDATED",
      metadata: body,
    });

    return NextResponse.json({ acUnit: res.rows[0] });
  } catch (err) {
    return handleApiError(err);
  }
}
