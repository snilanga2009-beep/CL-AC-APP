import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireRoles } from "@/lib/auth";
import { deletePartnerCompany, updatePartnerCompany } from "@/lib/partners";

const patchPartnerSchema = z.object({
  name: z.string().min(2).max(180).optional(),
  contactPerson: z.string().min(2).max(160).optional(),
  phone: z.string().min(9).max(24).optional(),
  email: z.string().email().max(255).optional(),
  supportedServiceTypes: z.array(z.string().min(2)).min(1).optional(),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  notes: z.string().max(1000).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const { id } = await context.params;
    const body = patchPartnerSchema.parse(await req.json());

    const partner = await updatePartnerCompany(id, body, actor);
    return NextResponse.json({ partner });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid partner update", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const { id } = await context.params;
    const result = await deletePartnerCompany(id, actor);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
