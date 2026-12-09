import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireRoles } from "@/lib/auth";
import { buildReportsCsv, listHydratedJobs } from "@/lib/queries";

export async function GET(req: NextRequest) {
  try {
    // Reports & CSV exports are restricted strictly to ADMIN
    await requireRoles(req, ["ADMIN"], "office");
    const sp = req.nextUrl.searchParams;
    const format = sp.get("format");

    const workerId =
      sp.get("workerId") ||
      sp.get("cleanerId") ||
      sp.get("technicianId") ||
      undefined;

    const jobs = await listHydratedJobs({
      fromDateColombo: sp.get("fromDate") || undefined,
      toDateColombo: sp.get("toDate") || undefined,
      workerId,
      providerType:
        sp.get("providerType") === "IN_HOUSE"
          ? "IN_HOUSE"
          : sp.get("providerType") === "PARTNER"
          ? "PARTNER"
          : undefined,
      partnerCompanyId: sp.get("partnerCompanyId") || undefined,
      customerId: sp.get("customerId") || undefined,
      siteId: sp.get("siteId") || undefined,
      jobType: sp.get("jobType") || undefined,
      serviceSubtype: sp.get("serviceSubtype") || undefined,
      status: sp.get("status") || undefined,
      search: sp.get("search") || undefined,
      limit: 1500,
    });

    if (format === "csv") {
      const csv = buildReportsCsv(jobs);
      const stamp = new Date().toISOString().slice(0, 10);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="ceylon-spark-report-${stamp}.csv"`,
        },
      });
    }

    const completed = jobs.filter((j) => j.status === "COMPLETED");
    const totalPlannedMins = jobs.reduce((acc, j) => acc + j.durationMinutes, 0);
    const totalActualMins = completed.reduce(
      (acc, j) =>
        acc +
        (j.noWorkerHoursAwarded
          ? 0
          : j.actualDurationMinutes ?? j.durationMinutes),
      0
    );

    return NextResponse.json({
      timezone: "Asia/Colombo",
      summary: {
        totalJobs: jobs.length,
        completedJobs: completed.length,
        cancelledJobs: jobs.filter((j) => j.status === "CANCELLED").length,
        inProgressJobs: jobs.filter((j) =>
          ["ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(j.status)
        ).length,
        inHouseJobs: jobs.filter((j) => j.providerType === "IN_HOUSE").length,
        outsourcedJobs: jobs.filter((j) => j.providerType === "PARTNER").length,
        cleaningJobs: jobs.filter((j) => j.jobType === "CLEANING").length,
        acPreventiveJobs: jobs.filter((j) => j.jobType === "AC_PREVENTIVE")
          .length,
        acRepairJobs: jobs.filter((j) => j.jobType === "AC_REPAIR").length,
        totalPlannedMinutes: totalPlannedMins,
        totalActualCompletedMinutes: totalActualMins,
      },
      jobs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
