import { PoolClient } from "pg";
import { emitLiveEvent, recordAuditLog } from "./audit";
import { query, withTransaction } from "./db";
import { getEnv } from "./env";
import { generateOccurrenceDates, previewNextOccurrences } from "./recurrence";
import {
  addCalendarDays,
  colomboDateTimeToDate,
  parseLocalDate,
  toColomboDateString,
} from "./timezone";
import {
  AuthenticatedUser,
  JobDetailsPayload,
  PlanFrequency,
  PlanStatus,
  SchedulingMode,
  ServiceProviderType,
} from "./types";

import { ApiError } from "./auth";
import { doesPartnerSupportService } from "./partners";
import { getDefaultSubtypeForJobType } from "./service-catalog";

export interface ServicePlanInput {
  title: string;
  siteId: string;
  jobType: "CLEANING" | "AC_PREVENTIVE";
  serviceSubtype?: string | null;
  providerType?: ServiceProviderType;
  partnerCompanyId?: string | null;
  schedulingMode?: SchedulingMode;
  frequency: PlanFrequency;
  weekdays?: number[];
  startDate: string; // YYYY-MM-DD
  endDate?: string | null;
  localStartTime: string; // HH:mm
  durationMinutes: number;
  rollingWindowDays?: number;
  templatePayload?: JobDetailsPayload;
  defaultWorkerIds?: string[];
  status?: PlanStatus;
}

export interface ServicePlanRow {
  id: string;
  title: string;
  site_id: string;
  job_type: "CLEANING" | "AC_PREVENTIVE";
  service_subtype: string | null;
  provider_type: ServiceProviderType;
  partner_company_id: string | null;
  scheduling_mode: SchedulingMode;
  frequency: PlanFrequency;
  weekdays: number[];
  anchor_day_of_month: number;
  start_date: string;
  effective_from_date: string;
  end_date: string | null;
  local_start_time: string;
  duration_minutes: number;
  rolling_window_days: number;
  template_payload: JobDetailsPayload;
  default_worker_ids: string[];
  status: PlanStatus;
}

function normalizeDateColumn(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val.slice(0, 10);
  if (val instanceof Date) {
    // pg DATE comes back at local midnight; format YYYY-MM-DD in Asia/Colombo
    return toColomboDateString(val);
  }
  return String(val).slice(0, 10);
}

export function hydratePlanRow(raw: Record<string, unknown>): ServicePlanRow {
  const jobType = raw.job_type as "CLEANING" | "AC_PREVENTIVE";
  return {
    id: String(raw.id),
    title: String(raw.title),
    site_id: String(raw.site_id),
    job_type: jobType,
    service_subtype: raw.service_subtype
      ? String(raw.service_subtype)
      : getDefaultSubtypeForJobType(jobType),
    provider_type:
      (raw.provider_type as ServiceProviderType) ?? "IN_HOUSE",
    partner_company_id: raw.partner_company_id
      ? String(raw.partner_company_id)
      : null,
    scheduling_mode: raw.scheduling_mode as SchedulingMode,
    frequency: raw.frequency as PlanFrequency,
    weekdays: Array.isArray(raw.weekdays) ? raw.weekdays.map(Number) : [],
    anchor_day_of_month: Number(raw.anchor_day_of_month),
    start_date: normalizeDateColumn(raw.start_date),
    effective_from_date: normalizeDateColumn(raw.effective_from_date),
    end_date: raw.end_date ? normalizeDateColumn(raw.end_date) : null,
    local_start_time: String(raw.local_start_time),
    duration_minutes: Number(raw.duration_minutes),
    rolling_window_days: Number(raw.rolling_window_days),
    template_payload: (raw.template_payload ?? {}) as JobDetailsPayload,
    default_worker_ids: Array.isArray(raw.default_worker_ids)
      ? raw.default_worker_ids.map(String)
      : [],
    status: raw.status as PlanStatus,
  };
}

