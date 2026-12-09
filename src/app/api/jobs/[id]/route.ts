import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  getAuthenticatedUser,
  handleApiError,
  requireRoles,
} from "@/lib/auth";
import { query } from "@/lib/db";
import { updateJobOrVisit } from "@/lib/jobs";
import { getHydratedJobById } from "@/lib/queries";
import { formatColomboDisplay } from "@/lib/timezone";

const updateJobSchema = z.object({
  realm: z.enum(["office", "field", "partner"]).optional(),
  scope: z
    .enum(["THIS_VISIT", "THIS_AND_FUTURE", "PLAN_SETTINGS"])
    .optional(),
  title: z.string().min(2).max(220).optional(),
  serviceSubtype: z.string().min(2).max(120).optional().nullable(),
  providerType: z.enum(["IN_HOUSE", "PARTNER"]).optional(),
  partnerCompanyId: z.string().uuid().optional().nullable(),
  transferReason: z.string().max(500).optional(),
  dateColombo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startTimeColombo: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  durationMinutes: z.number().int().min(15).max(1440).optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  workerIds: z.array(z.string().uuid()).optional(),
  detailsPayload: z.record(z.unknown()).optional(),
  workerNotes: z.string().optional(),
  skipSingleVisit: z.boolean().optional(),
  skipReason: z.string().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const realmHint =
      req.nextUrl.searchParams.get("realm") === "field"
        ? "field"
        : req.nextUrl.searchParams.get("realm") === "partner"
        ? "partner"
        : req.nextUrl.searchParams.get("realm") === "office"
        ? "office"
        : undefined;
    const actor = await getAuthenticatedUser(req, realmHint);
    if (!actor) {
      throw new ApiError(401, "Authentication required", "UNAUTHENTICATED");
    }

    const job = await getHydratedJobById(id);
    if (!job) {
      throw new ApiError(404, "Job not found", "JOB_NOT_FOUND");
    }

    if (actor.role === "CLEANER" || actor.role === "TECHNICIAN") {
      const isAssigned = job.assignedWorkers.some((w) => w.id === actor.id);
      if (!isAssigned) {
        throw new ApiError(
          403,
          "You do not have permission to view a job not assigned to you",
          "FORBIDDEN"
        );
      }
    } else if (actor.role === "PARTNER_ADMIN") {
      if (
        job.providerType !== "PARTNER" ||
        !actor.partnerCompanyId ||
        job.partnerCompanyId !== actor.partnerCompanyId
      ) {
        throw new ApiError(
          403,
          "You do not have permission to view a job outside your partner company",
          "FORBIDDEN"
        );
      }
    }

    const auditsRes =
      actor.role === "ADMIN" || actor.role === "DISPATCHER"
        ? await query(
            `SELECT id, actor_name, actor_role, action, from_status, to_status, metadata, created_at
               FROM audit_logs
              WHERE entity_type = 'JOB' AND entity_id = $1
              ORDER BY created_at DESC`,
            [id]
          )
        : { rows: [] };

    return NextResponse.json({
      job,
      auditHistory: auditsRes.rows.map((a) => ({
        id: Number(a.id),
        actorName: String(a.actor_name),
        actorRole: String(a.actor_role),
        action: String(a.action),
        fromStatus: a.from_status ? String(a.from_status) : null,
        toStatus: a.to_status ? String(a.to_status) : null,
        metadata: a.metadata ?? {},
        createdAtIso: new Date(a.created_at as Date).toISOString(),
        displayTimeColombo: formatColomboDisplay(a.created_at as Date, "datetime"),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = updateJobSchema.parse(await req.json());
    const actor = await requireRoles(
      req,
      ["ADMIN", "DISPATCHER", "PARTNER_ADMIN"],
      body.realm ?? "office"
    );

    // Enforce ADMIN-only if editing global PLAN_SETTINGS directly
    if (body.scope === "PLAN_SETTINGS" && actor.role !== "ADMIN") {
      throw new ApiError(
        403,
        "Only Administrators can modify recurring plan master settings",
        "FORBIDDEN"
      );
    }

    const result = await updateJobOrVisit(id, body, actor);
    const hydrated = await getHydratedJobById(id);

    return NextResponse.json({
      ...result,
      job: hydrated,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid job update", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
