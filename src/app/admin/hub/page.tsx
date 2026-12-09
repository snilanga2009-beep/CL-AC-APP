"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AirVent,
  Building2,
  CalendarCheck2,
  CalendarPlus,
  Eye,
  Layers,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  Repeat,
  Sparkles,
  UserCheck,
  Wrench,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  MultiAcUnitForm,
  SiteWithCustomer,
} from "@/components/admin/MultiAcUnitForm";
import {
  JobStatusBadge,
  JobTypeBadge,
  ProviderBadge,
} from "@/components/ui-badges";
import { HydratedJob } from "@/lib/queries";
import {
  CLEANING_PRESETS,
  doesPartnerSupportService,
  CleaningServiceType,
} from "@/lib/service-catalog";
import { QuickAddServiceType } from "@/components/admin/QuickAddServiceType";
import { useServiceTypes } from "@/hooks/useServiceTypes";
import { toColomboDateString } from "@/lib/timezone";
import {
  ChecklistItem,
  JobType,
  PlanFrequency,
  SchedulingMode,
  ServiceProviderType,
} from "@/lib/types";

interface CustomerRow {
  id: string;
  name: string;
  companyCode: string | null;
  category: string;
  contactEmail: string | null;
  contactPhone: string | null;
  sites: Array<{
    id: string;
    name: string;
    city: string;
    address: string;
    contactName: string;
    contactPhone: string;
    accessNotes: string;
    acUnitCount: number;
    jobCount: number;
  }>;
}

interface AcUnitItem {
  id: string;
  siteId: string;
  customerId: string;
  assetTag: string;
  brand: string;
  model: string;
  serialNumber: string;
  btuCapacity: number;
  refrigerantType: string;
  installationLocation: string;
  status: string;
}

interface PlanItem {
  id: string;
  title: string;
  site_id: string;
  job_type: "CLEANING" | "AC_PREVENTIVE";
  service_subtype: string | null;
  scheduling_mode: SchedulingMode;
  frequency: PlanFrequency;
  start_date: string;
  local_start_time: string;
  status: "ACTIVE" | "PAUSED" | "ENDED";
  upcomingVisitsCount: number;
  completedVisitsCount: number;
}

interface StaffAvailabilityItem {
  id: string;
  fullName: string;
  role: string;
  isAvailable: boolean;
  conflictingBooking: {
    jobCode: string;
    startTimeColombo: string;
    endTimeColombo: string;
  } | null;
  dayBookings: Array<{ jobCode: string }>;
}

type HubSection = "CUSTOMERS_AC" | "RECURRING_PLANS" | "MANUAL_JOB";

const WEEKDAY_OPTS = [
  { val: 1, label: "Mon" },
  { val: 2, label: "Tue" },
  { val: 3, label: "Wed" },
  { val: 4, label: "Thu" },
  { val: 5, label: "Fri" },
  { val: 6, label: "Sat" },
  { val: 0, label: "Sun" },
];

