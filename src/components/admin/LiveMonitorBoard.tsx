"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AirVent,
  AlertOctagon,
  AlertTriangle,
  Building2,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  History,
  MapPin,
  PlusCircle,
  RefreshCw,
  Sparkles,
  Timer,
  UserCheck,
  UserX,
  XCircle,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { ManualJobModal } from "@/components/admin/ManualJobModal";
import {
  JobStatusBadge,
  JobTypeBadge,
  JOB_TYPE_META,
  ProviderBadge,
} from "@/components/ui-badges";
import { LiveJobEvent, useLiveEvents } from "@/hooks/useLiveEvents";
import { getLiveJobTelemetry } from "@/lib/job-telemetry";
import { HydratedJob } from "@/lib/queries";
import { JobStatus } from "@/lib/types";

interface DashboardPayload {
  todayColombo: string;
  tomorrowColombo?: string;
  latestEventId: number;
  metrics: {
    todaysJobsCount: number;
    tomorrowJobsCount?: number;
    upcomingJobsCount?: number;
    freelanceJobsCount?: number;
    postponedJobsCount?: number;
    unassignedCount: number;
    lateStartsCount: number;
    activeJobsCount: number;
    completedTodayCount: number;
    overdueVisitsCount: number;
  };
  todayJobs: HydratedJob[];
  tomorrowJobs?: HydratedJob[];
  upcomingJobs?: HydratedJob[];
  freelanceJobs?: HydratedJob[];
  postponedJobs?: HydratedJob[];
  unassignedJobs: HydratedJob[];
  lateStartJobs: HydratedJob[];
  activeJobs: HydratedJob[];
  completedTodayJobs: HydratedJob[];
  overdueJobs: HydratedJob[];
  recentAuditLogs: Array<{
    id: number;
    actorName: string;
    actorRole: string;
    entityType: string;
    entityId: string;
    action: string;
    fromStatus: string | null;
    toStatus: string | null;
    displayTimeColombo: string;
  }>;
}

type BucketKey =
  | "TODAY"
  | "TOMORROW"
  | "UPCOMING"
  | "WORK_PROGRESS"
  | "POSTPONED"
  | "ACTIVE"
  | "UNASSIGNED"
  | "LATE"
  | "COMPLETED"
  | "OVERDUE";

type WorkProgressSubFilter = "ALL" | "FREELANCE" | "IN_HOUSE";

export type MonitorCategoryFilter = "ALL" | "CLEANING" | "AC" | "PARTNERS";

interface PartnerSummaryCard {
  id: string;
  name: string;
  status: "ACTIVE" | "SUSPENDED";
  contactPerson: string;
  phoneE164: string;
  workerCount?: number;
  activeJobCount?: number;
}

function matchesCategory(
  job: HydratedJob,
  filter: MonitorCategoryFilter
): boolean {
  if (filter === "CLEANING") return job.jobType === "CLEANING";
  if (filter === "AC") {
    return job.jobType === "AC_PREVENTIVE" || job.jobType === "AC_REPAIR";
  }
  if (filter === "PARTNERS") return job.providerType === "PARTNER";
  return true;
}

