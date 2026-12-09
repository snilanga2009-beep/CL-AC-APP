import { evaluateWorkerScheduleWindow } from "./partners";
import { query } from "./db";
import {
  addCalendarDays,
  formatColomboDisplay,
  getColomboDayBounds,
  toColomboDateString,
  toColomboTimeString,
} from "./timezone";
import {
  JobDetailsPayload,
  JobStatus,
  JobType,
  ServiceProviderType,
  WorkerAvailabilityStatus,
} from "./types";
import { getDefaultSubtypeForJobType } from "./service-catalog";

export interface HydratedJob {
  id: string;
  jobCode: string;
  planId: string | null;
  planTitle: string | null;
  originalOccurrenceDate: string | null;
  schedulingModeSnapshot: string;
  isException: boolean;
  isSkipped: boolean;
  isManual: boolean;
  providerType: ServiceProviderType;
  partnerCompanyId: string | null;
  partnerCompanyName: string | null;
  siteId: string;
  siteName: string;
  siteCity: string;
  siteAddress: string;
  siteContactName: string;
  siteContactPhone: string;
  siteAccessNotes: string;
  customerId: string;
  customerName: string;
  jobType: JobType;
  serviceSubtype: string;
  title: string;
  scheduledStartIso: string;
  scheduledEndIso: string;
  dateColombo: string;
  startTimeColombo: string;
  endTimeColombo: string;
  durationMinutes: number;
  status: JobStatus;
  cancelReason: string | null;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  detailsPayload: JobDetailsPayload;
  workerNotes: string;
  actualStartAtIso: string | null;
  actualEndAtIso: string | null;
  actualDurationMinutes: number | null;
  pausedAtIso: string | null;
  pauseReason: string;
  totalPausedSeconds: number;
  completedByRole: string | null;
  noWorkerHoursAwarded: boolean;
  isLateStart: boolean;
  isOverdue: boolean;
  assignedWorkers: Array<{
    id: string;
    fullName: string;
    role: string;
    phoneE164: string | null;
    avatarColor: string;
    partnerCompanyId: string | null;
  }>;
  acUnits: Array<{
    id: string;
    assetTag: string;
    brand: string;
    model: string;
    serialNumber: string;
    installationLocation: string;
  }>;
}

const BASE_JOB_SELECT = `
  SELECT
    j.id,
    j.job_code,
    j.plan_id,
    sp.title AS plan_title,
    j.original_occurrence_date,
    j.scheduling_mode_snapshot,
    j.is_exception,
    j.is_skipped,
    j.is_manual,
    j.provider_type,
    j.partner_company_id,
    pc.name AS partner_company_name,
    j.site_id,
    s.name AS site_name,
    s.city AS site_city,
    s.address AS site_address,
    s.contact_name AS site_contact_name,
    s.contact_phone AS site_contact_phone,
    s.access_notes AS site_access_notes,
    c.id AS customer_id,
    c.name AS customer_name,
    j.job_type,
    j.service_subtype,
    j.title,
    j.scheduled_start,
    j.scheduled_end,
    j.duration_minutes,
    j.status,
    j.cancel_reason,
    j.priority,
    j.details_payload,
    j.worker_notes,
    j.actual_start_at,
    j.actual_end_at,
    j.paused_at,
    j.pause_reason,
    j.total_paused_seconds,
    j.completed_by_role,
    j.no_worker_hours_awarded,
    COALESCE(
      (
        SELECT json_agg(
          json_build_object(
            'id', u.id,
            'fullName', u.full_name,
            'role', u.role,
            'phoneE164', u.phone_e164,
            'avatarColor', u.avatar_color,
            'partnerCompanyId', u.partner_company_id
          ) ORDER BY u.full_name
        )
        FROM job_assignments ja
        JOIN users u ON u.id = ja.user_id
        WHERE ja.job_id = j.id
      ),
      '[]'::json
    ) AS assigned_workers,
    COALESCE(
      (
        SELECT json_agg(
          json_build_object(
            'id', acu.id,
            'assetTag', acu.asset_tag,
            'brand', acu.brand,
            'model', acu.model,
            'serialNumber', acu.serial_number,
            'installationLocation', acu.installation_location
          ) ORDER BY acu.asset_tag
        )
        FROM ac_units acu
        WHERE acu.site_id = j.site_id
          AND (
            jsonb_typeof(j.details_payload->'acUnitIds') <> 'array'
            OR jsonb_array_length(COALESCE(j.details_payload->'acUnitIds', '[]'::jsonb)) = 0
            OR j.details_payload->'acUnitIds' ? acu.id::text
          )
      ),
      '[]'::json
    ) AS site_ac_units
  FROM jobs j
  JOIN sites s ON s.id = j.site_id
  JOIN customers c ON c.id = s.customer_id
  LEFT JOIN service_plans sp ON sp.id = j.plan_id
  LEFT JOIN partner_companies pc ON pc.id = j.partner_company_id
`;

