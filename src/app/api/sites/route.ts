import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";
import { listHydratedJobs } from "@/lib/queries";

const siteSchema = z.object({
  customerId: z.string().uuid(),
  name: z.string().min(2).max(180),
  city: z.string().min(2).max(100),
  address: z.string().min(4),
  contactName: z.string().min(2).max(160),
  contactPhone: z.string().min(7).max(32),
  accessNotes: z.string().optional().default(""),
});

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const customerId = req.nextUrl.searchParams.get("customerId");
    const includeHistoryForSite = req.nextUrl.searchParams.get("siteId");

    if (includeHistoryForSite) {
      const siteRes = await query(
        `SELECT s.id, s.customer_id AS "customerId", c.name AS "customerName",
                s.name, s.city, s.address, s.contact_name AS "contactName",
                s.contact_phone AS "contactPhone", s.access_notes AS "accessNotes"
           FROM sites s
           JOIN customers c ON c.id = s.customer_id
          WHERE s.id = $1`,
        [includeHistoryForSite]
      );
      if (siteRes.rowCount === 0) {
        throw new ApiError(404, "Site not found", "NOT_FOUND");
      }
      const acUnitsRes = await query(
        `SELECT id, asset_tag AS "assetTag", brand, model, serial_number AS "serialNumber",
                btu_capacity AS "btuCapacity", refrigerant_type AS "refrigerantType",
                installation_location AS "installationLocation", status
           FROM ac_units WHERE site_id = $1 ORDER BY asset_tag ASC`,
        [includeHistoryForSite]
      );
      const history = await listHydratedJobs({
        siteId: includeHistoryForSite,
        limit: 100,
      });

      return NextResponse.json({
        site: siteRes.rows[0],
        acUnits: acUnitsRes.rows,
        serviceHistory: history,
      });
    }

    const params: unknown[] = [];
    const where = customerId
      ? (params.push(customerId), `s.is_active = TRUE AND s.customer_id = $1`)
      : `s.is_active = TRUE`;

    const res = await query(
      `SELECT
         s.id,
         s.customer_id AS "customerId",
         c.name AS "customerName",
         s.name,
         s.city,
         s.address,
         s.contact_name AS "contactName",
         s.contact_phone AS "contactPhone",
         s.access_notes AS "accessNotes",
         (SELECT COUNT(*)::int FROM ac_units a WHERE a.site_id = s.id) AS "acUnitCount",
         (SELECT COUNT(*)::int FROM jobs j WHERE j.site_id = s.id) AS "jobCount"
       FROM sites s
       JOIN customers c ON c.id = s.customer_id
       WHERE ${where}
       ORDER BY c.name ASC, s.name ASC`,
      params
    );

    return NextResponse.json({ sites: res.rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const body = siteSchema.parse(await req.json());

    const res = await query(
      `INSERT INTO sites (
         customer_id, name, city, address, contact_name, contact_phone, access_notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, customer_id AS "customerId", name, city, address, contact_name AS "contactName", contact_phone AS "contactPhone", access_notes AS "accessNotes"`,
      [
        body.customerId,
        body.name.trim(),
        body.city.trim(),
        body.address.trim(),
        body.contactName.trim(),
        body.contactPhone.trim(),
        body.accessNotes.trim(),
      ]
    );

    await recordAuditLog(null, {
      actor,
      entityType: "SITE",
      entityId: String(res.rows[0].id),
      action: "SITE_CREATED",
      metadata: { name: body.name.trim(), customerId: body.customerId },
    });

    return NextResponse.json({ site: res.rows[0] }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid site input", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
