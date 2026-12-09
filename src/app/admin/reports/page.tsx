"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, History, Search } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  JobStatusBadge,
  JobTypeBadge,
  ProviderBadge,
} from "@/components/ui-badges";
import { HydratedJob } from "@/lib/queries";
import { useServiceTypes } from "@/hooks/useServiceTypes";
import { addCalendarDays, formatColomboDisplay, toColomboDateString } from "@/lib/timezone";

export default function ReportsAndAuditPage() {
  const { cleaningTypes, acPreventiveTypes, acRepairTypes } = useServiceTypes();
  const [fromDate, setFromDate] = useState(() =>
    addCalendarDays(toColomboDateString(new Date()), -14)
  );
  const [toDate, setToDate] = useState(() =>
    addCalendarDays(toColomboDateString(new Date()), 14)
  );
  const [workerId, setWorkerId] = useState("");
  const [providerType, setProviderType] = useState("");
  const [partnerCompanyId, setPartnerCompanyId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [jobType, setJobType] = useState("");
  const [serviceSubtype, setServiceSubtype] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");

  const [workers, setWorkers] = useState<
    Array<{
      id: string;
      fullName: string;
      role: string;
      partnerCompanyName?: string | null;
    }>
  >([]);
  const [partners, setPartners] = useState<Array<{ id: string; name: string }>>([]);
  const [customers, setCustomers] = useState<Array<{ id: string; name: string }>>([]);
  const [sites, setSites] = useState<
    Array<{ id: string; customerId: string; customerName: string; name: string }>
  >([]);

  const [jobs, setJobs] = useState<HydratedJob[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: number;
      actorName: string;
      actorRole: string;
      entityType: string;
      entityId: string;
      action: string;
      fromStatus: string | null;
      toStatus: string | null;
      displayTimeColombo: string;
    }>
  >([]);
  const [forbiddenMsg, setForbiddenMsg] = useState("");

  useEffect(() => {
    Promise.all([
      fetch("/api/users?fieldOnly=true&includePartners=true"),
      fetch("/api/partners?includeDetails=false"),
      fetch("/api/customers"),
      fetch("/api/sites"),
      fetch("/api/audit-logs?limit=60"),
    ]).then(async ([uR, pR, cR, sR, aR]) => {
      if (uR.ok) setWorkers((await uR.json()).users ?? []);
      if (pR.ok) setPartners((await pR.json()).partners ?? []);
      if (cR.ok) setCustomers((await cR.json()).customers ?? []);
      if (sR.ok) setSites((await sR.json()).sites ?? []);
      if (aR.ok) setAuditLogs((await aR.json()).logs ?? []);
    });
  }, []);

  const buildQueryString = useCallback(() => {
    const sp = new URLSearchParams();
    if (fromDate) sp.set("fromDate", fromDate);
    if (toDate) sp.set("toDate", toDate);
    if (workerId) sp.set("workerId", workerId);
    if (providerType) sp.set("providerType", providerType);
    if (partnerCompanyId) sp.set("partnerCompanyId", partnerCompanyId);
    if (customerId) sp.set("customerId", customerId);
    if (siteId) sp.set("siteId", siteId);
    if (jobType) sp.set("jobType", jobType);
    if (serviceSubtype) sp.set("serviceSubtype", serviceSubtype);
    if (statusFilter) sp.set("status", statusFilter);
    if (search.trim()) sp.set("search", search.trim());
    return sp.toString();
  }, [
    fromDate,
    toDate,
    workerId,
    providerType,
    partnerCompanyId,
    customerId,
    siteId,
    jobType,
    serviceSubtype,
    statusFilter,
    search,
  ]);

  const loadReports = useCallback(async () => {
    setForbiddenMsg("");
    const res = await fetch(`/api/reports?${buildQueryString()}`, {
      cache: "no-store",
    });
    if (res.status === 403) {
      setForbiddenMsg(
        "Reports & CSV exports are restricted to Administrators. Audit trail remains accessible below."
      );
      return;
    }
    if (res.ok) {
      const d = await res.json();
      setJobs(d.jobs ?? []);
      setSummary(d.summary ?? {});
    }
  }, [buildQueryString]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  return (
    <AdminShell
      title="Reports, CSV Exports & Audit Log"
      subtitle="Filter operational performance in Asia/Colombo by date range, cleaner, technician, customer, site, and service type"
      actions={
        !forbiddenMsg && (
          <a
            href={`/api/reports?${buildQueryString()}&format=csv`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow-md hover:brightness-110"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </a>
        )
      }
    >
      {() => (
        <div className="space-y-6">
          {forbiddenMsg ? (
            <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-xs font-bold text-amber-900">
              {forbiddenMsg}
            </div>
          ) : (
            <>
              {/* Filters */}
              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      From (Asia/Colombo)
                    </label>
                    <input
                      type="date"
                      value={fromDate}
                      onChange={(e) => setFromDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      To (Asia/Colombo)
                    </label>
                    <input
                      type="date"
                      value={toDate}
                      onChange={(e) => setToDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      Cleaner / Technician
                    </label>
                    <select
                      value={workerId}
                      onChange={(e) => setWorkerId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="">All Field Staff</option>
                      {workers.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.fullName} ({w.role}
                          {w.partnerCompanyName
                            ? ` · ${w.partnerCompanyName}`
                            : " · In-House"}
                          )
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      Work Provider
                    </label>
                    <select
                      value={providerType}
                      onChange={(e) => {
                        setProviderType(e.target.value);
                        if (e.target.value === "IN_HOUSE") {
                          setPartnerCompanyId("");
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="">All (In-House &amp; Outsourced)</option>
                      <option value="IN_HOUSE">In-House Only</option>
                      <option value="PARTNER">Outsourced (Partner Companies)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      Partner Company
                    </label>
                    <select
                      value={partnerCompanyId}
                      onChange={(e) => {
                        setPartnerCompanyId(e.target.value);
                        if (e.target.value) setProviderType("PARTNER");
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="">All Partners</option>
                      {partners.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      Status
                    </label>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="">All Statuses</option>
                      <option value="SCHEDULED">Scheduled</option>
                      <option value="ASSIGNED">Assigned</option>
                      <option value="ON_THE_WAY">On the Way</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="PAUSED">Paused</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      Customer
                    </label>
                    <select
                      value={customerId}
                      onChange={(e) => {
                        setCustomerId(e.target.value);
                        setSiteId("");
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="">All Customers</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      Site
                    </label>
                    <select
                      value={siteId}
                      onChange={(e) => setSiteId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="">All Sites</option>
                      {sites
                        .filter(
                          (s) => !customerId || s.customerId === customerId
                        )
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      Category
                    </label>
                    <select
                      value={jobType}
                      onChange={(e) => setJobType(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="">All Categories</option>
                      <option value="CLEANING">Cleaning</option>
                      <option value="AC_PREVENTIVE">AC Preventive</option>
                      <option value="AC_REPAIR">AC Repair</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500">
                      Service Type
                    </label>
                    <select
                      value={serviceSubtype}
                      onChange={(e) => setServiceSubtype(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="">All Service Types</option>
                      {cleaningTypes.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                      {[...acPreventiveTypes, ...acRepairTypes].map(
                        (st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search work history, notes, job code, or title..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs"
                  />
                </div>
              </div>

              {/* Summary Strip */}
              <div className="grid gap-4 sm:grid-cols-4">
                <div className="rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 p-4 text-white shadow">
                  <span className="text-xs font-bold uppercase opacity-85">
                    Matched Jobs
                  </span>
                  <p className="mt-1 text-2xl font-extrabold">
                    {summary.totalJobs ?? 0}
                  </p>
                </div>
                <div className="rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 p-4 text-white shadow">
                  <span className="text-xs font-bold uppercase opacity-85">
                    Completed
                  </span>
                  <p className="mt-1 text-2xl font-extrabold">
                    {summary.completedJobs ?? 0}
                  </p>
                </div>
                <div className="rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 p-4 text-white shadow">
                  <span className="text-xs font-bold uppercase opacity-85">
                    Cleaning / AC Visits
                  </span>
                  <p className="mt-1 text-2xl font-extrabold">
                    {summary.cleaningJobs ?? 0} /{" "}
                    {(summary.acPreventiveJobs ?? 0) +
                      (summary.acRepairJobs ?? 0)}
                  </p>
                </div>
                <div className="rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 p-4 text-white shadow">
                  <span className="text-xs font-bold uppercase opacity-85">
                    Actual Logged Minutes
                  </span>
                  <p className="mt-1 text-2xl font-extrabold">
                    {summary.totalActualCompletedMinutes ?? 0}m
                  </p>
                </div>
              </div>

              {/* Detailed Jobs Table */}
              <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  <h2 className="text-sm font-extrabold text-slate-900">
                    Job Execution &amp; Duration Report ({jobs.length})
                  </h2>
                </div>
                <table className="min-w-full divide-y divide-slate-100 text-xs">
                  <thead className="bg-slate-50 text-left font-bold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Job</th>
                      <th className="px-4 py-3">Service</th>
                      <th className="px-4 py-3">Customer &amp; Site</th>
                      <th className="px-4 py-3">Assigned Staff</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Actual Start / Finish</th>
                      <th className="px-4 py-3">Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {jobs.map((j) => (
                      <tr key={j.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <span className="font-mono font-bold text-slate-500">
                            {j.jobCode}
                          </span>
                          <p className="font-bold text-slate-900">{j.title}</p>
                          <p className="text-[11px] text-indigo-700">
                            {j.dateColombo} ({j.startTimeColombo}–
                            {j.endTimeColombo})
                          </p>
                        </td>
                        <td className="px-4 py-3 space-y-1">
                          <div className="flex flex-wrap gap-1">
                            <JobTypeBadge type={j.jobType} />
                            <ProviderBadge
                              providerType={j.providerType}
                              partnerCompanyName={j.partnerCompanyName}
                            />
                          </div>
                          <p className="text-[11px] font-semibold text-slate-700">
                            {j.serviceSubtype}
                          </p>
                          {j.isManual && (
                            <span className="inline-block rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                              Manual
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-800">
                            {j.customerName}
                          </p>
                          <p className="text-slate-500">{j.siteName}</p>
                        </td>
                        <td className="px-4 py-3">
                          {j.assignedWorkers.length > 0
                            ? j.assignedWorkers
                                .map((w) => w.fullName)
                                .join(", ")
                            : "Unassigned"}
                        </td>
                        <td className="px-4 py-3">
                          <JobStatusBadge status={j.status} />
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-600">
                          <div>
                            Start:{" "}
                            {formatColomboDisplay(j.actualStartAtIso, "time")}
                          </div>
                          <div>
                            Finish:{" "}
                            {formatColomboDisplay(j.actualEndAtIso, "time")}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-bold text-slate-800">
                          {j.noWorkerHoursAwarded ? (
                            <span className="text-violet-700">
                              Closed by Partner Admin (0 worker hrs)
                            </span>
                          ) : j.actualDurationMinutes ? (
                            `${j.actualDurationMinutes}m actual`
                          ) : (
                            `${j.durationMinutes}m planned`
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Immutable Audit History Table */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <History className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-extrabold text-slate-900">
                Server-Verified Audit History (Asia/Colombo)
              </h2>
            </div>
            <div className="mt-3 max-h-96 space-y-2 overflow-y-auto">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-extrabold text-slate-900">
                      {log.actorName}
                    </span>{" "}
                    <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                      {log.actorRole}
                    </span>{" "}
                    <span className="font-semibold text-slate-700">
                      — {log.action}
                    </span>{" "}
                    {log.fromStatus && log.toStatus && (
                      <span className="font-bold text-emerald-700">
                        ({log.fromStatus} → {log.toStatus})
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {log.displayTimeColombo}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
