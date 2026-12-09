import { NextRequest, NextResponse } from "next/server";
import {
  FIELD_SESSION_COOKIE,
  getAuthenticatedUser,
  OFFICE_SESSION_COOKIE,
  PARTNER_SESSION_COOKIE,
  revokeCurrentSession,
} from "@/lib/auth";

export async function GET(req: NextRequest) {
  const realmParam = req.nextUrl.searchParams.get("realm");
  const realm =
    realmParam === "field"
      ? "field"
      : realmParam === "partner"
      ? "partner"
      : realmParam === "office"
      ? "office"
      : undefined;
  const user = await getAuthenticatedUser(req, realm);
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({ user });
}

export async function POST(req: NextRequest) {
  // Logout endpoint via POST /api/auth/me?action=logout or /api/auth/logout
  let realm = "office";
  try {
    const body = (await req.json()) as { realm?: string };
    if (body.realm) realm = body.realm;
  } catch {
    // ignore empty body
  }

  const cookieName =
    realm === "field"
      ? FIELD_SESSION_COOKIE
      : realm === "partner"
      ? PARTNER_SESSION_COOKIE
      : OFFICE_SESSION_COOKIE;
  const token = req.cookies.get(cookieName)?.value;
  await revokeCurrentSession(token);

  const res = NextResponse.json({ ok: true });
  res.cookies.delete(cookieName);
  return res;
}
