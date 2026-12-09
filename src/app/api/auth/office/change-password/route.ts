import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  changeOfficePassword,
  handleApiError,
  requireRoles,
} from "@/lib/auth";

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const body = schema.parse(await req.json());
    const result = await changeOfficePassword(
      actor,
      body.currentPassword,
      body.newPassword
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid password input", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
