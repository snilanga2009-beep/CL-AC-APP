import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { isPgUniqueViolation, query, withTransaction } from "@/lib/db";
import { formatColomboDisplay } from "@/lib/timezone";

const singleAcUnitFields = z.object({
  siteId: z.string().uuid().optional(),
  assetTag: z.string().min(2).max(64),
  brand: z.string().min(1).max(100),
  model: z.string().min(1).max(120),
  serialNumber: z.string().min(2).max(120),
  btuCapacity: z.number().int().min(5000).max(500000).default(18000),
  refrigerantType: z.string().max(32).default("R32"),
  installationLocation: z.string().min(2).max(200),
  installedDate: z.string().optional().nullable(),
  status: z
    .enum(["OPERATIONAL", "NEEDS_ATTENTION", "UNDER_REPAIR", "DECOMMISSIONED"])
    .default("OPERATIONAL"),
  notes: z.string().optional().default(""),
});

const batchAcUnitsSchema = z.object({
  siteId: z.string().uuid(),
  units: z.array(singleAcUnitFields).min(1).max(50),
});

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const siteId = req.nextUrl.searchParams.get("siteId");
    const unitId = req.nextUrl.searchParams.get("unitId");

    if (unitId) {
      const unitRes = await query(
        `SELECT
           a.id,
           a.site_id AS "siteId",
           s.name AS "siteName",
           c.name AS "customerName",
           a.asset_tag AS "assetTag",
           a.brand,
           a.model,
           a.serial_number AS "serialNumber",
           a.btu_capacity AS "btuCapacity",
           a.refrigerant_type AS "refrigerantType",
           a.installation_location AS "installationLocation",
           a.installed_date AS "installedDate",
           a.status,
           a.notes
         FROM ac_units a
         JOIN sites s ON s.id = a.site_id
         JOIN customers c ON c.id = s.customer_id
         WHERE a.id = $1`,
        [unitId]
      );
      if (unitRes.rowCount === 0) {
        throw new ApiError(404, "AC equipment not found", "NOT_FOUND");
      }

      const historyRes = await query(
        `SELECT
           j.id AS "jobId",
           j.job_code AS "jobCode",
           j.job_type AS "jobType",
           j.title,
           j.status,
           j.scheduled_start AS "scheduledStart",
           j.actual_end_at AS "actualEndAt",
           jau.service_checks AS "serviceChecks",
           jau.diagnosis,
           jau.work_performed AS "workPerformed",
           jau.parts_used AS "partsUsed",
           jau.condition_status AS "conditionStatus",
           u.full_name AS "technicianName"
         FROM job_ac_units jau
         JOIN jobs j ON j.id = jau.job_id
         LEFT JOIN users u ON u.id = jau.updated_by
         WHERE jau.ac_unit_id = $1
         ORDER BY j.scheduled_start DESC`,
        [unitId]
      );

      return NextResponse.json({
        acUnit: unitRes.rows[0],
        serviceHistory: historyRes.rows.map((h) => ({
          ...h,
          displayDateColombo: formatColomboDisplay(
            (h.actualEndAt as Date | null) ?? (h.scheduledStart as Date),
            "datetime"
          ),
        })),
      });
    }

    const params: unknown[] = [];
    const where = siteId ? (params.push(siteId), `a.site_id = $1`) : `1=1`;

    const res = await query(
      `SELECT
         a.id,
         a.site_id AS "siteId",
         s.name AS "siteName",
         s.city AS "siteCity",
         c.id AS "customerId",
         c.name AS "customerName",
         a.asset_tag AS "assetTag",
         a.brand,
         a.model,
         a.serial_number AS "serialNumber",
         a.btu_capacity AS "btuCapacity",
         a.refrigerant_type AS "refrigerantType",
         a.installation_location AS "installationLocation",
         a.installed_date AS "installedDate",
         a.status,
         a.notes,
         (SELECT COUNT(*)::int FROM job_ac_units jau WHERE jau.ac_unit_id = a.id) AS "serviceRecordsCount"
       FROM ac_units a
       JOIN sites s ON s.id = a.site_id
       JOIN customers c ON c.id = s.customer_id
       WHERE ${where}
       ORDER BY c.name ASC, s.name ASC, a.asset_tag ASC`,
      params
    );

    return NextResponse.json({ acUnits: res.rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const rawBody = await req.json();

    const parsedBatch =
      rawBody && typeof rawBody === "object" && "units" in rawBody
        ? batchAcUnitsSchema.parse(rawBody)
        : (() => {
            const single = singleAcUnitFields
              .extend({ siteId: z.string().uuid() })
              .parse(rawBody);
            return { siteId: single.siteId, units: [single] };
          })();

    try {
      const inserted = await withTransaction(async (client) => {
        const createdRows = [];
        for (const unit of parsedBatch.units) {
          const targetSiteId = unit.siteId || parsedBatch.siteId;
          const res = await client.query(
            `INSERT INTO ac_units (
               site_id, asset_tag, brand, model, serial_number, btu_capacity,
               refrigerant_type, installation_location, installed_date, status, notes
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11)
             RETURNING id, site_id AS "siteId", asset_tag AS "assetTag", brand, model, serial_number AS "serialNumber", btu_capacity AS "btuCapacity", refrigerant_type AS "refrigerantType", installation_location AS "installationLocation", status`,
            [
              targetSiteId,
              unit.assetTag.trim(),
              unit.brand.trim(),
              unit.model.trim(),
              unit.serialNumber.trim(),
              unit.btuCapacity,
              unit.refrigerantType.trim(),
              unit.installationLocation.trim(),
              unit.installedDate || null,
              unit.status,
              unit.notes.trim(),
            ]
          );
          const created = res.rows[0];
          createdRows.push(created);

          await recordAuditLog(client, {
            actor,
            entityType: "AC_UNIT",
            entityId: String(created.id),
            action: "AC_UNIT_REGISTERED",
            metadata: {
              assetTag: unit.assetTag.trim(),
              serialNumber: unit.serialNumber.trim(),
              brand: unit.brand.trim(),
              btuCapacity: unit.btuCapacity,
            },
          });
        }
        return createdRows;
      });

      return NextResponse.json(
        {
          acUnit: inserted[0],
          acUnits: inserted,
          createdCount: inserted.length,
        },
        { status: 201 }
      );
    } catch (dbErr) {
      if (isPgUniqueViolation(dbErr)) {
        throw new ApiError(
          409,
          "One of the AC units has a serial number that already exists at this site",
          "DUPLICATE_SERIAL"
        );
      }
      throw dbErr;
    }
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid AC unit input", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