export function mapHydratedJobRow(row: Record<string, unknown>, nowMs = Date.now()): HydratedJob {
  const startDt = new Date(row.scheduled_start as string | Date);
  const endDt = new Date(row.scheduled_end as string | Date);
  const actualStart = row.actual_start_at ? new Date(row.actual_start_at as string | Date) : null;
  const actualEnd = row.actual_end_at ? new Date(row.actual_end_at as string | Date) : null;
  const status = row.status as JobStatus;

  const totalPausedSec = Number(row.total_paused_seconds ?? 0);
  const actualDurationMinutes =
    actualStart && actualEnd
      ? Math.max(
          1,
          Math.round(
            (actualEnd.getTime() - actualStart.getTime() - totalPausedSec * 1000) /
              60_000
          )
        )
      : null;

  const isLateStart =
    startDt.getTime() < nowMs &&
    ["SCHEDULED", "ASSIGNED", "ON_THE_WAY"].includes(status);

  const isOverdue =
    endDt.getTime() < nowMs &&
    !["COMPLETED", "CANCELLED"].includes(status);

  const rawOcc = row.original_occurrence_date;
  const occStr = rawOcc
    ? typeof rawOcc === "string"
      ? rawOcc.slice(0, 10)
      : toColomboDateString(rawOcc as Date)
    : null;

  return {
    id: String(row.id),
    jobCode: String(row.job_code),
    planId: row.plan_id ? String(row.plan_id) : null,
    planTitle: row.plan_title ? String(row.plan_title) : null,
    originalOccurrenceDate: occStr,
    schedulingModeSnapshot: String(row.scheduling_mode_snapshot),
    isException: Boolean(row.is_exception),
    isSkipped: Boolean(row.is_skipped),
    isManual: Boolean(row.is_manual),
    providerType:
      (row.provider_type as ServiceProviderType) ?? "IN_HOUSE",
    partnerCompanyId: row.partner_company_id
      ? String(row.partner_company_id)
      : null,
    partnerCompanyName: row.partner_company_name
      ? String(row.partner_company_name)
      : null,
    siteId: String(row.site_id),
    siteName: String(row.site_name),
    siteCity: String(row.site_city),
    siteAddress: String(row.site_address),
    siteContactName: String(row.site_contact_name),
    siteContactPhone: String(row.site_contact_phone),
    siteAccessNotes: String(row.site_access_notes ?? ""),
    customerId: String(row.customer_id),
    customerName: String(row.customer_name),
    jobType: row.job_type as JobType,
    serviceSubtype: row.service_subtype
      ? String(row.service_subtype)
      : getDefaultSubtypeForJobType(row.job_type as JobType),
    title: String(row.title),
    scheduledStartIso: startDt.toISOString(),
    scheduledEndIso: endDt.toISOString(),
    dateColombo: toColomboDateString(startDt),
    startTimeColombo: toColomboTimeString(startDt),
    endTimeColombo: toColomboTimeString(endDt),
    durationMinutes: Number(row.duration_minutes),
    status,
    cancelReason: row.cancel_reason ? String(row.cancel_reason) : null,
    priority: row.priority as "LOW" | "NORMAL" | "HIGH" | "URGENT",
    detailsPayload: (row.details_payload ?? {}) as JobDetailsPayload,
    workerNotes: String(row.worker_notes ?? ""),
    actualStartAtIso: actualStart ? actualStart.toISOString() : null,
    actualEndAtIso: actualEnd ? actualEnd.toISOString() : null,
    actualDurationMinutes,
    pausedAtIso: row.paused_at ? new Date(row.paused_at as Date).toISOString() : null,
    pauseReason: String(row.pause_reason ?? ""),
    totalPausedSeconds: totalPausedSec,
    completedByRole: row.completed_by_role ? String(row.completed_by_role) : null,
    noWorkerHoursAwarded: Boolean(row.no_worker_hours_awarded),
    isLateStart,
    isOverdue,
    assignedWorkers: Array.isArray(row.assigned_workers)
      ? row.assigned_workers
      : [],
    acUnits: Array.isArray(row.site_ac_units) ? row.site_ac_units : [],
  };
}

