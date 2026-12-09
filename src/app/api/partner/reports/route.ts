import { NextRequest, NextResponse } from "next/server";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";
import { listHydratedJobs } from "@/lib/queries";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["PARTNER_ADMIN"], "partner");
    if (!actor.partnerCompanyId) {
      throw new ApiError(403, "Partner company link required", "FORBIDDEN");
    }

    const sp = req.nextUrl.searchParams;
    const workerId = sp.get("workerId") || undefined;

    // If filtering by workerId, verify worker belongs strictly to this partner company
    if (workerId) {
      const checkRes = await query<{ partner_company_id: string | null }>(
        `SELECT partner_company_id FROM users WHERE id = $1`,
        [workerId]
      );
      if (
        checkRes.rowCount === 0 ||
        checkRes.rows[0].partner_company_id !== actor.partnerCompanyId
      ) {
        throw new ApiError(
          403,
          "Cannot view history for a worker outside your company",
          "FORBIDDEN"
        );
      }
    }

    const jobs = await listHydratedJobs({
      partnerCompanyId: actor.partnerCompanyId,
      fromDateColombo: sp.get("fromDate") || undefined,
      toDateColombo: sp.get("toDate") || undefined,
      workerId,
      status: sp.get("status") || undefined,
      search: sp.get("search") || undefined,
      limit: 1500,
    });

    // Unique visit counts for the company (one team visit counts strictly ONCE even with 2+ workers)
    const totalVisits = jobs.length;
    const completedVisits = jobs.filter((j) => j.status === "COMPLETED");
    const ongoingVisits = jobs.filter((j) =>
      ["ASSIGNED", "ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(j.status)
    );
    const awaitingAssignmentVisits = jobs.filter(
      (j) =>
        j.status === "SCHEDULED" ||
        (j.assignedWorkers.length === 0 &&
          !["COMPLETED", "CANCELLED"].includes(j.status))
    );

    // Worker history breakdown (shown in each worker's history while excluding worker hours on partner-admin-closed jobs)
    const workerMap = new Map<
      string,
      {
        workerId: string;
        fullName: string;
        role: string;
        assignedVisits: number;
        completedVisits: number;
        workedMinutes: number;
        jobs: Array<{
          jobId: string;
          jobCode: string;
          title: string;
          dateColombo: string;
          status: string;
          noWorkerHoursAwarded: boolean;
        }>;
      }
    >();

    for (const job of jobs) {
      const countsAsWorkedMinutes =
        job.status === "COMPLETED" && !job.noWorkerHoursAwarded
          ? job.actualDurationMinutes ?? job.durationMinutes
          : 0;

      for (const w of job.assignedWorkers) {
        if (w.partnerCompanyId !== actor.partnerCompanyId) continue;
        const entry = workerMap.get(w.id) ?? {
          workerId: w.id,
          fullName: w.fullName,
          role: w.role,
          assignedVisits: 0,
          completedVisits: 0,
          workedMinutes: 0,
          jobs: [],
        };
        entry.assignedVisits += 1;
        if (job.status === "COMPLETED") {
          entry.completedVisits += 1;
        }
        entry.workedMinutes += countsAsWorkedMinutes;
        entry.jobs.push({
          jobId: job.id,
          jobCode: job.jobCode,
          title: job.title,
          dateColombo: job.dateColombo,
          status: job.status,
          noWorkerHoursAwarded: job.noWorkerHoursAwarded,
        });
        workerMap.set(w.id, entry);
      }
    }

    return NextResponse.json({
      timezone: "Asia/Colombo",
      partnerCompanyId: actor.partnerCompanyId,
      partnerCompanyName: actor.partnerCompanyName,
      summary: {
        totalVisits,
        completedVisits: completedVisits.length,
        ongoingVisits: ongoingVisits.length,
        awaitingAssignmentVisits: awaitingAssignmentVisits.length,
        partnerAdminClosedCount: completedVisits.filter(
          (j) => j.noWorkerHoursAwarded
        ).length,
      },
      workerHistory: Array.from(workerMap.values()),
      jobs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
