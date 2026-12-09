"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronRight,
  History,
  LogOut,
  MapPin,
  Search,
  Sparkles,
  WifiOff,
} from "lucide-react";
import { InstallPwaButton } from "@/components/InstallPwaButton";
import {
  JobStatusBadge,
  JobTypeBadge,
  JOB_TYPE_META,
} from "@/components/ui-badges";
import {
  listAllUnsyncedDrafts,
  wipeAllFieldStaffLocalData,
} from "@/lib/pwa-drafts";
import { HydratedJob } from "@/lib/queries";
import { addCalendarDays, toColomboDateString } from "@/lib/timezone";
import { AuthenticatedUser } from "@/lib/types";

type MobileTab = "TODAY" | "HISTORY";

export default function FieldWorkerHomePwaPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [tab, setTab] = useState<MobileTab>("TODAY");
  const [jobs, setJobs] = useState<HydratedJob[]>([]);
  const [historySearch, setHistorySearch] = useState("");
  const [isOnline, setIsOnline] = useState(true);
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const todayColombo = useMemo(() => toColomboDateString(new Date()), []);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    setIsOnline(navigator.onLine);
    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener("online", onUp);
    window.addEventListener("offline", onDown);
    return () => {
      window.removeEventListener("online", onUp);
      window.removeEventListener("offline", onDown);
    };
  }, []);

  const loadJobsAndProfile = useCallback(async () => {
    try {
      const [meRes, jRes] = await Promise.all([
        fetch("/api/auth/me?realm=field", { cache: "no-store" }),
        fetch(
          `/api/jobs?realm=field&fromDate=${addCalendarDays(
            todayColombo,
            -60
          )}&toDate=${addCalendarDays(todayColombo, 60)}`,
          { cache: "no-store" }
        ),
      ]);
      if (!meRes.ok) {
        const partnerCheck = await fetch("/api/auth/me?realm=partner", {
          cache: "no-store",
        });
        if (partnerCheck.ok) {
          const pData = await partnerCheck.json();
          if (pData.user?.role === "PARTNER_ADMIN") {
            router.replace("/partner");
            return;
          }
        }
        router.replace("/app/login");
        return;
      }
      const meData = await meRes.json();
      setUser(meData.user);
      setUnsyncedCount(listAllUnsyncedDrafts(meData.user.id).length);

      if (jRes.ok) {
        const jData = await jRes.json();
        setJobs(jData.jobs ?? []);
      }
      setLoading(false);
    } catch {
      setIsOnline(false);
      setLoading(false);
    }
  }, [router, todayColombo]);

  useEffect(() => {
    loadJobsAndProfile();
  }, [loadJobsAndProfile]);

  async function handleSignOut() {
    await wipeAllFieldStaffLocalData();
    await fetch("/api/auth/me", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ realm: "field" }),
    }).catch(() => {});
    router.replace("/app/login");
  }

  const activeJobs = useMemo(
    () =>
      jobs.filter(
        (j) =>
          (j.dateColombo === todayColombo &&
            j.status !== "CANCELLED" &&
            j.status !== "COMPLETED") ||
          ["ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(j.status)
      ),
    [jobs, todayColombo]
  );

  const historyJobs = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return jobs
      .filter((j) => j.status === "COMPLETED")
      .filter(
        (j) =>
          !q ||
          j.jobCode.toLowerCase().includes(q) ||
          j.title.toLowerCase().includes(q) ||
          j.siteName.toLowerCase().includes(q) ||
          j.customerName.toLowerCase().includes(q) ||
          j.workerNotes.toLowerCase().includes(q)
      )
      .reverse();
  }, [jobs, historySearch]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
        <span className="text-sm font-bold text-emerald-300">
          Loading CLS Field Crew...
        </span>
      </div>
    );
  }

  const activeList = tab === "TODAY" ? activeJobs : historyJobs;

  return (
    <div className="mx-auto min-h-screen max-w-md bg-slate-100 pb-24 shadow-2xl">
      {/* Vibrant Top App Header */}
      <header className="rounded-b-3xl bg-gradient-to-br from-emerald-600 via-teal-600 to-indigo-700 px-5 pb-6 pt-5 text-white shadow-lg">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/20 backdrop-blur">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <div>
              <p className="text-sm font-extrabold leading-tight">
                {user?.fullName || "Field Staff"}
              </p>
              <span className="text-[11px] font-semibold text-emerald-100">
                {user?.role} · Asia/Colombo ({todayColombo})
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            title="Sign out & clear local device data"
            className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white active:bg-white/25"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>

        <InstallPwaButton
          appName="CLS Field Crew App"
          label="Add App to Mobile Home Screen"
          className="mt-4 w-full py-2.5 text-emerald-900"
        />

        {!isOnline && (
          <Link
            href="/app/offline"
            className="mt-4 flex items-center justify-between rounded-2xl border border-amber-300 bg-amber-400 px-4 py-2.5 text-xs font-extrabold text-slate-950"
          >
            <span className="flex items-center gap-2">
              <WifiOff className="h-4 w-4" />
              Offline — Status updates require connection
            </span>
            <span className="underline">Offline Screen →</span>
          </Link>
        )}

        {unsyncedCount > 0 && (
          <Link
            href="/app/offline"
            className="mt-3 block rounded-2xl bg-amber-500/90 px-3.5 py-2 text-center text-xs font-extrabold text-slate-950"
          >
            {unsyncedCount} unfinished checklist draft
            {unsyncedCount === 1 ? "" : "s"} saved on device · Tap to review
          </Link>
        )}
      </header>

      {/* Content */}
      <main className="px-4 pt-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900">
            {tab === "TODAY"
              ? `Today's Assigned Jobs (${activeJobs.length})`
              : `My Completed Work History (${historyJobs.length})`}
          </h2>
        </div>

        {tab === "HISTORY" && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search my history by site, job code, or notes..."
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              className="w-full rounded-2xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-xs font-semibold shadow-sm"
            />
          </div>
        )}

        {activeList.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <p className="text-sm font-bold text-slate-700">
              {tab === "TODAY"
                ? "No jobs assigned for today."
                : "No completed history matching your search."}
            </p>
          </div>
        ) : (
          activeList.map((job) => {
            const meta = JOB_TYPE_META[job.jobType];
            return (
              <Link
                key={job.id}
                href={`/app/jobs/${job.id}`}
                className={`block rounded-3xl border border-slate-200 bg-white p-4 shadow-sm transition active:scale-[0.99] ${meta.cardBorderClass}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-extrabold text-indigo-700">
                    {job.dateColombo} · {job.startTimeColombo}–
                    {job.endTimeColombo}
                  </span>
                  <JobStatusBadge status={job.status} />
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[11px] font-bold text-slate-400">
                    {job.jobCode}
                  </span>
                  <JobTypeBadge type={job.jobType} />
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                    {job.serviceSubtype}
                  </span>
                  {job.isManual && (
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-extrabold text-indigo-700">
                      Manual
                    </span>
                  )}
                </div>

                <h3 className="mt-1.5 text-base font-extrabold text-slate-900">
                  {job.title}
                </h3>

                <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  {job.customerName} — {job.siteName} ({job.siteCity})
                </p>

                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                  <span className="text-slate-500">
                    Crew:{" "}
                    {job.assignedWorkers
                      .map((w) => w.fullName.split(" ")[0])
                      .join(", ")}
                  </span>
                  <span className="inline-flex items-center gap-0.5 font-extrabold text-emerald-700">
                    Open Details <ChevronRight className="h-4 w-4" />
                  </span>
                </div>
              </Link>
            );
          })
        )}
      </main>

      {/* One-Handed Thumb-Friendly Bottom Navigation */}
      <nav className="fixed bottom-0 left-1/2 z-40 flex w-full max-w-md -translate-x-1/2 border-t border-slate-200 bg-white/95 px-2 py-2 backdrop-blur gap-2">
        {[
          {
            key: "TODAY" as MobileTab,
            label: "Today's Jobs",
            count: activeJobs.length,
            icon: CheckCircle2,
          },
          {
            key: "HISTORY" as MobileTab,
            label: "My History",
            count: historyJobs.length,
            icon: History,
          },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`flex flex-1 flex-col items-center justify-center rounded-2xl py-2 text-xs font-extrabold transition ${
                active
                  ? "bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow"
                  : "text-slate-500"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="mt-0.5">
                {item.label} ({item.count})
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
