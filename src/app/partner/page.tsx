"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  History,
  LogOut,
  MapPin,
  Phone,
  Plus,
  QrCode,
  Search,
  Timer,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wifi,
  X,
} from "lucide-react";
import { InstallPwaButton } from "@/components/InstallPwaButton";
import { ShareAppAccessModal } from "@/components/ShareAppAccessModal";
import { PartnerCalendar } from "@/components/partner/PartnerCalendar";
import { JobStatusBadge, JobTypeBadge } from "@/components/ui-badges";
import { useLiveEvents } from "@/hooks/useLiveEvents";
import { getLiveJobTelemetry } from "@/lib/job-telemetry";
import { HydratedJob } from "@/lib/queries";
import { addCalendarDays, toColomboDateString } from "@/lib/timezone";
import {
  AuthenticatedUser,
  TimeOffRange,
  WorkerAvailabilityStatus,
  WorkingHoursConfig,
} from "@/lib/types";

type PartnerTab =
  | "TODAY"
  | "TOMORROW"
  | "UPCOMING"
  | "WORK_PROGRESS"
  | "POSTPONED"
  | "CALENDAR"
  | "NEW"
  | "ONGOING"
  | "HISTORY"
  | "WORKERS";

type PartnerProgressSubTab = "LIVE_FREELANCE" | "ALL_ONGOING" | "COMPLETED";

interface PartnerWorkerRow {
  id: string;
  fullName: string;
  role: "CLEANER" | "TECHNICIAN";
  phoneE164: string;
  skills: string[];
  workingHours: WorkingHoursConfig;
  timeOffRanges: TimeOffRange[];
  isActive: boolean;
}

interface PartnerWorkerAvailability extends PartnerWorkerRow {
  availabilityStatus: WorkerAvailabilityStatus;
  leaveReason: string | null;
  conflictingBooking: {
    jobCode: string;
    startTimeColombo: string;
    endTimeColombo: string;
  } | null;
}

interface PartnerWorkerHistoryItem {
  workerId: string;
  fullName: string;
  role: string;
  assignedVisits: number;
  completedVisits: number;
  workedMinutes: number;
  jobs: Array<{
    jobId: string;
    jobCode: string;
    title: string;
    dateColombo: string;
    status: string;
    noWorkerHoursAwarded: boolean;
  }>;
}

const WEEKDAYS_LABELS = [
  { val: 1, label: "Mon" },
  { val: 2, label: "Tue" },
  { val: 3, label: "Wed" },
  { val: 4, label: "Thu" },
  { val: 5, label: "Fri" },
  { val: 6, label: "Sat" },
  { val: 0, label: "Sun" },
];

const AVAIL_BADGE_META: Record<
  WorkerAvailabilityStatus,
  { label: string; badgeClass: string }
> = {
  AVAILABLE: {
    label: "Available",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-300",
  },
  ALREADY_BOOKED: {
    label: "Already Booked",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-300",
  },
  ON_LEAVE: {
    label: "On Leave",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-300",
  },
  OUTSIDE_WORKING_HOURS: {
    label: "Outside Working Hours",
    badgeClass: "bg-slate-200 text-slate-700 border-slate-300",
  },
};

