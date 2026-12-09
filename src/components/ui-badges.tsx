import React from "react";
import { JobStatus, JobType, ServiceProviderType } from "@/lib/types";

export const JOB_TYPE_META: Record<
  JobType,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    cardBorderClass: string;
    calendarBlockClass: string;
    gradientClass: string;
  }
> = {
  CLEANING: {
    label: "Cleaning Service",
    shortLabel: "Cleaning",
    badgeClass:
      "bg-emerald-100 text-emerald-800 border border-emerald-300",
    cardBorderClass: "border-l-4 border-l-emerald-500",
    calendarBlockClass:
      "bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/20",
    gradientClass: "from-emerald-500 to-teal-600",
  },
  AC_PREVENTIVE: {
    label: "AC Preventive Service",
    shortLabel: "AC Preventive",
    badgeClass: "bg-sky-100 text-sky-800 border border-sky-300",
    cardBorderClass: "border-l-4 border-l-sky-500",
    calendarBlockClass:
      "bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/20",
    gradientClass: "from-sky-500 to-indigo-600",
  },
  AC_REPAIR: {
    label: "AC Repair",
    shortLabel: "AC Repair",
    badgeClass: "bg-rose-100 text-rose-800 border border-rose-300",
    cardBorderClass: "border-l-4 border-l-rose-500",
    calendarBlockClass:
      "bg-gradient-to-r from-amber-500 to-rose-600 text-white shadow-sm shadow-rose-500/20",
    gradientClass: "from-amber-500 to-rose-600",
  },
};

export const JOB_STATUS_META: Record<
  JobStatus,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  SCHEDULED: {
    label: "Scheduled",
    badgeClass: "bg-violet-100 text-violet-800 border border-violet-300",
    dotClass: "bg-violet-500",
  },
  ASSIGNED: {
    label: "Assigned",
    badgeClass: "bg-indigo-100 text-indigo-800 border border-indigo-300",
    dotClass: "bg-indigo-500",
  },
  ON_THE_WAY: {
    label: "On the Way",
    badgeClass: "bg-cyan-100 text-cyan-900 border border-cyan-300",
    dotClass: "bg-cyan-500 animate-pulse",
  },
  IN_PROGRESS: {
    label: "In Progress",
    badgeClass: "bg-amber-100 text-amber-900 border border-amber-300",
    dotClass: "bg-amber-500 animate-ping",
  },
  PAUSED: {
    label: "Paused",
    badgeClass: "bg-orange-100 text-orange-900 border border-orange-300",
    dotClass: "bg-orange-500",
  },
  COMPLETED: {
    label: "Completed",
    badgeClass: "bg-emerald-100 text-emerald-900 border border-emerald-300",
    dotClass: "bg-emerald-600",
  },
  CANCELLED: {
    label: "Cancelled",
    badgeClass: "bg-slate-200 text-slate-700 border border-slate-300",
    dotClass: "bg-slate-500",
  },
};

export function JobTypeBadge({ type }: { type: JobType }) {
  const meta = JOB_TYPE_META[type] ?? JOB_TYPE_META.CLEANING;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
    >
      {meta.shortLabel}
    </span>
  );
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const meta = JOB_STATUS_META[status] ?? JOB_STATUS_META.SCHEDULED;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
    >
      <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}

export function ProviderBadge({
  providerType,
  partnerCompanyName,
}: {
  providerType: ServiceProviderType;
  partnerCompanyName?: string | null;
}) {
  if (providerType === "PARTNER") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-violet-300 bg-violet-100 px-2.5 py-0.5 text-xs font-bold text-violet-900">
        <span className="h-2 w-2 rounded-full bg-violet-600" />
        Partner: {partnerCompanyName || "Outsourced"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
      <span className="h-2 w-2 rounded-full bg-slate-500" />
      In-House
    </span>
  );
}
