import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  PARTNER_SESSION_COOKIE,
  shouldUseSecureCookies,
  verifyPartnerLoginOtp,
} from "@/lib/auth";

const schema = z.object({
  emailOrPhone: z.string().min(3),
  otpCode: z.string().regex(/^\d{6}$/, "Enter a 6-digit verification OTP"),
});

export async function POST(req: NextRequest) {
  try {
    const body = schema.parse(await req.json());
    const result = await verifyPartnerLoginOtp(
      body.emailOrPhone,
      body.otpCode,
      req.headers.get("user-agent") ?? undefined
    );

    const res = NextResponse.json({
      user: result.user,
      expiresAtIso: result.expiresAtIso,
    });

    res.cookies.set(PARTNER_SESSION_COOKIE, result.sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: shouldUseSecureCookies(req),
      path: "/",
      expires: new Date(result.expiresAtIso),
    });

    return res;
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid OTP verification payload", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
