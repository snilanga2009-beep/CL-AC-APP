"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AirVent,
  Building2,
  Sparkles,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import {
  CLEANING_PRESETS,
  CleaningServiceType,
  doesPartnerSupportService,
} from "@/lib/service-catalog";
import { QuickAddServiceType } from "@/components/admin/QuickAddServiceType";
import { useServiceTypes } from "@/hooks/useServiceTypes";
import { toColomboDateString } from "@/lib/timezone";
import { ChecklistItem, JobType, ServiceProviderType } from "@/lib/types";

interface SiteOption {
  id: string;
  customerId: string;
  customerName: string;
  name: string;
  city: string;
}

interface AcUnitOption {
  id: string;
  siteId: string;
  assetTag: string;
  brand: string;
  model: string;
  installationLocation: string;
}

interface StaffAvailabilityItem {
  id: string;
  fullName: string;
  role: string;
  avatarColor: string;
  isAvailable: boolean;
  conflictingBooking: {
    jobCode: string;
    startTimeColombo: string;
    endTimeColombo: string;
  } | null;
  dayBookings: Array<{ jobCode: string }>;
}

export function ManualJobModal({
  open,
  onClose,
  onCreated,
  initialDate,
  initialTime = "09:00",
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
  initialDate?: string;
  initialTime?: string;
}) {
  const {
    cleaningTypes,
    acPreventiveTypes,
    acRepairTypes,
    addServiceType,
  } = useServiceTypes();
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [acUnits, setAcUnits] = useState<AcUnitOption[]>([]);
  const [availability, setAvailability] = useState<StaffAvailabilityItem[]>([]);
  const [partners, setPartners] = useState<
    Array<{
      id: string;
      name: string;
      supportedServiceTypes: string[];
      status: "ACTIVE" | "SUSPENDED";
    }>
  >([]);
  const [providerType, setProviderType] =
    useState<ServiceProviderType>("IN_HOUSE");
  const [partnerCompanyId, setPartnerCompanyId] = useState("");

  // Category Toggle: CLEANING vs AC
  const [categoryMode, setCategoryMode] = useState<"CLEANING" | "AC">("CLEANING");
  const [acMode, setAcMode] = useState<"AC_PREVENTIVE" | "AC_REPAIR">(
    "AC_PREVENTIVE"
  );
  const [serviceSubtype, setServiceSubtype] = useState<string>(
    "Commercial Cleaning Services"
  );

  const [siteId, setSiteId] = useState("");
  const [title, setTitle] = useState("");
  const [dateColombo, setDateColombo] = useState(
    () => initialDate || toColomboDateString(new Date())
  );
  const [startTimeColombo, setStartTimeColombo] = useState(initialTime);
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [priority, setPriority] = useState<"LOW" | "NORMAL" | "HIGH" | "URGENT">(
    "NORMAL"
  );
  const [workerIds, setWorkerIds] = useState<string[]>([]);

  const [areasText, setAreasText] = useState(
    CLEANING_PRESETS["Commercial Cleaning Services"].areas.join(", ")
  );
  const [tasksText, setTasksText] = useState(
    CLEANING_PRESETS["Commercial Cleaning Services"].tasks.join(", ")
  );
  const [checklistText, setChecklistText] = useState(
    CLEANING_PRESETS["Commercial Cleaning Services"].checklist.join("\n")
  );

  const [selectedAcUnitIds, setSelectedAcUnitIds] = useState<string[]>([]);
  const [reportedFault, setReportedFault] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [workPerformed, setWorkPerformed] = useState("");
  const [partsText, setPartsText] = useState("");
  const [workerNotes, setWorkerNotes] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    if (initialDate) setDateColombo(initialDate);
    if (initialTime) setStartTimeColombo(initialTime);
    setError("");
    Promise.all([
      fetch("/api/sites"),
      fetch("/api/ac-units"),
      fetch("/api/partners?activeOnly=true&includeDetails=false"),
    ]).then(async ([sR, aR, pR]) => {
      if (sR.ok) {
        const sd = await sR.json();
        const list = (sd.sites ?? []) as SiteOption[];
        setSites(list);
        if (!siteId && list[0]) setSiteId(list[0].id);
      }
      if (aR.ok) {
        const ad = await aR.json();
        setAcUnits(ad.acUnits ?? []);
      }
      if (pR.ok) {
        const pd = await pR.json();
        setPartners(pd.partners ?? []);
      }
    });
  }, [open, initialDate, initialTime, siteId]);

  useEffect(() => {
    if (!open || !dateColombo || !startTimeColombo) return;
    const sp = new URLSearchParams({
      date: dateColombo,
      startTime: startTimeColombo,
      durationMinutes: String(durationMinutes || 60),
    });
    fetch(`/api/staff/availability?${sp.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        if (res.ok) {
          const d = await res.json();
          setAvailability(d.staff ?? []);
        }
      })
      .catch(() => {});
  }, [open, dateColombo, startTimeColombo, durationMinutes]);

  function applyCleaningSubtype(sub: string) {
    setServiceSubtype(sub);
    const preset =
      CLEANING_PRESETS[sub as CleaningServiceType] ??
      CLEANING_PRESETS["Commercial Cleaning Services"];
    setAreasText(preset.areas.join(", "));
    setTasksText(preset.tasks.join(", "));
    setChecklistText(preset.checklist.join("\n"));
    setDurationMinutes(preset.defaultDurationMinutes);
    if (!title.trim()) {
      setTitle(sub);
    }
  }

  function switchCategory(next: "CLEANING" | "AC") {
    setCategoryMode(next);
    if (next === "CLEANING") {
      applyCleaningSubtype(cleaningTypes[0] || "Commercial Cleaning Services");
    } else {
      const sub =
        acMode === "AC_PREVENTIVE"
          ? acPreventiveTypes[0]
          : acRepairTypes[0];
      setServiceSubtype(sub);
      setDurationMinutes(90);
      setChecklistText(
        acMode === "AC_PREVENTIVE"
          ? "Wash indoor filters & sanitize drain pan\nClean condenser coils\nVerify refrigerant pressure & delta-T"
          : "Isolate breaker & inspect fault code\nTest repaired component under load\nVerify drain & cooling airflow"
      );
    }
  }

  const siteAcUnits = useMemo(
    () => acUnits.filter((u) => u.siteId === siteId),
    [acUnits, siteId]
  );

  if (!open) return null;

  const jobType: JobType =
    categoryMode === "CLEANING" ? "CLEANING" : acMode;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const checklist: ChecklistItem[] = checklistText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((label, idx) => ({
          id: `manual-chk-${idx + 1}-${Date.now()}`,
          label,
          required: true,
          completed: false,
        }));

      const partsUsed = partsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((tok) => {
          const [name, qty] = tok.split(":");
          return { name: name.trim(), quantity: Math.max(1, Number(qty) || 1) };
        });

      const detailsPayload =
        categoryMode === "CLEANING"
          ? {
              areas: areasText
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              tasks: tasksText
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              checklist,
            }
          : acMode === "AC_PREVENTIVE"
          ? {
              acUnitIds: selectedAcUnitIds,
              checklist,
              equipmentChecks: Object.fromEntries(
                selectedAcUnitIds.map((uid) => [
                  uid,
                  [
                    { key: "filter", label: "Clean indoor air filters", checked: false },
                    { key: "coil", label: "Wash evaporator/condenser coils", checked: false },
                    { key: "drain", label: "Flush condensate drain line", checked: false },
                    { key: "gas", label: "Check refrigerant pressure & amps", checked: false },
                  ],
                ])
              ),
            }
          : {
              acUnitIds: selectedAcUnitIds,
              reportedFault,
              diagnosis,
              workPerformed,
              partsUsed,
              checklist,
            };

      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId,
          jobType,
          serviceSubtype,
          providerType,
          partnerCompanyId:
            providerType === "PARTNER" ? partnerCompanyId || null : null,
          isManual: true,
          title: title.trim() || serviceSubtype,
          dateColombo,
          startTimeColombo,
          durationMinutes: Number(durationMinutes),
          priority,
          workerIds: providerType === "IN_HOUSE" ? workerIds : [],
          detailsPayload,
          workerNotes,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not create manual job");
        return;
      }

      await onCreated();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div>
            <span className="inline-block rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-700">
              Manual One-Time Dispatch · Asia/Colombo
            </span>
            <h2 className="mt-1 text-lg font-extrabold text-slate-900">
              Add Manual Job (Cleaning or AC Service)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Category Switcher: Cleaning vs AC */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => switchCategory("CLEANING")}
              className={`flex items-center justify-center gap-2 rounded-2xl border-2 p-3.5 text-xs font-extrabold transition ${
                categoryMode === "CLEANING"
                  ? "border-emerald-500 bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-md"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300"
              }`}
            >
              <Sparkles className="h-4 w-4" />
              Cleaning Service (7 Types)
            </button>
            <button
              type="button"
              onClick={() => switchCategory("AC")}
              className={`flex items-center justify-center gap-2 rounded-2xl border-2 p-3.5 text-xs font-extrabold transition ${
                categoryMode === "AC"
                  ? "border-sky-500 bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-md"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-300"
              }`}
            >
              <AirVent className="h-4 w-4" />
              AC Preventive or AC Repair
            </button>
          </div>

          {/* Specific Service Type Selector */}
          {categoryMode === "CLEANING" ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-extrabold text-emerald-950">
                  Select Cleaning Service Type (auto-loads areas, tasks &amp; checklist)
                </label>
                <QuickAddServiceType
                  jobType="CLEANING"
                  onAdd={addServiceType}
                  onAddedSelect={(newName) => applyCleaningSubtype(newName)}
                  compact
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {cleaningTypes.map((st) => {
                  const active = serviceSubtype === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => applyCleaningSubtype(st)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? "border-emerald-700 bg-emerald-600 text-white shadow-sm"
                          : "border-emerald-200 bg-white text-emerald-900 hover:bg-emerald-100"
                      }`}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-extrabold text-sky-950">
                    AC Job Mode
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAcMode("AC_PREVENTIVE");
                        setServiceSubtype(acPreventiveTypes[0]);
                      }}
                      className={`flex-1 rounded-xl px-3 py-2 text-xs font-extrabold ${
                        acMode === "AC_PREVENTIVE"
                          ? "bg-sky-600 text-white"
                          : "bg-white border border-sky-200 text-sky-900"
                      }`}
                    >
                      AC Preventive
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAcMode("AC_REPAIR");
                        setServiceSubtype(acRepairTypes[0]);
                      }}
                      className={`flex-1 rounded-xl px-3 py-2 text-xs font-extrabold ${
                        acMode === "AC_REPAIR"
                          ? "bg-rose-600 text-white"
                          : "bg-white border border-rose-200 text-rose-900"
                      }`}
                    >
                      <Wrench className="mr-1 inline h-3.5 w-3.5" />
                      AC Repair
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-sky-950">
                    AC Service Type
                  </label>
                  <select
                    value={serviceSubtype}
                    onChange={(e) => setServiceSubtype(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs font-bold"
                  >
                    {(acMode === "AC_PREVENTIVE"
                      ? acPreventiveTypes
                      : acRepairTypes
                    ).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <QuickAddServiceType
                jobType={acMode}
                onAdd={addServiceType}
                onAddedSelect={(newName) => setServiceSubtype(newName)}
                compact
              />
            </div>
          )}

          {/* Site & Title */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Customer Site
              </label>
              <select
                required
                value={siteId}
                onChange={(e) => {
                  setSiteId(e.target.value);
                  setSelectedAcUnitIds([]);
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                <option value="">Select site...</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.customerName} — {s.name} ({s.city})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Job Title
              </label>
              <input
                type="text"
                required
                placeholder={`e.g. Urgent ${serviceSubtype}`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              />
            </div>
          </div>

          {/* Date, Time, Duration, Priority */}
          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Date (Asia/Colombo)
              </label>
              <input
                type="date"
                required
                value={dateColombo}
                onChange={(e) => setDateColombo(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Start Time (+05:30)
              </label>
              <input
                type="time"
                required
                value={startTimeColombo}
                onChange={(e) => setStartTimeColombo(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Duration (min)
              </label>
              <input
                type="number"
                min={15}
                max={720}
                step={15}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) =>
                  setPriority(
                    e.target.value as "LOW" | "NORMAL" | "HIGH" | "URGENT"
                  )
                }
                className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
              >
                <option value="LOW">Low</option>
                <option value="NORMAL">Normal</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
          </div>

          {/* Type-specific details */}
          {categoryMode === "CLEANING" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Areas (comma-separated)
                </label>
                <input
                  type="text"
                  value={areasText}
                  onChange={(e) => setAreasText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Tasks (comma-separated)
                </label>
                <input
                  type="text"
                  value={tasksText}
                  onChange={(e) => setTasksText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Site AC Units ({siteAcUnits.length} at selected site)
                </label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {siteAcUnits.map((u) => {
                    const sel = selectedAcUnitIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          setSelectedAcUnitIds((prev) =>
                            sel ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                          )
                        }
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
                          sel
                            ? "border-sky-600 bg-sky-600 text-white"
                            : "border-slate-300 bg-white text-slate-700"
                        }`}
                      >
                        {u.assetTag} · {u.brand} {u.model} ({u.installationLocation})
                      </button>
                    );
                  })}
                </div>
              </div>

              {acMode === "AC_REPAIR" && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input
                    placeholder="Reported Fault (e.g. Water leak / E5 error)"
                    value={reportedFault}
                    onChange={(e) => setReportedFault(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Parts Needed/Used (Name:Qty, comma-separated)"
                    value={partsText}
                    onChange={(e) => setPartsText(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Initial Diagnosis"
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Planned / Work Performed"
                    value={workPerformed}
                    onChange={(e) => setWorkPerformed(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Checklist Items (one per line)
              </label>
              <textarea
                rows={3}
                value={checklistText}
                onChange={(e) => setChecklistText(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Dispatcher Instructions / Notes
              </label>
              <textarea
                rows={3}
                placeholder="Optional special instructions for the crew..."
                value={workerNotes}
                onChange={(e) => setWorkerNotes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          {/* Service Provider Selection: In-House Staff vs Partner Company */}
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                <Building2 className="h-4 w-4 text-indigo-600" />
                Service Provider
              </span>
              <div className="inline-flex rounded-xl bg-white p-1 border border-indigo-200">
                <button
                  type="button"
                  onClick={() => setProviderType("IN_HOUSE")}
                  className={`rounded-lg px-3 py-1 text-xs font-extrabold transition ${
                    providerType === "IN_HOUSE"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  In-House Crew
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProviderType("PARTNER");
                    const eligible = partners.filter((p) =>
                      doesPartnerSupportService(
                        p.supportedServiceTypes,
                        jobType,
                        serviceSubtype
                      )
                    );
                    if (
                      eligible.length > 0 &&
                      !eligible.some((e) => e.id === partnerCompanyId)
                    ) {
                      setPartnerCompanyId(eligible[0].id);
                    }
                  }}
                  className={`rounded-lg px-3 py-1 text-xs font-extrabold transition ${
                    providerType === "PARTNER"
                      ? "bg-violet-600 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Partner Company
                </button>
              </div>
            </div>

            {providerType === "PARTNER" ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-violet-900">
                  Select Active Eligible Partner Company
                </label>
                <select
                  required
                  value={partnerCompanyId}
                  onChange={(e) => setPartnerCompanyId(e.target.value)}
                  className="w-full rounded-xl border border-violet-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  <option value="">Choose an active partner...</option>
                  {partners
                    .filter((p) =>
                      doesPartnerSupportService(
                        p.supportedServiceTypes,
                        jobType,
                        serviceSubtype
                      )
                    )
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
                <p className="text-[11px] font-medium text-violet-700">
                  The Partner Admin will assign their own qualified cleaners/technicians after receiving this visit.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                    <UserCheck className="h-4 w-4 text-indigo-600" />
                    Assign In-House Cleaners / Technicians (Optional)
                  </span>
                  <span className="text-[11px] font-bold text-indigo-700">
                    {workerIds.length} assigned
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {availability.map((st) => {
                    const selected = workerIds.includes(st.id);
                    return (
                      <label
                        key={st.id}
                        className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-xs transition ${
                          selected
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : st.isAvailable
                            ? "border-slate-200 bg-white text-slate-800"
                            : "border-rose-200 bg-rose-50 text-rose-900"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() =>
                            setWorkerIds((prev) =>
                              selected
                                ? prev.filter((x) => x !== st.id)
                                : [...prev, st.id]
                            )
                          }
                          className="mt-0.5 rounded"
                        />
                        <div>
                          <p className="font-bold">
                            {st.fullName} ({st.role})
                          </p>
                          <p className="text-[11px] opacity-85">
                            {st.conflictingBooking
                              ? `Busy: ${st.conflictingBooking.jobCode} (${st.conflictingBooking.startTimeColombo}–${st.conflictingBooking.endTimeColombo})`
                              : `Available (${st.dayBookings.length} jobs today)`}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
            >
              {saving ? "Creating Job..." : "Create Manual Job"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
