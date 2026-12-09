import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireRoles } from "@/lib/auth";
import { generateVisitsForPlanTx, updateServicePlanSettings } from "@/lib/plans";
import { withTransaction } from "@/lib/db";

const patchPlanSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  serviceSubtype: z.string().min(2).max(120).optional().nullable(),
  providerType: z.enum(["IN_HOUSE", "PARTNER"]).optional(),
  partnerCompanyId: z.string().uuid().optional().nullable(),
  schedulingMode: z.enum(["FIXED_CALENDAR", "COMPLETION_BASED"]).optional(),
  frequency: z
    .enum([
      "DAILY",
      "SELECTED_WEEKDAYS",
      "WEEKLY",
      "MONTHLY",
      "QUARTERLY",
      "SEMI_ANNUAL",
      "ANNUAL",
    ])
    .optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal("")),
  localStartTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  durationMinutes: z.number().int().min(15).max(1440).optional(),
  rollingWindowDays: z.number().int().min(7).max(730).optional(),
  templatePayload: z.record(z.unknown()).optional(),
  defaultWorkerIds: z.array(z.string().uuid()).optional(),
  status: z.enum(["ACTIVE", "PAUSED", "ENDED"]).optional(),
  triggerRegenerateOnly: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const { id } = await context.params;
    const body = patchPlanSchema.parse(await req.json());

    if (body.triggerRegenerateOnly) {
      const gen = await withTransaction((client) =>
        generateVisitsForPlanTx(client, id, { actorId: actor.id })
      );
      return NextResponse.json({
        regeneratedCount: gen.createdJobIds.length,
      });
    }

    const updated = await updateServicePlanSettings(
      id,
      {
        ...body,
        endDate:
          body.endDate === "" ? null : body.endDate,
      },
      actor
    );

    return NextResponse.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid plan update", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