export default function UnifiedOperationsHubPage() {
  const {
    cleaningTypes,
    acPreventiveTypes,
    acRepairTypes,
    addServiceType,
  } = useServiceTypes();
  const [section, setSection] = useState<HubSection>("CUSTOMERS_AC");

  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [acUnits, setAcUnits] = useState<AcUnitItem[]>([]);
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [siteJobs, setSiteJobs] = useState<HydratedJob[]>([]);
  const [workers, setWorkers] = useState<
    Array<{ id: string; fullName: string; role: string }>
  >([]);

  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [selectedSiteId, setSelectedSiteId] = useState("");

  // Quick Add Customer / Site inline forms
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState("");
  const [newCustPhone, setNewCustPhone] = useState("");
  const [newCustEmail, setNewCustEmail] = useState("");

  const [showNewSite, setShowNewSite] = useState(false);
  const [newSiteName, setNewSiteName] = useState("");
  const [newSiteCity, setNewSiteCity] = useState("Colombo 03");
  const [newSiteAddress, setNewSiteAddress] = useState("");
  const [newSiteContact, setNewSiteContact] = useState("");
  const [newSitePhone, setNewSitePhone] = useState("");
  const [newSiteAccess, setNewSiteAccess] = useState("");

  // Recurring Plan Form State
  const [planTitle, setPlanTitle] = useState("");
  const [planJobType, setPlanJobType] = useState<"CLEANING" | "AC_PREVENTIVE">(
    "CLEANING"
  );
  const [planSubtype, setPlanSubtype] = useState<string>(
    "Office Cleaning Services"
  );
  const [planMode, setPlanMode] = useState<SchedulingMode>("FIXED_CALENDAR");
  const [planFreq, setPlanFreq] = useState<PlanFrequency>("SELECTED_WEEKDAYS");
  const [planWeekdays, setPlanWeekdays] = useState<number[]>([1, 4]);
  const [planStartDate, setPlanStartDate] = useState(() =>
    toColomboDateString(new Date())
  );
  const [planTime, setPlanTime] = useState("08:30");
  const [planDuration, setPlanDuration] = useState(90);
  const [planProviderType, setPlanProviderType] =
    useState<ServiceProviderType>("IN_HOUSE");
  const [planPartnerCompanyId, setPlanPartnerCompanyId] = useState("");
  const [planWorkerIds, setPlanWorkerIds] = useState<string[]>([]);
  const [partners, setPartners] = useState<
    Array<{
      id: string;
      name: string;
      supportedServiceTypes: string[];
    }>
  >([]);
  const [planChecklistText, setPlanChecklistText] = useState(
    CLEANING_PRESETS["Office Cleaning Services"].checklist.join("\n")
  );
  const [planPreview, setPlanPreview] = useState<
    Array<{ occurrenceDate: string; displayColombo: string }>
  >([]);

  // Manual Job [Schedule Job] Form State
  const [manCat, setManCat] = useState<"CLEANING" | "AC">("CLEANING");
  const [manAcMode, setManAcMode] = useState<"AC_PREVENTIVE" | "AC_REPAIR">(
    "AC_PREVENTIVE"
  );
  const [manSubtype, setManSubtype] = useState<string>(
    "Commercial Cleaning Services"
  );
  const [manTitle, setManTitle] = useState("");
  const [manDate, setManDate] = useState(() => toColomboDateString(new Date()));
  const [manTime, setManTime] = useState("10:00");
  const [manDuration, setManDuration] = useState(120);
  const [manPriority, setManPriority] = useState<
    "LOW" | "NORMAL" | "HIGH" | "URGENT"
  >("NORMAL");
  const [manAreas, setManAreas] = useState(
    CLEANING_PRESETS["Commercial Cleaning Services"].areas.join(", ")
  );
  const [manTasks, setManTasks] = useState(
    CLEANING_PRESETS["Commercial Cleaning Services"].tasks.join(", ")
  );
  const [manChecklist, setManChecklist] = useState(
    CLEANING_PRESETS["Commercial Cleaning Services"].checklist.join("\n")
  );
  const [manAcUnitIds, setManAcUnitIds] = useState<string[]>([]);
  const [manFault, setManFault] = useState("");
  const [manProviderType, setManProviderType] =
    useState<ServiceProviderType>("IN_HOUSE");
  const [manPartnerCompanyId, setManPartnerCompanyId] = useState("");
  const [manWorkerIds, setManWorkerIds] = useState<string[]>([]);
  const [availability, setAvailability] = useState<StaffAvailabilityItem[]>([]);

  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    const [cRes, aRes, pRes, uRes, ptrRes] = await Promise.all([
      fetch("/api/customers", { cache: "no-store" }),
      fetch("/api/ac-units", { cache: "no-store" }),
      fetch("/api/plans", { cache: "no-store" }),
      fetch("/api/users?fieldOnly=true"),
      fetch("/api/partners?activeOnly=true&includeDetails=false"),
    ]);

    let nextCustomers: CustomerRow[] = [];
    if (cRes.ok) {
      const cd = await cRes.json();
      nextCustomers = cd.customers ?? [];
      setCustomers(nextCustomers);
    }
    if (aRes.ok) {
      setAcUnits((await aRes.json()).acUnits ?? []);
    }
    if (pRes.ok) {
      setPlans((await pRes.json()).plans ?? []);
    }
    if (uRes.ok) {
      setWorkers((await uRes.json()).users ?? []);
    }
    if (ptrRes.ok) {
      setPartners((await ptrRes.json()).partners ?? []);
    }

    if (nextCustomers.length > 0 && !selectedCustomerId) {
      setSelectedCustomerId(nextCustomers[0].id);
      if (nextCustomers[0].sites[0]) {
        setSelectedSiteId(nextCustomers[0].sites[0].id);
      }
    }
  }, [selectedCustomerId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? customers[0],
    [customers, selectedCustomerId]
  );

  const allSitesFlat: SiteWithCustomer[] = useMemo(
    () =>
      customers.flatMap((c) =>
        c.sites.map((s) => ({
          id: s.id,
          customerId: c.id,
          customerName: c.name,
          name: s.name,
          city: s.city,
        }))
      ),
    [customers]
  );

  const activeSite = useMemo(() => {
    if (!selectedCustomer) return null;
    return (
      selectedCustomer.sites.find((s) => s.id === selectedSiteId) ??
      selectedCustomer.sites[0] ??
      null
    );
  }, [selectedCustomer, selectedSiteId]);

  const activeSiteAcUnits = useMemo(
    () => (activeSite ? acUnits.filter((u) => u.siteId === activeSite.id) : []),
    [acUnits, activeSite]
  );

  const activeSitePlans = useMemo(
    () => (activeSite ? plans.filter((p) => p.site_id === activeSite.id) : []),
    [plans, activeSite]
  );

  const loadSiteJobs = useCallback(async () => {
    if (!activeSite) {
      setSiteJobs([]);
      return;
    }
    const res = await fetch(`/api/jobs?siteId=${activeSite.id}&realm=office`, {
      cache: "no-store",
    });
    if (res.ok) {
      setSiteJobs((await res.json()).jobs ?? []);
    }
  }, [activeSite]);

  useEffect(() => {
    loadSiteJobs();
  }, [loadSiteJobs]);

  useEffect(() => {
    if (section !== "MANUAL_JOB" || !manDate || !manTime) return;
    const sp = new URLSearchParams({
      date: manDate,
      startTime: manTime,
      durationMinutes: String(manDuration || 60),
    });
    fetch(`/api/staff/availability?${sp.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        if (res.ok) setAvailability((await res.json()).staff ?? []);
      })
      .catch(() => {});
  }, [section, manDate, manTime, manDuration]);

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newCustName,
        contactPhone: newCustPhone,
        contactEmail: newCustEmail,
        category: "CORPORATE",
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setFeedback({ type: "err", text: d.error || "Failed to add customer" });
      return;
    }
    setNewCustName("");
    setNewCustPhone("");
    setNewCustEmail("");
    setShowNewCustomer(false);
    setSelectedCustomerId(d.customer.id);
    setSelectedSiteId("");
    setFeedback({
      type: "ok",
      text: `Customer '${d.customer.name}' created. Now add a site below!`,
    });
    setShowNewSite(true);
    await loadAll();
  }

  async function handleCreateSite(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer) return;
    setFeedback(null);
    const res = await fetch("/api/sites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: selectedCustomer.id,
        name: newSiteName,
        city: newSiteCity,
        address: newSiteAddress,
        contactName: newSiteContact,
        contactPhone: newSitePhone,
        accessNotes: newSiteAccess,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setFeedback({ type: "err", text: d.error || "Failed to add site" });
      return;
    }
    setNewSiteName("");
    setNewSiteAddress("");
    setNewSiteContact("");
    setNewSitePhone("");
    setNewSiteAccess("");
    setShowNewSite(false);
    setSelectedSiteId(d.site.id);
    setFeedback({ type: "ok", text: `Site '${d.site.name}' added!` });
    await loadAll();
  }

  async function handlePreviewPlan() {
    setFeedback(null);
    const res = await fetch("/api/plans/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        frequency: planFreq,
        startDate: planStartDate,
        weekdays: planWeekdays,
        localStartTime: planTime,
        durationMinutes: Number(planDuration),
        count: 5,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setFeedback({ type: "err", text: d.error || "Preview failed" });
      return;
    }
    setPlanPreview(d.preview ?? []);
  }

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSite) {
      setFeedback({ type: "err", text: "Select or create a site first." });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const checklist = planChecklistText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((label, i) => ({
          id: `hub-p-${i + 1}`,
          label,
          required: true,
          completed: false,
        }));

      const res = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: planTitle || `${planSubtype} — ${activeSite.name}`,
          siteId: activeSite.id,
          jobType: planJobType,
          serviceSubtype: planSubtype,
          providerType: planProviderType,
          partnerCompanyId:
            planProviderType === "PARTNER"
              ? planPartnerCompanyId || null
              : null,
          schedulingMode:
            planJobType === "AC_PREVENTIVE" ? planMode : "FIXED_CALENDAR",
          frequency: planFreq,
          weekdays: planWeekdays,
          startDate: planStartDate,
          localStartTime: planTime,
          durationMinutes: Number(planDuration),
          defaultWorkerIds:
            planProviderType === "IN_HOUSE" ? planWorkerIds : [],
          templatePayload: { checklist },
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setFeedback({ type: "err", text: d.error || "Could not create plan" });
        return;
      }
      setPlanTitle("");
      setPlanPreview([]);
      setFeedback({
        type: "ok",
        text: `Recurring plan saved! Generated ${d.generatedVisitCount} visit(s) in 90-day window.`,
      });
      await Promise.all([loadAll(), loadSiteJobs()]);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePlan(plan: PlanItem) {
    const next = plan.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
    const res = await fetch(`/api/plans/${plan.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    if (res.ok) await loadAll();
  }

  async function handleScheduleManualJob(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSite) {
      setFeedback({ type: "err", text: "Select or create a site first." });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const jobType: JobType = manCat === "CLEANING" ? "CLEANING" : manAcMode;
      const checklist: ChecklistItem[] = manChecklist
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((label, i) => ({
          id: `hub-m-${i + 1}-${Date.now()}`,
          label,
          required: true,
          completed: false,
        }));

      const detailsPayload =
        manCat === "CLEANING"
          ? {
              areas: manAreas
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              tasks: manTasks
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              checklist,
            }
          : manAcMode === "AC_PREVENTIVE"
          ? {
              acUnitIds: manAcUnitIds,
              checklist,
              equipmentChecks: Object.fromEntries(
                manAcUnitIds.map((uid) => [
                  uid,
                  [
                    { key: "filter", label: "Clean indoor air filters", checked: false },
                    { key: "coil", label: "Wash evaporator/condenser coils", checked: false },
                    { key: "drain", label: "Flush condensate drain line", checked: false },
                    { key: "gas", label: "Verify refrigerant pressure", checked: false },
                  ],
                ])
              ),
            }
          : {
              acUnitIds: manAcUnitIds,
              reportedFault: manFault,
              checklist,
            };

      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId: activeSite.id,
          jobType,
          serviceSubtype: manSubtype,
          providerType: manProviderType,
          partnerCompanyId:
            manProviderType === "PARTNER"
              ? manPartnerCompanyId || null
              : null,
          isManual: true,
          title: manTitle.trim() || `${manSubtype} — ${activeSite.name}`,
          dateColombo: manDate,
          startTimeColombo: manTime,
          durationMinutes: Number(manDuration),
          priority: manPriority,
          workerIds: manProviderType === "IN_HOUSE" ? manWorkerIds : [],
          detailsPayload,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setFeedback({ type: "err", text: d.error || "Could not schedule job" });
        return;
      }
      setManTitle("");
      setManFault("");
      setFeedback({
        type: "ok",
        text: `Manual job ${d.job.jobCode} (${d.job.serviceSubtype}) scheduled for ${d.job.dateColombo} @ ${d.job.startTimeColombo}!`,
      });
      await Promise.all([loadSiteJobs(), loadAll()]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminShell
      title="All-in-One Operations Hub"
      subtitle="Customers & Multi-Site AC Registry · Recurring Service Plans · Manual Job Scheduler — All in One Section"
    >
      {({ user }) => (
        <div className="space-y-5">
          {feedback && (
            <div
              className={`rounded-2xl border px-4 py-3 text-xs font-bold ${
                feedback.type === "ok"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-rose-300 bg-rose-50 text-rose-800"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Persistent Customer + Site Context Selector Bar */}
          <div className="rounded-3xl border border-indigo-200 bg-gradient-to-r from-indigo-950 via-slate-900 to-teal-950 p-5 text-white shadow-xl">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="grid flex-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-cyan-200">
                      1. Active Company / Customer
                    </label>
                    {user.role === "ADMIN" && (
                      <button
                        type="button"
                        onClick={() => setShowNewCustomer((v) => !v)}
                        className="text-[11px] font-extrabold text-emerald-300 hover:underline"
                      >
                        + New Customer
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedCustomer?.id || ""}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setSelectedCustomerId(cid);
                      const cust = customers.find((c) => c.id === cid);
                      setSelectedSiteId(cust?.sites[0]?.id || "");
                    }}
                    className="mt-1.5 w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-xs font-bold text-white"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id} className="text-slate-900">
                        {c.name} ({c.sites.length} sites)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-cyan-200">
                      2. Active Site Location
                    </label>
                    {user.role === "ADMIN" && selectedCustomer && (
                      <button
                        type="button"
                        onClick={() => setShowNewSite((v) => !v)}
                        className="text-[11px] font-extrabold text-emerald-300 hover:underline"
                      >
                        + Add Site
                      </button>
                    )}
                  </div>
                  <select
                    value={activeSite?.id || ""}
                    onChange={(e) => setSelectedSiteId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-xs font-bold text-white"
                  >
                    {(selectedCustomer?.sites ?? []).length === 0 ? (
                      <option value="" className="text-slate-900">
                        No sites yet — click + Add Site
                      </option>
                    ) : (
                      selectedCustomer?.sites.map((s) => (
                        <option key={s.id} value={s.id} className="text-slate-900">
                          {s.name} ({s.city})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-xl bg-white/10 px-3 py-2 font-bold">
                  <AirVent className="mr-1 inline h-3.5 w-3.5 text-amber-300" />
                  {activeSiteAcUnits.length} AC Units
                </span>
                <span className="rounded-xl bg-white/10 px-3 py-2 font-bold">
                  <Repeat className="mr-1 inline h-3.5 w-3.5 text-violet-300" />
                  {activeSitePlans.length} Plans
                </span>
                <span className="rounded-xl bg-white/10 px-3 py-2 font-bold">
                  <CalendarPlus className="mr-1 inline h-3.5 w-3.5 text-emerald-300" />
                  {siteJobs.length} Site Jobs
                </span>
              </div>
            </div>

            {showNewCustomer && (
              <form
                onSubmit={handleCreateCustomer}
                className="mt-4 grid gap-2.5 rounded-2xl bg-white/10 p-3.5 sm:grid-cols-4"
              >
                <input
                  required
                  placeholder="Company / Customer Name"
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-xs text-slate-900"
                />
                <input
                  placeholder="Contact Phone"
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-xs text-slate-900"
                />
                <input
                  type="email"
                  placeholder="Billing Email"
                  value={newCustEmail}
                  onChange={(e) => setNewCustEmail(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-xs text-slate-900"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950"
                >
                  Save Customer
                </button>
              </form>
            )}

            {showNewSite && selectedCustomer && (
              <form
                onSubmit={handleCreateSite}
                className="mt-4 grid gap-2.5 rounded-2xl bg-white/10 p-3.5 sm:grid-cols-3"
              >
                <input
                  required
                  placeholder="Site Name"
                  value={newSiteName}
                  onChange={(e) => setNewSiteName(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-xs text-slate-900"
                />
                <input
                  required
                  placeholder="City"
                  value={newSiteCity}
                  onChange={(e) => setNewSiteCity(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-xs text-slate-900"
                />
                <input
                  required
                  placeholder="Street Address"
                  value={newSiteAddress}
                  onChange={(e) => setNewSiteAddress(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-xs text-slate-900"
                />
                <input
                  required
                  placeholder="Site Contact Name"
                  value={newSiteContact}
                  onChange={(e) => setNewSiteContact(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-xs text-slate-900"
                />
                <input
                  required
                  placeholder="Site Contact Phone"
                  value={newSitePhone}
                  onChange={(e) => setNewSitePhone(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-xs text-slate-900"
                />
                <div className="flex gap-2">
                  <input
                    placeholder="Access Notes"
                    value={newSiteAccess}
                    onChange={(e) => setNewSiteAccess(e.target.value)}
                    className="flex-1 rounded-xl bg-white px-3 py-2 text-xs text-slate-900"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950"
                  >
                    Save Site
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* 3-in-1 Section Switcher */}
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              {
                key: "CUSTOMERS_AC" as HubSection,
                label: "1. Customers, Sites & Multi-AC Units",
                desc: "Add sites & multiple AC units with Brand/BTU dropdowns",
                icon: Building2,
                activeClass:
                  "from-amber-500 to-orange-600 text-white shadow-lg",
              },
              {
                key: "RECURRING_PLANS" as HubSection,
                label: "2. Recurring Service Plans",
                desc: "7 Cleaning types or AC Preventive + 5-date preview",
                icon: Repeat,
                activeClass:
                  "from-violet-600 to-fuchsia-600 text-white shadow-lg",
              },
              {
                key: "MANUAL_JOB" as HubSection,
                label: "3. Add Manual Job [Schedule Job]",
                desc: "Instant Cleaning or AC service/repair dispatch",
                icon: CalendarPlus,
                activeClass:
                  "from-emerald-500 to-teal-600 text-white shadow-lg",
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setSection(tab.key)}
                  className={`rounded-2xl border p-4 text-left transition ${
                    active
                      ? `border-transparent bg-gradient-to-r ${tab.activeClass}`
                      : "border-slate-200 bg-white text-slate-800 hover:border-indigo-300"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon className="h-5 w-5" />
                    <span className="text-sm font-extrabold">{tab.label}</span>
                  </div>
                  <p
                    className={`mt-1 text-xs ${
                      active ? "text-white/90" : "text-slate-500"
                    }`}
                  >
                    {tab.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Main Workspace Grid + Live Site Overview */}
          <div className="grid gap-6 xl:grid-cols-3">
            <div className="xl:col-span-2 space-y-5">
              {section === "CUSTOMERS_AC" && (
                <>
                  {/* Customer Multi-Site Directory Cards */}
                  {selectedCustomer && (
                    <div className="rounded-3xl border border-sky-200 bg-white p-5 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">
                            {selectedCustomer.name} — Sites Directory (
                            {selectedCustomer.sites.length})
                          </h3>
                          <p className="text-xs text-slate-500">
                            {selectedCustomer.contactEmail || "—"} ·{" "}
                            {selectedCustomer.contactPhone || "—"}
                          </p>
                        </div>
                        {user.role === "ADMIN" && (
                          <button
                            type="button"
                            onClick={() => setShowNewSite(true)}
                            className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Site
                          </button>
                        )}
                      </div>

                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {selectedCustomer.sites.map((s) => {
                          const isCurrent = activeSite?.id === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setSelectedSiteId(s.id)}
                              className={`rounded-2xl border p-3.5 text-left text-xs transition ${
                                isCurrent
                                  ? "border-sky-500 bg-sky-50/70 ring-2 ring-sky-200"
                                  : "border-slate-200 bg-slate-50/70 hover:border-sky-300"
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-extrabold text-slate-900">
                                  {s.name}
                                </span>
                                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-sky-700 border border-sky-200">
                                  {s.acUnitCount} AC · {s.jobCount} Jobs
                                </span>
                              </div>
                              <p className="mt-1 text-slate-600">
                                {s.address} ({s.city})
                              </p>
                              <p className="mt-1 text-slate-700">
                                <strong>Contact:</strong> {s.contactName} (
                                {s.contactPhone})
                              </p>
                              {s.accessNotes && (
                                <p className="mt-0.5 text-amber-800">
                                  <strong>Access:</strong> {s.accessNotes}
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <MultiAcUnitForm
                    key={`${selectedCustomer?.id || "c"}-${activeSite?.id || "s"}`}
                    sites={allSitesFlat}
                    initialCustomerId={selectedCustomer?.id}
                    initialSiteId={activeSite?.id}
                    existingCountForSite={activeSiteAcUnits.length}
                    canEdit={user.role === "ADMIN"}
                    onSaved={loadAll}
                  />

                  <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Registered AC Units at{" "}
                      {activeSite ? activeSite.name : "Selected Site"} (
                      {activeSiteAcUnits.length})
                    </h3>
                    {activeSiteAcUnits.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-500">
                        No AC units registered at this site yet. Add one or more
                        units above.
                      </p>
                    ) : (
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {activeSiteAcUnits.map((u) => (
                          <div
                            key={u.id}
                            className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-extrabold text-amber-700">
                                {u.assetTag}
                              </span>
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                {u.btuCapacity.toLocaleString()} BTU
                              </span>
                            </div>
                            <p className="mt-1 font-extrabold text-slate-900">
                              {u.brand} {u.model}
                            </p>
                            <p className="text-slate-600">
                              SN: {u.serialNumber} · {u.installationLocation}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {section === "RECURRING_PLANS" && (
                <form
                  onSubmit={handleCreatePlan}
                  className="rounded-3xl border border-violet-200 bg-white p-6 shadow-md space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        Create Recurring Service Plan for{" "}
                        {activeSite?.name || "Site"}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {selectedCustomer?.name} · Generates 90-day rolling visits
                      </p>
                    </div>
                    <Layers className="h-5 w-5 text-violet-600" />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <input
                      required
                      placeholder="Plan Title (optional auto-fill)"
                      value={planTitle}
                      onChange={(e) => setPlanTitle(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                    <select
                      value={planJobType}
                      onChange={(e) => {
                        const v = e.target.value as
                          | "CLEANING"
                          | "AC_PREVENTIVE";
                        setPlanJobType(v);
                        if (v === "CLEANING") {
                          setPlanMode("FIXED_CALENDAR");
                          setPlanSubtype(cleaningTypes[0] || "Office Cleaning Services");
                        } else {
                          setPlanSubtype(acPreventiveTypes[0]);
                        }
                      }}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                    >
                      <option value="CLEANING">Cleaning Service</option>
                      <option value="AC_PREVENTIVE">
                        AC Preventive Service
                      </option>
                    </select>
                    <select
                      value={planSubtype}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPlanSubtype(val);
                        if (planJobType === "CLEANING" && val in CLEANING_PRESETS) {
                          const p =
                            CLEANING_PRESETS[val as CleaningServiceType];
                          setPlanChecklistText(p.checklist.join("\n"));
                          setPlanDuration(p.defaultDurationMinutes);
                        }
                      }}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                    >
                      {(planJobType === "CLEANING"
                        ? cleaningTypes
                        : acPreventiveTypes
                      ).map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <QuickAddServiceType
                    jobType={planJobType}
                    onAdd={addServiceType}
                    onAddedSelect={(newName) => setPlanSubtype(newName)}
                    compact
                  />

                  {planJobType === "AC_PREVENTIVE" && (
                    <div className="flex flex-wrap gap-4 rounded-2xl bg-sky-50 p-3 text-xs font-semibold">
                      <label className="flex items-center gap-2">
                        <input
                          type="radio"
                          checked={planMode === "FIXED_CALENDAR"}
                          onChange={() => setPlanMode("FIXED_CALENDAR")}
                        />
                        Fixed-Calendar Rolling (90d)
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="radio"
                          checked={planMode === "COMPLETION_BASED"}
                          onChange={() => setPlanMode("COMPLETION_BASED")}
                        />
                        Completion-Based (Next visit from actual completion date)
                      </label>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-4">
                    <select
                      value={planFreq}
                      onChange={(e) =>
                        setPlanFreq(e.target.value as PlanFrequency)
                      }
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    >
                      <option value="DAILY">Daily</option>
                      <option value="SELECTED_WEEKDAYS">Selected Weekdays</option>
                      <option value="WEEKLY">Weekly</option>
                      <option value="MONTHLY">Monthly (Month-End Safe)</option>
                      <option value="QUARTERLY">Every 3 Months</option>
                      <option value="SEMI_ANNUAL">Every 6 Months</option>
                      <option value="ANNUAL">Every 12 Months</option>
                    </select>
                    <input
                      type="date"
                      value={planStartDate}
                      onChange={(e) => setPlanStartDate(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                    <input
                      type="time"
                      value={planTime}
                      onChange={(e) => setPlanTime(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                    <input
                      type="number"
                      min={15}
                      step={15}
                      value={planDuration}
                      onChange={(e) => setPlanDuration(Number(e.target.value))}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                  </div>

                  {planFreq === "SELECTED_WEEKDAYS" && (
                    <div className="flex flex-wrap gap-2">
                      {WEEKDAY_OPTS.map((wd) => {
                        const on = planWeekdays.includes(wd.val);
                        return (
                          <button
                            key={wd.val}
                            type="button"
                            onClick={() =>
                              setPlanWeekdays((prev) =>
                                on
                                  ? prev.filter((d) => d !== wd.val)
                                  : [...prev, wd.val]
                              )
                            }
                            className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                              on
                                ? "bg-violet-600 text-white"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {wd.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-extrabold text-indigo-950">
                          Default Service Provider
                        </label>
                        <div className="inline-flex rounded-xl border border-indigo-200 bg-white p-0.5">
                          <button
                            type="button"
                            onClick={() => setPlanProviderType("IN_HOUSE")}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                              planProviderType === "IN_HOUSE"
                                ? "bg-indigo-600 text-white"
                                : "text-slate-600"
                            }`}
                          >
                            In-House
                          </button>
                          <button
                            type="button"
                            onClick={() => setPlanProviderType("PARTNER")}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                              planProviderType === "PARTNER"
                                ? "bg-violet-600 text-white"
                                : "text-slate-600"
                            }`}
                          >
                            Partner
                          </button>
                        </div>
                      </div>
                      {planProviderType === "PARTNER" ? (
                        <select
                          required
                          value={planPartnerCompanyId}
                          onChange={(e) =>
                            setPlanPartnerCompanyId(e.target.value)
                          }
                          className="w-full rounded-xl border border-violet-300 bg-white px-3 py-2 text-xs font-semibold"
                        >
                          <option value="">Select active partner...</option>
                          {partners
                            .filter((p) =>
                              doesPartnerSupportService(
                                p.supportedServiceTypes,
                                planJobType,
                                planSubtype
                              )
                            )
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                        </select>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {workers.map((w) => {
                            const on = planWorkerIds.includes(w.id);
                            return (
                              <button
                                key={w.id}
                                type="button"
                                onClick={() =>
                                  setPlanWorkerIds((prev) =>
                                    on
                                      ? prev.filter((x) => x !== w.id)
                                      : [...prev, w.id]
                                  )
                                }
                                className={`rounded-xl border px-2.5 py-1 text-xs font-bold ${
                                  on
                                    ? "border-emerald-600 bg-emerald-600 text-white"
                                    : "border-slate-200 bg-white text-slate-700"
                                }`}
                              >
                                {w.fullName}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Checklist Template
                      </label>
                      <textarea
                        rows={3}
                        value={planChecklistText}
                        onChange={(e) => setPlanChecklistText(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl bg-indigo-50 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                        <CalendarCheck2 className="h-4 w-4 text-indigo-600" />
                        Next 5 Dates Preview (Asia/Colombo)
                      </span>
                      <button
                        type="button"
                        onClick={handlePreviewPlan}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Preview 5 Dates
                      </button>
                    </div>
                    {planPreview.length > 0 && (
                      <div className="mt-2.5 grid gap-2 sm:grid-cols-5">
                        {planPreview.map((p, i) => (
                          <div
                            key={p.occurrenceDate}
                            className="rounded-xl bg-white p-2 text-[11px] font-bold text-indigo-800 shadow-sm"
                          >
                            #{i + 1} {p.occurrenceDate}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busy || user.role !== "ADMIN"}
                      className="rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-2.5 text-xs font-extrabold text-white shadow disabled:opacity-50"
                    >
                      {busy ? "Saving..." : "Save Recurring Plan & Generate Visits"}
                    </button>
                  </div>
                </form>
              )}

              {section === "MANUAL_JOB" && (
                <form
                  onSubmit={handleScheduleManualJob}
                  className="rounded-3xl border border-emerald-200 bg-white p-6 shadow-md space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        Add Manual Job [Schedule Job] —{" "}
                        {activeSite?.name || "Select Site"}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {selectedCustomer?.name} · Instant Cleaning or AC Service dispatch
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setManCat("CLEANING");
                        const def = "Commercial Cleaning Services";
                        setManSubtype(def);
                        setManAreas(CLEANING_PRESETS[def].areas.join(", "));
                        setManTasks(CLEANING_PRESETS[def].tasks.join(", "));
                        setManChecklist(CLEANING_PRESETS[def].checklist.join("\n"));
                        setManDuration(CLEANING_PRESETS[def].defaultDurationMinutes);
                      }}
                      className={`flex items-center justify-center gap-2 rounded-2xl border-2 p-3 text-xs font-extrabold ${
                        manCat === "CLEANING"
                          ? "border-emerald-500 bg-emerald-600 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    >
                      <Sparkles className="h-4 w-4" />
                      Cleaning ({cleaningTypes.length} Types)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setManCat("AC");
                        setManSubtype(
                          manAcMode === "AC_PREVENTIVE"
                            ? acPreventiveTypes[0]
                            : acRepairTypes[0]
                        );
                        setManDuration(90);
                      }}
                      className={`flex items-center justify-center gap-2 rounded-2xl border-2 p-3 text-xs font-extrabold ${
                        manCat === "AC"
                          ? "border-sky-500 bg-sky-600 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    >
                      <AirVent className="h-4 w-4" />
                      AC Preventive / AC Repair
                    </button>
                  </div>

                  {manCat === "CLEANING" ? (
                    <div className="space-y-2.5 rounded-2xl bg-emerald-50 p-3">
                      <div className="flex flex-wrap gap-2">
                        {cleaningTypes.map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              setManSubtype(st);
                              const p =
                                CLEANING_PRESETS[st as CleaningServiceType] ??
                                CLEANING_PRESETS["Commercial Cleaning Services"];
                              setManAreas(p.areas.join(", "));
                              setManTasks(p.tasks.join(", "));
                              setManChecklist(p.checklist.join("\n"));
                              setManDuration(p.defaultDurationMinutes);
                            }}
                            className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
                              manSubtype === st
                                ? "border-emerald-700 bg-emerald-600 text-white"
                                : "border-emerald-200 bg-white text-emerald-900"
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                      <QuickAddServiceType
                        jobType="CLEANING"
                        onAdd={addServiceType}
                        onAddedSelect={(newName) => setManSubtype(newName)}
                        compact
                      />
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-2xl bg-sky-50 p-3.5">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setManAcMode("AC_PREVENTIVE");
                              setManSubtype(acPreventiveTypes[0]);
                            }}
                            className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold ${
                              manAcMode === "AC_PREVENTIVE"
                                ? "bg-sky-600 text-white"
                                : "bg-white text-sky-900"
                            }`}
                          >
                            AC Preventive
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setManAcMode("AC_REPAIR");
                              setManSubtype(acRepairTypes[0]);
                            }}
                            className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold ${
                              manAcMode === "AC_REPAIR"
                                ? "bg-rose-600 text-white"
                                : "bg-white text-rose-900"
                            }`}
                          >
                            <Wrench className="mr-1 inline h-3.5 w-3.5" />
                            AC Repair
                          </button>
                        </div>
                        <select
                          value={manSubtype}
                          onChange={(e) => setManSubtype(e.target.value)}
                          className="rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs font-bold"
                        >
                          {(manAcMode === "AC_PREVENTIVE"
                            ? acPreventiveTypes
                            : acRepairTypes
                          ).map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                      <QuickAddServiceType
                        jobType={manAcMode}
                        onAdd={addServiceType}
                        onAddedSelect={(newName) => setManSubtype(newName)}
                        compact
                      />

                      {activeSiteAcUnits.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {activeSiteAcUnits.map((u) => {
                            const sel = manAcUnitIds.includes(u.id);
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() =>
                                  setManAcUnitIds((prev) =>
                                    sel
                                      ? prev.filter((x) => x !== u.id)
                                      : [...prev, u.id]
                                  )
                                }
                                className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
                                  sel
                                    ? "border-sky-600 bg-sky-600 text-white"
                                    : "border-sky-200 bg-white text-slate-700"
                                }`}
                              >
                                {u.assetTag} · {u.brand} ({u.btuCapacity.toLocaleString()} BTU)
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {manAcMode === "AC_REPAIR" && (
                        <input
                          placeholder="Reported Fault (e.g. Water dripping / Error E5)"
                          value={manFault}
                          onChange={(e) => setManFault(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                        />
                      )}
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-5">
                    <input
                      placeholder={`Title (default: ${manSubtype})`}
                      value={manTitle}
                      onChange={(e) => setManTitle(e.target.value)}
                      className="sm:col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                    <input
                      type="date"
                      value={manDate}
                      onChange={(e) => setManDate(e.target.value)}
                      className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    />
                    <input
                      type="time"
                      value={manTime}
                      onChange={(e) => setManTime(e.target.value)}
                      className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    />
                    <select
                      value={manPriority}
                      onChange={(e) =>
                        setManPriority(
                          e.target.value as "LOW" | "NORMAL" | "HIGH" | "URGENT"
                        )
                      }
                      className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="NORMAL">Normal</option>
                      <option value="HIGH">High</option>
                      <option value="URGENT">Urgent</option>
                    </select>
                  </div>

                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                        <UserCheck className="h-4 w-4 text-indigo-600" />
                        Service Provider &amp; Crew Assignment
                      </span>
                      <div className="inline-flex rounded-xl border border-indigo-200 bg-white p-0.5">
                        <button
                          type="button"
                          onClick={() => setManProviderType("IN_HOUSE")}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                            manProviderType === "IN_HOUSE"
                              ? "bg-indigo-600 text-white"
                              : "text-slate-600"
                          }`}
                        >
                          In-House Staff
                        </button>
                        <button
                          type="button"
                          onClick={() => setManProviderType("PARTNER")}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                            manProviderType === "PARTNER"
                              ? "bg-violet-600 text-white"
                              : "text-slate-600"
                          }`}
                        >
                          Partner Company
                        </button>
                      </div>
                    </div>

                    {manProviderType === "PARTNER" ? (
                      <select
                        required
                        value={manPartnerCompanyId}
                        onChange={(e) => setManPartnerCompanyId(e.target.value)}
                        className="w-full rounded-xl border border-violet-300 bg-white px-3 py-2 text-xs font-semibold"
                      >
                        <option value="">Select active partner company...</option>
                        {partners
                          .filter((p) =>
                            doesPartnerSupportService(
                              p.supportedServiceTypes,
                              manCat === "CLEANING" ? "CLEANING" : manAcMode,
                              manSubtype
                            )
                          )
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </select>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {availability.map((st) => {
                          const sel = manWorkerIds.includes(st.id);
                          return (
                            <label
                              key={st.id}
                              className={`flex cursor-pointer items-center justify-between rounded-xl border p-2 text-xs ${
                                sel
                                  ? "border-indigo-600 bg-indigo-600 text-white"
                                  : st.isAvailable
                                  ? "border-slate-200 bg-white text-slate-800"
                                  : "border-rose-200 bg-rose-50 text-rose-900"
                              }`}
                            >
                              <span className="flex items-center gap-2 font-bold">
                                <input
                                  type="checkbox"
                                  checked={sel}
                                  onChange={() =>
                                    setManWorkerIds((prev) =>
                                      sel
                                        ? prev.filter((x) => x !== st.id)
                                        : [...prev, st.id]
                                    )
                                  }
                                />
                                {st.fullName} ({st.role})
                              </span>
                              <span className="text-[11px] opacity-85">
                                {st.conflictingBooking
                                  ? `Busy ${st.conflictingBooking.startTimeColombo}`
                                  : "Available"}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 py-2.5 text-xs font-extrabold text-white shadow disabled:opacity-50"
                    >
                      {busy ? "Scheduling..." : "Schedule Manual Job"}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Right Column: Live Site Snapshot (Plans + Recent Jobs) */}
            <div className="space-y-5">
              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                  <MapPin className="h-4 w-4 text-sky-600" />
                  Site Overview
                </h3>
                {activeSite ? (
                  <div className="mt-3 space-y-1.5 text-xs text-slate-700">
                    <p className="font-extrabold text-slate-900">
                      {activeSite.name}
                    </p>
                    <p>{activeSite.address}</p>
                    <p>
                      <strong>Contact:</strong> {activeSite.contactName} (
                      {activeSite.contactPhone})
                    </p>
                    <p>
                      <strong>Access:</strong>{" "}
                      {activeSite.accessNotes || "Standard"}
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">
                    Select or create a site above.
                  </p>
                )}
              </div>

              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Active Site Plans ({activeSitePlans.length})
                </h3>
                <div className="mt-3 space-y-2.5">
                  {activeSitePlans.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No recurring plans for this site yet.
                    </p>
                  ) : (
                    activeSitePlans.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <JobTypeBadge type={p.job_type} />
                          <button
                            type="button"
                            onClick={() => handleTogglePlan(p)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700"
                          >
                            {p.status === "ACTIVE" ? (
                              <>
                                <PauseCircle className="h-3.5 w-3.5 text-amber-600" />{" "}
                                Pause
                              </>
                            ) : (
                              <>
                                <PlayCircle className="h-3.5 w-3.5 text-emerald-600" />{" "}
                                Resume
                              </>
                            )}
                          </button>
                        </div>
                        <p className="mt-1 font-extrabold text-slate-900">
                          {p.title}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {p.service_subtype} · {p.frequency} @{" "}
                          {p.local_start_time}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Site Scheduled &amp; Manual Jobs ({siteJobs.length})
                </h3>
                <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                  {siteJobs.slice(0, 12).map((j) => (
                    <div
                      key={j.id}
                      className="rounded-2xl border border-slate-200 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-500">
                          {j.jobCode}
                        </span>
                        <JobStatusBadge status={j.status} />
                      </div>
                      <p className="mt-1 font-extrabold text-slate-900">
                        {j.title}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {j.serviceSubtype} {j.isManual ? "(Manual)" : ""} ·{" "}
                        {j.dateColombo} @ {j.startTimeColombo}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
