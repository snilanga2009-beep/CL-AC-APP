import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  FIELD_SESSION_COOKIE,
  handleApiError,
  shouldUseSecureCookies,
  verifyFieldWorkerOtp,
} from "@/lib/auth";

const schema = z.object({
  phone: z.string().min(9),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit SMS code"),
});

export async function POST(req: NextRequest) {
  try {
    const body = schema.parse(await req.json());
    const result = await verifyFieldWorkerOtp(
      body.phone,
      body.code,
      req.headers.get("user-agent") ?? undefined
    );

    const res = NextResponse.json({
      user: result.user,
      expiresAtIso: result.expiresAtIso,
    });

    res.cookies.set(FIELD_SESSION_COOKIE, result.sessionToken, {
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
        { error: err.issues[0]?.message || "Invalid OTP code", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
