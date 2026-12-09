import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, resetOfficePasswordWithOtp } from "@/lib/auth";

const schema = z.object({
  identifier: z.string().min(3),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit SMS OTP code"),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export async function POST(req: NextRequest) {
  try {
    const body = schema.parse(await req.json());
    const res = await resetOfficePasswordWithOtp(
      body.identifier,
      body.code,
      body.newPassword
    );
    return NextResponse.json({
      ok: true,
      email: res.email,
      resetAtIso: res.resetAtIso,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid reset request", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
