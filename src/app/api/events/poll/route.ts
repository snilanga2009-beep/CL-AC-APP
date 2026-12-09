import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const realmHint =
      req.nextUrl.searchParams.get("realm") === "partner" ? "partner" : "office";
    const actor = await requireRoles(
      req,
      ["ADMIN", "DISPATCHER", "PARTNER_ADMIN"],
      realmHint
    );
    const partnerScopeId =
      actor.role === "PARTNER_ADMIN" ? actor.partnerCompanyId ?? null : null;
    if (actor.role === "PARTNER_ADMIN" && !partnerScopeId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const sinceId = Number(req.nextUrl.searchParams.get("sinceId") || "0") || 0;

    const eventsRes = await query<{
      id: string;
      event_type: string;
      job_id: string | null;
      payload: Record<string, unknown>;
      created_at: Date;
    }>(
      partnerScopeId
        ? `SELECT id, event_type, job_id, payload, created_at
             FROM live_events
            WHERE id > $1
              AND partner_company_id = $2::uuid
            ORDER BY id ASC
            LIMIT 200`
        : `SELECT id, event_type, job_id, payload, created_at
             FROM live_events
            WHERE id > $1
            ORDER BY id ASC
            LIMIT 200`,
      partnerScopeId ? [sinceId, partnerScopeId] : [sinceId]
    );

    const latestRes = await query<{ max_id: string | null }>(
      partnerScopeId
        ? `SELECT MAX(id)::text AS max_id FROM live_events WHERE partner_company_id = $1::uuid`
        : `SELECT MAX(id)::text AS max_id FROM live_events`,
      partnerScopeId ? [partnerScopeId] : []
    );

    const events = eventsRes.rows.map((r) => ({
      id: Number(r.id),
      eventType: r.event_type,
      jobId: r.job_id,
      payload: r.payload,
      createdAtIso: new Date(r.created_at).toISOString(),
    }));

    const latestEventId = Math.max(
      sinceId,
      Number(latestRes.rows[0]?.max_id ?? 0),
      ...events.map((e) => e.id)
    );

    return NextResponse.json({
      events,
      latestEventId,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
