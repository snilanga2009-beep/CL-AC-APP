import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireRoles } from "@/lib/auth";
import { getDashboardOverview } from "@/lib/queries";

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const dateParam = req.nextUrl.searchParams.get("date") || undefined;
    const overview = await getDashboardOverview(dateParam);
    return NextResponse.json(overview);
  } catch (err) {
    return handleApiError(err);
  }
}
