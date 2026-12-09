import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { normalizeSriLankaPhone } from "@/lib/crypto";
import { dispatchSms } from "@/lib/sms";

const schema = z.object({
  phone: z.string().min(9),
  message: z.string().min(3).max(320).optional(),
});

export async function POST(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN"], "office");
    const body = schema.parse(await req.json());

    let phoneE164: string;
    try {
      phoneE164 = normalizeSriLankaPhone(body.phone);
    } catch (err) {
      throw new ApiError(
        400,
        err instanceof Error ? err.message : "Invalid Sri Lankan mobile number",
        "INVALID_PHONE"
      );
    }

    const msg =
      body.message?.trim() ||
      "Ceylon Spark & Cool: Text.lk SMS gateway test message successful.";
    const result = await dispatchSms({
      recipientPhoneE164: phoneE164,
      message: msg,
      purpose: "NOTIFICATION",
    });

    return NextResponse.json({
      ok: true,
      phoneE164,
      ...result,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid test SMS payload", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
