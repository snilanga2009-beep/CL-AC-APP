import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireRoles } from "@/lib/auth";
import { getStaffAvailability } from "@/lib/queries";
import { toColomboDateString } from "@/lib/timezone";

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const sp = req.nextUrl.searchParams;
    const dateColombo =
      sp.get("date") || toColomboDateString(new Date());
    const startTimeColombo = sp.get("startTime") || "09:00";
    const durationMinutes = Number(sp.get("durationMinutes") || "60");
    const excludeJobId = sp.get("excludeJobId") || undefined;

    const availability = await getStaffAvailability(
      dateColombo,
      startTimeColombo,
      durationMinutes,
      excludeJobId,
      {
        inHouseOnly: sp.get("includePartners") !== "true",
      }
    );

    return NextResponse.json({
      timezone: "Asia/Colombo",
      dateColombo,
      startTimeColombo,
      durationMinutes,
      staff: availability,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