async function tryAssignDefaultWorkersBestEffort(
  client: PoolClient,
  jobId: string,
  scheduledStartIso: string,
  scheduledEndIso: string,
  workerIds: string[],
  assignedBy?: string | null
): Promise<number> {
  let assignedCount = 0;
  for (let i = 0; i < workerIds.length; i++) {
    const workerId = workerIds[i];
    const sp = `sp_assign_default_${i}`;
    await client.query(`SAVEPOINT ${sp}`);
    try {
      await client.query(
        `INSERT INTO job_assignments (
           job_id, user_id, scheduled_start, scheduled_end, is_active_slot, assigned_by
         ) VALUES ($1, $2, $3, $4, TRUE, $5)
         ON CONFLICT (job_id, user_id) DO NOTHING`,
        [
          jobId,
          workerId,
          scheduledStartIso,
          scheduledEndIso,
          assignedBy ?? null,
        ]
      );
      await client.query(`RELEASE SAVEPOINT ${sp}`);
      assignedCount++;
    } catch {
      await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
      await client.query(`RELEASE SAVEPOINT ${sp}`);
    }
  }

  if (assignedCount > 0) {
    await client.query(
      `UPDATE jobs SET status = 'ASSIGNED' WHERE id = $1 AND status = 'SCHEDULED'`,
      [jobId]
    );
  }
  return assignedCount;
}

async function syncInitialJobAcUnits(
  client: PoolClient,
  jobId: string,
  payload: JobDetailsPayload
) {
  const unitIds = payload.acUnitIds ?? [];
  for (const unitId of unitIds) {
    const checks = payload.equipmentChecks?.[unitId] ?? [];
    await client.query(
      `INSERT INTO job_ac_units (job_id, ac_unit_id, service_checks)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (job_id, ac_unit_id) DO NOTHING`,
      [jobId, unitId, JSON.stringify(checks)]
    );
  }
}

/**
 * Generates visits for a single plan within its rolling window (defaulting to 90 days).
 * Safe under retries, edits, and concurrent background workers via UNIQUE(plan_id, original_occurrence_date)
 * and idx_one_open_completion_visit_per_plan.
 */