export interface JobQueryFilters {
  fromDateColombo?: string;
  toDateColombo?: string;
  jobType?: string;
  serviceSubtype?: string;
  serviceCategory?: "CLEANING" | "AC";
  providerType?: ServiceProviderType;
  partnerCompanyId?: string;
  workerId?: string;
  customerId?: string;
  siteId?: string;
  status?: string;
  unassignedOnly?: boolean;
  search?: string;
  limit?: number;
}

export async function listHydratedJobs(
  filters: JobQueryFilters = {}
): Promise<HydratedJob[]> {
  const clauses: string[] = ["1=1"];
  const params: unknown[] = [];

  if (filters.fromDateColombo) {
    const { startIso } = getColomboDayBounds(filters.fromDateColombo);
    params.push(startIso);
    clauses.push(`j.scheduled_start >= $${params.length}::timestamptz`);
  }

  if (filters.toDateColombo) {
    const { endIso } = getColomboDayBounds(filters.toDateColombo);
    params.push(endIso);
    clauses.push(`j.scheduled_start < $${params.length}::timestamptz`);
  }

  if (filters.jobType) {
    params.push(filters.jobType);
    clauses.push(`j.job_type = $${params.length}`);
  }

  if (filters.serviceSubtype) {
    params.push(filters.serviceSubtype);
    clauses.push(
      `COALESCE(j.service_subtype, CASE j.job_type WHEN 'CLEANING' THEN 'Office Cleaning Services' WHEN 'AC_PREVENTIVE' THEN 'AC Preventive Maintenance' ELSE 'AC Breakdown & Repair' END) = $${params.length}`
    );
  }

  if (filters.serviceCategory === "CLEANING") {
    clauses.push(`j.job_type = 'CLEANING'`);
  } else if (filters.serviceCategory === "AC") {
    clauses.push(`j.job_type IN ('AC_PREVENTIVE', 'AC_REPAIR')`);
  }

  if (filters.providerType) {
    params.push(filters.providerType);
    clauses.push(`j.provider_type = $${params.length}`);
  }

  if (filters.partnerCompanyId) {
    params.push(filters.partnerCompanyId);
    clauses.push(`j.partner_company_id = $${params.length}::uuid`);
  }

  if (filters.workerId) {
    params.push(filters.workerId);
    clauses.push(
      `EXISTS (SELECT 1 FROM job_assignments ja WHERE ja.job_id = j.id AND ja.user_id = $${params.length}::uuid)`
    );
  }

  if (filters.customerId) {
    params.push(filters.customerId);
    clauses.push(`c.id = $${params.length}::uuid`);
  }

  if (filters.siteId) {
    params.push(filters.siteId);
    clauses.push(`j.site_id = $${params.length}::uuid`);
  }

  if (filters.status) {
    params.push(filters.status);
    clauses.push(`j.status = $${params.length}`);
  }

  if (filters.unassignedOnly) {
    clauses.push(
      `j.status <> 'CANCELLED' AND j.status <> 'COMPLETED' AND NOT EXISTS (SELECT 1 FROM job_assignments ja WHERE ja.job_id = j.id)`
    );
  }

  if (filters.search?.trim()) {
    params.push(`%${filters.search.trim()}%`);
    const p = `$${params.length}`;
    clauses.push(
      `(j.job_code ILIKE ${p} OR j.title ILIKE ${p} OR COALESCE(j.service_subtype, '') ILIKE ${p} OR c.name ILIKE ${p} OR s.name ILIKE ${p} OR j.worker_notes ILIKE ${p})`
    );
  }

  const limit = Math.min(filters.limit ?? 500, 2000);
  params.push(limit);

  const sql = `
    ${BASE_JOB_SELECT}
    WHERE ${clauses.join(" AND ")}
    ORDER BY j.scheduled_start ASC
    LIMIT $${params.length}
  `;

  const res = await query(sql, params);
  const nowMs = Date.now();
  return res.rows.map((r) => mapHydratedJobRow(r, nowMs));
}

