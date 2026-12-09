import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";

const patchSchema = z.object({
  name: z.string().min(2).max(180).optional(),
  companyCode: z.string().max(32).optional().nullable(),
  category: z.string().max(48).optional(),
  contactEmail: z.string().optional().nullable(),
  contactPhone: z.string().optional().nullable(),
  billingAddress: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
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
      `UPDATE customers
          SET name = COALESCE($2, name),
              company_code = COALESCE($3, company_code),
              category = COALESCE($4, category),
              contact_email = COALESCE($5, contact_email),
              contact_phone = COALESCE($6, contact_phone),
              billing_address = COALESCE($7, billing_address),
              notes = COALESCE($8, notes),
              updated_at = NOW()
        WHERE id = $1
        RETURNING id, name, company_code AS "companyCode", category, contact_email AS "contactEmail", contact_phone AS "contactPhone", billing_address AS "billingAddress", notes`,
      [
        id,
        body.name?.trim() ?? null,
        body.companyCode ?? null,
        body.category ?? null,
        body.contactEmail ?? null,
        body.contactPhone ?? null,
        body.billingAddress ?? null,
        body.notes ?? null,
      ]
    );

    if (res.rowCount === 0) {
      throw new ApiError(404, "Customer not found", "NOT_FOUND");
    }

    await recordAuditLog(null, {
      actor,
      entityType: "CUSTOMER",
      entityId: id,
      action: "CUSTOMER_UPDATED",
      metadata: body,
    });

    return NextResponse.json({ customer: res.rows[0] });
  } catch (err) {
    return handleApiError(err);
  }
}
