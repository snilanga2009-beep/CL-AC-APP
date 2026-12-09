"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Search,
  UserCheck,
  UserX,
} from "lucide-react";
import { JobStatusBadge, JobTypeBadge } from "@/components/ui-badges";
import { getServiceSubtypeVisual } from "@/lib/service-catalog";
import { HydratedJob } from "@/lib/queries";
import {
  addCalendarDays,
  daysInMonth,
  formatYmd,
  getWeekdayForDate,
  parseLocalDate,
} from "@/lib/timezone";

type CalendarMode = "MONTH" | "WEEK";
type AssignmentFilter = "ALL" | "NEEDS_STAFF" | "ONGOING" | "COMPLETED";
type ServiceFilter = "ALL" | "CLEANING" | "AC";

const DAY_HEADERS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

interface PartnerCalendarProps {
  jobs: HydratedJob[];
  todayColombo: string;
  onSelectJob: (job: HydratedJob) => void;
}

export function PartnerCalendar({
  jobs,
  todayColombo,
  onSelectJob,
}: PartnerCalendarProps) {
  const [viewMode, setViewMode] = useState<CalendarMode>("MONTH");
  const [anchorDate, setAnchorDate] = useState<string>(todayColombo);
  const [selectedDate, setSelectedDate] = useState<string>(todayColombo);
  const [assignmentFilter, setAssignmentFilter] =
    useState<AssignmentFilter>("ALL");
  const [serviceFilter, setServiceFilter] = useState<ServiceFilter>("ALL");
  const [search, setSearch] = useState("");

  const tomorrowColombo = useMemo(
    () => addCalendarDays(todayColombo, 1),
    [todayColombo]
  );

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((j) => {
      if (j.status === "CANCELLED") return false;
      if (serviceFilter === "CLEANING" && j.jobType !== "CLEANING") return false;
      if (
        serviceFilter === "AC" &&
        j.jobType !== "AC_PREVENTIVE" &&
        j.jobType !== "AC_REPAIR"
      ) {
        return false;
      }
      if (
        assignmentFilter === "NEEDS_STAFF" &&
        (j.assignedWorkers.length > 0 || j.status === "COMPLETED")
      ) {
        return false;
      }
      if (
        assignmentFilter === "ONGOING" &&
        (j.assignedWorkers.length === 0 || j.status === "COMPLETED")
      ) {
        return false;
      }
      if (assignmentFilter === "COMPLETED" && j.status !== "COMPLETED") {
        return false;
      }
      if (q) {
        const hay = `${j.jobCode} ${j.title} ${j.customerName} ${j.siteName} ${
          j.serviceSubtype
        } ${j.assignedWorkers.map((w) => w.fullName).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [jobs, serviceFilter, assignmentFilter, search]);

  const jobsByDate = useMemo(() => {
    const map = new Map<string, HydratedJob[]>();
    for (const j of filteredJobs) {
      const list = map.get(j.dateColombo) ?? [];
      list.push(j);
      map.set(j.dateColombo, list);
    }
    return map;
  }, [filteredJobs]);

  const { year: anchorYear, month: anchorMonth } = parseLocalDate(anchorDate);

  const monthCells = useMemo(() => {
    const firstYmd = formatYmd(anchorYear, anchorMonth, 1);
    const startWeekday = getWeekdayForDate(firstYmd);
    const gridStart = addCalendarDays(firstYmd, -startWeekday);
    const totalDaysInMonth = daysInMonth(anchorYear, anchorMonth);
    const cellCount = startWeekday + totalDaysInMonth > 35 ? 42 : 35;
    return Array.from({ length: cellCount }, (_, idx) => {
      const dateYmd = addCalendarDays(gridStart, idx);
      const parsed = parseLocalDate(dateYmd);
      return {
        dateYmd,
        day: parsed.day,
        inCurrentMonth:
          parsed.year === anchorYear && parsed.month === anchorMonth,
      };
    });
  }, [anchorYear, anchorMonth]);

  const weekDates = useMemo(() => {
    const dow = getWeekdayForDate(anchorDate);
    const sunday = addCalendarDays(anchorDate, -dow);
    return Array.from({ length: 7 }, (_, i) => addCalendarDays(sunday, i));
  }, [anchorDate]);

  const monthLabel = new Date(
    Date.UTC(anchorYear, anchorMonth - 1, 1)
  ).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  function shiftPeriod(dir: -1 | 1) {
    if (viewMode === "WEEK") {
      const next = addCalendarDays(anchorDate, dir * 7);
      setAnchorDate(next);
      setSelectedDate(next);
      return;
    }
    const targetMonth = anchorMonth - 1 + dir;
    const d = new Date(Date.UTC(anchorYear, targetMonth, 1));
    const nextYmd = formatYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    setAnchorDate(nextYmd);
    setSelectedDate(nextYmd);
  }

  const selectedDayJobs = useMemo(
    () => jobsByDate.get(selectedDate) ?? [],
    [jobsByDate, selectedDate]
  );

  return (
    <div className="space-y-4">
      {/* Controls & Filters */}
      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-violet-600" />
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Partner Scheduling Calendar ({filteredJobs.length} visits)
              </h2>
              <p className="text-[11px] text-slate-500">
                Tap any date or job card to assign your staff or inspect details
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold">
              {(["MONTH", "WEEK"] as CalendarMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setViewMode(m)}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    viewMode === m
                      ? "bg-white text-violet-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {m === "MONTH" ? "Month Grid" : "Week View"}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => shiftPeriod(-1)}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-100"
                aria-label="Previous period"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[120px] text-center font-extrabold text-slate-800">
                {viewMode === "MONTH"
                  ? monthLabel
                  : `${weekDates[0]} → ${weekDates[6].slice(5)}`}
              </span>
              <button
                type="button"
                onClick={() => shiftPeriod(1)}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-100"
                aria-label="Next period"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setAnchorDate(todayColombo);
                setSelectedDate(todayColombo);
              }}
              className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-extrabold text-violet-700 hover:bg-violet-100"
            >
              Today
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["ALL", "All Visits"],
                ["NEEDS_STAFF", "Needs Staff"],
                ["ONGOING", "Assigned / Active"],
                ["COMPLETED", "Completed"],
              ] as Array<[AssignmentFilter, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setAssignmentFilter(k)}
                className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                  assignmentFilter === k
                    ? "bg-violet-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value as ServiceFilter)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700"
            >
              <option value="ALL">All Services</option>
              <option value="CLEANING">Cleaning Services</option>
              <option value="AC">AC Maintenance &amp; Repair</option>
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter site or worker..."
                className="w-44 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs font-semibold"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Month View Grid (Responsive desktop + tap-day mobile friendly) */}
      {viewMode === "MONTH" ? (
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-900 text-center text-[11px] font-extrabold uppercase tracking-wider text-slate-200">
            {DAY_HEADERS.map((d) => (
              <div key={d} className="py-2.5">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-slate-200">
            {monthCells.map((cell) => {
              const dayJobs = jobsByDate.get(cell.dateYmd) ?? [];
              const isToday = cell.dateYmd === todayColombo;
              const isTomorrow = cell.dateYmd === tomorrowColombo;
              const isSelected = cell.dateYmd === selectedDate;

              return (
                <div
                  key={cell.dateYmd}
                  onClick={() => setSelectedDate(cell.dateYmd)}
                  className={`min-h-[82px] cursor-pointer p-1.5 transition sm:min-h-[115px] sm:p-2 ${
                    !cell.inCurrentMonth
                      ? "bg-slate-50/70 text-slate-400"
                      : isSelected
                      ? "bg-violet-50/80 ring-2 ring-inset ring-violet-500"
                      : "bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold ${
                        isToday
                          ? "bg-violet-600 text-white"
                          : isTomorrow
                          ? "bg-cyan-600 text-white"
                          : "text-slate-700"
                      }`}
                    >
                      {cell.day}
                    </span>
                    {dayJobs.length > 0 && (
                      <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-800">
                        {dayJobs.length}
                      </span>
                    )}
                  </div>

                  {/* Desktop/Tablet color pills */}
                  <div className="mt-1.5 hidden space-y-1 sm:block">
                    {dayJobs.slice(0, 3).map((job) => {
                      const vis = getServiceSubtypeVisual(
                        job.jobType,
                        job.serviceSubtype
                      );
                      return (
                        <button
                          key={job.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectJob(job);
                          }}
                          className={`block w-full truncate rounded-lg px-1.5 py-1 text-left text-[10px] font-bold transition hover:brightness-110 ${vis.blockClass}`}
                        >
                          <span className="font-mono">{job.startTimeColombo}</span>{" "}
                          {job.title}
                          {job.assignedWorkers.length === 0 ? " (!)" : ""}
                        </button>
                      );
                    })}
                    {dayJobs.length > 3 && (
                      <span className="block px-1 text-[10px] font-extrabold text-violet-700">
                        +{dayJobs.length - 3} more
                      </span>
                    )}
                  </div>

                  {/* Mobile compact dots */}
                  {dayJobs.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1 sm:hidden">
                      {dayJobs.slice(0, 4).map((job) => {
                        const vis = getServiceSubtypeVisual(
                          job.jobType,
                          job.serviceSubtype
                        );
                        return (
                          <span
                            key={job.id}
                            className={`h-2 w-2 rounded-full ${vis.dotClass}`}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* 7-Day Week Strip & Cards */
        <div className="grid gap-3 md:grid-cols-7">
          {weekDates.map((d) => {
            const dayJobs = jobsByDate.get(d) ?? [];
            const dowLabel = DAY_HEADERS[getWeekdayForDate(d)];
            const isToday = d === todayColombo;
            return (
              <div
                key={d}
                onClick={() => setSelectedDate(d)}
                className={`cursor-pointer rounded-2xl border p-3 shadow-sm transition ${
                  d === selectedDate
                    ? "border-violet-500 bg-violet-50/40"
                    : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div>
                    <p className="text-[11px] font-extrabold uppercase text-slate-500">
                      {dowLabel}
                    </p>
                    <p
                      className={`text-xs font-extrabold ${
                        isToday ? "text-violet-700" : "text-slate-900"
                      }`}
                    >
                      {d.slice(5)} {isToday ? "· Today" : ""}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold text-slate-700">
                    {dayJobs.length}
                  </span>
                </div>

                <div className="mt-2 space-y-1.5">
                  {dayJobs.length === 0 ? (
                    <p className="py-4 text-center text-[11px] text-slate-400">
                      No visits
                    </p>
                  ) : (
                    dayJobs.map((job) => {
                      const vis = getServiceSubtypeVisual(
                        job.jobType,
                        job.serviceSubtype
                      );
                      return (
                        <button
                          key={job.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectJob(job);
                          }}
                          className={`block w-full rounded-xl p-2 text-left text-[11px] font-bold transition hover:brightness-110 ${vis.blockClass}`}
                        >
                          <div className="flex items-center justify-between text-[10px] opacity-90">
                            <span>{job.startTimeColombo}</span>
                            <span>
                              {job.assignedWorkers.length === 0
                                ? "Needs Staff"
                                : `${job.assignedWorkers.length} crew`}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 font-extrabold">
                            {job.title}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selected Day Agenda Panel (ideal on mobile & quick inspection) */}
      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-violet-600" />
            <h3 className="text-sm font-extrabold text-slate-900">
              Schedule for {selectedDate}
              {selectedDate === todayColombo
                ? " (Today)"
                : selectedDate === tomorrowColombo
                ? " (Tomorrow)"
                : ""}
            </h3>
          </div>
          <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-extrabold text-violet-800">
            {selectedDayJobs.length} job(s)
          </span>
        </div>

        {selectedDayJobs.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No scheduled visits on {selectedDate}. Tap any highlighted day on
            the calendar above to inspect visits.
          </p>
        ) : (
          <div className="space-y-2.5">
            {selectedDayJobs.map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-500">
                      {job.jobCode}
                    </span>
                    <JobTypeBadge type={job.jobType} />
                    <JobStatusBadge status={job.status} />
                  </div>
                  <p className="text-sm font-extrabold text-slate-900">
                    {job.title}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-slate-600">
                    <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    {job.customerName} — {job.siteName} ({job.startTimeColombo}{" "}
                    – {job.endTimeColombo})
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
                    {job.assignedWorkers.length === 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                        <UserX className="h-3 w-3" /> Unassigned — Needs Staff
                      </span>
                    ) : (
                      job.assignedWorkers.map((w) => (
                        <span
                          key={w.id}
                          className="rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-700"
                        >
                          {w.fullName}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectJob(job)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white shadow hover:brightness-110"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  {job.assignedWorkers.length === 0
                    ? "Assign Crew"
                    : "Review / Reassign"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
