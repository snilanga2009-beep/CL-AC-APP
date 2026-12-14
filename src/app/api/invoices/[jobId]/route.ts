import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireRoles } from "@/lib/auth";
import { upsertJobInvoice } from "@/lib/invoices";

const putSchema = z.object({
  invoiceNumber: z.string().min(1).max(40).optional(),
  currency: z.string().min(1).max(16).optional(),
  lineItems: z
    .array(
      z.object({
        description: z.string().min(1).max(300),
        qty: z.number().min(0),
        unitPrice: z.number().min(0),
      })
    )
    .min(1, "At least one line item is required"),
  taxPercent: z.number().min(0).max(100).default(0),
  discountAmount: z.number().min(0).default(0),
  paymentStatus: z.enum(["UNPAID", "PAID", "PARTIAL"]).default("UNPAID"),
  notes: z.string().max(1000).default(""),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const actor = await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const { jobId } = await context.params;
    const body = putSchema.parse(await req.json());
    const invoice = await upsertJobInvoice(jobId, body, actor);
    return NextResponse.json({ invoice });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: err.issues[0]?.message || "Invalid invoice payload",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
