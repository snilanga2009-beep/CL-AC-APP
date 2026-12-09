"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface LiveJobEvent {
  id: number;
  eventType: string;
  jobId: string | null;
  payload: Record<string, unknown>;
  createdAtIso: string;
}

export type ConnectionMode = "CONNECTING" | "SSE_LIVE" | "POLLING_FALLBACK";

export function useLiveEvents(options: {
  initialEventId?: number;
  onEvents?: (events: LiveJobEvent[]) => void;
  enabled?: boolean;
  realm?: "office" | "partner";
}) {
  const {
    initialEventId = 0,
    onEvents,
    enabled = true,
    realm = "office",
  } = options;
  const [mode, setMode] = useState<ConnectionMode>("CONNECTING");
  const [lastEventId, setLastEventId] = useState<number>(initialEventId);
  const cursorRef = useRef<number>(initialEventId);
  const seenIdsRef = useRef<Set<number>>(new Set());
  const onEventsRef = useRef(onEvents);
  onEventsRef.current = onEvents;

  useEffect(() => {
    if (initialEventId > cursorRef.current) {
      cursorRef.current = initialEventId;
      setLastEventId(initialEventId);
    }
  }, [initialEventId]);

  const ingestEvents = useCallback((incoming: LiveJobEvent[]) => {
    const fresh: LiveJobEvent[] = [];
    for (const ev of incoming) {
      if (!ev || typeof ev.id !== "number") continue;
      if (seenIdsRef.current.has(ev.id)) continue;
      seenIdsRef.current.add(ev.id);
      if (ev.id > cursorRef.current) {
        cursorRef.current = ev.id;
      }
      fresh.push(ev);
    }
    if (fresh.length > 0) {
      setLastEventId(cursorRef.current);
      onEventsRef.current?.(fresh);
    }
  }, []);

  const pollMissed = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/events/poll?sinceId=${cursorRef.current}&realm=${realm}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        events?: LiveJobEvent[];
        latestEventId?: number;
      };
      if (Array.isArray(data.events) && data.events.length > 0) {
        ingestEvents(data.events);
      } else if (
        typeof data.latestEventId === "number" &&
        data.latestEventId > cursorRef.current
      ) {
        cursorRef.current = data.latestEventId;
        setLastEventId(data.latestEventId);
      }
    } catch {
      // Keep retrying cleanly on next interval
    }
  }, [ingestEvents, realm]);

  useEffect(() => {
    if (!enabled) return;

    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let disposed = false;
    let backoffMs = 1500;

    const startPollingFallback = () => {
      if (pollTimer || disposed) return;
      setMode("POLLING_FALLBACK");
      pollMissed();
      pollTimer = setInterval(pollMissed, 4000);
    };

    const stopPollingFallback = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const connectSse = () => {
      if (disposed) return;
      try {
        es = new EventSource(
          `/api/events/stream?sinceId=${cursorRef.current}&realm=${realm}`
        );

        es.addEventListener("connected", (e) => {
          if (disposed) return;
          backoffMs = 1500;
          stopPollingFallback();
          setMode("SSE_LIVE");
          try {
            const parsed = JSON.parse((e as MessageEvent).data) as {
              latestEventId?: number;
            };
            if (
              typeof parsed.latestEventId === "number" &&
              parsed.latestEventId > cursorRef.current &&
              cursorRef.current === 0
            ) {
              cursorRef.current = parsed.latestEventId;
              setLastEventId(parsed.latestEventId);
            }
          } catch {
            // ignore
          }
          // Catch up any events emitted right during handshake
          pollMissed();
        });

        es.addEventListener("job_event", (e) => {
          if (disposed) return;
          try {
            const ev = JSON.parse((e as MessageEvent).data) as LiveJobEvent;
            ingestEvents([ev]);
          } catch {
            // ignore malformed frame
          }
        });

        es.onerror = () => {
          if (disposed) return;
          es?.close();
          es = null;
          startPollingFallback();
          reconnectTimer = setTimeout(() => {
            backoffMs = Math.min(backoffMs * 1.8, 15000);
            connectSse();
          }, backoffMs);
        };
      } catch {
        startPollingFallback();
      }
    };

    connectSse();

    const handleOnline = () => {
      pollMissed();
      if (!es) connectSse();
    };
    window.addEventListener("online", handleOnline);

    return () => {
      disposed = true;
      window.removeEventListener("online", handleOnline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      stopPollingFallback();
      es?.close();
    };
  }, [enabled, ingestEvents, pollMissed]);

  return { mode, lastEventId, pollMissed };
}
