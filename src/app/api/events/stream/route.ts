import { NextRequest } from "next/server";
import { Client } from "pg";
import { requireRoles } from "@/lib/auth";
import { query } from "@/lib/db";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  let actor;
  const realmHint =
    req.nextUrl.searchParams.get("realm") === "partner" ? "partner" : "office";
  try {
    actor = await requireRoles(
      req,
      ["ADMIN", "DISPATCHER", "PARTNER_ADMIN"],
      realmHint
    );
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }

  const partnerScopeId =
    actor.role === "PARTNER_ADMIN" ? actor.partnerCompanyId ?? null : null;
  if (actor.role === "PARTNER_ADMIN" && !partnerScopeId) {
    return new Response("Forbidden", { status: 403 });
  }

  const lastEventHeader = req.headers.get("last-event-id");
  const sinceParam = req.nextUrl.searchParams.get("sinceId");
  const initialSinceId = Number(lastEventHeader || sinceParam || "0") || 0;

  const encoder = new TextEncoder();
  let listenClient: Client | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      const sendSse = (id: number | null, eventName: string, data: unknown) => {
        if (closed) return;
        try {
          let frame = "";
          if (id !== null) frame += `id: ${id}\n`;
          frame += `event: ${eventName}\n`;
          frame += `data: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(frame));
        } catch {
          closed = true;
        }
      };

      let cursorId = initialSinceId;

      const flushMissedEvents = async () => {
        if (closed) return;
        const missed = await query<{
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
          partnerScopeId ? [cursorId, partnerScopeId] : [cursorId]
        );
        for (const row of missed.rows) {
          const eid = Number(row.id);
          cursorId = Math.max(cursorId, eid);
          sendSse(eid, "job_event", {
            id: eid,
            eventType: row.event_type,
            jobId: row.job_id,
            payload: row.payload,
            createdAtIso: new Date(row.created_at).toISOString(),
          });
        }
      };

      // Send connection confirmation + replay any missed events since Last-Event-ID / sinceId
      if (cursorId > 0) {
        await flushMissedEvents();
      } else {
        const latest = await query<{ max_id: string | null }>(
          `SELECT MAX(id)::text AS max_id FROM live_events`
        );
        cursorId = Number(latest.rows[0]?.max_id ?? 0);
      }

      sendSse(cursorId, "connected", {
        status: "LIVE_SSE",
        latestEventId: cursorId,
        timezone: "Asia/Colombo",
      });

      try {
        listenClient = new Client({
          connectionString: getEnv().DATABASE_URL,
        });
        await listenClient.connect();
        await listenClient.query("LISTEN cls_live_events");

        listenClient.on("notification", () => {
          flushMissedEvents().catch(() => {});
        });
        listenClient.on("error", () => {
          // Client will reconnect or fall back to polling automatically
        });
      } catch {
        // Even if dedicated LISTEN socket fails, flush loop below still streams updates
      }

      heartbeatTimer = setInterval(() => {
        if (closed) return;
        flushMissedEvents().catch(() => {});
        sendSse(null, "heartbeat", { ts: Date.now(), cursorId });
      }, 10_000);

      req.signal.addEventListener("abort", () => {
        closed = true;
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (listenClient) {
          listenClient.end().catch(() => {});
          listenClient = null;
        }
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
    cancel() {
      closed = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (listenClient) {
        listenClient.end().catch(() => {});
        listenClient = null;
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
