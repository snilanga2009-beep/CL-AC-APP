import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  completeOfficeMfaLogin,
  handleApiError,
  OFFICE_SESSION_COOKIE,
  PARTNER_SESSION_COOKIE,
  shouldUseSecureCookies,
} from "@/lib/auth";

const schema = z.object({
  mfaToken: z.string().min(10),
  totpCode: z.string().regex(/^\d{6}$/, "Enter a 6-digit authenticator code"),
});

export async function POST(req: NextRequest) {
  try {
    const body = schema.parse(await req.json());
    const result = await completeOfficeMfaLogin(
      body.mfaToken,
      body.totpCode,
      req.headers.get("user-agent") ?? undefined
    );

    const res = NextResponse.json({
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
        { error: err.issues[0]?.message || "Invalid MFA payload", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
