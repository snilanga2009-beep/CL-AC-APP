import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  getAuthenticatedUser,
  handleApiError,
} from "@/lib/auth";
import { transitionJobStatus } from "@/lib/jobs";
import { getHydratedJobById } from "@/lib/queries";

const statusSchema = z.object({
  status: z.enum([
    "SCHEDULED",
    "ASSIGNED",
    "ON_THE_WAY",
    "IN_PROGRESS",
    "PAUSED",
    "COMPLETED",
    "CANCELLED",
  ]),
  cancelReason: z.string().optional(),
  pauseReason: z.string().optional(),
  detailsPayload: z.record(z.unknown()).optional(),
  workerNotes: z.string().optional(),
  realm: z.enum(["office", "field", "partner"]).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = statusSchema.parse(await req.json());

    const actor = await getAuthenticatedUser(req, body.realm);
    if (!actor) {
      throw new ApiError(401, "Authentication required", "UNAUTHENTICATED");
    }

    const result = await transitionJobStatus(id, body.status, actor, {
      cancelReason: body.cancelReason,
      pauseReason: body.pauseReason,
      detailsPayload: body.detailsPayload,
      workerNotes: body.workerNotes,
    });

    const job = await getHydratedJobById(id);
    return NextResponse.json({
      ...result,
      confirmedAtIso: new Date().toISOString(),
      job,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid status request", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