export async function generateVisitsForPlanTx(
  client: PoolClient,
  planId: string,
  options?: {
    windowDaysOverride?: number;
    referenceDateColombo?: string;
    actorId?: string | null;
  }
): Promise<{ createdJobIds: string[]; datesChecked: number }> {
  const planRes = await client.query(
    `SELECT * FROM service_plans WHERE id = $1 FOR UPDATE`,
    [planId]
  );
  if (planRes.rowCount === 0) {
    return { createdJobIds: [], datesChecked: 0 };
  }

  const plan = hydratePlanRow(planRes.rows[0]);
  if (plan.status !== "ACTIVE") {
    return { createdJobIds: [], datesChecked: 0 };
  }

  const todayColombo =
    options?.referenceDateColombo ?? toColomboDateString(new Date());

  if (plan.end_date && plan.end_date < todayColombo && plan.end_date < plan.start_date) {
    return { createdJobIds: [], datesChecked: 0 };
  }

  const createdJobIds: string[] = [];

  // Mode A: COMPLETION_BASED (AC Preventive Service — strictly ONE open next visit per plan)
  if (plan.scheduling_mode === "COMPLETION_BASED") {
    const openRes = await client.query<{ id: string }>(
      `SELECT id
         FROM jobs
        WHERE plan_id = $1
          AND status NOT IN ('COMPLETED', 'CANCELLED')
        LIMIT 1`,
      [plan.id]
    );
    if ((openRes.rowCount ?? 0) > 0) {
      return { createdJobIds: [], datesChecked: 1 };
    }

    // Only seed the initial visit if NO visits have ever been completed yet for this plan
    // (subsequent visits are spawned strictly from actual completion dates)
    const completedRes = await client.query<{ id: string }>(
      `SELECT id FROM jobs WHERE plan_id = $1 AND status = 'COMPLETED' LIMIT 1`,
      [plan.id]
    );
    if ((completedRes.rowCount ?? 0) > 0) {
      return { createdJobIds: [], datesChecked: 1 };
    }

    const seedDate =
      plan.effective_from_date > plan.start_date
        ? plan.effective_from_date
        : plan.start_date;
    if (plan.end_date && seedDate > plan.end_date) {
      return { createdJobIds: [], datesChecked: 1 };
    }

    const startDt = colomboDateTimeToDate(seedDate, plan.local_start_time);
    const endDt = new Date(
      startDt.getTime() + plan.duration_minutes * 60_000
    );

    const ins = await client.query<{ id: string }>(
      `INSERT INTO jobs (
         plan_id, original_occurrence_date, scheduling_mode_snapshot,
         site_id, job_type, service_subtype, is_manual, title, scheduled_start, scheduled_end,
         duration_minutes, status, details_payload, provider_type, partner_company_id, created_by
       ) VALUES (
         $1, $2::date, 'COMPLETION_BASED',
         $3, $4, $5, FALSE, $6, $7, $8,
         $9, 'SCHEDULED', $10::jsonb, $11, $12, $13
       )
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        plan.id,
        seedDate,
        plan.site_id,
        plan.job_type,
        plan.service_subtype ?? getDefaultSubtypeForJobType(plan.job_type),
        plan.title,
        startDt.toISOString(),
        endDt.toISOString(),
        plan.duration_minutes,
        JSON.stringify(plan.template_payload ?? {}),
        plan.provider_type,
        plan.partner_company_id,
        options?.actorId ?? null,
      ]
    );

    if ((ins.rowCount ?? 0) > 0) {
      const jobId = ins.rows[0].id;
      createdJobIds.push(jobId);
      await syncInitialJobAcUnits(client, jobId, plan.template_payload);
      if (
        plan.provider_type === "IN_HOUSE" &&
        plan.default_worker_ids.length > 0
      ) {
        await tryAssignDefaultWorkersBestEffort(
          client,
          jobId,
          startDt.toISOString(),
          endDt.toISOString(),
          plan.default_worker_ids,
          options?.actorId
        );
      }
    }

    return { createdJobIds, datesChecked: 1 };
  }

  // Mode B: FIXED_CALENDAR — Rolling window generation
  const windowDays =
    options?.windowDaysOverride ??
    plan.rolling_window_days ??
    getEnv().RECURRING_WINDOW_DAYS;
  const horizonBase =
    plan.start_date > todayColombo ? plan.start_date : todayColombo;
  const windowEndDate = addCalendarDays(horizonBase, windowDays);
  const windowStartDate =
    plan.effective_from_date > plan.start_date
      ? plan.effective_from_date
      : plan.start_date;

  const occurrenceDates = generateOccurrenceDates(
    {
      frequency: plan.frequency,
      startDate: plan.start_date,
      effectiveFromDate: plan.effective_from_date,
      endDate: plan.end_date,
      weekdays: plan.weekdays,
      anchorDayOfMonth: plan.anchor_day_of_month,
      localStartTime: plan.local_start_time,
      durationMinutes: plan.duration_minutes,
    },
    {
      windowStartDate,
      windowEndDate,
      maxCount: 750,
    }
  );

  for (const occDate of occurrenceDates) {
    const startDt = colomboDateTimeToDate(occDate, plan.local_start_time);
    const endDt = new Date(
      startDt.getTime() + plan.duration_minutes * 60_000
    );

    const ins = await client.query<{ id: string }>(
      `INSERT INTO jobs (
         plan_id, original_occurrence_date, scheduling_mode_snapshot,
         site_id, job_type, service_subtype, is_manual, title, scheduled_start, scheduled_end,
         duration_minutes, status, details_payload, provider_type, partner_company_id, created_by
       ) VALUES (
         $1, $2::date, 'FIXED_CALENDAR',
         $3, $4, $5, FALSE, $6, $7, $8,
         $9, 'SCHEDULED', $10::jsonb, $11, $12, $13
       )
       ON CONFLICT (plan_id, original_occurrence_date) DO NOTHING
       RETURNING id`,
      [
        plan.id,
        occDate,
        plan.site_id,
        plan.job_type,
        plan.service_subtype ?? getDefaultSubtypeForJobType(plan.job_type),
        plan.title,
        startDt.toISOString(),
        endDt.toISOString(),
        plan.duration_minutes,
        JSON.stringify(plan.template_payload ?? {}),
        plan.provider_type,
        plan.partner_company_id,
        options?.actorId ?? null,
      ]
    );

    if ((ins.rowCount ?? 0) > 0) {
      const jobId = ins.rows[0].id;
      createdJobIds.push(jobId);
      await syncInitialJobAcUnits(client, jobId, plan.template_payload);
      if (
        plan.provider_type === "IN_HOUSE" &&
        plan.default_worker_ids.length > 0
      ) {
        await tryAssignDefaultWorkersBestEffort(
          client,
          jobId,
          startDt.toISOString(),
          endDt.toISOString(),
          plan.default_worker_ids,
          options?.actorId
        );
      }
    }
  }

  return { createdJobIds, datesChecked: occurrenceDates.length };
}

export async function createServicePlan(
  input: ServicePlanInput,
  actor?: AuthenticatedUser | null,
  referenceDateColombo?: string
): Promise<{
  plan: ServicePlanRow;
  generatedVisitCount: number;
  preview: ReturnType<typeof previewNextOccurrences>;
}> {
  const parsedStart = parseLocalDate(input.startDate);
  const schedulingMode: SchedulingMode =
    input.schedulingMode ?? "FIXED_CALENDAR";
  if (schedulingMode === "COMPLETION_BASED" && input.jobType !== "AC_PREVENTIVE") {
    throw new Error(
      "Completion-based scheduling is available only for AC Preventive Service plans"
    );
  }
  if (input.endDate && input.endDate < input.startDate) {
    throw new Error("Plan end date cannot be earlier than start date");
  }

  const anchorDay = parsedStart.day;
  const weekdays =
    input.frequency === "SELECTED_WEEKDAYS"
      ? Array.from(new Set(input.weekdays ?? [])).sort((a, b) => a - b)
      : [];

  const preview = previewNextOccurrences(
    {
      frequency: input.frequency,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      weekdays,
      anchorDayOfMonth: anchorDay,
      localStartTime: input.localStartTime,
      durationMinutes: input.durationMinutes,
    },
    5
  );

  const providerType: ServiceProviderType = input.providerType ?? "IN_HOUSE";
  const partnerCompanyId =
    providerType === "PARTNER" ? input.partnerCompanyId ?? null : null;
  if (providerType === "PARTNER" && !partnerCompanyId) {
    throw new ApiError(
      400,
      "Select an active partner company for outsourced recurring plans",
      "PARTNER_REQUIRED"
    );
  }

  return withTransaction(async (client) => {
    const resolvedSubtype =
      input.serviceSubtype?.trim() || getDefaultSubtypeForJobType(input.jobType);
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
          "Suspended partner companies cannot be assigned recurring plans",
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

    const res = await client.query(
      `INSERT INTO service_plans (
         title, site_id, job_type, service_subtype, provider_type, partner_company_id,
         scheduling_mode, frequency, weekdays,
         anchor_day_of_month, start_date, effective_from_date, end_date,
         local_start_time, duration_minutes, rolling_window_days,
         template_payload, default_worker_ids, status, created_by
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9::int[],
         $10, $11::date, $11::date, $12::date,
         $13, $14, $15,
         $16::jsonb, $17::uuid[], $18, $19
       )
       RETURNING *`,
      [
        input.title.trim(),
        input.siteId,
        input.jobType,
        resolvedSubtype,
        providerType,
        partnerCompanyId,
        schedulingMode,
        input.frequency,
        weekdays,
        anchorDay,
        input.startDate,
        input.endDate ?? null,
        input.localStartTime,
        input.durationMinutes,
        input.rollingWindowDays ?? getEnv().RECURRING_WINDOW_DAYS,
        JSON.stringify(input.templatePayload ?? {}),
        providerType === "IN_HOUSE" ? input.defaultWorkerIds ?? [] : [],
        input.status ?? "ACTIVE",
        actor?.id ?? null,
      ]
    );

    const plan = hydratePlanRow(res.rows[0]);
    const gen = await generateVisitsForPlanTx(client, plan.id, {
      referenceDateColombo,
      actorId: actor?.id ?? null,
    });

    await recordAuditLog(client, {
      actor,
      entityType: "SERVICE_PLAN",
      entityId: plan.id,
      action: "PLAN_CREATED",
      toStatus: plan.status,
      metadata: {
        title: plan.title,
        frequency: plan.frequency,
        schedulingMode: plan.scheduling_mode,
        providerType,
        partnerCompanyId,
        generatedVisits: gen.createdJobIds.length,
      },
    });

    await emitLiveEvent(
      client,
      "PLAN_UPDATED",
      null,
      {
        planId: plan.id,
        providerType,
        partnerCompanyId,
        generatedVisits: gen.createdJobIds.length,
      },
      partnerCompanyId
    );

    return {
      plan,
      generatedVisitCount: gen.createdJobIds.length,
      preview,
    };
  });
}

export async function updateServicePlanSettings(
  planId: string,
  patch: Partial<ServicePlanInput> & {
    effectiveFromOccurrenceDate?: string;
    excludeVisitIdFromPurge?: string;
  },
  actor?: AuthenticatedUser | null,
  referenceDateColombo?: string
): Promise<{ plan: ServicePlanRow; regeneratedCount: number }> {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM service_plans WHERE id = $1 FOR UPDATE`,
      [planId]
    );
    if (existingRes.rowCount === 0) {
      throw new Error("Service plan not found");
    }
    const current = hydratePlanRow(existingRes.rows[0]);

    const nextStartDate = patch.startDate ?? current.start_date;
    const nextAnchorDay = patch.startDate
      ? parseLocalDate(nextStartDate).day
      : current.anchor_day_of_month;
    const nextFrequency = patch.frequency ?? current.frequency;
    const nextWeekdays =
      nextFrequency === "SELECTED_WEEKDAYS"
        ? Array.from(
            new Set(patch.weekdays ?? current.weekdays)
          ).sort((a, b) => a - b)
        : [];
    const nextStatus = patch.status ?? current.status;
    const nextMode = patch.schedulingMode ?? current.scheduling_mode;
    const nextEffectiveFrom =
      patch.effectiveFromOccurrenceDate ??
      (patch.startDate && patch.startDate > current.effective_from_date
        ? patch.startDate
        : current.effective_from_date);

    const nextProviderType: ServiceProviderType =
      patch.providerType ?? current.provider_type;
    const nextPartnerCompanyId =
      nextProviderType === "PARTNER"
        ? patch.partnerCompanyId !== undefined
          ? patch.partnerCompanyId
          : current.partner_company_id
        : null;

    if (nextProviderType === "PARTNER" && !nextPartnerCompanyId) {
      throw new ApiError(
        400,
        "Partner company ID is required when providerType is PARTNER",
        "PARTNER_REQUIRED"
      );
    }

    const updRes = await client.query(
      `UPDATE service_plans
          SET title = $2,
              service_subtype = $3,
              scheduling_mode = $4,
              frequency = $5,
              weekdays = $6::int[],
              anchor_day_of_month = $7,
              start_date = $8::date,
              effective_from_date = $9::date,
              end_date = $10::date,
              local_start_time = $11,
              duration_minutes = $12,
              rolling_window_days = $13,
              template_payload = $14::jsonb,
              default_worker_ids = $15::uuid[],
              status = $16,
              provider_type = $17,
              partner_company_id = $18,
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [
        planId,
        patch.title?.trim() ?? current.title,
        patch.serviceSubtype !== undefined
          ? patch.serviceSubtype?.trim() || getDefaultSubtypeForJobType(current.job_type)
          : current.service_subtype,
        nextMode,
        nextFrequency,
        nextWeekdays,
        nextAnchorDay,
        nextStartDate,
        nextEffectiveFrom,
        patch.endDate !== undefined ? patch.endDate : current.end_date,
        patch.localStartTime ?? current.local_start_time,
        patch.durationMinutes ?? current.duration_minutes,
        patch.rollingWindowDays ?? current.rolling_window_days,
        JSON.stringify(patch.templatePayload ?? current.template_payload),
        nextProviderType === "IN_HOUSE"
          ? patch.defaultWorkerIds ?? current.default_worker_ids
          : [],
        nextStatus,
        nextProviderType,
        nextPartnerCompanyId,
      ]
    );

    const updatedPlan = hydratePlanRow(updRes.rows[0]);
    const cutoffDate =
      patch.effectiveFromOccurrenceDate ??
      referenceDateColombo ??
      toColomboDateString(new Date());

    // Remove ONLY unstarted, non-exception, non-skipped future visits >= cutoffDate
    // Per-visit exceptions (is_exception = TRUE), skipped visits (is_skipped = TRUE),
    // and in-progress / completed visits in history are 100% preserved!
    await client.query(
      `DELETE FROM jobs
        WHERE plan_id = $1
          AND is_exception = FALSE
          AND is_skipped = FALSE
          AND status IN ('SCHEDULED', 'ASSIGNED')
          AND original_occurrence_date >= $2::date
          AND ($3::uuid IS NULL OR id <> $3::uuid)`,
      [planId, cutoffDate, patch.excludeVisitIdFromPurge ?? null]
    );

    let regeneratedCount = 0;
    if (updatedPlan.status === "ACTIVE") {
      const gen = await generateVisitsForPlanTx(client, planId, {
        referenceDateColombo: cutoffDate,
        actorId: actor?.id ?? null,
      });
      regeneratedCount = gen.createdJobIds.length;
    }

    await recordAuditLog(client, {
      actor,
      entityType: "SERVICE_PLAN",
      entityId: planId,
      action:
        current.status !== updatedPlan.status
          ? `PLAN_STATUS_${updatedPlan.status}`
          : "PLAN_SETTINGS_UPDATED",
      fromStatus: current.status,
      toStatus: updatedPlan.status,
      metadata: {
        regeneratedCount,
        cutoffDate,
      },
    });

    await emitLiveEvent(client, "PLAN_UPDATED", null, {
      planId,
      status: updatedPlan.status,
      regeneratedCount,
    });

    return { plan: updatedPlan, regeneratedCount };
  });
}

export async function generateAllActivePlanVisits(
  windowDaysOverride?: number,
  referenceDateColombo?: string
): Promise<{ plansProcessed: number; visitsCreated: number }> {
  const activePlans = await query<{ id: string }>(
    `SELECT id FROM service_plans WHERE status = 'ACTIVE' ORDER BY created_at ASC`
  );

  let visitsCreated = 0;
  for (const row of activePlans.rows) {
    const gen = await withTransaction((client) =>
      generateVisitsForPlanTx(client, row.id, {
        windowDaysOverride,
        referenceDateColombo,
      })
    );
    visitsCreated += gen.createdJobIds.length;
  }

  return {
    plansProcessed: activePlans.rowCount ?? 0,
    visitsCreated,
  };
}