export async function getHydratedJobById(
  jobId: string
): Promise<HydratedJob | null> {
  const res = await query(`${BASE_JOB_SELECT} WHERE j.id = $1`, [jobId]);
  if (res.rowCount === 0) return null;
  return mapHydratedJobRow(res.rows[0]);
}

export async function getDashboardOverview(referenceDateColombo?: string) {
  const todayColombo = referenceDateColombo ?? toColomboDateString(new Date());
  const tomorrowColombo = addCalendarDays(todayColombo, 1);
  const { startIso, endIso } = getColomboDayBounds(todayColombo);

  const [
    todayJobs,
    upcomingWindowJobs,
    unassignedJobs,
    postponedRes,
    overdueRes,
    latestEventRes,
    recentAuditsRes,
  ] = await Promise.all([
    listHydratedJobs({
      fromDateColombo: todayColombo,
      toDateColombo: todayColombo,
      limit: 300,
    }),
    listHydratedJobs({
      fromDateColombo: todayColombo,
      toDateColombo: addCalendarDays(todayColombo, 30),
      limit: 500,
    }),
    listHydratedJobs({
      fromDateColombo: todayColombo,
      toDateColombo: addCalendarDays(todayColombo, 14),
      unassignedOnly: true,
      limit: 100,
    }),
    query(
      `${BASE_JOB_SELECT}
         WHERE j.status = 'PAUSED'
         ORDER BY j.paused_at DESC NULLS LAST, j.scheduled_start ASC
         LIMIT 200`
    ),
    query(
      `${BASE_JOB_SELECT}
         WHERE j.scheduled_end < NOW()
           AND j.status NOT IN ('COMPLETED', 'CANCELLED')
         ORDER BY j.scheduled_end ASC
         LIMIT 100`
    ),
    query<{ max_id: string | null }>(
      `SELECT MAX(id)::text AS max_id FROM live_events`
    ),
    query(
      `SELECT id, actor_name, actor_role, entity_type, entity_id, action, from_status, to_status, metadata, created_at
           FROM audit_logs
          ORDER BY created_at DESC
          LIMIT 25`
    ),
  ]);

  const postponedJobs = postponedRes.rows.map((r) => mapHydratedJobRow(r));
  const overdueJobs = overdueRes.rows.map((r) => mapHydratedJobRow(r));
  const activeJobs = Array.from(
    new Map(
      [...todayJobs, ...upcomingWindowJobs]
        .filter((j) =>
          ["ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(j.status)
        )
        .map((j) => [j.id, j])
    ).values()
  );
  const lateStartJobs = todayJobs.filter((j) => j.isLateStart);
  const completedTodayJobs = todayJobs.filter((j) => j.status === "COMPLETED");
  const tomorrowJobs = upcomingWindowJobs.filter(
    (j) => j.dateColombo === tomorrowColombo && j.status !== "CANCELLED"
  );
  const upcomingJobs = upcomingWindowJobs.filter(
    (j) =>
      j.dateColombo >= todayColombo &&
      !["COMPLETED", "CANCELLED"].includes(j.status)
  );
  const freelanceJobs = Array.from(
    new Map(
      [...todayJobs, ...upcomingWindowJobs]
        .filter((j) => j.providerType === "PARTNER" && j.status !== "CANCELLED")
        .map((j) => [j.id, j])
    ).values()
  );

  return {
    todayColombo,
    tomorrowColombo,
    windowStartIso: startIso,
    windowEndIso: endIso,
    latestEventId: Number(latestEventRes.rows[0]?.max_id ?? 0),
    metrics: {
      todaysJobsCount: todayJobs.length,
      tomorrowJobsCount: tomorrowJobs.length,
      upcomingJobsCount: upcomingJobs.length,
      unassignedCount: unassignedJobs.length,
      lateStartsCount: lateStartJobs.length,
      activeJobsCount: activeJobs.length,
      postponedJobsCount: postponedJobs.length,
      completedTodayCount: completedTodayJobs.length,
      overdueVisitsCount: overdueJobs.length,
      freelanceJobsCount: freelanceJobs.length,
    },
    todayJobs,
    tomorrowJobs,
    upcomingJobs,
    freelanceJobs,
    postponedJobs,
    unassignedJobs,
    lateStartJobs,
    activeJobs,
    completedTodayJobs,
    overdueJobs,
    recentAuditLogs: recentAuditsRes.rows.map((a) => ({
      id: Number(a.id),
      actorName: String(a.actor_name),
      actorRole: String(a.actor_role),
      entityType: String(a.entity_type),
      entityId: String(a.entity_id),
      action: String(a.action),
      fromStatus: a.from_status ? String(a.from_status) : null,
      toStatus: a.to_status ? String(a.to_status) : null,
      metadata: a.metadata ?? {},
      createdAtIso: new Date(a.created_at as Date).toISOString(),
      displayTimeColombo: formatColomboDisplay(a.created_at as Date, "datetime"),
    })),
  };
}

export async function getStaffAvailability(
  dateColombo: string,
  startTimeColombo: string,
  durationMinutes: number,
  excludeJobId?: string,
  options?: {
    partnerCompanyId?: string | null;
    inHouseOnly?: boolean;
  }
) {
  const { startIso: dayStartIso, endIso: dayEndIso } =
    getColomboDayBounds(dateColombo);
  const slotStart = new Date(`${dateColombo}T${startTimeColombo}:00+05:30`);
  const slotEnd = new Date(slotStart.getTime() + durationMinutes * 60_000);

  const workerClauses: string[] = [
    "is_active = TRUE",
    "role IN ('CLEANER', 'TECHNICIAN')",
  ];
  const workerParams: unknown[] = [];
  if (options?.partnerCompanyId) {
    workerParams.push(options.partnerCompanyId);
    workerClauses.push(`partner_company_id = $${workerParams.length}::uuid`);
  } else if (options?.inHouseOnly) {
    workerClauses.push(`partner_company_id IS NULL`);
  }

  const workersRes = await query<{
    id: string;
    full_name: string;
    role: string;
    phone_e164: string | null;
    avatar_color: string;
    skills: string[];
    partner_company_id: string | null;
    working_hours: unknown;
    time_off_ranges: unknown;
  }>(
    `SELECT id, full_name, role, phone_e164, avatar_color, skills,
            partner_company_id, working_hours, time_off_ranges
       FROM users
      WHERE ${workerClauses.join(" AND ")}
      ORDER BY role ASC, full_name ASC`,
    workerParams
  );

  const bookingsRes = await query<{
    user_id: string;
    job_id: string;
    job_code: string;
    title: string;
    scheduled_start: Date;
    scheduled_end: Date;
    status: string;
  }>(
    `SELECT ja.user_id, ja.job_id, j.job_code, j.title, ja.scheduled_start, ja.scheduled_end, j.status
       FROM job_assignments ja
       JOIN jobs j ON j.id = ja.job_id
      WHERE ja.is_active_slot = TRUE
        AND ja.scheduled_start < $2::timestamptz
        AND ja.scheduled_end > $1::timestamptz
        AND ($3::uuid IS NULL OR ja.job_id <> $3::uuid)
      ORDER BY ja.scheduled_start ASC`,
    [dayStartIso, dayEndIso, excludeJobId ?? null]
  );

  return workersRes.rows.map((w) => {
    const dayBookings = bookingsRes.rows
      .filter((b) => b.user_id === w.id)
      .map((b) => {
        const bStart = new Date(b.scheduled_start);
        const bEnd = new Date(b.scheduled_end);
        const overlapsSlot =
          bStart.getTime() < slotEnd.getTime() &&
          bEnd.getTime() > slotStart.getTime();
        return {
          jobId: b.job_id,
          jobCode: b.job_code,
          title: b.title,
          startIso: bStart.toISOString(),
          endIso: bEnd.toISOString(),
          startTimeColombo: toColomboTimeString(bStart),
          endTimeColombo: toColomboTimeString(bEnd),
          status: b.status,
          overlapsRequestedSlot: overlapsSlot,
        };
      });

    const conflictingBooking =
      dayBookings.find((b) => b.overlapsRequestedSlot) ?? null;

    const scheduleCheck = evaluateWorkerScheduleWindow(
      w.working_hours,
      w.time_off_ranges,
      dateColombo,
      startTimeColombo,
      durationMinutes
    );

    let availabilityStatus: WorkerAvailabilityStatus = "AVAILABLE";
    if (conflictingBooking) {
      availabilityStatus = "ALREADY_BOOKED";
    } else if (scheduleCheck.onLeave) {
      availabilityStatus = "ON_LEAVE";
    } else if (!scheduleCheck.withinWorkingHours) {
      availabilityStatus = "OUTSIDE_WORKING_HOURS";
    }

    return {
      id: w.id,
      fullName: w.full_name,
      role: w.role,
      phoneE164: w.phone_e164,
      avatarColor: w.avatar_color,
      skills: w.skills ?? [],
      partnerCompanyId: w.partner_company_id,
      workingHours: w.working_hours,
      timeOffRanges: w.time_off_ranges,
      availabilityStatus,
      leaveReason: scheduleCheck.leaveReason ?? null,
      isAvailable: availabilityStatus === "AVAILABLE",
      conflictingBooking,
      dayBookings,
    };
  });
}

export function buildReportsCsv(jobs: HydratedJob[]): string {
  const escapeCsv = (val: unknown): string => {
    if (val === null || val === undefined) return "";
    const str = String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = [
    "Job Code",
    "Origin",
    "Service Provider",
    "Date (Asia/Colombo)",
    "Scheduled Start",
    "Scheduled End",
    "Service Category",
    "Service Type",
    "Customer",
    "Site",
    "City",
    "Status",
    "Assigned Workers",
    "Actual Start (Asia/Colombo)",
    "Actual Finish (Asia/Colombo)",
    "Planned Duration (min)",
    "Actual Duration (min)",
    "Worker Hours Awarded",
    "Work History Summary",
  ];

  const lines = [headers.map(escapeCsv).join(",")];

  for (const job of jobs) {
    const workers = job.assignedWorkers
      .map((w) => `${w.fullName} (${w.role})`)
      .join("; ");
    const checklist = job.detailsPayload.checklist ?? [];
    const doneChecks = checklist.filter((c) => c.completed).length;
    const summaryParts: string[] = [];
    if (checklist.length > 0) {
      summaryParts.push(`Checklist ${doneChecks}/${checklist.length}`);
    }
    if (job.detailsPayload.diagnosis) {
      summaryParts.push(`Diagnosis: ${job.detailsPayload.diagnosis}`);
    }
    if (job.detailsPayload.workPerformed) {
      summaryParts.push(`Work: ${job.detailsPayload.workPerformed}`);
    }
    if (job.detailsPayload.partsUsed && job.detailsPayload.partsUsed.length > 0) {
      summaryParts.push(
        `Parts: ${job.detailsPayload.partsUsed
          .map((p) => `${p.name} x${p.quantity}`)
          .join(" | ")}`
      );
    }
    if (job.workerNotes) {
      summaryParts.push(`Notes: ${job.workerNotes}`);
    }

    lines.push(
      [
        job.jobCode,
        job.isManual ? "Manual" : "Recurring Plan",
        job.providerType === "PARTNER"
          ? `Partner: ${job.partnerCompanyName || "Partner"}`
          : "In-House",
        job.dateColombo,
        job.startTimeColombo,
        job.endTimeColombo,
        job.jobType,
        job.serviceSubtype,
        job.customerName,
        job.siteName,
        job.siteCity,
        job.status,
        workers || "Unassigned",
        job.actualStartAtIso
          ? formatColomboDisplay(job.actualStartAtIso, "datetime")
          : "",
        job.actualEndAtIso
          ? formatColomboDisplay(job.actualEndAtIso, "datetime")
          : "",
        job.durationMinutes,
        job.actualDurationMinutes ?? "",
        job.noWorkerHoursAwarded ? "0 min (Closed by Partner Admin)" : "Yes",
        summaryParts.join(" — "),
      ]
        .map(escapeCsv)
        .join(",")
    );
  }

  return lines.join("\r\n");
}
