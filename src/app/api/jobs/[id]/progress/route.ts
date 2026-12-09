import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  getAuthenticatedUser,
  handleApiError,
} from "@/lib/auth";
import { saveJobWorkProgress } from "@/lib/jobs";
import { getHydratedJobById } from "@/lib/queries";

const progressSchema = z.object({
  detailsPayload: z.record(z.unknown()).optional(),
  workerNotes: z.string().optional(),
  realm: z.enum(["office", "field", "partner"]).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = progressSchema.parse(await req.json());
    const actor = await getAuthenticatedUser(req, body.realm ?? "field");
    if (!actor) {
      throw new ApiError(401, "Authentication required", "UNAUTHENTICATED");
    }

    const saved = await saveJobWorkProgress(id, actor, {
      detailsPayload: body.detailsPayload,
      workerNotes: body.workerNotes,
    });

    const job = await getHydratedJobById(id);
    return NextResponse.json({
      confirmed: true,
      updatedAtIso: saved.updatedAtIso,
      job,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid progress data", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
