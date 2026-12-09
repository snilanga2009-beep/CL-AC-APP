import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";
import { formatColomboDisplay } from "@/lib/timezone";

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const entityType = req.nextUrl.searchParams.get("entityType");
    const limit = Math.min(
      Number(req.nextUrl.searchParams.get("limit") || "100"),
      300
    );

    const params: unknown[] = [];
    const where = entityType
      ? (params.push(entityType), `entity_type = $1`)
      : `1=1`;
    params.push(limit);

    const res = await query(
      `SELECT id, actor_name, actor_role, entity_type, entity_id, action,
              from_status, to_status, metadata, created_at
         FROM audit_logs
        WHERE ${where}
        ORDER BY created_at DESC
        LIMIT $${params.length}`,
      params
    );

    return NextResponse.json({
      logs: res.rows.map((r) => ({
        id: Number(r.id),
        actorName: String(r.actor_name),
        actorRole: String(r.actor_role),
        entityType: String(r.entity_type),
        entityId: String(r.entity_id),
        action: String(r.action),
        fromStatus: r.from_status ? String(r.from_status) : null,
        toStatus: r.to_status ? String(r.to_status) : null,
        metadata: r.metadata ?? {},
        createdAtIso: new Date(r.created_at as Date).toISOString(),
        displayTimeColombo: formatColomboDisplay(r.created_at as Date, "datetime"),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
