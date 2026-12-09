import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  initiateOfficeLogin,
  OFFICE_SESSION_COOKIE,
  PARTNER_SESSION_COOKIE,
  shouldUseSecureCookies,
} from "@/lib/auth";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const body = schema.parse(await req.json());
    const result = await initiateOfficeLogin(
      body.email,
      body.password,
      req.headers.get("user-agent") ?? undefined
    );

    if (result.mfaRequired || result.otpRequired) {
      return NextResponse.json(result);
    }

    const res = NextResponse.json({
      mfaRequired: false,
      user: result.user,
      expiresAtIso: result.expiresAtIso,
    });

    const cookieName =
      result.user.role === "PARTNER_ADMIN"
        ? PARTNER_SESSION_COOKIE
        : OFFICE_SESSION_COOKIE;

    res.cookies.set(cookieName, result.sessionToken, {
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
        { error: "Enter a valid email and password", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
