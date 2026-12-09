"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { FileCheck2, RefreshCw, WifiOff } from "lucide-react";
import { listAllUnsyncedDrafts, LocalJobDraft } from "@/lib/pwa-drafts";

export default function FieldOfflineScreenPage() {
  const [drafts, setDrafts] = useState<LocalJobDraft[]>([]);
  const [online, setOnline] = useState(false);

  useEffect(() => {
    setDrafts(listAllUnsyncedDrafts());
    setOnline(navigator.onLine);
    const onUp = () => setOnline(true);
    const onDown = () => setOnline(false);
    window.addEventListener("online", onUp);
    window.addEventListener("offline", onDown);
    return () => {
      window.removeEventListener("online", onUp);
      window.removeEventListener("offline", onDown);
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-10 text-white">
      <div className="mx-auto max-w-md space-y-6">
        <div className="rounded-3xl border border-amber-400/30 bg-gradient-to-br from-amber-500/20 to-slate-900 p-6 text-center shadow-xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300">
            <WifiOff className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold">
            {online ? "Connection Restored!" : "You Are Currently Offline"}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            CLS Field uses an online-first workflow so status updates and job
            completions are always server-confirmed. Unfinished checklist drafts
            on this device are safely preserved below.
          </p>

          <Link
            href="/app"
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 py-3.5 text-sm font-extrabold text-slate-950"
          >
            <RefreshCw className="h-4 w-4" />
            Return to My Jobs &amp; Sync
          </Link>
        </div>

        <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-extrabold">
              Preserved Device Checklist Drafts ({drafts.length})
            </h2>
          </div>

          {drafts.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">
              No unsynced checklist drafts are currently waiting on this device.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {drafts.map((d) => (
                <Link
                  key={d.jobId}
                  href={`/app/jobs/${d.jobId}`}
                  className="block rounded-2xl border border-amber-400/30 bg-amber-400/10 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between font-bold text-amber-200">
                    <span>{d.jobCode}</span>
                    <span>Needs Connection to Confirm</span>
                  </div>
                  <p className="mt-1 font-semibold text-white">{d.jobTitle}</p>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
