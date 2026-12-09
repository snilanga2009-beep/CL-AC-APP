import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  getAuthenticatedUser,
  handleApiError,
  requireRoles,
} from "@/lib/auth";
import { createOneTimeJob } from "@/lib/jobs";
import { getHydratedJobById, listHydratedJobs } from "@/lib/queries";

const createJobSchema = z.object({
  siteId: z.string().uuid(),
  jobType: z.enum(["CLEANING", "AC_PREVENTIVE", "AC_REPAIR"]),
  serviceSubtype: z.string().min(2).max(120).optional().nullable(),
  providerType: z.enum(["IN_HOUSE", "PARTNER"]).optional(),
  partnerCompanyId: z.string().uuid().optional().nullable(),
  isManual: z.boolean().optional(),
  title: z.string().min(2).max(220),
  dateColombo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTimeColombo: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(15).max(1440),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  workerIds: z.array(z.string().uuid()).optional(),
  detailsPayload: z.record(z.unknown()).optional(),
  workerNotes: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const realmHint =
      sp.get("realm") === "field"
        ? "field"
        : sp.get("realm") === "partner"
        ? "partner"
        : sp.get("realm") === "office"
        ? "office"
        : undefined;

    const actor = await getAuthenticatedUser(req, realmHint);
    if (!actor) {
      throw new ApiError(401, "Authentication required", "UNAUTHENTICATED");
    }

    const isFieldWorker =
      actor.role === "CLEANER" || actor.role === "TECHNICIAN";
    const isPartnerAdmin = actor.role === "PARTNER_ADMIN";

    if (isPartnerAdmin && !actor.partnerCompanyId) {
      throw new ApiError(403, "Partner company link required", "FORBIDDEN");
    }

    const jobs = await listHydratedJobs({
      fromDateColombo: sp.get("fromDate") || undefined,
      toDateColombo: sp.get("toDate") || undefined,
      jobType: sp.get("jobType") || undefined,
      serviceSubtype: sp.get("serviceSubtype") || undefined,
      serviceCategory:
        sp.get("category") === "CLEANING"
          ? "CLEANING"
          : sp.get("category") === "AC"
          ? "AC"
          : undefined,
      providerType: isPartnerAdmin
        ? "PARTNER"
        : sp.get("providerType") === "IN_HOUSE"
        ? "IN_HOUSE"
        : sp.get("providerType") === "PARTNER"
        ? "PARTNER"
        : undefined,
      partnerCompanyId: isPartnerAdmin
        ? actor.partnerCompanyId!
        : isFieldWorker
        ? undefined
        : sp.get("partnerCompanyId") || undefined,
      // Field workers strictly see ONLY jobs assigned to themselves; Partners cannot query cross-company
      workerId: isFieldWorker ? actor.id : sp.get("workerId") || undefined,
      customerId:
        isFieldWorker || isPartnerAdmin
          ? undefined
          : sp.get("customerId") || undefined,
      siteId:
        isFieldWorker || isPartnerAdmin
          ? undefined
          : sp.get("siteId") || undefined,
      status: sp.get("status") || undefined,
      unassignedOnly: isFieldWorker
        ? false
        : sp.get("unassignedOnly") === "true",
      search: sp.get("search") || undefined,
      limit: sp.get("limit") ? Number(sp.get("limit")) : 500,
    });

    return NextResponse.json({ jobs, timezone: "Asia/Colombo" });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const body = createJobSchema.parse(await req.json());
    const created = await createOneTimeJob(body, actor);
    const hydrated = await getHydratedJobById(created.id);
    return NextResponse.json({ job: hydrated }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid job payload", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
