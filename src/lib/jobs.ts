import { PoolClient } from "pg";
import { emitLiveEvent, recordAuditLog } from "./audit";
import { ApiError } from "./auth";
import { isPgExclusionViolation, query, withTransaction } from "./db";
import {
  doesPartnerSupportService,
  evaluateWorkerScheduleWindow,
} from "./partners";
import { updateServicePlanSettings } from "./plans";
import { computeNextCompletionBasedDate } from "./recurrence";
import { getDefaultSubtypeForJobType } from "./service-catalog";
import {
  colomboDateTimeToDate,
  formatColomboDisplay,
  toColomboDateString,
  toColomboTimeString,
} from "./timezone";
import {
  AuthenticatedUser,
  JobDetailsPayload,
  JobStatus,
  JobType,
  PlanFrequency,
  ServiceProviderType,
  VisitEditScope,
} from "./types";

const ALLOWED_TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  SCHEDULED: ["ASSIGNED", "CANCELLED"],
  ASSIGNED: ["SCHEDULED", "ON_THE_WAY", "IN_PROGRESS", "PAUSED", "CANCELLED"],
  ON_THE_WAY: ["IN_PROGRESS", "PAUSED", "CANCELLED"],
  IN_PROGRESS: ["PAUSED", "COMPLETED", "CANCELLED"],
  PAUSED: ["IN_PROGRESS", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export async function buildOverlapConflictError(
  client: PoolClient,
  workerIds: string[],
  scheduledStartIso: string,
  scheduledEndIso: string,
  excludeJobId?: string
): Promise<ApiError> {
  const res = await client.query<{
    full_name: string;
    job_code: string;
    title: string;
    scheduled_start: Date;
    scheduled_end: Date;
  }>(
    `SELECT u.full_name, j.job_code, j.title, ja.scheduled_start, ja.scheduled_end
       FROM job_assignments ja
       JOIN users u ON u.id = ja.user_id
       JOIN jobs j ON j.id = ja.job_id
      WHERE ja.user_id = ANY($1::uuid[])
        AND ja.is_active_slot = TRUE
        AND ($4::uuid IS NULL OR ja.job_id <> $4::uuid)
        AND tstzrange(ja.scheduled_start, ja.scheduled_end, '[)') &&
            tstzrange($2::timestamptz, $3::timestamptz, '[)')
      LIMIT 1`,
    [workerIds, scheduledStartIso, scheduledEndIso, excludeJobId ?? null]
  );

  if ((res.rowCount ?? 0) > 0) {
    const c = res.rows[0];
    return new ApiError(
      409,
      `Double-booking prevented: ${c.full_name} is already assigned to ${c.job_code} (${c.title}) from ${formatColomboDisplay(
        c.scheduled_start,
        "time"
      )} to ${formatColomboDisplay(c.scheduled_end, "time")} (Asia/Colombo).`,
      "WORKER_OVERLAP_CONFLICT"
    );
  }

  return new ApiError(
    409,
    "Double-booking prevented: one or more selected workers already have an overlapping assignment in that Asia/Colombo time window.",
    "WORKER_OVERLAP_CONFLICT"
  );
}

export async function syncJobAcUnitRecordsTx(
  client: PoolClient,
  jobId: string,
  jobType: JobType,
  payload: JobDetailsPayload,
  actorId?: string | null
) {
  const unitIds = Array.isArray(payload.acUnitIds) ? payload.acUnitIds : [];
  if (unitIds.length === 0) return;

  for (const unitId of unitIds) {
    const checks = payload.equipmentChecks?.[unitId] ?? [];
    const condition =
      jobType === "AC_REPAIR"
        ? payload.workPerformed
          ? "REPAIRED"
          : "FAULTY"
        : "GOOD";

    await client.query(
      `INSERT INTO job_ac_units (
         job_id, ac_unit_id, service_checks, diagnosis, work_performed,
         parts_used, condition_status, updated_by, updated_at
       ) VALUES ($1, $2, $3::jsonb, $4, $5, $6::jsonb, $7, $8, NOW())
       ON CONFLICT (job_id, ac_unit_id) DO UPDATE
         SET service_checks = EXCLUDED.service_checks,
             diagnosis = EXCLUDED.diagnosis,
             work_performed = EXCLUDED.work_performed,
             parts_used = EXCLUDED.parts_used,
             condition_status = EXCLUDED.condition_status,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
      [
        jobId,
        unitId,
        JSON.stringify(checks),
        payload.diagnosis ?? "",
        payload.workPerformed ?? "",
        JSON.stringify(payload.partsUsed ?? []),
        condition,
        actorId ?? null,
      ]
    );
  }
}

export async function replaceJobWorkersTx(
  client: PoolClient,
  jobId: string,
  workerIds: string[],
  actor?: AuthenticatedUser | null,
  options?: { enforceScheduleConstraints?: boolean }
): Promise<void> {
  const uniqueIds = Array.from(new Set(workerIds));
  const jobRes = await client.query<{
    id: string;
    job_code: string;
    title: string;
    status: JobStatus;
    provider_type: ServiceProviderType;
    partner_company_id: string | null;
    scheduled_start: Date;
    scheduled_end: Date;
    duration_minutes: number;
  }>(
    `SELECT id, job_code, title, status, provider_type, partner_company_id,
            scheduled_start, scheduled_end, duration_minutes
       FROM jobs WHERE id = $1 FOR UPDATE`,
    [jobId]
  );

  if (jobRes.rowCount === 0) {
    throw new ApiError(404, "Job not found", "JOB_NOT_FOUND");
  }
  const job = jobRes.rows[0];

  if (uniqueIds.length > 0) {
    const validWorkers = await client.query<{
      id: string;
      full_name: string;
      role: string;
      partner_company_id: string | null;
      working_hours: unknown;
      time_off_ranges: unknown;
    }>(
      `SELECT id, full_name, role, partner_company_id, working_hours, time_off_ranges
         FROM users
        WHERE id = ANY($1::uuid[])
          AND is_active = TRUE
          AND role IN ('CLEANER', 'TECHNICIAN')
        ORDER BY id ASC
        FOR UPDATE`,
      [uniqueIds]
    );
    if (validWorkers.rowCount !== uniqueIds.length) {
      throw new ApiError(
        400,
        "One or more selected staff members are invalid, inactive, or not field workers",
        "INVALID_WORKER"
      );
    }

    // Enforce company ownership: In-house jobs can only take in-house staff; Partner jobs only that partner's staff
    for (const w of validWorkers.rows) {
      if (job.provider_type === "IN_HOUSE" && w.partner_company_id !== null) {
        throw new ApiError(
          403,
          `${w.full_name} belongs to a partner company and cannot be assigned to an in-house job`,
          "WORKER_PROVIDER_MISMATCH"
        );
      }
      if (
        job.provider_type === "PARTNER" &&
        w.partner_company_id !== job.partner_company_id
      ) {
        throw new ApiError(
          403,
          `${w.full_name} does not belong to the assigned partner company`,
          "WORKER_PROVIDER_MISMATCH"
        );
      }

      if (
        options?.enforceScheduleConstraints ||
        job.provider_type === "PARTNER"
      ) {
        const schedCheck = evaluateWorkerScheduleWindow(
          w.working_hours,
          w.time_off_ranges,
          toColomboDateString(job.scheduled_start),
          toColomboTimeString(job.scheduled_start),
          job.duration_minutes
        );
        if (schedCheck.onLeave) {
          throw new ApiError(
            409,
            `Conflict: ${w.full_name} is On Leave (${schedCheck.leaveReason || "Approved Time Off"}) on ${toColomboDateString(
              job.scheduled_start
            )}.`,
            "WORKER_ON_LEAVE"
          );
        }
        if (!schedCheck.withinWorkingHours) {
          throw new ApiError(
            409,
            `Conflict: ${toColomboTimeString(
              job.scheduled_start
            )} is Outside Working Hours for ${w.full_name}.`,
            "WORKER_OUTSIDE_HOURS"
          );
        }
      }
    }
  }

  await client.query(
    `DELETE FROM job_assignments
      WHERE job_id = $1
        AND NOT (user_id = ANY($2::uuid[]))`,
    [jobId, uniqueIds]
  );

  const isActiveSlot = job.status !== "CANCELLED";
  const startIso = new Date(job.scheduled_start).toISOString();
  const endIso = new Date(job.scheduled_end).toISOString();

  for (const workerId of uniqueIds) {
    await client.query(`SAVEPOINT sp_worker_assign`);
    try {
      await client.query(
        `INSERT INTO job_assignments (
           job_id, user_id, scheduled_start, scheduled_end, is_active_slot, assigned_by
         ) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (job_id, user_id) DO UPDATE
           SET scheduled_start = EXCLUDED.scheduled_start,
               scheduled_end = EXCLUDED.scheduled_end,
               is_active_slot = EXCLUDED.is_active_slot`,
        [jobId, workerId, startIso, endIso, isActiveSlot, actor?.id ?? null]
      );
      await client.query(`RELEASE SAVEPOINT sp_worker_assign`);
    } catch (err) {
      await client.query(`ROLLBACK TO SAVEPOINT sp_worker_assign`);
      await client.query(`RELEASE SAVEPOINT sp_worker_assign`);
      if (isPgExclusionViolation(err)) {
        throw await buildOverlapConflictError(
          client,
          [workerId],
          startIso,
          endIso,
          jobId
        );
      }
      throw err;
    }
  }

  let nextStatus = job.status;
  if (job.status === "SCHEDULED" && uniqueIds.length > 0) {
    nextStatus = "ASSIGNED";
  } else if (job.status === "ASSIGNED" && uniqueIds.length === 0) {
    nextStatus = "SCHEDULED";
  }

  if (nextStatus !== job.status) {
    await client.query(
      `UPDATE jobs SET status = $2, updated_at = NOW() WHERE id = $1`,
      [jobId, nextStatus]
    );
    await recordAuditLog(client, {
      actor,
      entityType: "JOB",
      entityId: jobId,
      action: "JOB_ASSIGNMENT_STATUS_SYNC",
      fromStatus: job.status,
      toStatus: nextStatus,
      metadata: {
        workerIds: uniqueIds,
        providerType: job.provider_type,
        partnerCompanyId: job.partner_company_id,
      },
    });
  } else {
    await recordAuditLog(client, {
      actor,
      entityType: "JOB",
      entityId: jobId,
      action: "JOB_WORKERS_UPDATED",
      fromStatus: job.status,
      toStatus: job.status,
      metadata: {
        workerIds: uniqueIds,
        providerType: job.provider_type,
        partnerCompanyId: job.partner_company_id,
      },
    });
  }

  await emitLiveEvent(
    client,
    "JOB_WORKERS_UPDATED",
    jobId,
    {
      jobId,
      jobCode: job.job_code,
      title: job.title,
      status: nextStatus,
      workerIds: uniqueIds,
      providerType: job.provider_type,
      partnerCompanyId: job.partner_company_id,
      actorName: actor?.fullName ?? "System",
      actorRole: actor?.role ?? "SYSTEM",
    },
    job.partner_company_id
  );
}

export interface CreateJobInput {
  siteId: string;
  jobType: JobType;
  serviceSubtype?: string | null;
  providerType?: ServiceProviderType;
  partnerCompanyId?: string | null;
  isManual?: boolean;
  title: string;
  dateColombo: string; // YYYY-MM-DD in Asia/Colombo
  startTimeColombo: string; // HH:mm in Asia/Colombo
  durationMinutes: number;
  priority?: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  workerIds?: string[];
  detailsPayload?: JobDetailsPayload;
  workerNotes?: string;
}

export async function createOneTimeJob(
  input: CreateJobInput,
  actor: AuthenticatedUser
): Promise<{ id: string; jobCode: string }> {
  const startDt = colomboDateTimeToDate(
    input.dateColombo,
    input.startTimeColombo
  );
  const endDt = new Date(startDt.getTime() + input.durationMinutes * 60_000);
  const resolvedSubtype =
    input.serviceSubtype?.trim() || getDefaultSubtypeForJobType(input.jobType);
  const isManual = input.isManual ?? true;
  const providerType: ServiceProviderType = input.providerType ?? "IN_HOUSE";
  const partnerCompanyId =
    providerType === "PARTNER" ? input.partnerCompanyId ?? null : null;

  if (providerType === "PARTNER" && !partnerCompanyId) {
    throw new ApiError(
      400,
      "Select an active partner company for outsourced jobs",
      "PARTNER_REQUIRED"
    );
  }

  return withTransaction(async (client) => {
    if (providerType === "PARTNER" && partnerCompanyId) {
      const pcRes = await client.query<{
        status: string;
        supported_service_types: string[];
      }>(
        `SELECT status, supported_service_types FROM partner_companies WHERE id = $1`,
        [partnerCompanyId]
      );
      if (pcRes.rowCount === 0) {
        throw new ApiError(404, "Partner company not found", "PARTNER_NOT_FOUND");
      }
      if (pcRes.rows[0].status !== "ACTIVE") {
        throw new ApiError(
          400,
          "Suspended partner companies cannot receive new job assignments",
          "PARTNER_SUSPENDED"
        );
      }
      if (
        !doesPartnerSupportService(
          pcRes.rows[0].supported_service_types,
          input.jobType,
          resolvedSubtype
        )
      ) {
        throw new ApiError(
          400,
          "Selected partner company does not support this service type",
          "PARTNER_SERVICE_UNSUPPORTED"
        );
      }
    }

    const res = await client.query<{ id: string; job_code: string }>(
      `INSERT INTO jobs (
         scheduling_mode_snapshot, site_id, job_type, service_subtype, is_manual, title,
         scheduled_start, scheduled_end, duration_minutes,
         status, priority, details_payload, worker_notes,
         provider_type, partner_company_id, created_by
       ) VALUES (
         'ONE_TIME', $1, $2, $3, $4, $5,
         $6, $7, $8,
         'SCHEDULED', $9, $10::jsonb, $11,
         $12, $13, $14
       )
       RETURNING id, job_code`,
      [
        input.siteId,
        input.jobType,
        resolvedSubtype,
        isManual,
        input.title.trim(),
        startDt.toISOString(),
        endDt.toISOString(),
        input.durationMinutes,
        input.priority ?? "NORMAL",
        JSON.stringify(input.detailsPayload ?? {}),
        input.workerNotes ?? "",
        providerType,
        partnerCompanyId,
        actor.id,
      ]
    );

    const jobId = res.rows[0].id;
    const jobCode = res.rows[0].job_code;

    if (input.detailsPayload) {
      await syncJobAcUnitRecordsTx(
        client,
        jobId,
        input.jobType,
        input.detailsPayload,
        actor.id
      );
    }

    const assignedWorkerIds =
      providerType === "IN_HOUSE" ? input.workerIds ?? [] : [];
    if (assignedWorkerIds.length > 0) {
      await replaceJobWorkersTx(client, jobId, assignedWorkerIds, actor);
    }

    await recordAuditLog(client, {
      actor,
      entityType: "JOB",
      entityId: jobId,
      action: "JOB_CREATED",
      toStatus: assignedWorkerIds.length > 0 ? "ASSIGNED" : "SCHEDULED",
      metadata: {
        jobCode,
        jobType: input.jobType,
        providerType,
        partnerCompanyId,
        dateColombo: input.dateColombo,
        startTimeColombo: input.startTimeColombo,
      },
    });

    await emitLiveEvent(
      client,
      "JOB_CREATED",
      jobId,
      {
        jobId,
        jobCode,
        jobType: input.jobType,
        providerType,
        partnerCompanyId,
      },
      partnerCompanyId
    );

    return { id: jobId, jobCode };
  });
}

export interface UpdateJobVisitInput {
  scope?: VisitEditScope;
  title?: string;
  serviceSubtype?: string | null;
  providerType?: ServiceProviderType;
  partnerCompanyId?: string | null;
  transferReason?: string;
  dateColombo?: string;
  startTimeColombo?: string;
  durationMinutes?: number;
  priority?: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  workerIds?: string[];
  detailsPayload?: JobDetailsPayload;
  workerNotes?: string;
  skipSingleVisit?: boolean;
  skipReason?: string;
}

export async function updateJobOrVisit(
  jobId: string,
  input: UpdateJobVisitInput,
  actor: AuthenticatedUser
): Promise<{ jobId: string; scopeApplied: VisitEditScope }> {
  const existingRes = await query<{
    id: string;
    job_code: string;
    plan_id: string | null;
    original_occurrence_date: Date | string | null;
    site_id: string;
    job_type: JobType;
    service_subtype: string | null;
    provider_type: ServiceProviderType;
    partner_company_id: string | null;
    title: string;
    scheduled_start: Date;
    scheduled_end: Date;
    duration_minutes: number;
    status: JobStatus;
    priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
    details_payload: JobDetailsPayload;
    worker_notes: string;
  }>(`SELECT * FROM jobs WHERE id = $1`, [jobId]);

  if (existingRes.rowCount === 0) {
    throw new ApiError(404, "Job not found", "JOB_NOT_FOUND");
  }

  const job = existingRes.rows[0];

  // PARTNER_ADMIN strict isolation: only their company's active/assigned jobs, worker assignment only
  if (actor.role === "PARTNER_ADMIN") {
    if (
      job.provider_type !== "PARTNER" ||
      !actor.partnerCompanyId ||
      job.partner_company_id !== actor.partnerCompanyId
    ) {
      throw new ApiError(
        403,
        "You do not have permission to access this job",
        "FORBIDDEN"
      );
    }
    if (
      input.scope === "PLAN_SETTINGS" ||
      input.scope === "THIS_AND_FUTURE" ||
      input.skipSingleVisit ||
      input.providerType !== undefined ||
      input.partnerCompanyId !== undefined
    ) {
      throw new ApiError(
        403,
        "Partner administrators can only assign or reassign their own company workers on assigned visits",
        "FORBIDDEN"
      );
    }
    if (["COMPLETED", "CANCELLED"].includes(job.status)) {
      throw new ApiError(
        400,
        "Completed or cancelled jobs cannot be reassigned",
        "JOB_LOCKED"
      );
    }

    await withTransaction(async (client) => {
      if (input.workerIds !== undefined) {
        await replaceJobWorkersTx(client, jobId, input.workerIds, actor, {
          enforceScheduleConstraints: true,
        });
      }
      if (input.detailsPayload) {
        await client.query(
          `UPDATE jobs SET details_payload = $2::jsonb, updated_at = NOW() WHERE id = $1`,
          [jobId, JSON.stringify({ ...job.details_payload, ...input.detailsPayload })]
        );
      }
    });
    return { jobId, scopeApplied: "THIS_VISIT" };
  }

  const scope: VisitEditScope = input.scope ?? "THIS_VISIT";

  // Scope 3: PLAN_SETTINGS — delegate plan-wide update
  if (scope === "PLAN_SETTINGS" && job.plan_id) {
    await updateServicePlanSettings(
      job.plan_id,
      {
        title: input.title,
        localStartTime: input.startTimeColombo,
        durationMinutes: input.durationMinutes,
        providerType: input.providerType,
        partnerCompanyId: input.partnerCompanyId,
        templatePayload: input.detailsPayload,
        defaultWorkerIds: input.workerIds,
      },
      actor
    );
    return { jobId, scopeApplied: "PLAN_SETTINGS" };
  }

  // Handle skipping a single recurring visit
  if (input.skipSingleVisit) {
    await withTransaction(async (client) => {
      const reason =
        input.skipReason?.trim() || "Skipped single recurring visit";
      await client.query(
        `UPDATE jobs
            SET status = 'CANCELLED',
                cancel_reason = $2,
                is_exception = TRUE,
                is_skipped = TRUE,
                updated_at = NOW()
          WHERE id = $1`,
        [jobId, reason]
      );
      await recordAuditLog(client, {
        actor,
        entityType: "JOB",
        entityId: jobId,
        action: "VISIT_SKIPPED",
        fromStatus: job.status,
        toStatus: "CANCELLED",
        metadata: { reason, planId: job.plan_id },
      });
      await emitLiveEvent(
        client,
        "JOB_UPDATED",
        jobId,
        {
          jobId,
          status: "CANCELLED",
          isSkipped: true,
          partnerCompanyId: job.partner_company_id,
        },
        job.partner_company_id
      );
    });
    return { jobId, scopeApplied: "THIS_VISIT" };
  }

  const nextProviderType: ServiceProviderType =
    input.providerType ?? job.provider_type;
  const nextPartnerCompanyId =
    nextProviderType === "PARTNER"
      ? input.partnerCompanyId !== undefined
        ? input.partnerCompanyId
        : job.partner_company_id
      : null;

  if (nextProviderType === "PARTNER" && !nextPartnerCompanyId) {
    throw new ApiError(
      400,
      "Select an active partner company when transferring a job to a partner",
      "PARTNER_REQUIRED"
    );
  }

  const providerChanged =
    nextProviderType !== job.provider_type ||
    nextPartnerCompanyId !== job.partner_company_id;

  if (
    providerChanged &&
    ["ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(job.status) &&
    !input.transferReason?.trim()
  ) {
    throw new ApiError(
      400,
      "A reason is required when transferring a job that is already in progress or on the way",
      "TRANSFER_REASON_REQUIRED"
    );
  }

  const nextDateColombo =
    input.dateColombo ?? toColomboDateString(job.scheduled_start);
  const nextTimeColombo =
    input.startTimeColombo ?? toColomboTimeString(job.scheduled_start);
  const nextDuration = input.durationMinutes ?? job.duration_minutes;
  const nextStartDt = colomboDateTimeToDate(nextDateColombo, nextTimeColombo);
  const nextEndDt = new Date(nextStartDt.getTime() + nextDuration * 60_000);
  const nextTitle = input.title?.trim() ?? job.title;
  const nextSubtype =
    input.serviceSubtype !== undefined
      ? input.serviceSubtype?.trim() || getDefaultSubtypeForJobType(job.job_type)
      : job.service_subtype ?? getDefaultSubtypeForJobType(job.job_type);
  const nextPriority = input.priority ?? job.priority;
  const nextPayload = input.detailsPayload ?? job.details_payload;
  const nextNotes = input.workerNotes ?? job.worker_notes;

  // Update THIS visit inside transaction (trigger validates GiST overlap on reschedule!)
  await withTransaction(async (client) => {
    if (providerChanged && nextProviderType === "PARTNER" && nextPartnerCompanyId) {
      const pcRes = await client.query<{
        status: string;
        supported_service_types: string[];
      }>(
        `SELECT status, supported_service_types FROM partner_companies WHERE id = $1`,
        [nextPartnerCompanyId]
      );
      if (pcRes.rowCount === 0) {
        throw new ApiError(404, "Partner company not found", "PARTNER_NOT_FOUND");
      }
      if (pcRes.rows[0].status !== "ACTIVE") {
        throw new ApiError(
          400,
          "Cannot transfer job to a suspended partner company",
          "PARTNER_SUSPENDED"
        );
      }
      if (
        !doesPartnerSupportService(
          pcRes.rows[0].supported_service_types,
          job.job_type,
          nextSubtype
        )
      ) {
        throw new ApiError(
          400,
          "Target partner company does not support this job's service type",
          "PARTNER_SERVICE_UNSUPPORTED"
        );
      }
    }

    let nextStatusAfterTransfer = job.status;
    if (providerChanged && !["COMPLETED", "CANCELLED"].includes(job.status)) {
      // Remove all active worker assignments from old provider; preserve all recorded work
      await client.query(`DELETE FROM job_assignments WHERE job_id = $1`, [jobId]);
      nextStatusAfterTransfer = "SCHEDULED";
    }

    await client.query(`SAVEPOINT sp_reschedule_job`);
    try {
      await client.query(
        `UPDATE jobs
            SET title = $2,
                service_subtype = $3,
                scheduled_start = $4,
                scheduled_end = $5,
                duration_minutes = $6,
                priority = $7,
                details_payload = $8::jsonb,
                worker_notes = $9,
                provider_type = $10,
                partner_company_id = $11,
                status = $12,
                is_exception = CASE WHEN plan_id IS NOT NULL AND $13::boolean THEN TRUE ELSE is_exception END,
                updated_at = NOW()
          WHERE id = $1`,
        [
          jobId,
          nextTitle,
          nextSubtype,
          nextStartDt.toISOString(),
          nextEndDt.toISOString(),
          nextDuration,
          nextPriority,
          JSON.stringify(nextPayload),
          nextNotes,
          nextProviderType,
          nextPartnerCompanyId,
          nextStatusAfterTransfer,
          scope === "THIS_VISIT",
        ]
      );
      await client.query(`RELEASE SAVEPOINT sp_reschedule_job`);
    } catch (err) {
      await client.query(`ROLLBACK TO SAVEPOINT sp_reschedule_job`);
      await client.query(`RELEASE SAVEPOINT sp_reschedule_job`);
      if (isPgExclusionViolation(err)) {
        const assignedRes = await client.query<{ user_id: string }>(
          `SELECT user_id FROM job_assignments WHERE job_id = $1`,
          [jobId]
        );
        throw await buildOverlapConflictError(
          client,
          assignedRes.rows.map((r) => r.user_id),
          nextStartDt.toISOString(),
          nextEndDt.toISOString(),
          jobId
        );
      }
      throw err;
    }

    if (input.detailsPayload) {
      await syncJobAcUnitRecordsTx(
        client,
        jobId,
        job.job_type,
        nextPayload,
        actor.id
      );
    }

    if (input.workerIds !== undefined && nextProviderType === "IN_HOUSE") {
      await replaceJobWorkersTx(client, jobId, input.workerIds, actor);
    }

    if (providerChanged) {
      await recordAuditLog(client, {
        actor,
        entityType: "JOB",
        entityId: jobId,
        action: "JOB_PROVIDER_TRANSFERRED",
        fromStatus: job.status,
        toStatus: nextStatusAfterTransfer,
        metadata: {
          jobCode: job.job_code,
          fromProviderType: job.provider_type,
          fromPartnerCompanyId: job.partner_company_id,
          toProviderType: nextProviderType,
          toPartnerCompanyId: nextPartnerCompanyId,
          reason: input.transferReason?.trim() || "Provider changed by office dispatcher",
          preservedWorkKeys: Object.keys(nextPayload ?? {}),
        },
      });

      if (job.partner_company_id) {
        await emitLiveEvent(
          client,
          "PARTNER_ACCESS_REVOKED",
          jobId,
          {
            jobId,
            jobCode: job.job_code,
            revokedPartnerCompanyId: job.partner_company_id,
            reason: input.transferReason?.trim() || "Job transferred by main office",
          },
          job.partner_company_id
        );
      }

      await emitLiveEvent(
        client,
        "JOB_TRANSFERRED",
        jobId,
        {
          jobId,
          jobCode: job.job_code,
          fromProviderType: job.provider_type,
          toProviderType: nextProviderType,
          partnerCompanyId: nextPartnerCompanyId,
          status: nextStatusAfterTransfer,
        },
        nextPartnerCompanyId
      );
    }

    await recordAuditLog(client, {
      actor,
      entityType: "JOB",
      entityId: jobId,
      action: scope === "THIS_AND_FUTURE" ? "VISIT_UPDATED_THIS_AND_FUTURE" : "VISIT_UPDATED",
      fromStatus: job.status,
      toStatus: nextStatusAfterTransfer,
      metadata: {
        scope,
        dateColombo: nextDateColombo,
        startTimeColombo: nextTimeColombo,
        durationMinutes: nextDuration,
        providerType: nextProviderType,
        partnerCompanyId: nextPartnerCompanyId,
      },
    });

    await emitLiveEvent(
      client,
      "JOB_UPDATED",
      jobId,
      {
        jobId,
        scope,
        providerType: nextProviderType,
        partnerCompanyId: nextPartnerCompanyId,
        scheduledStart: nextStartDt.toISOString(),
        scheduledEnd: nextEndDt.toISOString(),
      },
      nextPartnerCompanyId
    );
  });

  // Scope 2: THIS_AND_FUTURE — propagate to plan & future non-exception visits after this occurrence
  if (scope === "THIS_AND_FUTURE" && job.plan_id) {
    const occStr = job.original_occurrence_date
      ? typeof job.original_occurrence_date === "string"
        ? job.original_occurrence_date.slice(0, 10)
        : toColomboDateString(job.original_occurrence_date)
      : nextDateColombo;

    await updateServicePlanSettings(
      job.plan_id,
      {
        title: input.title,
        localStartTime: nextTimeColombo,
        durationMinutes: nextDuration,
        providerType: nextProviderType,
        partnerCompanyId: nextPartnerCompanyId,
        templatePayload: input.detailsPayload,
        defaultWorkerIds: input.workerIds,
        effectiveFromOccurrenceDate: occStr,
        excludeVisitIdFromPurge: jobId,
      },
      actor,
      occStr
    );
  }

  return { jobId, scopeApplied: scope };
}

/**
 * Validates and executes job status transitions, records audit trail + live SSE event,
 * supports PAUSE/RESUME, partner-admin checklist-verified completion (zero false worker hours),
 * and handles idempotent completion-based AC preventive follow-up scheduling.
 */
export async function transitionJobStatus(
  jobId: string,
  nextStatus: JobStatus,
  actor: AuthenticatedUser,
  options?: {
    cancelReason?: string;
    pauseReason?: string;
    detailsPayload?: JobDetailsPayload;
    workerNotes?: string;
    completionTimestampOverride?: Date;
  }
): Promise<{
  jobId: string;
  previousStatus: JobStatus;
  status: JobStatus;
  spawnedFollowUpJobId: string | null;
  idempotentReplay: boolean;
}> {
  return withTransaction(async (client) => {
    const jobRes = await client.query<{
      id: string;
      job_code: string;
      plan_id: string | null;
      site_id: string;
      job_type: JobType;
      provider_type: ServiceProviderType;
      partner_company_id: string | null;
      title: string;
      status: JobStatus;
      details_payload: JobDetailsPayload;
      worker_notes: string;
      actual_start_at: Date | null;
      actual_end_at: Date | null;
      paused_at: Date | null;
      total_paused_seconds: number;
    }>(`SELECT * FROM jobs WHERE id = $1 FOR UPDATE`, [jobId]);

    if (jobRes.rowCount === 0) {
      throw new ApiError(404, "Job not found", "JOB_NOT_FOUND");
    }

    const job = jobRes.rows[0];

    // Field staff permission check: MUST be assigned to this job
    if (actor.role === "CLEANER" || actor.role === "TECHNICIAN") {
      const assignCheck = await client.query(
        `SELECT 1 FROM job_assignments WHERE job_id = $1 AND user_id = $2`,
        [jobId, actor.id]
      );
      if (assignCheck.rowCount === 0) {
        throw new ApiError(
          403,
          "You can only view and update jobs assigned to you",
          "NOT_ASSIGNED_TO_JOB"
        );
      }
      if (nextStatus === "CANCELLED" || nextStatus === "SCHEDULED") {
        throw new ApiError(
          403,
          "Only office dispatchers or administrators can cancel or unassign a job",
          "FORBIDDEN_STATUS_FOR_ROLE"
        );
      }
    }

    // PARTNER_ADMIN permission check: MUST belong to job.partner_company_id
    if (actor.role === "PARTNER_ADMIN") {
      if (
        job.provider_type !== "PARTNER" ||
        !actor.partnerCompanyId ||
        job.partner_company_id !== actor.partnerCompanyId
      ) {
        throw new ApiError(
          403,
          "You can only manage jobs assigned to your partner company",
          "FORBIDDEN"
        );
      }
      if (nextStatus === "CANCELLED" || nextStatus === "SCHEDULED") {
        throw new ApiError(
          403,
          "Only the main office can cancel or transfer a job away from your partner company",
          "FORBIDDEN_STATUS_FOR_ROLE"
        );
      }
    }

    // Idempotent retry handling when already COMPLETED and re-submitting COMPLETED
    if (job.status === "COMPLETED" && nextStatus === "COMPLETED") {
      return {
        jobId,
        previousStatus: "COMPLETED",
        status: "COMPLETED",
        spawnedFollowUpJobId: null,
        idempotentReplay: true,
      };
    }

    const allowed = ALLOWED_TRANSITIONS[job.status] ?? [];
    const adminOrPartnerCanComplete =
      (actor.role === "PARTNER_ADMIN" ||
        actor.role === "ADMIN" ||
        actor.role === "DISPATCHER") &&
      nextStatus === "COMPLETED" &&
      ["SCHEDULED", "ASSIGNED", "ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(
        job.status
      );

    if (!allowed.includes(nextStatus) && !adminOrPartnerCanComplete) {
      throw new ApiError(
        400,
        nextStatus === "COMPLETED" &&
          (actor.role === "CLEANER" || actor.role === "TECHNICIAN")
          ? "Start the job and finish your work before marking it complete."
          : `Invalid status transition from '${job.status}' to '${nextStatus}'`,
        "INVALID_STATUS_TRANSITION"
      );
    }

    if (nextStatus === "CANCELLED") {
      const reason = options?.cancelReason?.trim();
      if (!reason) {
        throw new ApiError(
          400,
          "A cancellation reason is required when cancelling a job",
          "CANCEL_REASON_REQUIRED"
        );
      }
    }

    if (nextStatus === "PAUSED") {
      const reason = options?.pauseReason?.trim();
      if (!reason) {
        throw new ApiError(
          400,
          "Please enter a reason to postpone this job",
          "PAUSE_REASON_REQUIRED"
        );
      }
    }

    const nowDt = options?.completionTimestampOverride ?? new Date();
    const mergedPayload = options?.detailsPayload ?? job.details_payload;
    const mergedNotes =
      options?.workerNotes !== undefined
        ? options.workerNotes
        : job.worker_notes;

    // When a PARTNER_ADMIN closes a job, enforce mandatory checklist completion and record zero worker hours
    const isPartnerAdminClose =
      actor.role === "PARTNER_ADMIN" && nextStatus === "COMPLETED";

    if (isPartnerAdminClose) {
      const checklist = Array.isArray(mergedPayload?.checklist)
        ? mergedPayload.checklist
        : [];
      const incompleteRequired = checklist.filter(
        (item) => item.required !== false && !item.completed
      );
      if (incompleteRequired.length > 0) {
        throw new ApiError(
          400,
          `Complete all mandatory checklist items before marking the job complete (${incompleteRequired.length} remaining).`,
          "MANDATORY_CHECKLIST_INCOMPLETE"
        );
      }
    }

    const actualStartIso = isPartnerAdminClose
      ? job.actual_start_at
        ? new Date(job.actual_start_at).toISOString()
        : null
      : nextStatus === "IN_PROGRESS" || nextStatus === "COMPLETED"
      ? (job.actual_start_at
          ? new Date(job.actual_start_at)
          : nowDt
        ).toISOString()
      : job.actual_start_at
      ? new Date(job.actual_start_at).toISOString()
      : null;

    const actualEndIso =
      nextStatus === "COMPLETED"
        ? nowDt.toISOString()
        : job.actual_end_at
        ? new Date(job.actual_end_at).toISOString()
        : null;

    let nextTotalPausedSeconds = Number(job.total_paused_seconds ?? 0);
    if (job.status === "PAUSED" && job.paused_at) {
      const added = Math.max(
        0,
        Math.round(
          (nowDt.getTime() - new Date(job.paused_at).getTime()) / 1000
        )
      );
      nextTotalPausedSeconds += added;
    }

    const nextPausedAtIso =
      nextStatus === "PAUSED" ? nowDt.toISOString() : null;
    const nextPauseReason =
      nextStatus === "PAUSED" ? options?.pauseReason?.trim() ?? "" : "";

    await client.query(
      `UPDATE jobs
          SET status = $2::varchar,
              cancel_reason = CASE WHEN $2::varchar = 'CANCELLED' THEN $3 ELSE cancel_reason END,
              details_payload = $4::jsonb,
              worker_notes = $5,
              actual_start_at = $6::timestamptz,
              actual_end_at = $7::timestamptz,
              completed_by = CASE WHEN $2::varchar = 'COMPLETED' THEN $8::uuid ELSE completed_by END,
              completed_by_role = CASE WHEN $2::varchar = 'COMPLETED' THEN $9::varchar ELSE completed_by_role END,
              no_worker_hours_awarded = CASE WHEN $2::varchar = 'COMPLETED' THEN $10::boolean ELSE no_worker_hours_awarded END,
              paused_at = $11::timestamptz,
              pause_reason = $12,
              total_paused_seconds = $13,
              updated_at = NOW()
        WHERE id = $1`,
      [
        jobId,
        nextStatus,
        options?.cancelReason?.trim() ?? null,
        JSON.stringify(mergedPayload),
        mergedNotes,
        actualStartIso,
        actualEndIso,
        actor.id,
        actor.role,
        isPartnerAdminClose,
        nextPausedAtIso,
        nextPauseReason,
        nextTotalPausedSeconds,
      ]
    );

    await syncJobAcUnitRecordsTx(
      client,
      jobId,
      job.job_type,
      mergedPayload,
      actor.id
    );

    // If COMPLETED and linked to an ACTIVE COMPLETION_BASED AC Preventive plan,
    // spawn strictly ONE next visit anchored to the actual completion date in Asia/Colombo.
    let spawnedFollowUpJobId: string | null = null;
    if (nextStatus === "COMPLETED" && job.plan_id) {
      const planRes = await client.query<{
        id: string;
        title: string;
        site_id: string;
        job_type: "CLEANING" | "AC_PREVENTIVE";
        service_subtype: string | null;
        provider_type: ServiceProviderType;
        partner_company_id: string | null;
        scheduling_mode: string;
        frequency: PlanFrequency;
        weekdays: number[];
        end_date: Date | string | null;
        local_start_time: string;
        duration_minutes: number;
        template_payload: JobDetailsPayload;
        default_worker_ids: string[];
        status: string;
      }>(`SELECT * FROM service_plans WHERE id = $1 FOR UPDATE`, [job.plan_id]);

      if ((planRes.rowCount ?? 0) > 0) {
        const plan = planRes.rows[0];
        if (
          plan.status === "ACTIVE" &&
          plan.scheduling_mode === "COMPLETION_BASED"
        ) {
          const existingOpen = await client.query<{ id: string }>(
            `SELECT id
               FROM jobs
              WHERE plan_id = $1
                AND status NOT IN ('COMPLETED', 'CANCELLED')
              LIMIT 1`,
            [plan.id]
          );

          if (existingOpen.rowCount === 0) {
            const actualCompletionDateColombo = toColomboDateString(nowDt);
            const nextOccDate = computeNextCompletionBasedDate(
              actualCompletionDateColombo,
              plan.frequency,
              plan.weekdays ?? []
            );
            const endDateStr = plan.end_date
              ? typeof plan.end_date === "string"
                ? plan.end_date.slice(0, 10)
                : toColomboDateString(plan.end_date)
              : null;

            if (!endDateStr || nextOccDate <= endDateStr) {
              const nextStartDt = colomboDateTimeToDate(
                nextOccDate,
                plan.local_start_time
              );
              const nextEndDt = new Date(
                nextStartDt.getTime() + Number(plan.duration_minutes) * 60_000
              );

              await client.query(`SAVEPOINT sp_spawn_completion_visit`);
              try {
                const followIns = await client.query<{ id: string }>(
                  `INSERT INTO jobs (
                     plan_id, original_occurrence_date, completion_source_job_id,
                     scheduling_mode_snapshot, site_id, job_type, service_subtype, is_manual, title,
                     scheduled_start, scheduled_end, duration_minutes,
                     status, details_payload, provider_type, partner_company_id, created_by
                   ) VALUES (
                     $1, $2::date, $3,
                     'COMPLETION_BASED', $4, $5, $6, FALSE, $7,
                     $8, $9, $10,
                     'SCHEDULED', $11::jsonb, $12, $13, $14
                   )
                   ON CONFLICT DO NOTHING
                   RETURNING id`,
                  [
                    plan.id,
                    nextOccDate,
                    jobId,
                    plan.site_id,
                    plan.job_type,
                    plan.service_subtype ?? getDefaultSubtypeForJobType(plan.job_type),
                    plan.title,
                    nextStartDt.toISOString(),
                    nextEndDt.toISOString(),
                    plan.duration_minutes,
                    JSON.stringify(plan.template_payload ?? {}),
                    plan.provider_type ?? "IN_HOUSE",
                    plan.partner_company_id ?? null,
                    actor.id,
                  ]
                );
                await client.query(`RELEASE SAVEPOINT sp_spawn_completion_visit`);

                if ((followIns.rowCount ?? 0) > 0) {
                  spawnedFollowUpJobId = followIns.rows[0].id;
                  await syncJobAcUnitRecordsTx(
                    client,
                    spawnedFollowUpJobId,
                    plan.job_type,
                    plan.template_payload ?? {},
                    actor.id
                  );

                  if (plan.provider_type !== "PARTNER") {
                    for (const wId of plan.default_worker_ids ?? []) {
                      await client.query(`SAVEPOINT sp_follow_worker`);
                      try {
                        await client.query(
                          `INSERT INTO job_assignments (
                             job_id, user_id, scheduled_start, scheduled_end, is_active_slot, assigned_by
                           ) VALUES ($1, $2, $3, $4, TRUE, $5)
                           ON CONFLICT DO NOTHING`,
                          [
                            spawnedFollowUpJobId,
                            wId,
                            nextStartDt.toISOString(),
                            nextEndDt.toISOString(),
                            actor.id,
                          ]
                        );
                        await client.query(`RELEASE SAVEPOINT sp_follow_worker`);
                        await client.query(
                          `UPDATE jobs SET status = 'ASSIGNED' WHERE id = $1 AND status = 'SCHEDULED'`,
                          [spawnedFollowUpJobId]
                        );
                      } catch {
                        await client.query(`ROLLBACK TO SAVEPOINT sp_follow_worker`);
                        await client.query(`RELEASE SAVEPOINT sp_follow_worker`);
                      }
                    }
                  }
                }
              } catch {
                await client.query(`ROLLBACK TO SAVEPOINT sp_spawn_completion_visit`);
                await client.query(`RELEASE SAVEPOINT sp_spawn_completion_visit`);
              }
            }
          }
        }
      }
    }

    await recordAuditLog(client, {
      actor,
      entityType: "JOB",
      entityId: jobId,
      action: isPartnerAdminClose
        ? "JOB_COMPLETED_BY_PARTNER_ADMIN"
        : "JOB_STATUS_CHANGED",
      fromStatus: job.status,
      toStatus: nextStatus,
      metadata: {
        jobCode: job.job_code,
        providerType: job.provider_type,
        partnerCompanyId: job.partner_company_id,
        noWorkerHoursAwarded: isPartnerAdminClose,
        pauseReason: nextStatus === "PAUSED" ? nextPauseReason : undefined,
        cancelReason: options?.cancelReason ?? undefined,
        spawnedFollowUpJobId,
      },
    });

    await emitLiveEvent(
      client,
      "JOB_STATUS_CHANGED",
      jobId,
      {
        jobId,
        jobCode: job.job_code,
        title: job.title,
        jobType: job.job_type,
        providerType: job.provider_type,
        partnerCompanyId: job.partner_company_id,
        fromStatus: job.status,
        toStatus: nextStatus,
        actorName: actor.fullName,
        actorRole: actor.role,
        noWorkerHoursAwarded: isPartnerAdminClose,
        actualStartAt: actualStartIso,
        actualEndAt: actualEndIso,
        spawnedFollowUpJobId,
        timestamp: nowDt.toISOString(),
      },
      job.partner_company_id
    );

    return {
      jobId,
      previousStatus: job.status,
      status: nextStatus,
      spawnedFollowUpJobId,
      idempotentReplay: false,
    };
  });
}

/**
 * Updates checklist items, AC checks, repair diagnosis/parts, or notes on a job
 * without changing status (requires server confirmation).
 */
export async function saveJobWorkProgress(
  jobId: string,
  actor: AuthenticatedUser,
  patch: {
    detailsPayload?: JobDetailsPayload;
    workerNotes?: string;
  }
): Promise<{ updatedAtIso: string }> {
  return withTransaction(async (client) => {
    const jobRes = await client.query<{
      id: string;
      job_code: string;
      job_type: JobType;
      provider_type: ServiceProviderType;
      partner_company_id: string | null;
      status: JobStatus;
      details_payload: JobDetailsPayload;
      worker_notes: string;
    }>(`SELECT * FROM jobs WHERE id = $1 FOR UPDATE`, [jobId]);

    if (jobRes.rowCount === 0) {
      throw new ApiError(404, "Job not found", "JOB_NOT_FOUND");
    }
    const job = jobRes.rows[0];

    if (actor.role === "CLEANER" || actor.role === "TECHNICIAN") {
      const assignCheck = await client.query(
        `SELECT 1 FROM job_assignments WHERE job_id = $1 AND user_id = $2`,
        [jobId, actor.id]
      );
      if (assignCheck.rowCount === 0) {
        throw new ApiError(
          403,
          "You can only update jobs assigned to you",
          "NOT_ASSIGNED_TO_JOB"
        );
      }
    } else if (actor.role === "PARTNER_ADMIN") {
      if (
        job.provider_type !== "PARTNER" ||
        !actor.partnerCompanyId ||
        job.partner_company_id !== actor.partnerCompanyId
      ) {
        throw new ApiError(
          403,
          "You can only update jobs assigned to your partner company",
          "FORBIDDEN"
        );
      }
    }

    if (job.status === "CANCELLED") {
      throw new ApiError(400, "Cannot edit a cancelled job", "JOB_CANCELLED");
    }

    const nextPayload: JobDetailsPayload = {
      ...job.details_payload,
      ...(patch.detailsPayload ?? {}),
    };
    const nextNotes =
      patch.workerNotes !== undefined ? patch.workerNotes : job.worker_notes;

    const upd = await client.query<{ updated_at: Date }>(
      `UPDATE jobs
          SET details_payload = $2::jsonb,
              worker_notes = $3,
              updated_at = NOW()
        WHERE id = $1
        RETURNING updated_at`,
      [jobId, JSON.stringify(nextPayload), nextNotes]
    );

    await syncJobAcUnitRecordsTx(
      client,
      jobId,
      job.job_type,
      nextPayload,
      actor.id
    );

    await recordAuditLog(client, {
      actor,
      entityType: "JOB",
      entityId: jobId,
      action: "JOB_CHECKLIST_OR_NOTES_SAVED",
      fromStatus: job.status,
      toStatus: job.status,
      metadata: {
        jobCode: job.job_code,
        providerType: job.provider_type,
        partnerCompanyId: job.partner_company_id,
      },
    });

    await emitLiveEvent(
      client,
      "JOB_PROGRESS_SAVED",
      jobId,
      {
        jobId,
        jobCode: job.job_code,
        providerType: job.provider_type,
        partnerCompanyId: job.partner_company_id,
        actorName: actor.fullName,
        status: job.status,
      },
      job.partner_company_id
    );

    return { updatedAtIso: new Date(upd.rows[0].updated_at).toISOString() };
  });
}
