import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  FIELD_SESSION_COOKIE,
  handleApiError,
  loginFieldWorkerWithPassword,
  shouldUseSecureCookies,
} from "@/lib/auth";

const schema = z.object({
  identifier: z.string().min(2),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const body = schema.parse(await req.json());
    const result = await loginFieldWorkerWithPassword(
      body.identifier,
      body.password,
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
        {
          error: "Enter your mobile number or name and password",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
