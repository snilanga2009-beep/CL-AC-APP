import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireRoles } from "@/lib/auth";
import { invitePartnerAdmin } from "@/lib/partners";

const inviteSchema = z.object({
  fullName: z.string().min(2).max(160),
  email: z.string().email(),
  phone: z.string().min(9).max(24).optional().nullable(),
  password: z.string().min(8),
  totpSecretOverride: z.string().min(16).max(64).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const { id } = await context.params;
    const body = inviteSchema.parse(await req.json());

    const result = await invitePartnerAdmin(id, body, actor);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid partner admin invite", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