export function LiveMonitorBoard({
  categoryFilter = "ALL",
}: {
  categoryFilter?: MonitorCategoryFilter;
}) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [partners, setPartners] = useState<PartnerSummaryCard[]>([]);
  const [selectedPartnerFilter, setSelectedPartnerFilter] =
    useState<string>("ALL");
  const [bucket, setBucket] = useState<BucketKey>("WORK_PROGRESS");
  const [progressSubFilter, setProgressSubFilter] =
    useState<WorkProgressSubFilter>(
      categoryFilter === "PARTNERS" ? "FREELANCE" : "ALL"
    );
  const [liveFeed, setLiveFeed] = useState<LiveJobEvent[]>([]);
  const [selectedJob, setSelectedJob] = useState<HydratedJob | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadDashboard = useCallback(async () => {
    const [dashRes, partnersRes] = await Promise.all([
      fetch("/api/dashboard", { cache: "no-store" }),
      fetch("/api/partners?includeDetails=false", { cache: "no-store" }),
    ]);
    if (dashRes.ok) {
      const json = (await dashRes.json()) as DashboardPayload;
      setData(json);
    }
    if (partnersRes.ok) {
      const pJson = await partnersRes.json();
      setPartners(pJson.partners ?? []);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const { mode } = useLiveEvents({
    initialEventId: data?.latestEventId ?? 0,
    onEvents: (events) => {
      setLiveFeed((prev) => [...events.reverse(), ...prev].slice(0, 15));
      loadDashboard();
    },
  });

  async function handleQuickStatus(jobId: string, nextStatus: JobStatus) {
    setActionError("");
    if (nextStatus === "CANCELLED" && !cancelReason.trim()) {
      setActionError("Enter a cancellation reason first.");
      return;
    }
    setActionBusy(true);
    try {
      const res = await fetch(`/api/jobs/${jobId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          cancelReason: nextStatus === "CANCELLED" ? cancelReason : undefined,
          realm: "office",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setActionError(json.error || "Status update failed");
        return;
      }
      setSelectedJob(json.job);
      setCancelReason("");
      await loadDashboard();
    } finally {
      setActionBusy(false);
    }
  }

  const filteredBuckets = useMemo(() => {
    if (!data) {
      return {
        todayJobs: [],
        tomorrowJobs: [],
        upcomingJobs: [],
        freelanceJobs: [],
        postponedJobs: [],
        workProgressAll: [],
        inHouseWorkProgress: [],
        unassignedJobs: [],
        lateStartJobs: [],
        activeJobs: [],
        completedTodayJobs: [],
        overdueJobs: [],
      };
    }
    const matchesAllFilters = (j: HydratedJob) =>
      matchesCategory(j, categoryFilter) &&
      (selectedPartnerFilter === "ALL" ||
        j.partnerCompanyId === selectedPartnerFilter);

    const todayJobs = data.todayJobs.filter(matchesAllFilters);
    const tomorrowJobs = (data.tomorrowJobs ?? []).filter(matchesAllFilters);
    const upcomingJobs = (data.upcomingJobs ?? []).filter(matchesAllFilters);
    const freelanceJobs = (data.freelanceJobs ?? []).filter(matchesAllFilters);
    const postponedJobs = (data.postponedJobs ?? []).filter(matchesAllFilters);
    const activeJobs = data.activeJobs.filter(matchesAllFilters);
    const workProgressAll = Array.from(
      new Map(
        [...activeJobs, ...todayJobs, ...upcomingJobs]
          .filter((j) => j.status !== "CANCELLED")
          .map((j) => [j.id, j])
      ).values()
    );
    return {
      todayJobs,
      tomorrowJobs,
      upcomingJobs,
      freelanceJobs,
      postponedJobs,
      workProgressAll,
      inHouseWorkProgress: workProgressAll.filter(
        (j) => j.providerType === "IN_HOUSE"
      ),
      unassignedJobs: data.unassignedJobs.filter(matchesAllFilters),
      lateStartJobs: data.lateStartJobs.filter(matchesAllFilters),
      activeJobs,
      completedTodayJobs: data.completedTodayJobs.filter(matchesAllFilters),
      overdueJobs: data.overdueJobs.filter(matchesAllFilters),
    };
  }, [data, categoryFilter, selectedPartnerFilter]);

  const spotlightJobs: HydratedJob[] = useMemo(() => {
    const active = filteredBuckets.activeJobs;
    if (active.length >= 2) return active.slice(0, 2);
    const extras = filteredBuckets.todayJobs.filter(
      (j) =>
        !active.some((a) => a.id === j.id) &&
        !["COMPLETED", "CANCELLED"].includes(j.status)
    );
    return [...active, ...extras].slice(0, 2);
  }, [filteredBuckets]);

  const displayedJobs: HydratedJob[] = (() => {
    switch (bucket) {
      case "WORK_PROGRESS":
        if (progressSubFilter === "FREELANCE") {
          return filteredBuckets.freelanceJobs;
        }
        if (progressSubFilter === "IN_HOUSE") {
          return filteredBuckets.inHouseWorkProgress;
        }
        return filteredBuckets.workProgressAll;
      case "POSTPONED":
        return filteredBuckets.postponedJobs;
      case "TOMORROW":
        return filteredBuckets.tomorrowJobs;
      case "UPCOMING":
        return filteredBuckets.upcomingJobs;
      case "ACTIVE":
        return filteredBuckets.activeJobs;
      case "UNASSIGNED":
        return filteredBuckets.unassignedJobs;
      case "LATE":
        return filteredBuckets.lateStartJobs;
      case "COMPLETED":
        return filteredBuckets.completedTodayJobs;
      case "OVERDUE":
        return filteredBuckets.overdueJobs;
      default:
        return filteredBuckets.todayJobs;
    }
  })();

  const headerTitle =
    categoryFilter === "CLEANING"
      ? "Cleaning Job Live Monitor"
      : categoryFilter === "AC"
      ? "AC Service & Repair Live Monitor"
      : categoryFilter === "PARTNERS"
      ? "Partner Companies Live Job Monitor"
      : "Live Operations Dashboard";

  const headerSubtitle =
    categoryFilter === "CLEANING"
      ? `Real-time Cleaning Crew Monitor (All 7 Service Types) · ${
          data?.todayColombo ?? "Asia/Colombo"
        }`
      : categoryFilter === "AC"
      ? `Real-time AC Preventive & Breakdown Repair Monitor · ${
          data?.todayColombo ?? "Asia/Colombo"
        }`
      : categoryFilter === "PARTNERS"
      ? `Real-time Outsourced Partner Companies Live Job & Crew Monitor · ${
          data?.todayColombo ?? "Asia/Colombo"
        }`
      : `Real-time Cleaning, AC & Partner Companies Monitor · ${
          data?.todayColombo ?? "Asia/Colombo"
        }`;

  return (
    <AdminShell
      title={headerTitle}
      subtitle={headerSubtitle}
      connectionMode={mode}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync
          </button>
          <button
            type="button"
            onClick={() => setManualModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-md shadow-emerald-500/25 hover:brightness-110"
          >
            <PlusCircle className="h-4 w-4" />
            Add Manual Job
          </button>
          <Link
            href="/admin/calendar"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-bold text-white shadow-md shadow-indigo-500/25 hover:brightness-110"
          >
            <CalendarPlus className="h-4 w-4" />
            Schedule Job
          </Link>
        </div>
      }
    >
      {() => (
        <div className="space-y-6">
          {/* Quick Category Switcher Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/admin"
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                  categoryFilter === "ALL"
                    ? "bg-gradient-to-r from-indigo-600 to-cyan-600 text-white shadow"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                All Live Jobs
              </Link>
              <Link
                href="/admin/live/cleaning"
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                  categoryFilter === "CLEANING"
                    ? "bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow"
                    : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Cleaning Job Monitor
              </Link>
              <Link
                href="/admin/live/ac"
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                  categoryFilter === "AC"
                    ? "bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow"
                    : "bg-sky-50 text-sky-800 hover:bg-sky-100"
                }`}
              >
                <AirVent className="h-3.5 w-3.5" />
                AC Job Monitor
              </Link>
              <Link
                href="/admin/live/partners"
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                  categoryFilter === "PARTNERS"
                    ? "bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow"
                    : "bg-violet-50 text-violet-900 hover:bg-violet-100"
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                Partner Companies Monitor
              </Link>
            </div>
            <span className="text-xs font-semibold text-slate-500">
              Live 1-second counters &amp; checklist progress
            </span>
          </div>

          {/* Partner Companies Live Execution Strip (shows WHICH company is doing each live/upcoming job) */}
          {(categoryFilter === "PARTNERS" ||
            filteredBuckets.freelanceJobs.length > 0) &&
            partners.length > 0 && (
              <div className="rounded-3xl border border-violet-200 bg-gradient-to-r from-violet-50 via-white to-fuchsia-50 p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-violet-700" />
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-violet-950">
                      Partner Companies Doing Jobs Now
                    </h2>
                  </div>
                  {selectedPartnerFilter !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setSelectedPartnerFilter("ALL")}
                      className="text-xs font-bold text-violet-700 hover:underline"
                    >
                      Show All Partner Companies
                    </button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {partners.map((p) => {
                    const companyJobs = (data?.freelanceJobs ?? []).filter(
                      (j) => j.partnerCompanyId === p.id
                    );
                    const liveNowJobs = companyJobs.filter((j) =>
                      ["IN_PROGRESS", "ON_THE_WAY", "PAUSED"].includes(j.status)
                    );
                    const isPicked = selectedPartnerFilter === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSelectedPartnerFilter((prev) =>
                            prev === p.id ? "ALL" : p.id
                          );
                          setBucket("WORK_PROGRESS");
                          setProgressSubFilter("FREELANCE");
                        }}
                        className={`rounded-2xl border p-3.5 text-left transition ${
                          isPicked
                            ? "border-violet-600 bg-violet-600 text-white shadow-md"
                            : "border-violet-200 bg-white text-slate-900 hover:border-violet-400"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-extrabold">
                            {p.name}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              liveNowJobs.length > 0
                                ? isPicked
                                  ? "bg-emerald-400 text-slate-950"
                                  : "bg-emerald-100 text-emerald-800"
                                : isPicked
                                ? "bg-white/20 text-white"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {liveNowJobs.length > 0
                              ? `${liveNowJobs.length} Doing Job Now`
                              : `${companyJobs.length} Scheduled`}
                          </span>
                        </div>
                        <p
                          className={`mt-1 truncate text-[11px] ${
                            isPicked ? "text-violet-100" : "text-slate-600"
                          }`}
                        >
                          {liveNowJobs[0]
                            ? `Now: ${liveNowJobs[0].title} (${liveNowJobs[0].customerName})`
                            : companyJobs[0]
                            ? `Next: ${companyJobs[0].dateColombo} ${companyJobs[0].startTimeColombo} · ${companyJobs[0].title}`
                            : `${p.contactPerson} · ${p.workerCount ?? 0} crew`}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

          {/* Colorful KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
            {[
              {
                key: "WORK_PROGRESS" as BucketKey,
                sub: "FREELANCE" as WorkProgressSubFilter,
                label: "Freelance Work",
                value: filteredBuckets.freelanceJobs.length,
                icon: Building2,
                gradient: "from-fuchsia-600 via-violet-600 to-indigo-700",
                ring: "ring-fuchsia-400",
              },
              {
                key: "TODAY" as BucketKey,
                label: "Today's Jobs",
                value: filteredBuckets.todayJobs.length,
                icon: Clock,
                gradient: "from-indigo-600 to-blue-600",
                ring: "ring-indigo-400",
              },
              {
                key: "TOMORROW" as BucketKey,
                label: "Tomorrow",
                value: filteredBuckets.tomorrowJobs.length,
                icon: CalendarDays,
                gradient: "from-sky-500 to-indigo-600",
                ring: "ring-sky-400",
              },
              {
                key: "UPCOMING" as BucketKey,
                label: "Upcoming Jobs",
                value: filteredBuckets.upcomingJobs.length,
                icon: CalendarPlus,
                gradient: "from-teal-500 to-emerald-600",
                ring: "ring-teal-400",
              },
              {
                key: "UNASSIGNED" as BucketKey,
                label: "Unassigned",
                value: filteredBuckets.unassignedJobs.length,
                icon: UserX,
                gradient: "from-violet-600 to-purple-600",
                ring: "ring-violet-400",
              },
              {
                key: "LATE" as BucketKey,
                label: "Late Starts",
                value: filteredBuckets.lateStartJobs.length,
                icon: AlertTriangle,
                gradient: "from-amber-500 to-orange-600",
                ring: "ring-amber-400",
              },
              {
                key: "ACTIVE" as BucketKey,
                label: "Active Now",
                value: filteredBuckets.activeJobs.length,
                icon: Activity,
                gradient: "from-cyan-500 to-teal-600",
                ring: "ring-cyan-400",
              },
              {
                key: "COMPLETED" as BucketKey,
                label: "Completed Today",
                value: filteredBuckets.completedTodayJobs.length,
                icon: CheckCircle2,
                gradient: "from-emerald-500 to-green-600",
                ring: "ring-emerald-400",
              },
              {
                key: "POSTPONED" as BucketKey,
                label: "Postponed",
                value: filteredBuckets.postponedJobs.length,
                icon: AlertTriangle,
                gradient: "from-orange-500 to-rose-600",
                ring: "ring-orange-400",
              },
              {
                key: "OVERDUE" as BucketKey,
                label: "Overdue Visits",
                value: filteredBuckets.overdueJobs.length,
                icon: AlertOctagon,
                gradient: "from-rose-500 to-red-600",
                ring: "ring-rose-400",
              },
            ].map((card) => {
              const Icon = card.icon;
              const subTarget = "sub" in card ? card.sub : undefined;
              const isSelected =
                bucket === card.key &&
                (!subTarget || progressSubFilter === subTarget);
              return (
                <button
                  key={`${card.key}-${subTarget ?? "main"}`}
                  type="button"
                  onClick={() => {
                    setBucket(card.key);
                    if (subTarget) setProgressSubFilter(subTarget);
                  }}
                  className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${
                    card.gradient
                  } p-4 text-left text-white shadow-lg transition hover:-translate-y-0.5 ${
                    isSelected ? `ring-4 ${card.ring}` : ""
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-white/85">
                      {card.label}
                    </span>
                    <Icon className="h-5 w-5 text-white/80" />
                  </div>
                  <p className="mt-3 text-3xl font-extrabold">{card.value}</p>
                </button>
              );
            })}
          </div>

          {/* Live 2-Job Colorful Spotlight with Real-Time 1s Counter & Progress */}
          {spotlightJobs.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 animate-ping rounded-full bg-emerald-500" />
                  <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-800">
                    Live Monitor Spotlight ({spotlightJobs.length} Active / Next
                    Live Jobs)
                  </h2>
                </div>
                <span className="text-xs font-semibold text-slate-500">
                  Real-time 1s timer &amp; task progress
                </span>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                {spotlightJobs.map((job) => {
                  const tel = getLiveJobTelemetry(job, nowMs);
                  const cardGradient =
                    job.jobType === "CLEANING"
                      ? "from-emerald-600 via-teal-600 to-cyan-700"
                      : job.jobType === "AC_PREVENTIVE"
                      ? "from-sky-600 via-indigo-600 to-violet-700"
                      : "from-amber-500 via-orange-600 to-rose-600";

                  return (
                    <div
                      key={job.id}
                      onClick={() => {
                        setSelectedJob(job);
                        setActionError("");
                      }}
                      className={`cursor-pointer overflow-hidden rounded-3xl bg-gradient-to-br ${cardGradient} p-5 text-white shadow-xl transition hover:-translate-y-0.5`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-extrabold backdrop-blur">
                              <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                              {job.status.replace(/_/g, " ")}
                            </span>
                            <span className="font-mono text-xs font-bold text-white/90">
                              {job.jobCode}
                            </span>
                            <span className="rounded-full bg-black/20 px-2.5 py-0.5 text-[11px] font-bold text-white">
                              {job.serviceSubtype}
                            </span>
                            <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-extrabold text-slate-900 shadow-sm">
                              {job.providerType === "PARTNER"
                                ? `Doing Job: ${job.partnerCompanyName || "Partner"}`
                                : "Doing Job: In-House Crew"}
                            </span>
                          </div>
                          <h3 className="mt-2 truncate text-lg font-extrabold">
                            {job.title}
                          </h3>
                          <p className="mt-0.5 truncate text-xs text-white/85">
                            {job.customerName} — {job.siteName} ({job.siteCity})
                          </p>
                        </div>

                        {/* Real-Time Ticking Counter */}
                        <div className="rounded-2xl border border-white/25 bg-black/25 px-4 py-2.5 text-right backdrop-blur">
                          <div className="flex items-center justify-end gap-1 text-[10px] font-bold uppercase tracking-wider text-white/80">
                            <Timer className="h-3.5 w-3.5" />
                            {tel.counterSubtext}
                          </div>
                          <p className="mt-0.5 font-mono text-2xl font-extrabold tracking-tight text-white">
                            {tel.counterText}
                          </p>
                        </div>
                      </div>

                      {/* Real-Time Progress Bar */}
                      <div className="mt-4 space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span>
                            {tel.totalChecks > 0
                              ? `Checklist Progress: ${tel.doneChecks}/${tel.totalChecks} items`
                              : "Live Execution Progress"}
                          </span>
                          <span className="font-mono text-sm font-extrabold">
                            {tel.progressPercent}%
                          </span>
                        </div>
                        <div className="h-3 w-full overflow-hidden rounded-full bg-black/25 p-0.5">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-white via-amber-200 to-emerald-200 transition-all duration-500"
                            style={{ width: `${tel.progressPercent}%` }}
                          />
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap gap-1.5">
                          {job.assignedWorkers.length === 0 ? (
                            <span className="rounded-full bg-black/25 px-2.5 py-1 font-bold text-amber-200">
                              Unassigned
                            </span>
                          ) : (
                            job.assignedWorkers.map((w) => (
                              <span
                                key={w.id}
                                className="rounded-full bg-white/20 px-2.5 py-1 font-bold text-white"
                              >
                                {w.fullName}
                              </span>
                            ))
                          )}
                        </div>
                        <span className="font-bold text-white/90">
                          {job.startTimeColombo} – {job.endTimeColombo} (+05:30)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid gap-6 xl:grid-cols-3">
            {/* Live Job Monitor List */}
            <div className="xl:col-span-2 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    {bucket === "WORK_PROGRESS"
                      ? `Work Progress · ${
                          progressSubFilter === "FREELANCE"
                            ? "Live Freelance Work"
                            : progressSubFilter === "IN_HOUSE"
                            ? "Live In-House Work"
                            : "All Live Work"
                        } (${displayedJobs.length})`
                      : bucket === "POSTPONED"
                      ? `Postponed Jobs (${displayedJobs.length})`
                      : bucket === "UPCOMING"
                      ? `Upcoming Job List (${displayedJobs.length})`
                      : bucket === "TOMORROW"
                      ? `Tomorrow's Jobs (${displayedJobs.length})`
                      : `Live Job Monitor (${displayedJobs.length})`}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {bucket === "UPCOMING"
                      ? "Next 30 days of scheduled & active visits (Today onward)"
                      : "Updates automatically via Server-Sent Events when field staff or partner crew progress work"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["WORK_PROGRESS", `Work Progress (${filteredBuckets.workProgressAll.length})`],
                      ["POSTPONED", `Postponed (${filteredBuckets.postponedJobs.length})`],
                      ["TODAY", `Today (${filteredBuckets.todayJobs.length})`],
                      ["TOMORROW", `Tomorrow (${filteredBuckets.tomorrowJobs.length})`],
                      ["UPCOMING", `Upcoming Jobs (${filteredBuckets.upcomingJobs.length})`],
                      ["ACTIVE", `Active (${filteredBuckets.activeJobs.length})`],
                      ["UNASSIGNED", `Unassigned (${filteredBuckets.unassignedJobs.length})`],
                      ["LATE", `Late (${filteredBuckets.lateStartJobs.length})`],
                      ["COMPLETED", `Completed (${filteredBuckets.completedTodayJobs.length})`],
                      ["OVERDUE", `Overdue (${filteredBuckets.overdueJobs.length})`],
                    ] as Array<[BucketKey, string]>
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setBucket(k)}
                      className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                        bucket === k
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sub-tabs directly under Work Progress: All Live Work | Freelance Work | In-House Work */}
              {bucket === "WORK_PROGRESS" && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-violet-200 bg-violet-50/70 px-3.5 py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        [
                          "ALL",
                          `All Live Work (${filteredBuckets.workProgressAll.length})`,
                        ],
                        [
                          "FREELANCE",
                          `Freelance Work (${filteredBuckets.freelanceJobs.length})`,
                        ],
                        [
                          "IN_HOUSE",
                          `In-House Work (${filteredBuckets.inHouseWorkProgress.length})`,
                        ],
                      ] as Array<[WorkProgressSubFilter, string]>
                    ).map(([sk, slbl]) => (
                      <button
                        key={sk}
                        type="button"
                        onClick={() => setProgressSubFilter(sk)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition ${
                          progressSubFilter === sk
                            ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow"
                            : "bg-white text-slate-700 hover:bg-violet-100"
                        }`}
                      >
                        {sk === "FREELANCE" && (
                          <Building2 className="h-3.5 w-3.5" />
                        )}
                        {slbl}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] font-bold text-violet-900">
                    Real-time timer &amp; checklist completion
                  </span>
                </div>
              )}

              {displayedJobs.length === 0 ? (
                <div className="py-14 text-center text-sm text-slate-500">
                  No jobs in this bucket right now.
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {displayedJobs.map((job) => {
                    const meta = JOB_TYPE_META[job.jobType];
                    const tel = getLiveJobTelemetry(job, nowMs);
                    return (
                      <div
                        key={job.id}
                        onClick={() => {
                          setSelectedJob(job);
                          setActionError("");
                        }}
                        className={`cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300 hover:shadow-md ${meta.cardBorderClass}`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-slate-500">
                                {job.jobCode}
                              </span>
                              <JobTypeBadge type={job.jobType} />
                              <ProviderBadge
                                providerType={job.providerType}
                                partnerCompanyName={job.partnerCompanyName}
                              />
                              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                                {job.serviceSubtype}
                              </span>
                              {job.isManual && (
                                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-extrabold text-indigo-700 border border-indigo-200">
                                  Manual
                                </span>
                              )}
                              <JobStatusBadge status={job.status} />
                              {job.isLateStart && (
                                <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">
                                  Late Start
                                </span>
                              )}
                              {job.isOverdue && (
                                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">
                                  Overdue
                                </span>
                              )}
                            </div>
                            <h3 className="mt-1.5 text-sm font-extrabold text-slate-900">
                              {job.title}
                            </h3>
                            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
                              <MapPin className="h-3.5 w-3.5 text-slate-400" />
                              {job.customerName} — {job.siteName} ({job.siteCity})
                            </p>
                            {job.status === "PAUSED" && job.pauseReason && (
                              <p className="mt-1.5 inline-block rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-[11px] font-bold text-orange-900">
                                Postponed Reason: {job.pauseReason}
                              </p>
                            )}
                          </div>

                          <div className="text-right">
                            <p className="text-xs font-extrabold text-indigo-700">
                              {job.dateColombo} · {job.startTimeColombo} –{" "}
                              {job.endTimeColombo}
                            </p>
                            <div className="mt-1.5 flex items-center justify-end gap-2">
                              <span className="font-mono text-[11px] font-extrabold text-slate-700">
                                {tel.counterSubtext}: {tel.counterText}
                              </span>
                              <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-indigo-600"
                                  style={{ width: `${tel.progressPercent}%` }}
                                />
                              </div>
                              <span className="font-mono text-[11px] font-bold text-indigo-700">
                                {tel.progressPercent}%
                              </span>
                            </div>
                            <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                              {job.assignedWorkers.length === 0 ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 border border-rose-200">
                                  <UserX className="h-3 w-3" /> Unassigned
                                </span>
                              ) : (
                                job.assignedWorkers.map((w) => (
                                  <span
                                    key={w.id}
                                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700"
                                  >
                                    <span
                                      className="h-2 w-2 rounded-full"
                                      style={{ backgroundColor: w.avatarColor }}
                                    />
                                    {w.fullName}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Column: Real-Time SSE Feed & Audit History */}
            <div className="space-y-6">
              <div className="rounded-3xl border border-indigo-200 bg-gradient-to-br from-indigo-950 via-slate-900 to-violet-950 p-5 text-white shadow-lg">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-cyan-200">
                    Real-Time Field Activity Stream
                  </h3>
                  <span className="h-2.5 w-2.5 animate-ping rounded-full bg-emerald-400" />
                </div>
                {liveFeed.length === 0 ? (
                  <p className="mt-4 text-xs text-indigo-200/80">
                    Listening for live status changes from field workers and
                    dispatchers...
                  </p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {liveFeed.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-xl border border-white/10 bg-white/10 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between font-bold text-emerald-300">
                          <span>{ev.eventType}</span>
                          <span className="font-mono text-[10px] text-indigo-200">
                            #{ev.id}
                          </span>
                        </div>
                        <p className="mt-1 text-white/90">
                          {String(ev.payload.jobCode || "")}{" "}
                          {ev.payload.toStatus
                            ? `→ ${String(ev.payload.toStatus)}`
                            : ""}{" "}
                          {ev.payload.actorName
                            ? `by ${String(ev.payload.actorName)}`
                            : ""}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <History className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Recent Audit Trail
                  </h3>
                </div>
                <div className="mt-3 max-h-80 space-y-2.5 overflow-y-auto pr-1">
                  {(data?.recentAuditLogs ?? []).map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">
                          {log.actorName}{" "}
                          <span className="text-[10px] font-semibold text-indigo-600">
                            ({log.actorRole})
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {log.displayTimeColombo}
                        </span>
                      </div>
                      <p className="mt-0.5 text-slate-600">
                        {log.action}
                        {log.fromStatus && log.toStatus
                          ? `: ${log.fromStatus} → ${log.toStatus}`
                          : log.toStatus
                          ? ` (${log.toStatus})`
                          : ""}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Job Action Drawer / Modal */}
          {selectedJob && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-500">
                        {selectedJob.jobCode}
                      </span>
                      <JobTypeBadge type={selectedJob.jobType} />
                      <JobStatusBadge status={selectedJob.status} />
                    </div>
                    <h3 className="mt-2 text-lg font-extrabold text-slate-900">
                      {selectedJob.title}
                    </h3>
                    <p className="text-xs text-slate-600">
                      {selectedJob.customerName} · {selectedJob.siteName} (
                      {selectedJob.dateColombo} {selectedJob.startTimeColombo}–
                      {selectedJob.endTimeColombo})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedJob(null)}
                    className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <XCircle className="h-5 w-5" />
                  </button>
                </div>

                {actionError && (
                  <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                    {actionError}
                  </div>
                )}

                <div className="mt-4 rounded-2xl bg-slate-50 p-4 text-xs space-y-2">
                  <p>
                    <strong>Service Type:</strong> {selectedJob.serviceSubtype}
                  </p>
                  <p>
                    <strong>Site Contact:</strong>{" "}
                    {selectedJob.siteContactName} (
                    {selectedJob.siteContactPhone})
                  </p>
                  <p>
                    <strong>Access Notes:</strong>{" "}
                    {selectedJob.siteAccessNotes || "None"}
                  </p>
                  <p>
                    <strong>Assigned Crew:</strong>{" "}
                    {selectedJob.assignedWorkers.length > 0
                      ? selectedJob.assignedWorkers
                          .map((w) => `${w.fullName} (${w.role})`)
                          .join(", ")
                      : "Unassigned — open Calendar to assign workers"}
                  </p>
                  {selectedJob.workerNotes && (
                    <p>
                      <strong>Field Notes:</strong> {selectedJob.workerNotes}
                    </p>
                  )}
                </div>

                <div className="mt-5 space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Dispatch Status Controls
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {selectedJob.status === "ASSIGNED" && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          handleQuickStatus(selectedJob.id, "ON_THE_WAY")
                        }
                        className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-700"
                      >
                        Mark On the Way
                      </button>
                    )}
                    {selectedJob.status === "ON_THE_WAY" && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          handleQuickStatus(selectedJob.id, "IN_PROGRESS")
                        }
                        className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600"
                      >
                        Start Job (In Progress)
                      </button>
                    )}
                    {selectedJob.status === "IN_PROGRESS" && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          handleQuickStatus(selectedJob.id, "COMPLETED")
                        }
                        className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Mark Completed
                      </button>
                    )}
                    <Link
                      href={`/admin/calendar?date=${selectedJob.dateColombo}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Assign / Reschedule in Calendar
                    </Link>
                  </div>

                  {!["COMPLETED", "CANCELLED"].includes(selectedJob.status) && (
                    <div className="mt-4 border-t border-slate-100 pt-4">
                      <label className="block text-xs font-semibold text-slate-700">
                        Cancel Job (Reason Required)
                      </label>
                      <div className="mt-1.5 flex gap-2">
                        <input
                          type="text"
                          placeholder="e.g. Client requested postponement due to power outage"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            handleQuickStatus(selectedJob.id, "CANCELLED")
                          }
                          className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
                        >
                          Cancel Job
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <ManualJobModal
            open={manualModalOpen}
            onClose={() => setManualModalOpen(false)}
            onCreated={loadDashboard}
          />
        </div>
      )}
    </AdminShell>
  );
}
