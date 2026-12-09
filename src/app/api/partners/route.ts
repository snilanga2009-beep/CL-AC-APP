import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireRoles } from "@/lib/auth";
import {
  createPartnerCompany,
  invitePartnerAdmin,
  listPartnerCompanies,
} from "@/lib/partners";

const createPartnerSchema = z.object({
  name: z.string().min(2).max(180),
  contactPerson: z.string().min(2).max(160),
  phone: z.string().min(9).max(24),
  email: z.string().email().max(255),
  supportedServiceTypes: z.array(z.string().min(2)).min(1),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  notes: z.string().max(1000).optional(),
  initialAdmin: z
    .object({
      fullName: z.string().min(2).max(160),
      email: z.string().email(),
      phone: z.string().min(9).max(24).optional().nullable(),
      password: z.string().min(8),
      totpSecretOverride: z.string().min(16).max(64).optional(),
    })
    .optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const sp = req.nextUrl.searchParams;
    const activeOnly = sp.get("activeOnly") === "true";
    const includeDetails = sp.get("includeDetails") !== "false";

    const partners = await listPartnerCompanies({ activeOnly, includeDetails });
    return NextResponse.json({ partners });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const body = createPartnerSchema.parse(await req.json());

    const partner = await createPartnerCompany(
      {
        name: body.name,
        contactPerson: body.contactPerson,
        phone: body.phone,
        email: body.email,
        supportedServiceTypes: body.supportedServiceTypes,
        status: body.status,
        notes: body.notes,
      },
      actor
    );

    let initialAdminSetup = null;
    if (body.initialAdmin) {
      initialAdminSetup = await invitePartnerAdmin(
        partner.id,
        body.initialAdmin,
        actor
      );
    }

    return NextResponse.json(
      {
        partner,
        initialAdminSetup,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid partner payload", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
