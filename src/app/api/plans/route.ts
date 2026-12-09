import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";
import { createServicePlan, hydratePlanRow } from "@/lib/plans";

const planCreateSchema = z.object({
  title: z.string().min(2).max(200),
  siteId: z.string().uuid(),
  jobType: z.enum(["CLEANING", "AC_PREVENTIVE"]),
  serviceSubtype: z.string().min(2).max(120).optional().nullable(),
  providerType: z.enum(["IN_HOUSE", "PARTNER"]).optional(),
  partnerCompanyId: z.string().uuid().optional().nullable(),
  schedulingMode: z
    .enum(["FIXED_CALENDAR", "COMPLETION_BASED"])
    .default("FIXED_CALENDAR"),
  frequency: z.enum([
    "DAILY",
    "SELECTED_WEEKDAYS",
    "WEEKLY",
    "MONTHLY",
    "QUARTERLY",
    "SEMI_ANNUAL",
    "ANNUAL",
  ]),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal("")),
  localStartTime: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(15).max(1440),
  rollingWindowDays: z.number().int().min(7).max(730).optional(),
  templatePayload: z.record(z.unknown()).optional(),
  defaultWorkerIds: z.array(z.string().uuid()).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");

    const res = await query(
      `SELECT
         sp.*,
         s.name AS site_name,
         s.city AS site_city,
         c.name AS customer_name,
         pc.name AS partner_company_name,
         (SELECT COUNT(*)::int FROM jobs j WHERE j.plan_id = sp.id AND j.status NOT IN ('COMPLETED', 'CANCELLED')) AS upcoming_visits_count,
         (SELECT COUNT(*)::int FROM jobs j WHERE j.plan_id = sp.id AND j.status = 'COMPLETED') AS completed_visits_count
       FROM service_plans sp
       JOIN sites s ON s.id = sp.site_id
       JOIN customers c ON c.id = s.customer_id
       LEFT JOIN partner_companies pc ON pc.id = sp.partner_company_id
       ORDER BY sp.created_at DESC`
    );

    const plans = res.rows.map((r) => ({
      ...hydratePlanRow(r),
      siteName: String(r.site_name),
      siteCity: String(r.site_city),
      customerName: String(r.customer_name),
      partnerCompanyName: r.partner_company_name
        ? String(r.partner_company_name)
        : null,
      upcomingVisitsCount: Number(r.upcoming_visits_count),
      completedVisitsCount: Number(r.completed_visits_count),
    }));

    return NextResponse.json({ plans });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const body = planCreateSchema.parse(await req.json());

    const result = await createServicePlan(
      {
        title: body.title,
        siteId: body.siteId,
        jobType: body.jobType,
        serviceSubtype: body.serviceSubtype,
        providerType: body.providerType,
        partnerCompanyId: body.partnerCompanyId,
        schedulingMode: body.schedulingMode,
        frequency: body.frequency,
        weekdays: body.weekdays,
        startDate: body.startDate,
        endDate: body.endDate || null,
        localStartTime: body.localStartTime,
        durationMinutes: body.durationMinutes,
        rollingWindowDays: body.rollingWindowDays,
        templatePayload: body.templatePayload,
        defaultWorkerIds: body.defaultWorkerIds,
      },
      actor
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid plan input", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
