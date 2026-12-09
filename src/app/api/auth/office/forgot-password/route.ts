import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requestOfficeForgotPasswordOtp } from "@/lib/auth";

const schema = z.object({
  identifier: z.string().min(3),
});

export async function POST(req: NextRequest) {
  try {
    const body = schema.parse(await req.json());
    const res = await requestOfficeForgotPasswordOtp(body.identifier);
    return NextResponse.json(res);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: "Enter your office email or registered Sri Lankan mobile number",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
