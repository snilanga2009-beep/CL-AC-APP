import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requestPartnerLoginOtpResend } from "@/lib/auth";

const schema = z.object({
  email: z.string().email(),
});

export async function POST(req: NextRequest) {
  try {
    const body = schema.parse(await req.json());
    const result = await requestPartnerLoginOtpResend(body.email);
    return NextResponse.json({
      otpRequired: true,
      ...result,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Enter a valid Partner Admin email", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
