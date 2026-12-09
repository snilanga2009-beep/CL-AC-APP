import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { handleApiError, requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";

const customerSchema = z.object({
  name: z.string().min(2).max(180),
  companyCode: z.string().max(32).optional().or(z.literal("")),
  category: z.string().max(48).optional(),
  contactEmail: z.string().email().optional().or(z.literal("")),
  contactPhone: z.string().max(32).optional().or(z.literal("")),
  billingAddress: z.string().optional().or(z.literal("")),
  notes: z.string().optional().or(z.literal("")),
});

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");

    const res = await query(
      `SELECT
         c.id,
         c.name,
         c.company_code AS "companyCode",
         c.category,
         c.contact_email AS "contactEmail",
         c.contact_phone AS "contactPhone",
         c.billing_address AS "billingAddress",
         c.notes,
         c.is_active AS "isActive",
         c.created_at AS "createdAt",
         COALESCE(
           (
             SELECT json_agg(
               json_build_object(
                 'id', s.id,
                 'name', s.name,
                 'city', s.city,
                 'address', s.address,
                 'contactName', s.contact_name,
                 'contactPhone', s.contact_phone,
                 'accessNotes', s.access_notes,
                 'acUnitCount', (SELECT COUNT(*)::int FROM ac_units a WHERE a.site_id = s.id),
                 'jobCount', (SELECT COUNT(*)::int FROM jobs j WHERE j.site_id = s.id)
               ) ORDER BY s.name
             )
             FROM sites s
             WHERE s.customer_id = c.id AND s.is_active = TRUE
           ),
           '[]'::json
         ) AS sites
       FROM customers c
       WHERE c.is_active = TRUE
       ORDER BY c.name ASC`
    );

    return NextResponse.json({ customers: res.rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const body = customerSchema.parse(await req.json());

    const res = await query(
      `INSERT INTO customers (
         name, company_code, category, contact_email, contact_phone, billing_address, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, company_code AS "companyCode", category, contact_email AS "contactEmail", contact_phone AS "contactPhone", billing_address AS "billingAddress", notes`,
      [
        body.name.trim(),
        body.companyCode?.trim() || null,
        body.category || "COMMERCIAL",
        body.contactEmail?.trim() || null,
        body.contactPhone?.trim() || null,
        body.billingAddress?.trim() || null,
        body.notes?.trim() || null,
      ]
    );

    await recordAuditLog(null, {
      actor,
      entityType: "CUSTOMER",
      entityId: String(res.rows[0].id),
      action: "CUSTOMER_CREATED",
      metadata: { name: body.name.trim() },
    });

    return NextResponse.json({ customer: res.rows[0] }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid customer input", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
