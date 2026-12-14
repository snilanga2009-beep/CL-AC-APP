import { PoolClient } from "pg";
import { recordAuditLog } from "./audit";
import { query, withTransaction } from "./db";
import { AuthenticatedUser } from "./types";

export type BackupPeriod =
  | "1_WEEK"
  | "1_MONTH"
  | "3_MONTHS"
  | "6_MONTHS"
  | "1_YEAR"
  | "ALL";

export type RestoreMode = "REPLACE" | "MERGE";

export const BACKUP_PERIOD_META: Record<
  BackupPeriod,
  { label: string; days: number | null; description: string }
> = {
  "1_WEEK": {
    label: "Last 1 Week (7 Days)",
    days: 7,
    description: "All core master data + jobs, invoices, and logs from the past 7 days",
  },
  "1_MONTH": {
    label: "Last 1 Month (30 Days)",
    days: 30,
    description: "All core master data + jobs, invoices, and logs from the past 30 days",
  },
  "3_MONTHS": {
    label: "Last 3 Months (90 Days)",
    days: 90,
    description: "All core master data + jobs, invoices, and logs from the past 90 days",
  },
  "6_MONTHS": {
    label: "Last 6 Months (180 Days)",
    days: 180,
    description: "All core master data + jobs, invoices, and logs from the past 180 days",
  },
  "1_YEAR": {
    label: "Last 1 Year (365 Days)",
    days: 365,
    description: "All core master data + jobs, invoices, and logs from the past 365 days",
  },
  ALL: {
    label: "Full Database (All Time)",
    days: null,
    description: "Complete backup of every record in the entire system",
  },
};

export interface DatabaseBackupBundle {
  format: "CLS_DB_BACKUP_V1";
  version: 1;
  exportedAt: string;
  exportedBy: string;
  period: BackupPeriod;
  periodLabel: string;
  cutoffIso: string | null;
  sequences: {
    job_code_seq: number;
  };
  rowCounts: Record<string, number>;
  tables: Record<string, Record<string, unknown>[]>;
}

const ORDERED_TABLES = [
  "partner_companies",
  "users",
  "system_settings",
  "customers",
  "sites",
  "ac_units",
  "custom_service_types",
  "service_plans",
  "jobs",
  "job_assignments",
  "job_ac_units",
  "job_invoices",
  "audit_logs",
  "live_events",
  "background_tasks",
] as const;

type BackupTableName = (typeof ORDERED_TABLES)[number];

