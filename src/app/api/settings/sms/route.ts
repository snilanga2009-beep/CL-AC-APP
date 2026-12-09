import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireRoles } from "@/lib/auth";
import {
  getSystemSettingsForAdmin,
  updateSystemSettings,
} from "@/lib/settings";

const patchSchema = z.object({
  smsProvider: z.enum(["mock", "textlk"]).optional(),
  textlkApiUrl: z.string().url().optional(),
  textlkApiToken: z.string().optional(),
  clearTextlkToken: z.boolean().optional(),
  textlkSenderId: z.string().min(1).max(32).optional(),
  requireOfficeMfa: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN"], "office");
    const settings = await getSystemSettingsForAdmin();
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const body = patchSchema.parse(await req.json());
    const settings = await updateSystemSettings(body, actor);
    return NextResponse.json({ settings });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid settings payload", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
