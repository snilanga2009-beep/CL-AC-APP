import { Pool, PoolClient } from "pg";
import { getPool } from "./db";
import { AuthenticatedUser } from "./types";

type Queryable = Pool | PoolClient;

export interface AuditInput {
  actor?: Pick<AuthenticatedUser, "id" | "fullName" | "role"> | null;
  entityType: string;
  entityId: string;
  action: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditLog(
  db: Queryable | null,
  input: AuditInput
): Promise<void> {
  const executor = db ?? getPool();
  await executor.query(
    `INSERT INTO audit_logs (
      actor_user_id, actor_name, actor_role, entity_type, entity_id,
      action, from_status, to_status, metadata
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      input.actor?.id ?? null,
      input.actor?.fullName ?? "System Worker",
      input.actor?.role ?? "SYSTEM",
      input.entityType,
      input.entityId,
      input.action,
      input.fromStatus ?? null,
      input.toStatus ?? null,
      JSON.stringify(input.metadata ?? {}),
    ]
  );
}

export async function emitLiveEvent(
  db: Queryable | null,
  eventType: string,
  jobId: string | null,
  payload: Record<string, unknown> = {},
  partnerCompanyId?: string | null
): Promise<number> {
  const executor = db ?? getPool();
  const resolvedPartnerId =
    partnerCompanyId !== undefined
      ? partnerCompanyId
      : typeof payload.partnerCompanyId === "string"
      ? payload.partnerCompanyId
      : null;

  const res = await executor.query<{ id: string }>(
    `INSERT INTO live_events (event_type, job_id, payload, partner_company_id)
     VALUES ($1, $2, $3::jsonb, $4)
     RETURNING id`,
    [eventType, jobId, JSON.stringify(payload), resolvedPartnerId]
  );
  return Number(res.rows[0].id);
}