export default function PartnerPortalDashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<PartnerTab>("WORK_PROGRESS");
  const [progressSubTab, setProgressSubTab] =
    useState<PartnerProgressSubTab>("LIVE_FREELANCE");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [jobs, setJobs] = useState<HydratedJob[]>([]);
  const [workers, setWorkers] = useState<PartnerWorkerRow[]>([]);
  const [workerHistory, setWorkerHistory] = useState<PartnerWorkerHistoryItem[]>(
    []
  );
  const [reportSummary, setReportSummary] = useState<Record<string, number>>({});
  const [historySearch, setHistorySearch] = useState("");
  const [bannerMsg, setBannerMsg] = useState("");
  const [bannerError, setBannerError] = useState("");

  // Job Assignment & Review Modal
  const [selectedJob, setSelectedJob] = useState<HydratedJob | null>(null);
  const [jobAvailability, setJobAvailability] = useState<
    PartnerWorkerAvailability[]
  >([]);
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<string[]>([]);
  const [reviewChecklist, setReviewChecklist] = useState<
    HydratedJob["detailsPayload"]["checklist"]
  >([]);
  const [reviewNotes, setReviewNotes] = useState("");
  const [modalError, setModalError] = useState("");
  const [savingModal, setSavingModal] = useState(false);

  // Worker Create / Edit Modal
  const [workerModalOpen, setWorkerModalOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState<PartnerWorkerRow | null>(
    null
  );
  const [wName, setWName] = useState("");
  const [wPhone, setWPhone] = useState("");
  const [wPassword, setWPassword] = useState("");
  const [wRole, setWRole] = useState<"CLEANER" | "TECHNICIAN">("CLEANER");
  const [wSkillsText, setWSkillsText] = useState("");
  const [wStartTime, setWStartTime] = useState("08:00");
  const [wEndTime, setWEndTime] = useState("18:00");
  const [wDays, setWDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  // Share Worker App QR / WhatsApp / SMS Modal
  const [shareWorkerModal, setShareWorkerModal] = useState<{
    open: boolean;
    name?: string;
    phone?: string;
  }>({ open: false });
  const [wLeaveStart, setWLeaveStart] = useState("");
  const [wLeaveEnd, setWLeaveEnd] = useState("");
  const [wLeaveReason, setWLeaveReason] = useState("");
  const [wActive, setWActive] = useState(true);

  const todayColombo = useMemo(() => toColomboDateString(new Date()), []);
  const tomorrowColombo = useMemo(
    () => addCalendarDays(todayColombo, 1),
    [todayColombo]
  );

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadAll = useCallback(async () => {
    const [meRes, repRes, wrkRes] = await Promise.all([
      fetch("/api/auth/me?realm=partner", { cache: "no-store" }),
      fetch(
        `/api/partner/reports?fromDate=${addCalendarDays(
          todayColombo,
          -60
        )}&toDate=${addCalendarDays(todayColombo, 90)}`,
        { cache: "no-store" }
      ),
      fetch("/api/partner/workers", { cache: "no-store" }),
    ]);

    if (!meRes.ok) {
      const fieldMe = await fetch("/api/auth/me?realm=field", {
        cache: "no-store",
      });
      if (fieldMe.ok) {
        router.replace("/work");
        return;
      }
      router.replace("/partner/login");
      return;
    }

    const meData = await meRes.json();
    setUser(meData.user);

    if (repRes.ok) {
      const repData = await repRes.json();
      setJobs(repData.jobs ?? []);
      setWorkerHistory(repData.workerHistory ?? []);
      setReportSummary(repData.summary ?? {});
    }
    if (wrkRes.ok) {
      const wData = await wrkRes.json();
      setWorkers(wData.workers ?? []);
    }
    setLoading(false);
  }, [router, todayColombo]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const { mode } = useLiveEvents({
    realm: "partner",
    enabled: Boolean(user),
    onEvents: () => {
      loadAll();
    },
  });

  async function handleSignOut() {
    await fetch("/api/auth/me", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ realm: "partner" }),
    }).catch(() => {});
    router.replace("/partner/login");
  }

  async function openJobModal(job: HydratedJob) {
    setSelectedJob(job);
    setSelectedWorkerIds(job.assignedWorkers.map((w) => w.id));
    setReviewChecklist(job.detailsPayload.checklist ?? []);
    setReviewNotes(job.workerNotes ?? "");
    setModalError("");

    const sp = new URLSearchParams({
      date: job.dateColombo,
      startTime: job.startTimeColombo,
      durationMinutes: String(job.durationMinutes),
      excludeJobId: job.id,
    });
    const res = await fetch(`/api/partner/workers?${sp.toString()}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const d = await res.json();
      setJobAvailability(d.workers ?? []);
    }
  }

  async function handleSaveWorkerAssignment() {
    if (!selectedJob) return;
    setModalError("");
    setSavingModal(true);
    try {
      const res = await fetch(`/api/jobs/${selectedJob.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          realm: "partner",
          workerIds: selectedWorkerIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setModalError(data.error || "Could not assign workers");
        return;
      }
      setBannerMsg(
        `Updated crew assignment on ${selectedJob.jobCode} cleanly.`
      );
      setSelectedJob(null);
      await loadAll();
    } finally {
      setSavingModal(false);
    }
  }

  async function handlePartnerCompleteJob() {
    if (!selectedJob) return;
    setModalError("");
    setSavingModal(true);
    try {
      const nextPayload = {
        ...selectedJob.detailsPayload,
        checklist: reviewChecklist ?? [],
      };
      const res = await fetch(`/api/jobs/${selectedJob.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          realm: "partner",
          status: "COMPLETED",
          detailsPayload: nextPayload,
          workerNotes: reviewNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setModalError(
          data.error || "Complete all mandatory checklist items first."
        );
        return;
      }
      setBannerMsg(
        `${selectedJob.jobCode} marked completed by Partner Admin (no worker hours recorded).`
      );
      setSelectedJob(null);
      await loadAll();
    } finally {
      setSavingModal(false);
    }
  }

  function openWorkerModal(worker?: PartnerWorkerRow) {
    setBannerError("");
    if (worker) {
      setEditingWorker(worker);
      setWName(worker.fullName);
      setWPhone(worker.phoneE164);
      setWPassword("");
      setWRole(worker.role);
      setWSkillsText((worker.skills ?? []).join(", "));
      setWStartTime(worker.workingHours?.start || "08:00");
      setWEndTime(worker.workingHours?.end || "18:00");
      setWDays(worker.workingHours?.days ?? [1, 2, 3, 4, 5, 6]);
      setWLeaveStart(worker.timeOffRanges?.[0]?.startDate || "");
      setWLeaveEnd(worker.timeOffRanges?.[0]?.endDate || "");
      setWLeaveReason(worker.timeOffRanges?.[0]?.reason || "");
      setWActive(worker.isActive);
    } else {
      setEditingWorker(null);
      setWName("");
      setWPhone("");
      setWPassword("");
      setWRole("CLEANER");
      setWSkillsText("Commercial Cleaning, Sanitization");
      setWStartTime("08:00");
      setWEndTime("18:00");
      setWDays([1, 2, 3, 4, 5, 6]);
      setWLeaveStart("");
      setWLeaveEnd("");
      setWLeaveReason("");
      setWActive(true);
    }
    setWorkerModalOpen(true);
  }

  async function handleSaveWorker(e: React.FormEvent) {
    e.preventDefault();
    setBannerError("");
    const skills = wSkillsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const timeOffRanges: TimeOffRange[] =
      wLeaveStart && wLeaveEnd
        ? [
            {
              startDate: wLeaveStart,
              endDate: wLeaveEnd,
              reason: wLeaveReason || "Leave",
            },
          ]
        : [];

    const payload = {
      fullName: wName,
      phone: wPhone,
      ...(wPassword.trim() ? { password: wPassword.trim() } : {}),
      role: wRole,
      skills,
      workingHours: {
        start: wStartTime,
        end: wEndTime,
        days: wDays,
      },
      timeOffRanges,
      isActive: wActive,
    };

    const url = editingWorker
      ? `/api/partner/workers/${editingWorker.id}`
      : "/api/partner/workers";
    const method = editingWorker ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setBannerError(data.error || "Could not save worker");
      return;
    }
    setWorkerModalOpen(false);
    setBannerMsg(
      editingWorker
        ? `Updated ${data.worker.fullName}.`
        : `Added ${data.worker.fullName} to your crew.`
    );
    await loadAll();
  }

  async function handleDeleteWorker(w: PartnerWorkerRow) {
    if (
      !window.confirm(
        `Delete worker "${w.fullName}" (${w.phoneE164}) from your company?`
      )
    ) {
      return;
    }
    setBannerError("");
    const res = await fetch(`/api/partner/workers/${w.id}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) {
      setBannerError(data.error || "Could not delete worker");
      return;
    }
    setBannerMsg(`Deleted ${w.fullName} from your crew.`);
    await loadAll();
  }

  const todayJobs = useMemo(
    () =>
      jobs.filter(
        (j) => j.dateColombo === todayColombo && j.status !== "CANCELLED"
      ),
    [jobs, todayColombo]
  );

  const tomorrowJobs = useMemo(
    () =>
      jobs.filter(
        (j) => j.dateColombo === tomorrowColombo && j.status !== "CANCELLED"
      ),
    [jobs, tomorrowColombo]
  );

  const upcomingJobs = useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.dateColombo >= todayColombo &&
          !["COMPLETED", "CANCELLED"].includes(j.status)
      ),
    [jobs, todayColombo]
  );

  const newAwaitingJobs = useMemo(
    () =>
      jobs.filter(
        (j) =>
          (j.status === "SCHEDULED" || j.assignedWorkers.length === 0) &&
          !["COMPLETED", "CANCELLED"].includes(j.status)
      ),
    [jobs]
  );

  const scheduledOngoingJobs = useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.assignedWorkers.length > 0 &&
          ["ASSIGNED", "ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(
            j.status
          )
      ),
    [jobs]
  );

  const liveActiveProgressJobs = useMemo(
    () =>
      jobs.filter((j) =>
        ["ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(j.status)
      ),
    [jobs]
  );

  const progressTabJobs = useMemo(() => {
    if (progressSubTab === "LIVE_FREELANCE") {
      return liveActiveProgressJobs.length > 0
        ? liveActiveProgressJobs
        : scheduledOngoingJobs;
    }
    if (progressSubTab === "COMPLETED") {
      return jobs.filter((j) => j.status === "COMPLETED").slice(0, 30);
    }
    return jobs.filter((j) =>
      ["SCHEDULED", "ASSIGNED", "ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(
        j.status
      )
    );
  }, [progressSubTab, liveActiveProgressJobs, scheduledOngoingJobs, jobs]);

  const postponedJobs = useMemo(
    () => jobs.filter((j) => j.status === "PAUSED"),
    [jobs]
  );

  const activeListJobs = useMemo(() => {
    switch (tab) {
      case "TODAY":
        return todayJobs;
      case "TOMORROW":
        return tomorrowJobs;
      case "UPCOMING":
        return upcomingJobs;
      case "POSTPONED":
        return postponedJobs;
      case "NEW":
        return newAwaitingJobs;
      case "ONGOING":
        return scheduledOngoingJobs;
      default:
        return [];
    }
  }, [tab, todayJobs, tomorrowJobs, upcomingJobs, postponedJobs, newAwaitingJobs, scheduledOngoingJobs]);

  const completedHistoryJobs = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return jobs
      .filter((j) => j.status === "COMPLETED")
      .filter(
        (j) =>
          !q ||
          j.jobCode.toLowerCase().includes(q) ||
          j.title.toLowerCase().includes(q) ||
          j.siteName.toLowerCase().includes(q) ||
          j.assignedWorkers.some((w) => w.fullName.toLowerCase().includes(q))
      )
      .reverse();
  }, [jobs, historySearch]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
        <span className="text-sm font-bold text-violet-300">
          Opening Partner Portal (Sri Lanka Time · UTC+05:30)...
        </span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-16">
      {/* Header (Responsive Desktop + Android + iPhone PWA) */}
      <header className="sticky top-0 z-30 bg-gradient-to-r from-violet-950 via-indigo-950 to-slate-900 px-4 py-4 text-white shadow-lg lg:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-tr from-violet-400 to-cyan-400 text-slate-950 shadow">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold lg:text-lg">
                {user?.partnerCompanyName || "Partner Portal"}
              </h1>
              <p className="text-xs text-violet-200">
                {user?.fullName} · Restricted Partner Admin ({todayColombo} SLST)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                mode === "SSE_LIVE"
                  ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/30"
                  : "bg-amber-500/20 text-amber-200 border border-amber-400/30"
              }`}
            >
              <Wifi className="h-3.5 w-3.5" />
              {mode === "SSE_LIVE" ? "Live Updates" : "Sync Polling"}
            </span>

            <InstallPwaButton
              appName="CLS Partner App"
              label="Add to Mobile Screen"
            />

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1 rounded-xl bg-rose-500/20 border border-rose-400/30 px-3 py-1.5 text-xs font-bold text-rose-100 hover:bg-rose-500/30"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5 space-y-5 lg:px-8">
        {bannerMsg && (
          <div className="flex items-center justify-between rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900">
            <span>{bannerMsg}</span>
            <button
              type="button"
              onClick={() => setBannerMsg("")}
              className="text-emerald-700"
            >
              Dismiss
            </button>
          </div>
        )}
        {bannerError && (
          <div className="flex items-center justify-between rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
            <span>{bannerError}</span>
            <button
              type="button"
              onClick={() => setBannerError("")}
              className="text-rose-600"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Clickable Summary Cards (Work Progress, Today, Tomorrow, Upcoming, Postponed, Needs Staff) */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          <button
            type="button"
            onClick={() => setTab("WORK_PROGRESS")}
            className={`rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-600 p-4 text-left text-white shadow transition hover:-translate-y-0.5 ${
              tab === "WORK_PROGRESS" ? "ring-4 ring-emerald-300" : ""
            }`}
          >
            <span className="text-[11px] font-bold uppercase opacity-90">
              Live Work Progress
            </span>
            <p className="mt-1 text-2xl font-extrabold">
              {liveActiveProgressJobs.length}{" "}
              <span className="text-xs font-bold opacity-85">
                / {scheduledOngoingJobs.length} crew
              </span>
            </p>
          </button>
          <button
            type="button"
            onClick={() => setTab("TODAY")}
            className={`rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-600 p-4 text-left text-white shadow transition hover:-translate-y-0.5 ${
              tab === "TODAY" ? "ring-4 ring-indigo-300" : ""
            }`}
          >
            <span className="text-[11px] font-bold uppercase opacity-90">
              Today&apos;s Jobs
            </span>
            <p className="mt-1 text-2xl font-extrabold">{todayJobs.length}</p>
          </button>
          <button
            type="button"
            onClick={() => setTab("TOMORROW")}
            className={`rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-600 p-4 text-left text-white shadow transition hover:-translate-y-0.5 ${
              tab === "TOMORROW" ? "ring-4 ring-sky-300" : ""
            }`}
          >
            <span className="text-[11px] font-bold uppercase opacity-90">
              Tomorrow&apos;s Jobs
            </span>
            <p className="mt-1 text-2xl font-extrabold">
              {tomorrowJobs.length}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setTab("UPCOMING")}
            className={`rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 p-4 text-left text-white shadow transition hover:-translate-y-0.5 ${
              tab === "UPCOMING" ? "ring-4 ring-violet-300" : ""
            }`}
          >
            <span className="text-[11px] font-bold uppercase opacity-90">
              Upcoming Jobs
            </span>
            <p className="mt-1 text-2xl font-extrabold">
              {upcomingJobs.length}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setTab("POSTPONED")}
            className={`rounded-2xl bg-gradient-to-br from-orange-500 to-rose-600 p-4 text-left text-white shadow transition hover:-translate-y-0.5 ${
              tab === "POSTPONED" ? "ring-4 ring-orange-300" : ""
            }`}
          >
            <span className="text-[11px] font-bold uppercase opacity-90">
              Postponed Jobs
            </span>
            <p className="mt-1 text-2xl font-extrabold">
              {postponedJobs.length}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setTab("NEW")}
            className={`rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 p-4 text-left text-white shadow transition hover:-translate-y-0.5 ${
              tab === "NEW" ? "ring-4 ring-amber-300" : ""
            }`}
          >
            <span className="text-[11px] font-bold uppercase opacity-90">
              Needs Staff
            </span>
            <p className="mt-1 text-2xl font-extrabold">
              {newAwaitingJobs.length}
            </p>
          </button>
        </div>

        {/* Responsive Tab Navigation */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm sm:grid-cols-5 lg:grid-cols-10">
          {(
            [
              ["WORK_PROGRESS", `Work Progress (${scheduledOngoingJobs.length})`, Activity],
              ["POSTPONED", `Postponed (${postponedJobs.length})`, Timer],
              ["TODAY", `Today (${todayJobs.length})`, Clock],
              ["TOMORROW", `Tomorrow (${tomorrowJobs.length})`, CalendarRange],
              ["UPCOMING", `Upcoming (${upcomingJobs.length})`, CalendarClock],
              ["CALENDAR", "Calendar", CalendarDays],
              ["NEW", `Needs Staff (${newAwaitingJobs.length})`, ClipboardCheck],
              ["ONGOING", `Ongoing (${scheduledOngoingJobs.length})`, UserCheck],
              ["HISTORY", `History (${completedHistoryJobs.length})`, History],
              ["WORKERS", `Workers (${workers.length})`, Users],
            ] as Array<[PartnerTab, string, React.ElementType]>
          ).map(([k, label, Icon]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-extrabold transition ${
                tab === k
                  ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {/* Work Progress Tab (Live Freelance Work Sub-Tabs + Real-Time 1s Timers & Progress Bars) */}
        {tab === "WORK_PROGRESS" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 animate-ping rounded-full bg-emerald-500" />
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    Work Progress · Live Freelance Monitor
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Real-time 1s timers, checklist progress &amp; worker status
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    [
                      "LIVE_FREELANCE",
                      `Freelance Live Work (${liveActiveProgressJobs.length})`,
                    ],
                    [
                      "ALL_ONGOING",
                      `All Scheduled (${scheduledOngoingJobs.length + newAwaitingJobs.length})`,
                    ],
                    [
                      "COMPLETED",
                      `Completed (${completedHistoryJobs.length})`,
                    ],
                  ] as Array<[PartnerProgressSubTab, string]>
                ).map(([sk, slbl]) => (
                  <button
                    key={sk}
                    type="button"
                    onClick={() => setProgressSubTab(sk)}
                    className={`rounded-full px-3 py-1.5 text-xs font-extrabold transition ${
                      progressSubTab === sk
                        ? "bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {slbl}
                  </button>
                ))}
              </div>
            </div>

            {progressTabJobs.length === 0 ? (
              <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
                No freelance work in this view right now.
              </div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {progressTabJobs.map((job) => {
                  const tel = getLiveJobTelemetry(job, nowMs);
                  const cardGradient =
                    job.status === "IN_PROGRESS"
                      ? "from-emerald-600 via-teal-600 to-cyan-700"
                      : job.status === "PAUSED"
                      ? "from-amber-600 via-orange-600 to-rose-700"
                      : job.status === "ON_THE_WAY"
                      ? "from-sky-600 via-indigo-600 to-violet-700"
                      : "from-slate-800 via-indigo-900 to-violet-900";

                  return (
                    <div
                      key={job.id}
                      onClick={() => openJobModal(job)}
                      className={`cursor-pointer rounded-3xl bg-gradient-to-br ${cardGradient} p-5 text-white shadow-xl transition hover:-translate-y-0.5 space-y-3`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-extrabold">
                              <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                              {job.status.replace(/_/g, " ")}
                            </span>
                            <span className="font-mono text-xs font-bold text-white/90">
                              {job.jobCode}
                            </span>
                            <span className="rounded-full bg-black/25 px-2.5 py-0.5 text-[10px] font-bold">
                              Freelance · {user?.partnerCompanyName || "Partner"}
                            </span>
                          </div>
                          <h3 className="mt-2 truncate text-base font-extrabold">
                            {job.title}
                          </h3>
                          <p className="mt-0.5 truncate text-xs text-white/85">
                            {job.customerName} — {job.siteName} ({job.dateColombo} ·{" "}
                            {job.startTimeColombo}–{job.endTimeColombo})
                          </p>
                        </div>

                        <div className="rounded-2xl border border-white/20 bg-black/25 px-3.5 py-2 text-right backdrop-blur">
                          <div className="flex items-center justify-end gap-1 text-[10px] font-bold uppercase text-white/80">
                            <Timer className="h-3 w-3" />
                            {tel.counterSubtext}
                          </div>
                          <p className="font-mono text-xl font-extrabold">
                            {tel.counterText}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span>
                            {tel.totalChecks > 0
                              ? `Checklist: ${tel.doneChecks}/${tel.totalChecks} completed`
                              : "Work Execution Progress"}
                          </span>
                          <span className="font-mono text-sm font-extrabold">
                            {tel.progressPercent}%
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/25 p-0.5">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-white via-amber-200 to-emerald-200 transition-all duration-500"
                            style={{ width: `${tel.progressPercent}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap gap-1.5">
                          {job.assignedWorkers.length === 0 ? (
                            <span className="rounded-full bg-amber-400/25 px-2.5 py-1 font-bold text-amber-100">
                              Needs Crew Assignment
                            </span>
                          ) : (
                            job.assignedWorkers.map((w) => (
                              <span
                                key={w.id}
                                className="rounded-full bg-white/20 px-2.5 py-1 font-bold"
                              >
                                {w.fullName}
                              </span>
                            ))
                          )}
                        </div>
                        <span className="rounded-xl bg-white/20 px-3 py-1 font-extrabold">
                          Manage / Complete →
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Scheduling Calendar Tab */}
        {tab === "CALENDAR" && (
          <PartnerCalendar
            jobs={jobs}
            todayColombo={todayColombo}
            onSelectJob={openJobModal}
          />
        )}

        {/* Today / Tomorrow / Upcoming / Postponed / New / Ongoing Shared Job List */}
        {(tab === "TODAY" ||
          tab === "TOMORROW" ||
          tab === "UPCOMING" ||
          tab === "POSTPONED" ||
          tab === "NEW" ||
          tab === "ONGOING") && (
          <div className="space-y-3">
            {activeListJobs.length === 0 ? (
              <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
                {tab === "TODAY"
                  ? "No visits scheduled for today."
                  : tab === "TOMORROW"
                  ? "No visits scheduled for tomorrow."
                  : tab === "UPCOMING"
                  ? "No upcoming open visits found."
                  : tab === "POSTPONED"
                  ? "No postponed jobs right now."
                  : tab === "NEW"
                  ? "All incoming visits have crew assigned."
                  : "No scheduled or active visits right now."}
              </div>
            ) : (
              activeListJobs.map((job) => (
                <div
                  key={job.id}
                  className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm hover:border-violet-300 transition space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-500">
                          {job.jobCode}
                        </span>
                        {job.dateColombo === todayColombo && (
                          <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-extrabold text-indigo-800">
                            TODAY
                          </span>
                        )}
                        {job.dateColombo === tomorrowColombo && (
                          <span className="rounded-full bg-cyan-100 px-2.5 py-0.5 text-[10px] font-extrabold text-cyan-800">
                            TOMORROW
                          </span>
                        )}
                        <JobTypeBadge type={job.jobType} />
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                          {job.serviceSubtype}
                        </span>
                        <JobStatusBadge status={job.status} />
                      </div>
                      <h3 className="mt-1.5 text-base font-extrabold text-slate-900">
                        {job.title}
                      </h3>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
                        <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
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
                      <button
                        type="button"
                        onClick={() => openJobModal(job)}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white shadow hover:brightness-110"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        {job.assignedWorkers.length === 0
                          ? "Assign Crew / Review"
                          : "Reassign / Review"}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs">
                    <span>
                      <strong>Assigned Workers:</strong>{" "}
                      {job.assignedWorkers.length > 0
                        ? job.assignedWorkers
                            .map((w) => `${w.fullName} (${w.role})`)
                            .join(", ")
                        : "Unassigned — Assign your team"}
                    </span>
                    <span className="text-slate-500">
                      Checklist:{" "}
                      {(job.detailsPayload.checklist ?? []).filter((c) => c.completed).length}
                      /{(job.detailsPayload.checklist ?? []).length}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: Completed Work History & Per-Worker Search */}
        {tab === "HISTORY" && (
          <div className="space-y-5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search completed jobs or worker name (e.g. Kasun, Office Cleaning)..."
                className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-xs font-semibold shadow-sm"
              />
            </div>

            {workerHistory.length > 0 && (
              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-sm font-extrabold text-slate-900">
                  Worker Participation Summary (Unique Company Visits:{" "}
                  {reportSummary.totalVisits ?? jobs.length})
                </h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {workerHistory.map((wh) => (
                    <div
                      key={wh.workerId}
                      className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs"
                    >
                      <p className="font-extrabold text-slate-900">
                        {wh.fullName}{" "}
                        <span className="font-semibold text-slate-500">
                          ({wh.role})
                        </span>
                      </p>
                      <p className="mt-1 text-slate-600">
                        Completed: <strong>{wh.completedVisits}</strong> visit(s) ·
                        Logged Worker Hours:{" "}
                        <strong>{Math.round((wh.workedMinutes / 60) * 10) / 10}h</strong>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3">
              {completedHistoryJobs.map((job) => (
                <div
                  key={job.id}
                  className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-500">
                        {job.jobCode}
                      </span>
                      <JobTypeBadge type={job.jobType} />
                      <JobStatusBadge status={job.status} />
                      {job.noWorkerHoursAwarded && (
                        <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-800">
                          Closed by Partner Admin (0 worker hrs)
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-bold text-slate-600">
                      {job.dateColombo} · {job.startTimeColombo}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-extrabold text-slate-900">
                    {job.title}
                  </h3>
                  <p className="text-xs text-slate-600">
                    {job.customerName} — {job.siteName} · Crew:{" "}
                    {job.assignedWorkers.map((w) => w.fullName).join(", ") ||
                      "Partner Admin Only"}
                  </p>
                  {job.workerNotes && (
                    <p className="mt-2 rounded-xl bg-slate-50 p-2.5 text-xs text-slate-700">
                      <strong>Notes:</strong> {job.workerNotes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 4: Partner Workers, Working Hours & Leave */}
        {tab === "WORKERS" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900">
                Your Field Crew ({workers.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShareWorkerModal({ open: true })}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-emerald-800 hover:bg-emerald-100"
                >
                  <QrCode className="h-4 w-4" />
                  Worker App QR / WhatsApp / SMS
                </button>
                <button
                  type="button"
                  onClick={() => openWorkerModal()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow"
                >
                  <UserPlus className="h-4 w-4" />
                  Add Cleaner / AC Technician
                </button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {workers.map((w) => (
                <div
                  key={w.id}
                  className={`rounded-3xl border bg-white p-4 shadow-sm ${
                    w.isActive ? "border-slate-200" : "border-rose-200 opacity-75"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-extrabold text-slate-900">
                          {w.fullName}
                        </h3>
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                          {w.role}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            w.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {w.isActive ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <p className="mt-1 flex items-center gap-1.5 font-mono text-xs text-slate-600">
                        <Phone className="h-3.5 w-3.5 text-slate-400" />
                        {w.phoneE164}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        <CalendarClock className="mr-1 inline h-3.5 w-3.5 text-indigo-500" />
                        Hours: {w.workingHours?.start || "07:00"}–
                        {w.workingHours?.end || "19:00"}
                        {w.timeOffRanges?.length > 0 &&
                          ` · Leave: ${w.timeOffRanges[0].startDate} → ${w.timeOffRanges[0].endDate}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setShareWorkerModal({
                            open: true,
                            name: w.fullName,
                            phone: w.phoneE164 || "",
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        QR / Send
                      </button>
                      <button
                        type="button"
                        onClick={() => openWorkerModal(w)}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteWorker(w)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Assign Staff + Checklist Review + Complete Modal */}
      {selectedJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="font-mono text-xs font-bold text-violet-700">
                  {selectedJob.jobCode} · {selectedJob.dateColombo} (
                  {selectedJob.startTimeColombo}–{selectedJob.endTimeColombo})
                </span>
                <h2 className="mt-0.5 text-lg font-extrabold text-slate-900">
                  {selectedJob.title}
                </h2>
                <p className="text-xs text-slate-600">
                  {selectedJob.customerName} — {selectedJob.siteName} (
                  {selectedJob.siteAddress})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="rounded-xl p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {modalError && (
              <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
                {modalError}
              </div>
            )}

            {/* Site Instructions */}
            <div className="rounded-2xl bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1">
              <p>
                <strong>Contact:</strong> {selectedJob.siteContactName} (
                {selectedJob.siteContactPhone})
              </p>
              {selectedJob.siteAccessNotes && (
                <p>
                  <strong>Site Access:</strong> {selectedJob.siteAccessNotes}
                </p>
              )}
              {selectedJob.workerNotes && (
                <p>
                  <strong>Instructions / Notes:</strong>{" "}
                  {selectedJob.workerNotes}
                </p>
              )}
            </div>

            {/* Live 4-State Availability Picker */}
            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Select Company Cleaners / Technicians
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {jobAvailability.map((w) => {
                  const checked = selectedWorkerIds.includes(w.id);
                  const badge = AVAIL_BADGE_META[w.availabilityStatus];
                  return (
                    <label
                      key={w.id}
                      className={`flex cursor-pointer items-start justify-between gap-2 rounded-2xl border p-3 text-xs transition ${
                        checked
                          ? "border-violet-600 bg-violet-600 text-white"
                          : "border-slate-200 bg-white text-slate-800 hover:border-violet-300"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedWorkerIds((prev) =>
                              checked
                                ? prev.filter((x) => x !== w.id)
                                : [...prev, w.id]
                            )
                          }
                          className="mt-0.5 rounded"
                        />
                        <div>
                          <p className="font-bold">
                            {w.fullName} ({w.role})
                          </p>
                          <p className="mt-0.5 text-[11px] opacity-85">
                            {w.availabilityStatus === "ALREADY_BOOKED" &&
                            w.conflictingBooking
                              ? `Conflict: ${w.conflictingBooking.jobCode} (${w.conflictingBooking.startTimeColombo}–${w.conflictingBooking.endTimeColombo})`
                              : w.availabilityStatus === "ON_LEAVE"
                              ? `Leave: ${w.leaveReason || "Approved Leave"}`
                              : w.availabilityStatus === "OUTSIDE_WORKING_HOURS"
                              ? `Shift: ${w.workingHours?.start}–${w.workingHours?.end}`
                              : "Ready for this slot"}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${
                          checked
                            ? "border-white/30 bg-white/20 text-white"
                            : badge.badgeClass
                        }`}
                      >
                        {badge.label}
                      </span>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={savingModal}
                  onClick={handleSaveWorkerAssignment}
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-extrabold text-white shadow hover:brightness-110 disabled:opacity-50"
                >
                  {savingModal ? "Saving Crew..." : "Save Staff Assignment"}
                </button>
              </div>
            </div>

            {/* Checklist Review & Partner Admin Completion */}
            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Review Checklist &amp; Mark Complete (No False Worker Hours)
              </h3>
              <div className="space-y-1.5">
                {(reviewChecklist ?? []).map((chk) => (
                  <label
                    key={chk.id}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      chk.completed
                        ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                        : "border-slate-200 bg-slate-50 text-slate-800"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={chk.completed}
                      onChange={() =>
                        setReviewChecklist((prev) =>
                          (prev ?? []).map((item) =>
                            item.id === chk.id
                              ? {
                                  ...item,
                                  completed: !item.completed,
                                  completedBy: user?.fullName,
                                  completedAt: new Date().toISOString(),
                                }
                              : item
                          )
                        )
                      }
                      className="rounded accent-emerald-600"
                    />
                    <span className="flex-1">{chk.label}</span>
                    {chk.required !== false && (
                      <span className="text-[10px] font-bold text-rose-600">
                        Required
                      </span>
                    )}
                  </label>
                ))}
              </div>

              <textarea
                rows={2}
                placeholder="Completion / handover notes..."
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedJob(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={savingModal}
                  onClick={handlePartnerCompleteJob}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow hover:brightness-110 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Mark Job Complete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Partner Worker Modal */}
      {workerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveWorker}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-extrabold text-slate-900">
                {editingWorker
                  ? `Edit ${editingWorker.fullName}`
                  : "Add Cleaner or AC Technician"}
              </h2>
              <button
                type="button"
                onClick={() => setWorkerModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <input
                required
                placeholder="Full Name"
                value={wName}
                onChange={(e) => setWName(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              />
              <input
                required
                placeholder="Mobile (+9477...)"
                value={wPhone}
                onChange={(e) => setWPhone(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={wRole}
                onChange={(e) =>
                  setWRole(e.target.value as "CLEANER" | "TECHNICIAN")
                }
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                <option value="CLEANER">Cleaner</option>
                <option value="TECHNICIAN">AC Technician</option>
              </select>
              <input
                placeholder="Skills (comma-separated)"
                value={wSkillsText}
                onChange={(e) => setWSkillsText(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <input
              type="password"
              minLength={6}
              placeholder={
                editingWorker
                  ? "New Work App Password (optional, leave blank to keep current)"
                  : "Work App Password (optional, min 6 chars)"
              }
              value={wPassword}
              onChange={(e) => setWPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />

            <div className="rounded-2xl bg-slate-50 p-3 space-y-2.5">
              <p className="text-xs font-extrabold text-slate-800">
                Working Hours &amp; Shift Days (Asia/Colombo)
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={wStartTime}
                  onChange={(e) => setWStartTime(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                />
                <input
                  type="time"
                  value={wEndTime}
                  onChange={(e) => setWEndTime(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS_LABELS.map((wd) => {
                  const on = wDays.includes(wd.val);
                  return (
                    <button
                      key={wd.val}
                      type="button"
                      onClick={() =>
                        setWDays((prev) =>
                          on
                            ? prev.filter((x) => x !== wd.val)
                            : [...prev, wd.val]
                        )
                      }
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                        on
                          ? "bg-indigo-600 text-white"
                          : "border border-slate-300 bg-white text-slate-600"
                      }`}
                    >
                      {wd.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-3 space-y-2">
              <p className="text-xs font-extrabold text-amber-900">
                Time Off / Planned Leave (optional)
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={wLeaveStart}
                  onChange={(e) => setWLeaveStart(e.target.value)}
                  className="rounded-xl border border-amber-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="date"
                  value={wLeaveEnd}
                  onChange={(e) => setWLeaveEnd(e.target.value)}
                  className="rounded-xl border border-amber-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <input
                placeholder="Leave reason..."
                value={wLeaveReason}
                onChange={(e) => setWLeaveReason(e.target.value)}
                className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-xs"
              />
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={wActive}
                onChange={(e) => setWActive(e.target.checked)}
                className="rounded border-slate-300"
              />
              Worker Active (can log in via SMS OTP &amp; receive assignments)
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWorkerModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 py-2 text-xs font-extrabold text-white"
              >
                <Plus className="h-4 w-4" />
                Save Worker
              </button>
            </div>
          </form>
        </div>
      )}

      <ShareAppAccessModal
        open={shareWorkerModal.open}
        onClose={() => setShareWorkerModal((s) => ({ ...s, open: false }))}
        initialApp="TECHNICIAN"
        allowSwitchApp={false}
        realm="partner"
        recipientName={shareWorkerModal.name}
        recipientPhone={shareWorkerModal.phone}
        companyName={user?.partnerCompanyName ?? undefined}
      />
    </div>
  );
}