function computeCutoff(period: BackupPeriod): Date | null {
  const days = BACKUP_PERIOD_META[period].days;
  if (days === null) return null;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

export async function exportDatabaseBackup(
  period: BackupPeriod,
  actor: AuthenticatedUser
): Promise<DatabaseBackupBundle> {
  const cutoff = computeCutoff(period);
  const cutoffIso = cutoff ? cutoff.toISOString() : null;

  const tables: Record<string, Record<string, unknown>[]> = {};

  // 1. Core configuration & master tables (always exported in full for referential integrity)
  const coreTables: BackupTableName[] = [
    "partner_companies",
    "users",
    "system_settings",
    "customers",
    "sites",
    "ac_units",
    "custom_service_types",
    "service_plans",
  ];

  for (const tbl of coreTables) {
    const res = await query(`SELECT * FROM ${tbl}`);
    tables[tbl] = res.rows;
  }

  // 2. Time-filtered transactional tables
  if (!cutoffIso) {
    tables.jobs = (await query(`SELECT * FROM jobs ORDER BY created_at ASC`)).rows;
    tables.job_assignments = (await query(`SELECT * FROM job_assignments`)).rows;
    tables.job_ac_units = (await query(`SELECT * FROM job_ac_units`)).rows;
    tables.job_invoices = (await query(`SELECT * FROM job_invoices`)).rows;
    tables.audit_logs = (
      await query(`SELECT * FROM audit_logs ORDER BY id ASC`)
    ).rows;
    tables.live_events = (
      await query(`SELECT * FROM live_events ORDER BY id ASC`)
    ).rows;
    tables.background_tasks = (
      await query(`SELECT * FROM background_tasks ORDER BY created_at ASC`)
    ).rows;
  } else {
    const jobsRes = await query(
      `SELECT * FROM jobs
        WHERE scheduled_start >= $1::timestamptz
           OR created_at >= $1::timestamptz
           OR updated_at >= $1::timestamptz
        ORDER BY created_at ASC`,
      [cutoffIso]
    );
    tables.jobs = jobsRes.rows;
    const jobIds = jobsRes.rows.map((r) => String(r.id));

    if (jobIds.length > 0) {
      tables.job_assignments = (
        await query(
          `SELECT * FROM job_assignments WHERE job_id = ANY($1::uuid[])`,
          [jobIds]
        )
      ).rows;
      tables.job_ac_units = (
        await query(
          `SELECT * FROM job_ac_units WHERE job_id = ANY($1::uuid[])`,
          [jobIds]
        )
      ).rows;
      tables.job_invoices = (
        await query(
          `SELECT * FROM job_invoices WHERE job_id = ANY($1::uuid[])`,
          [jobIds]
        )
      ).rows;
    } else {
      tables.job_assignments = [];
      tables.job_ac_units = [];
      tables.job_invoices = [];
    }

    tables.audit_logs = (
      await query(
        `SELECT * FROM audit_logs WHERE created_at >= $1::timestamptz ORDER BY id ASC`,
        [cutoffIso]
      )
    ).rows;
    tables.live_events = (
      await query(
        `SELECT * FROM live_events WHERE created_at >= $1::timestamptz ORDER BY id ASC`,
        [cutoffIso]
      )
    ).rows;
    tables.background_tasks = (
      await query(
        `SELECT * FROM background_tasks WHERE created_at >= $1::timestamptz ORDER BY created_at ASC`,
        [cutoffIso]
      )
    ).rows;
  }

  // Capture job_code_seq current value
  let jobCodeSeq = 1001;
  try {
    const seqRes = await query<{ last_value: string }>(
      `SELECT last_value FROM job_code_seq`
    );
    if (seqRes.rows[0]?.last_value) {
      jobCodeSeq = Number(seqRes.rows[0].last_value) || 1001;
    }
  } catch {
    // fallback
  }

  const rowCounts: Record<string, number> = {};
  for (const tbl of ORDERED_TABLES) {
    rowCounts[tbl] = tables[tbl]?.length ?? 0;
  }

  await recordAuditLog(null, {
    actor,
    entityType: "SYSTEM_BACKUP",
    entityId: period,
    action: "DATABASE_BACKUP_EXPORTED",
    metadata: {
      period,
      cutoffIso,
      rowCounts,
    },
  });

  return {
    format: "CLS_DB_BACKUP_V1",
    version: 1,
    exportedAt: new Date().toISOString(),
    exportedBy: actor.email || actor.fullName,
    period,
    periodLabel: BACKUP_PERIOD_META[period].label,
    cutoffIso,
    sequences: {
      job_code_seq: jobCodeSeq,
    },
    rowCounts,
    tables,
  };
}

export async function previewBackupCounts(period: BackupPeriod) {
  const cutoff = computeCutoff(period);
  const cutoffIso = cutoff ? cutoff.toISOString() : null;

  const counts: Record<string, number> = {};
  const coreTables: BackupTableName[] = [
    "partner_companies",
    "users",
    "customers",
    "sites",
    "ac_units",
    "service_plans",
  ];
  for (const tbl of coreTables) {
    const r = await query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM ${tbl}`);
    counts[tbl] = Number(r.rows[0]?.c ?? 0);
  }

  if (!cutoffIso) {
    for (const tbl of ["jobs", "job_invoices", "audit_logs"] as const) {
      const r = await query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM ${tbl}`);
      counts[tbl] = Number(r.rows[0]?.c ?? 0);
    }
  } else {
    const jRes = await query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM jobs
        WHERE scheduled_start >= $1::timestamptz
           OR created_at >= $1::timestamptz
           OR updated_at >= $1::timestamptz`,
      [cutoffIso]
    );
    counts.jobs = Number(jRes.rows[0]?.c ?? 0);

    const invRes = await query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM job_invoices ji
        JOIN jobs j ON j.id = ji.job_id
       WHERE j.scheduled_start >= $1::timestamptz
          OR j.created_at >= $1::timestamptz
          OR j.updated_at >= $1::timestamptz`,
      [cutoffIso]
    );
    counts.job_invoices = Number(invRes.rows[0]?.c ?? 0);

    const aRes = await query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM audit_logs WHERE created_at >= $1::timestamptz`,
      [cutoffIso]
    );
    counts.audit_logs = Number(aRes.rows[0]?.c ?? 0);
  }

  return {
    period,
    periodLabel: BACKUP_PERIOD_META[period].label,
    description: BACKUP_PERIOD_META[period].description,
    cutoffIso,
    counts,
  };
}

interface TableColMeta {
  column_name: string;
  data_type: string;
  udt_name: string;
}

async function getTableColumns(
  client: PoolClient,
  tableName: string
): Promise<Map<string, TableColMeta>> {
  const res = await client.query<TableColMeta>(
    `SELECT column_name, data_type, udt_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1`,
    [tableName]
  );
  const map = new Map<string, TableColMeta>();
  for (const row of res.rows) {
    map.set(row.column_name, row);
  }
  return map;
}

function encodeValueForPg(val: unknown, meta: TableColMeta): unknown {
  if (val === null || val === undefined) return null;
  if (meta.data_type === "jsonb" || meta.data_type === "json") {
    return typeof val === "string" ? val : JSON.stringify(val);
  }
  return val;
}

async function upsertRows(
  client: PoolClient,
  tableName: string,
  rows: Record<string, unknown>[],
  conflictCol: string,
  overrides?: (row: Record<string, unknown>) => Record<string, unknown>
): Promise<number> {
  if (!rows || rows.length === 0) return 0;
  const colMap = await getTableColumns(client, tableName);
  let inserted = 0;

  for (const rawRow of rows) {
    const row = overrides ? overrides({ ...rawRow }) : rawRow;
    const cols = Object.keys(row).filter((k) => colMap.has(k));
    if (cols.length === 0) continue;

    const placeholders: string[] = [];
    const values: unknown[] = [];

    cols.forEach((col, idx) => {
      const meta = colMap.get(col)!;
      const paramNum = idx + 1;
      if (meta.data_type === "jsonb") {
        placeholders.push(`$${paramNum}::jsonb`);
      } else if (meta.data_type === "json") {
        placeholders.push(`$${paramNum}::json`);
      } else {
        placeholders.push(`$${paramNum}`);
      }
      values.push(encodeValueForPg(row[col], meta));
    });

    const quotedCols = cols.map((c) => `"${c}"`).join(", ");
    const updateCols = cols
      .filter((c) => c !== conflictCol)
      .map((c) => `"${c}" = EXCLUDED."${c}"`)
      .join(", ");

    const sql = updateCols
      ? `INSERT INTO "${tableName}" (${quotedCols}) VALUES (${placeholders.join(", ")})
         ON CONFLICT ("${conflictCol}") DO UPDATE SET ${updateCols}`
      : `INSERT INTO "${tableName}" (${quotedCols}) VALUES (${placeholders.join(", ")})
         ON CONFLICT ("${conflictCol}") DO NOTHING`;

    await client.query(sql, values);
    inserted++;
  }

  return inserted;
}

export async function restoreDatabaseBackup(
  bundle: DatabaseBackupBundle,
  mode: RestoreMode,
  actor: AuthenticatedUser
): Promise<{
  mode: RestoreMode;
  restoredCounts: Record<string, number>;
  restoredAt: string;
}> {
  if (!bundle || bundle.format !== "CLS_DB_BACKUP_V1" || !bundle.tables) {
    throw new Error(
      "Invalid backup file format. Please upload a valid CLS_DB_BACKUP_V1 JSON backup file."
    );
  }

  const restoredCounts: Record<string, number> = {};

  await withTransaction(async (client) => {
    // Save active sessions for the current actor so they don't get signed out immediately
    const savedSessions = (
      await client.query(
        `SELECT * FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
        [actor.id]
      )
    ).rows;

    if (mode === "REPLACE") {
      // Clear tables in reverse FK dependency order
      await client.query(`DELETE FROM background_tasks`);
      await client.query(`DELETE FROM live_events`);
      await client.query(`DELETE FROM audit_logs`);
      await client.query(`DELETE FROM job_invoices`);
      await client.query(`DELETE FROM job_ac_units`);
      await client.query(`DELETE FROM job_assignments`);
      await client.query(`UPDATE jobs SET completion_source_job_id = NULL`);
      await client.query(`DELETE FROM jobs`);
      await client.query(`DELETE FROM service_plans`);
      await client.query(`DELETE FROM custom_service_types`);
      await client.query(`DELETE FROM ac_units`);
      await client.query(`DELETE FROM sites`);
      await client.query(`DELETE FROM customers`);
      await client.query(`DELETE FROM system_settings`);
      await client.query(`UPDATE partner_companies SET created_by = NULL`);
      await client.query(`DELETE FROM users`);
      await client.query(`DELETE FROM partner_companies`);
    }

    // 1. partner_companies (with created_by deferred to avoid circular FK with users)
    const partnerRows = bundle.tables.partner_companies ?? [];
    restoredCounts.partner_companies = await upsertRows(
      client,
      "partner_companies",
      partnerRows,
      "id",
      (r) => ({ ...r, created_by: null })
    );

    // 2. users
    const userRows = bundle.tables.users ?? [];
    restoredCounts.users = await upsertRows(client, "users", userRows, "id");

    // Re-link partner_companies.created_by if user exists
    for (const pr of partnerRows) {
      if (pr.id && pr.created_by) {
        await client.query(
          `UPDATE partner_companies
              SET created_by = $2
            WHERE id = $1
              AND EXISTS (SELECT 1 FROM users WHERE id = $2)`,
          [pr.id, pr.created_by]
        );
      }
    }

    // Re-insert active admin sessions if actor user exists in restored users
    if (mode === "REPLACE" && savedSessions.length > 0) {
      const actorExists = await client.query(
        `SELECT 1 FROM users WHERE id = $1`,
        [actor.id]
      );
      if ((actorExists.rowCount ?? 0) > 0) {
        await upsertRows(client, "user_sessions", savedSessions, "id");
      }
    }

    // 3. system_settings
    restoredCounts.system_settings = await upsertRows(
      client,
      "system_settings",
      bundle.tables.system_settings ?? [],
      "id"
    );

    // 4. customers, sites, ac_units, custom_service_types, service_plans
    restoredCounts.customers = await upsertRows(
      client,
      "customers",
      bundle.tables.customers ?? [],
      "id"
    );
    restoredCounts.sites = await upsertRows(
      client,
      "sites",
      bundle.tables.sites ?? [],
      "id"
    );
    restoredCounts.ac_units = await upsertRows(
      client,
      "ac_units",
      bundle.tables.ac_units ?? [],
      "id"
    );
    restoredCounts.custom_service_types = await upsertRows(
      client,
      "custom_service_types",
      bundle.tables.custom_service_types ?? [],
      "id"
    );
    restoredCounts.service_plans = await upsertRows(
      client,
      "service_plans",
      bundle.tables.service_plans ?? [],
      "id"
    );

    // 5. jobs (defer completion_source_job_id self-FK)
    const jobRows = bundle.tables.jobs ?? [];
    restoredCounts.jobs = await upsertRows(client, "jobs", jobRows, "id", (r) => ({
      ...r,
      completion_source_job_id: null,
    }));

    for (const jr of jobRows) {
      if (jr.id && jr.completion_source_job_id) {
        await client.query(
          `UPDATE jobs
              SET completion_source_job_id = $2
            WHERE id = $1
              AND EXISTS (SELECT 1 FROM jobs WHERE id = $2)`,
          [jr.id, jr.completion_source_job_id]
        );
      }
    }

    // 6. job_assignments, job_ac_units, job_invoices
    restoredCounts.job_assignments = await upsertRows(
      client,
      "job_assignments",
      bundle.tables.job_assignments ?? [],
      "id"
    );
    restoredCounts.job_ac_units = await upsertRows(
      client,
      "job_ac_units",
      bundle.tables.job_ac_units ?? [],
      "id"
    );
    restoredCounts.job_invoices = await upsertRows(
      client,
      "job_invoices",
      bundle.tables.job_invoices ?? [],
      "id"
    );

    // 7. audit_logs, live_events, background_tasks
    restoredCounts.audit_logs = await upsertRows(
      client,
      "audit_logs",
      bundle.tables.audit_logs ?? [],
      "id"
    );
    restoredCounts.live_events = await upsertRows(
      client,
      "live_events",
      bundle.tables.live_events ?? [],
      "id"
    );
    restoredCounts.background_tasks = await upsertRows(
      client,
      "background_tasks",
      bundle.tables.background_tasks ?? [],
      "id"
    );

    // 8. Resync sequences so future inserts never collide
    const targetJobSeq = Math.max(
      1001,
      Number(bundle.sequences?.job_code_seq ?? 1001)
    );
    await client.query(
      `SELECT setval(
         'job_code_seq',
         GREATEST(
           $1::bigint,
           COALESCE(
             (SELECT MAX(NULLIF(regexp_replace(job_code, '\\D', '', 'g'), '')::bigint) FROM jobs),
             1001
           )
         ),
         true
       )`,
      [targetJobSeq]
    );

    await client.query(
      `SELECT setval(
         pg_get_serial_sequence('audit_logs', 'id'),
         GREATEST(COALESCE((SELECT MAX(id) FROM audit_logs), 1), 1),
         true
       )`
    );

    await client.query(
      `SELECT setval(
         pg_get_serial_sequence('live_events', 'id'),
         GREATEST(COALESCE((SELECT MAX(id) FROM live_events), 1), 1),
         true
       )`
    );

    await recordAuditLog(client, {
      actor,
      entityType: "SYSTEM_BACKUP",
      entityId: mode,
      action: "DATABASE_BACKUP_RESTORED",
      metadata: {
        mode,
        backupPeriod: bundle.period,
        backupExportedAt: bundle.exportedAt,
        restoredCounts,
      },
    });
  });

  return {
    mode,
    restoredCounts,
    restoredAt: new Date().toISOString(),
  };
}
