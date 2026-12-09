"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Filter,
  GripVertical,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Search,
  SkipForward,
  Type,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { ManualJobModal } from "@/components/admin/ManualJobModal";
import {
  JobStatusBadge,
  JobTypeBadge,
  JOB_STATUS_META,
  ProviderBadge,
} from "@/components/ui-badges";
import {
  CLEANING_PRESETS,
  CleaningServiceType,
  doesPartnerSupportService,
  getDefaultSubtypeForJobType,
  getServiceSubtypeVisual,
} from "@/lib/service-catalog";
import { useLiveEvents } from "@/hooks/useLiveEvents";
import { useServiceTypes } from "@/hooks/useServiceTypes";
import { HydratedJob } from "@/lib/queries";
import {
  addCalendarDays,
  daysInMonth,
  formatYmd,
  getWeekdayForDate,
  parseLocalDate,
  toColomboDateString,
} from "@/lib/timezone";
import {
  ChecklistItem,
  JobType,
  ServiceProviderType,
  VisitEditScope,
} from "@/lib/types";

type CalendarView = "DAY" | "WEEK" | "MONTH" | "AGENDA";
type CalendarFontSize = "SM" | "MD" | "LG" | "XL";
type CalendarThemeKey = "MIDNIGHT" | "OCEAN" | "DAYLIGHT";

const CALENDAR_THEMES: Record<
  CalendarThemeKey,
  {
    label: string;
    toolbarCard: string;
    toolbarButton: string;
    toolbarSubtleText: string;
    toolbarInput: string;
    gridShell: string;
    headerBar: string;
    headerText: string;
    todayHeaderBg: string;
    todayHeaderText: string;
    hourColText: string;
    rowBorder: string;
    cellBorder: string;
    cellDefault: string;
    cellToday: string;
    cellWeekend: string;
    monthDayHeader: string;
    monthCellDefault: string;
    monthCellMuted: string;
    monthCellToday: string;
    monthDayNum: string;
    agendaDivider: string;
    agendaRowHover: string;
    agendaTime: string;
    agendaTitle: string;
    agendaMeta: string;
    unassignedCard: string;
  }
> = {
  MIDNIGHT: {
    label: "Midnight",
    toolbarCard:
      "border border-indigo-500/35 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white shadow-xl",
    toolbarButton:
      "border-indigo-400/30 bg-slate-800/90 text-slate-100 hover:bg-indigo-900/70",
    toolbarSubtleText: "text-indigo-200",
    toolbarInput:
      "border-indigo-400/30 bg-slate-800/95 text-slate-100 placeholder:text-slate-400 focus:border-cyan-400 focus:bg-slate-800",
    gridShell:
      "border border-indigo-500/35 bg-slate-900 text-slate-100 shadow-2xl",
    headerBar: "border-b border-slate-700/90 bg-slate-950/90",
    headerText: "text-slate-100",
    todayHeaderBg: "bg-indigo-900/60 border-indigo-400/50",
    todayHeaderText: "text-cyan-300",
    hourColText: "text-indigo-300/80 bg-slate-950/50",
    rowBorder: "border-b border-slate-800",
    cellBorder: "border-l border-slate-800",
    cellDefault: "bg-slate-900/95 hover:bg-indigo-900/35",
    cellToday: "bg-indigo-950/55 hover:bg-indigo-900/50",
    cellWeekend: "bg-slate-950/65 hover:bg-indigo-950/50",
    monthDayHeader: "text-indigo-300",
    monthCellDefault:
      "border-slate-700/80 bg-slate-800/75 hover:border-cyan-400/70",
    monthCellMuted:
      "border-slate-800/80 bg-slate-950/70 opacity-60 hover:border-slate-600",
    monthCellToday:
      "border-cyan-400 bg-indigo-950/80 ring-1 ring-cyan-400/40",
    monthDayNum: "text-slate-100",
    agendaDivider: "divide-y divide-slate-800",
    agendaRowHover: "hover:bg-slate-800/80",
    agendaTime: "text-cyan-300",
    agendaTitle: "text-white",
    agendaMeta: "text-slate-300",
    unassignedCard:
      "border border-indigo-500/35 bg-gradient-to-b from-slate-900 via-indigo-950/90 to-slate-900 text-white shadow-xl",
  },
  OCEAN: {
    label: "Ocean",
    toolbarCard:
      "border border-indigo-300/60 bg-gradient-to-br from-indigo-900 via-slate-900 to-teal-900 text-white shadow-lg",
    toolbarButton:
      "border-white/20 bg-white/10 text-white hover:bg-white/20",
    toolbarSubtleText: "text-cyan-200",
    toolbarInput:
      "border-white/20 bg-slate-900/70 text-white placeholder:text-slate-300 focus:border-cyan-300 focus:bg-slate-900",
    gridShell:
      "border border-indigo-200 bg-gradient-to-br from-indigo-50 via-sky-50 to-slate-100 text-slate-900 shadow-lg",
    headerBar:
      "border-b border-indigo-200 bg-gradient-to-r from-indigo-100/90 via-sky-100/80 to-teal-100/80",
    headerText: "text-indigo-950",
    todayHeaderBg: "bg-indigo-200/80",
    todayHeaderText: "text-indigo-900",
    hourColText: "text-indigo-700/80 bg-indigo-100/50",
    rowBorder: "border-b border-indigo-200/60",
    cellBorder: "border-l border-indigo-200/60",
    cellDefault: "bg-sky-50/55 hover:bg-indigo-100/60",
    cellToday: "bg-indigo-100/75 hover:bg-indigo-200/60",
    cellWeekend: "bg-slate-200/65 hover:bg-indigo-100/60",
    monthDayHeader: "text-indigo-800",
    monthCellDefault:
      "border-indigo-200 bg-sky-50/80 hover:border-indigo-400",
    monthCellMuted:
      "border-indigo-100 bg-slate-200/60 opacity-65 hover:border-indigo-300",
    monthCellToday:
      "border-indigo-500 bg-indigo-100/90 ring-1 ring-indigo-400/50",
    monthDayNum: "text-indigo-950",
    agendaDivider: "divide-y divide-indigo-200/70",
    agendaRowHover: "hover:bg-indigo-100/60",
    agendaTime: "text-indigo-800",
    agendaTitle: "text-slate-950",
    agendaMeta: "text-slate-700",
    unassignedCard:
      "border border-indigo-200 bg-gradient-to-b from-indigo-50 to-sky-50 text-slate-900 shadow-md",
  },
  DAYLIGHT: {
    label: "Soft Light",
    toolbarCard:
      "border border-slate-200 bg-gradient-to-br from-slate-100 via-indigo-50/60 to-slate-100 text-slate-900 shadow-sm",
    toolbarButton:
      "border-slate-300 bg-white/80 text-slate-700 hover:bg-white",
    toolbarSubtleText: "text-slate-600",
    toolbarInput:
      "border-slate-300 bg-white/90 text-slate-800 placeholder:text-slate-400 focus:border-indigo-400",
    gridShell:
      "border border-slate-200 bg-slate-50/90 text-slate-900 shadow-sm",
    headerBar: "border-b border-slate-200 bg-slate-100",
    headerText: "text-slate-800",
    todayHeaderBg: "bg-indigo-100/80",
    todayHeaderText: "text-indigo-800",
    hourColText: "text-slate-500 bg-slate-100/70",
    rowBorder: "border-b border-slate-200/70",
    cellBorder: "border-l border-slate-200/70",
    cellDefault: "bg-slate-50/60 hover:bg-indigo-50/70",
    cellToday: "bg-indigo-50/80 hover:bg-indigo-100/70",
    cellWeekend: "bg-slate-200/50 hover:bg-indigo-50/60",
    monthDayHeader: "text-slate-600",
    monthCellDefault:
      "border-slate-200 bg-slate-50 hover:border-indigo-400",
    monthCellMuted:
      "border-slate-200/60 bg-slate-200/50 opacity-60",
    monthCellToday: "border-indigo-500 bg-indigo-50",
    monthDayNum: "text-slate-800",
    agendaDivider: "divide-y divide-slate-200",
    agendaRowHover: "hover:bg-indigo-50/60",
    agendaTime: "text-indigo-700",
    agendaTitle: "text-slate-900",
    agendaMeta: "text-slate-600",
    unassignedCard:
      "border border-violet-200 bg-gradient-to-b from-violet-50 to-slate-50 text-slate-900 shadow-sm",
  },
};

function formatDayChip(ymd: string): { weekday: string; shortDate: string } {
  const { year, month, day } = parseLocalDate(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
  }).format(dt);
  const shortDate = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
  }).format(dt);
  return { weekday, shortDate };
}

const FONT_SIZE_ORDER: CalendarFontSize[] = ["SM", "MD", "LG", "XL"];

const FONT_SCALE_CONFIG: Record<
  CalendarFontSize,
  {
    label: string;
    shortLabel: string;
    headerText: string;
    hourText: string;
    blockPrimaryPx: number;
    blockSecondaryPx: number;
    monthPillPx: number;
    agendaTitleClass: string;
    agendaMetaClass: string;
    slotMinHeightClass: string;
    monthCellMinHeightClass: string;
    monthVisibleCount: number;
  }
> = {
  SM: {
    label: "Compact",
    shortLabel: "S",
    headerText: "text-xs",
    hourText: "text-[11px]",
    blockPrimaryPx: 11,
    blockSecondaryPx: 10,
    monthPillPx: 10,
    agendaTitleClass: "text-sm",
    agendaMetaClass: "text-xs",
    slotMinHeightClass: "min-h-[60px]",
    monthCellMinHeightClass: "min-h-[110px]",
    monthVisibleCount: 4,
  },
  MD: {
    label: "Medium",
    shortLabel: "M",
    headerText: "text-sm",
    hourText: "text-xs",
    blockPrimaryPx: 13,
    blockSecondaryPx: 11.5,
    monthPillPx: 12,
    agendaTitleClass: "text-base",
    agendaMetaClass: "text-sm",
    slotMinHeightClass: "min-h-[74px]",
    monthCellMinHeightClass: "min-h-[130px]",
    monthVisibleCount: 4,
  },
  LG: {
    label: "Large",
    shortLabel: "L",
    headerText: "text-base",
    hourText: "text-sm",
    blockPrimaryPx: 15,
    blockSecondaryPx: 13,
    monthPillPx: 13.5,
    agendaTitleClass: "text-lg",
    agendaMetaClass: "text-base",
    slotMinHeightClass: "min-h-[92px]",
    monthCellMinHeightClass: "min-h-[155px]",
    monthVisibleCount: 5,
  },
  XL: {
    label: "Extra Large",
    shortLabel: "XL",
    headerText: "text-lg",
    hourText: "text-base",
    blockPrimaryPx: 17,
    blockSecondaryPx: 14.5,
    monthPillPx: 15,
    agendaTitleClass: "text-xl",
    agendaMetaClass: "text-lg",
    slotMinHeightClass: "min-h-[112px]",
    monthCellMinHeightClass: "min-h-[180px]",
    monthVisibleCount: 5,
  },
};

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
    title: string;
    startTimeColombo: string;
    endTimeColombo: string;
  } | null;
  dayBookings: Array<{
    jobCode: string;
    startTimeColombo: string;
    endTimeColombo: string;
  }>;
}

const HOURS = Array.from({ length: 14 }, (_, i) => i + 6); // 06:00 .. 19:00 Asia/Colombo

export default function UnifiedCalendarPage() {
  const { cleaningTypes, acPreventiveTypes, acRepairTypes } = useServiceTypes();
  const [view, setView] = useState<CalendarView>("WEEK");
  const [anchorDate, setAnchorDate] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("date");
      if (param && /^\d{4}-\d{2}-\d{2}$/.test(param)) {
        return param;
      }
    }
    return toColomboDateString(new Date());
  });

  // Filters & Display Controls
  const [filterService, setFilterService] = useState("");
  const [filterSubtype, setFilterSubtype] = useState("");
  const [filterWorker, setFilterWorker] = useState("");
  const [filterCustomer, setFilterCustomer] = useState("");
  const [filterSite, setFilterSite] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterProvider, setFilterProvider] = useState("");
  const [filterSearch, setFilterSearch] = useState("");
  const [hideCancelled, setHideCancelled] = useState(false);
  const [showUnassignedPanel, setShowUnassignedPanel] = useState(false);
  const [showColorLegend, setShowColorLegend] = useState(true);
  const [fontSize, setFontSize] = useState<CalendarFontSize>("MD");
  const [calendarTheme, setCalendarTheme] =
    useState<CalendarThemeKey>("MIDNIGHT");
  const [manualModalOpen, setManualModalOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("cls_calendar_font_size");
      if (saved && FONT_SIZE_ORDER.includes(saved as CalendarFontSize)) {
        setFontSize(saved as CalendarFontSize);
      }
      const savedTheme = window.localStorage.getItem("cls_calendar_theme");
      if (
        savedTheme &&
        (savedTheme === "MIDNIGHT" ||
          savedTheme === "OCEAN" ||
          savedTheme === "DAYLIGHT")
      ) {
        setCalendarTheme(savedTheme);
      }
    } catch {
      // ignore storage access issues
    }
  }, []);

  function updateCalendarTheme(next: CalendarThemeKey) {
    setCalendarTheme(next);
    try {
      window.localStorage.setItem("cls_calendar_theme", next);
    } catch {
      // ignore
    }
  }

  function updateFontSize(next: CalendarFontSize) {
    setFontSize(next);
    try {
      window.localStorage.setItem("cls_calendar_font_size", next);
    } catch {
      // ignore
    }
  }

  function stepFontSize(delta: -1 | 1) {
    const idx = FONT_SIZE_ORDER.indexOf(fontSize);
    const nextIdx = Math.max(0, Math.min(FONT_SIZE_ORDER.length - 1, idx + delta));
    updateFontSize(FONT_SIZE_ORDER[nextIdx]);
  }

  function clearAllFilters() {
    setFilterService("");
    setFilterSubtype("");
    setFilterWorker("");
    setFilterCustomer("");
    setFilterSite("");
    setFilterStatus("");
    setFilterProvider("");
    setFilterSearch("");
    setHideCancelled(false);
  }

  // Data
  const [jobs, setJobs] = useState<HydratedJob[]>([]);
  const [unassignedJobs, setUnassignedJobs] = useState<HydratedJob[]>([]);
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [customers, setCustomers] = useState<Array<{ id: string; name: string }>>([]);
  const [workers, setWorkers] = useState<
    Array<{ id: string; fullName: string; role: string; avatarColor: string }>
  >([]);
  const [partners, setPartners] = useState<
    Array<{
      id: string;
      name: string;
      supportedServiceTypes: string[];
      status: "ACTIVE" | "SUSPENDED";
    }>
  >([]);
  const [acUnits, setAcUnits] = useState<AcUnitOption[]>([]);
  const [bannerError, setBannerError] = useState("");

  // Modal state (Create or Edit Job / Visit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<HydratedJob | null>(null);
  const [formSiteId, setFormSiteId] = useState("");
  const [formJobType, setFormJobType] = useState<JobType>("CLEANING");
  const [formServiceSubtype, setFormServiceSubtype] = useState<string>(
    "Office Cleaning Services"
  );
  const [formProviderType, setFormProviderType] =
    useState<ServiceProviderType>("IN_HOUSE");
  const [formPartnerCompanyId, setFormPartnerCompanyId] = useState("");
  const [formTransferReason, setFormTransferReason] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formDate, setFormDate] = useState("");
  const [formTime, setFormTime] = useState("09:00");
  const [formDuration, setFormDuration] = useState(90);
  const [formWorkerIds, setFormWorkerIds] = useState<string[]>([]);
  const [formScope, setFormScope] = useState<VisitEditScope>("THIS_VISIT");
  const [formAreasText, setFormAreasText] = useState("Reception, Offices, Washrooms");
  const [formTasksText, setFormTasksText] = useState("Sanitize desks, Vacuum floors, Mop tiles");
  const [formChecklistText, setFormChecklistText] = useState(
    "Sanitize workstations\nClean washrooms & replenish soap\nEmpty waste bins"
  );
  const [formAcUnitIds, setFormAcUnitIds] = useState<string[]>([]);
  const [formReportedFault, setFormReportedFault] = useState("");
  const [formDiagnosis, setFormDiagnosis] = useState("");
  const [formWorkPerformed, setFormWorkPerformed] = useState("");
  const [formPartsText, setFormPartsText] = useState("");
  const [availability, setAvailability] = useState<StaffAvailabilityItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState("");

  const dateRange = useMemo(() => {
    if (view === "DAY") {
      return { from: anchorDate, to: anchorDate };
    }
    if (view === "WEEK") {
      const wd = getWeekdayForDate(anchorDate);
      const diffToMonday = wd === 0 ? -6 : 1 - wd;
      const mon = addCalendarDays(anchorDate, diffToMonday);
      return { from: mon, to: addCalendarDays(mon, 6) };
    }
    if (view === "MONTH") {
      const { year, month } = parseLocalDate(anchorDate);
      const firstDate = formatYmd(year, month, 1);
      const firstWd = getWeekdayForDate(firstDate);
      const offset = firstWd === 0 ? 6 : firstWd - 1;
      const gridStart = addCalendarDays(firstDate, -offset);
      const gridEnd = addCalendarDays(gridStart, 41);
      return { from: gridStart, to: gridEnd };
    }
    return { from: anchorDate, to: addCalendarDays(anchorDate, 30) };
  }, [view, anchorDate]);

  const loadReferenceData = useCallback(async () => {
    const [custRes, siteRes, userRes, acRes, ptrRes] = await Promise.all([
      fetch("/api/customers"),
      fetch("/api/sites"),
      fetch("/api/users?fieldOnly=true"),
      fetch("/api/ac-units"),
      fetch("/api/partners?includeDetails=false"),
    ]);
    if (custRes.ok) {
      const d = await custRes.json();
      setCustomers(d.customers ?? []);
    }
    if (siteRes.ok) {
      const d = await siteRes.json();
      setSites(d.sites ?? []);
    }
    if (userRes.ok) {
      const d = await userRes.json();
      setWorkers(d.users ?? []);
    }
    if (acRes.ok) {
      const d = await acRes.json();
      setAcUnits(d.acUnits ?? []);
    }
    if (ptrRes.ok) {
      const d = await ptrRes.json();
      setPartners(d.partners ?? []);
    }
  }, []);

  const loadCalendarJobs = useCallback(async () => {
    const sp = new URLSearchParams({
      fromDate: dateRange.from,
      toDate: dateRange.to,
      realm: "office",
    });
    if (filterService === "ALL_AC") {
      sp.set("category", "AC");
    } else if (filterService) {
      sp.set("jobType", filterService);
    }
    if (filterSubtype) sp.set("serviceSubtype", filterSubtype);
    if (filterWorker === "UNASSIGNED") {
      sp.set("unassignedOnly", "true");
    } else if (filterWorker) {
      sp.set("workerId", filterWorker);
    }
    if (filterCustomer) sp.set("customerId", filterCustomer);
    if (filterSite) sp.set("siteId", filterSite);
    if (filterStatus) sp.set("status", filterStatus);
    if (filterSearch.trim()) sp.set("search", filterSearch.trim());

    const unSp = new URLSearchParams({
      unassignedOnly: "true",
      fromDate: toColomboDateString(new Date()),
      toDate: addCalendarDays(toColomboDateString(new Date()), 30),
      realm: "office",
    });
    if (filterService === "ALL_AC") {
      unSp.set("category", "AC");
    } else if (filterService) {
      unSp.set("jobType", filterService);
    }
    if (filterSubtype) unSp.set("serviceSubtype", filterSubtype);
    if (filterCustomer) unSp.set("customerId", filterCustomer);
    if (filterSite) unSp.set("siteId", filterSite);
    if (filterSearch.trim()) unSp.set("search", filterSearch.trim());

    const [calRes, unRes] = await Promise.all([
      fetch(`/api/jobs?${sp.toString()}`, { cache: "no-store" }),
      fetch(`/api/jobs?${unSp.toString()}`, { cache: "no-store" }),
    ]);
    if (calRes.ok) {
      const d = await calRes.json();
      setJobs(d.jobs ?? []);
    }
    if (unRes.ok) {
      const d = await unRes.json();
      setUnassignedJobs(d.jobs ?? []);
    }
  }, [
    dateRange,
    filterService,
    filterSubtype,
    filterWorker,
    filterCustomer,
    filterSite,
    filterStatus,
    filterSearch,
  ]);

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    loadCalendarJobs();
  }, [loadCalendarJobs]);

  const { mode } = useLiveEvents({
    onEvents: () => {
      loadCalendarJobs();
    },
  });

  // Live Staff Availability check inside Modal
  useEffect(() => {
    if (!modalOpen || !formDate || !formTime) return;
    const sp = new URLSearchParams({
      date: formDate,
      startTime: formTime,
      durationMinutes: String(formDuration || 60),
    });
    if (editingJob) sp.set("excludeJobId", editingJob.id);

    fetch(`/api/staff/availability?${sp.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        if (res.ok) {
          const d = await res.json();
          setAvailability(d.staff ?? []);
        }
      })
      .catch(() => {});
  }, [modalOpen, formDate, formTime, formDuration, editingJob]);

  function openCreateFromSlot(dateStr: string, timeStr = "09:00") {
    setEditingJob(null);
    setFormSiteId(sites[0]?.id || "");
    setFormJobType("CLEANING");
    setFormServiceSubtype("Office Cleaning Services");
    setFormProviderType("IN_HOUSE");
    setFormPartnerCompanyId("");
    setFormTransferReason("");
    setFormTitle("");
    setFormDate(dateStr);
    setFormTime(timeStr);
    setFormDuration(90);
    setFormWorkerIds([]);
    setFormScope("THIS_VISIT");
    setFormAreasText("Reception Lobby, Workstations, Washrooms");
    setFormTasksText("Sanitize desks, Vacuum floors, Mop washrooms");
    setFormChecklistText(
      "Sanitize desks & touchpoints\nMop & disinfect washrooms\nReplenish soap & paper towels"
    );
    setFormAcUnitIds([]);
    setFormReportedFault("");
    setFormDiagnosis("");
    setFormWorkPerformed("");
    setFormPartsText("");
    setModalError("");
    setModalOpen(true);
  }

  function openEditJob(job: HydratedJob) {
    setEditingJob(job);
    setFormSiteId(job.siteId);
    setFormJobType(job.jobType);
    setFormServiceSubtype(job.serviceSubtype);
    setFormProviderType(job.providerType ?? "IN_HOUSE");
    setFormPartnerCompanyId(job.partnerCompanyId ?? "");
    setFormTransferReason("");
    setFormTitle(job.title);
    setFormDate(job.dateColombo);
    setFormTime(job.startTimeColombo);
    setFormDuration(job.durationMinutes);
    setFormWorkerIds(job.assignedWorkers.map((w) => w.id));
    setFormScope("THIS_VISIT");
    setFormAreasText((job.detailsPayload.areas ?? []).join(", "));
    setFormTasksText((job.detailsPayload.tasks ?? []).join(", "));
    setFormChecklistText(
      (job.detailsPayload.checklist ?? []).map((c) => c.label).join("\n")
    );
    setFormAcUnitIds(job.detailsPayload.acUnitIds ?? []);
    setFormReportedFault(job.detailsPayload.reportedFault ?? "");
    setFormDiagnosis(job.detailsPayload.diagnosis ?? "");
    setFormWorkPerformed(job.detailsPayload.workPerformed ?? "");
    setFormPartsText(
      (job.detailsPayload.partsUsed ?? [])
        .map((p) => `${p.name}:${p.quantity}`)
        .join(", ")
    );
    setModalError("");
    setModalOpen(true);
  }

  async function handleDragDropReschedule(
    jobId: string,
    targetDate: string,
    targetTime?: string
  ) {
    setBannerError("");
    const res = await fetch(`/api/jobs/${jobId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope: "THIS_VISIT",
        dateColombo: targetDate,
        ...(targetTime ? { startTimeColombo: targetTime } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBannerError(data.error || "Could not reschedule job due to conflict");
      return;
    }
    await loadCalendarJobs();
  }

  async function handleSaveModal(e: React.FormEvent) {
    e.preventDefault();
    setModalError("");
    setSaving(true);

    const existingChecklistMap = new Map(
      (editingJob?.detailsPayload.checklist ?? []).map((c) => [c.label, c])
    );
    const checklist: ChecklistItem[] = formChecklistText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((label, idx) => {
        const prev = existingChecklistMap.get(label);
        return (
          prev ?? {
            id: `chk-${idx + 1}-${Date.now()}`,
            label,
            required: true,
            completed: false,
          }
        );
      });

    const partsUsed = formPartsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((token) => {
        const [name, qtyStr] = token.split(":");
        return {
          name: name.trim(),
          quantity: Math.max(1, Number(qtyStr) || 1),
        };
      });

    const detailsPayload =
      formJobType === "CLEANING"
        ? {
            areas: formAreasText
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            tasks: formTasksText
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            checklist,
          }
        : formJobType === "AC_PREVENTIVE"
        ? {
            acUnitIds: formAcUnitIds,
            checklist,
            equipmentChecks: Object.fromEntries(
              formAcUnitIds.map((uid) => [
                uid,
                editingJob?.detailsPayload.equipmentChecks?.[uid] ?? [
                  { key: "filter", label: "Clean indoor air filters", checked: false },
                  { key: "coil", label: "Wash evaporator/condenser coils", checked: false },
                  { key: "drain", label: "Flush condensate drain line", checked: false },
                  { key: "gas", label: "Check refrigerant pressure & amps", checked: false },
                ],
              ])
            ),
          }
        : {
            acUnitIds: formAcUnitIds,
            reportedFault: formReportedFault,
            diagnosis: formDiagnosis,
            workPerformed: formWorkPerformed,
            partsUsed,
            checklist,
          };

    try {
      const url = editingJob ? `/api/jobs/${editingJob.id}` : "/api/jobs";
      const method = editingJob ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingJob ? { scope: formScope } : { siteId: formSiteId, jobType: formJobType, isManual: true }),
          serviceSubtype: formServiceSubtype,
          providerType: formProviderType,
          partnerCompanyId:
            formProviderType === "PARTNER"
              ? formPartnerCompanyId || null
              : null,
          transferReason: formTransferReason.trim() || undefined,
          title: formTitle || formServiceSubtype || `${formJobType.replace("_", " ")} Visit`,
          dateColombo: formDate,
          startTimeColombo: formTime,
          durationMinutes: Number(formDuration),
          workerIds: formProviderType === "IN_HOUSE" ? formWorkerIds : [],
          detailsPayload,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setModalError(data.error || "Failed to save job");
        return;
      }
      setModalOpen(false);
      await loadCalendarJobs();
    } finally {
      setSaving(false);
    }
  }

  async function handleSkipSingleVisit() {
    if (!editingJob) return;
    setSaving(true);
    setModalError("");
    try {
      const res = await fetch(`/api/jobs/${editingJob.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          skipSingleVisit: true,
          skipReason: "Skipped single visit from calendar by dispatcher",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setModalError(data.error || "Unable to skip visit");
        return;
      }
      setModalOpen(false);
      await loadCalendarJobs();
    } finally {
      setSaving(false);
    }
  }

  function stepAnchor(dir: -1 | 1) {
    if (view === "DAY") {
      setAnchorDate(addCalendarDays(anchorDate, dir));
    } else if (view === "WEEK") {
      setAnchorDate(addCalendarDays(anchorDate, dir * 7));
    } else if (view === "MONTH") {
      const { year, month } = parseLocalDate(anchorDate);
      const nextTotal = year * 12 + (month - 1) + dir;
      const ny = Math.floor(nextTotal / 12);
      const nm = (nextTotal % 12) + 1;
      setAnchorDate(formatYmd(ny, nm, 1));
    } else {
      setAnchorDate(addCalendarDays(anchorDate, dir * 14));
    }
  }

  const weekDays = useMemo(() => {
    if (view === "DAY") return [anchorDate];
    return Array.from({ length: 7 }, (_, i) =>
      addCalendarDays(dateRange.from, i)
    );
  }, [view, anchorDate, dateRange.from]);

  const monthCells = useMemo(() => {
    const { year, month } = parseLocalDate(anchorDate);
    const firstDate = formatYmd(year, month, 1);
    const firstWd = getWeekdayForDate(firstDate); // 0=Sun..6=Sat
    const offset = firstWd === 0 ? 6 : firstWd - 1; // Monday-first grid
    const startCell = addCalendarDays(firstDate, -offset);
    return Array.from({ length: 42 }, (_, i) => ({
      date: addCalendarDays(startCell, i),
      inCurrentMonth: addCalendarDays(startCell, i).slice(0, 7) === firstDate.slice(0, 7),
    }));
  }, [anchorDate]);

  const siteAcUnits = useMemo(
    () => acUnits.filter((u) => u.siteId === formSiteId),
    [acUnits, formSiteId]
  );

  const fontCfg = FONT_SCALE_CONFIG[fontSize];

  const availableSubtypeGroups = useMemo(() => {
    if (filterService === "CLEANING") {
      return [{ label: "Cleaning Service Types", items: [...cleaningTypes] }];
    }
    if (filterService === "AC_PREVENTIVE") {
      return [{ label: "AC Preventive Types", items: [...acPreventiveTypes] }];
    }
    if (filterService === "AC_REPAIR") {
      return [{ label: "AC Repair Types", items: [...acRepairTypes] }];
    }
    if (filterService === "ALL_AC") {
      return [
        { label: "AC Preventive Types", items: [...acPreventiveTypes] },
        { label: "AC Repair Types", items: [...acRepairTypes] },
      ];
    }
    return [
      { label: "Cleaning Service Types", items: [...cleaningTypes] },
      { label: "AC Preventive Types", items: [...acPreventiveTypes] },
      { label: "AC Repair Types", items: [...acRepairTypes] },
    ];
  }, [filterService, cleaningTypes, acPreventiveTypes, acRepairTypes]);

  const applyClientFilters = useCallback(
    (list: HydratedJob[]) => {
      const q = filterSearch.trim().toLowerCase();
      return list.filter((job) => {
        if (hideCancelled && job.status === "CANCELLED") return false;
        if (filterService === "ALL_AC" && job.jobType === "CLEANING") return false;
        if (
          filterService &&
          filterService !== "ALL_AC" &&
          job.jobType !== filterService
        ) {
          return false;
        }
        if (filterSubtype && job.serviceSubtype !== filterSubtype) return false;
        if (filterWorker === "UNASSIGNED" && job.assignedWorkers.length > 0) {
          return false;
        }
        if (
          filterWorker &&
          filterWorker !== "UNASSIGNED" &&
          !job.assignedWorkers.some((w) => w.id === filterWorker)
        ) {
          return false;
        }
        if (filterCustomer && job.customerId !== filterCustomer) return false;
        if (filterSite && job.siteId !== filterSite) return false;
        if (filterStatus && job.status !== filterStatus) return false;
        if (filterProvider === "IN_HOUSE" && job.providerType !== "IN_HOUSE") {
          return false;
        }
        if (filterProvider === "PARTNER_ALL" && job.providerType !== "PARTNER") {
          return false;
        }
        if (
          filterProvider.startsWith("PARTNER:") &&
          job.partnerCompanyId !== filterProvider.slice(8)
        ) {
          return false;
        }
        if (q) {
          const hay = [
            job.jobCode,
            job.title,
            job.serviceSubtype,
            job.customerName,
            job.siteName,
            job.siteCity,
            ...job.assignedWorkers.map((w) => w.fullName),
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    },
    [
      filterSearch,
      hideCancelled,
      filterService,
      filterSubtype,
      filterWorker,
      filterCustomer,
      filterSite,
      filterStatus,
      filterProvider,
    ]
  );

  const visibleJobs = useMemo(
    () => applyClientFilters(jobs),
    [applyClientFilters, jobs]
  );

  const visibleUnassignedJobs = useMemo(
    () => applyClientFilters(unassignedJobs),
    [applyClientFilters, unassignedJobs]
  );

  const themeCfg = CALENDAR_THEMES[calendarTheme];

  const activeFilterCount =
    [
      filterService,
      filterSubtype,
      filterWorker,
      filterCustomer,
      filterSite,
      filterStatus,
      filterProvider,
      filterSearch.trim(),
    ].filter(Boolean).length + (hideCancelled ? 1 : 0);

  return (
    <AdminShell
      title="Unified Scheduling Calendar"
      subtitle="Full-Width Cleaning & AC Dispatch · Per-Service Colors & Custom Font Size (Asia/Colombo)"
      connectionMode={mode}
      fullWidth
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setManualModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow-md shadow-emerald-500/25 hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            Add Manual Job
          </button>
          <button
            type="button"
            onClick={() => openCreateFromSlot(anchorDate, "09:00")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-extrabold text-indigo-700 hover:bg-indigo-100"
          >
            Quick Slot
          </button>
        </div>
      }
    >
      {({ user }) => (
        <div className="w-full space-y-3">
          {bannerError && (
            <div className="flex items-center justify-between rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError("")}
                className="text-rose-600 hover:text-rose-900"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* View Controls, Theme Switcher, Font Size Adjuster & Full Filter Bar */}
          <div className={`rounded-3xl p-4 space-y-3 ${themeCfg.toolbarCard}`}>
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Date Navigation */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepAnchor(-1)}
                  className={`rounded-xl border p-2 transition ${themeCfg.toolbarButton}`}
                  title="Previous Period"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setAnchorDate(toColomboDateString(new Date()))}
                  className="rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow hover:brightness-110"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => stepAnchor(1)}
                  className={`rounded-xl border p-2 transition ${themeCfg.toolbarButton}`}
                  title="Next Period"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <span className="ml-1 flex items-center gap-1.5 text-sm font-extrabold">
                  <CalendarIcon className="h-4 w-4 text-cyan-400" />
                  {dateRange.from} → {dateRange.to}
                  <span className="rounded-full bg-indigo-500/25 border border-indigo-400/30 px-2.5 py-0.5 text-[11px] font-bold">
                    {visibleJobs.length} job{visibleJobs.length === 1 ? "" : "s"}
                  </span>
                </span>
              </div>

              {/* Theme Switcher + Font Size Adjuster + Queue Toggle + View Switcher */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Calendar Look / Theme Switcher */}
                <div
                  className={`inline-flex items-center gap-1 rounded-2xl border p-1 ${themeCfg.toolbarButton}`}
                  title="Calendar Color Theme"
                >
                  {(["MIDNIGHT", "OCEAN", "DAYLIGHT"] as CalendarThemeKey[]).map(
                    (tk) => (
                      <button
                        key={tk}
                        type="button"
                        onClick={() => updateCalendarTheme(tk)}
                        className={`rounded-xl px-2.5 py-1 text-[11px] font-extrabold transition ${
                          calendarTheme === tk
                            ? "bg-gradient-to-r from-cyan-500 to-indigo-600 text-white shadow"
                            : "opacity-75 hover:opacity-100"
                        }`}
                      >
                        {CALENDAR_THEMES[tk].label}
                      </button>
                    )
                  )}
                </div>

                {/* Font Size Adjuster */}
                <div
                  className={`inline-flex items-center gap-1 rounded-2xl border px-2 py-1 ${themeCfg.toolbarButton}`}
                  title="Adjust Calendar Font Size"
                >
                  <Type className="h-3.5 w-3.5 text-cyan-400 ml-1" />
                  <span className="hidden sm:inline text-[11px] font-bold opacity-80 mr-1">
                    Font:
                  </span>
                  <button
                    type="button"
                    onClick={() => stepFontSize(-1)}
                    disabled={fontSize === "SM"}
                    className="rounded-lg p-1 hover:bg-white/15 disabled:opacity-35"
                    title="Decrease Font Size"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  {FONT_SIZE_ORDER.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => updateFontSize(sz)}
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold transition ${
                        fontSize === sz
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "opacity-80 hover:bg-white/15"
                      }`}
                    >
                      {FONT_SCALE_CONFIG[sz].shortLabel}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => stepFontSize(1)}
                    disabled={fontSize === "XL"}
                    className="rounded-lg p-1 hover:bg-white/15 disabled:opacity-35"
                    title="Increase Font Size"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Color Legend Toggle */}
                <button
                  type="button"
                  onClick={() => setShowColorLegend((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-xs font-extrabold transition ${
                    showColorLegend
                      ? calendarTheme === "DAYLIGHT"
                        ? "border-indigo-400 bg-indigo-100 text-indigo-800"
                        : "border-cyan-400/50 bg-cyan-500/20 text-cyan-200"
                      : themeCfg.toolbarButton
                  }`}
                >
                  <Palette className="h-3.5 w-3.5" />
                  Colors
                </button>

                {/* Unassigned Queue Drawer Toggle */}
                <button
                  type="button"
                  onClick={() => setShowUnassignedPanel((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-xs font-extrabold transition ${
                    showUnassignedPanel
                      ? "border-violet-400 bg-violet-600 text-white shadow"
                      : calendarTheme === "DAYLIGHT"
                      ? "border-violet-300 bg-violet-100 text-violet-800 hover:bg-violet-200"
                      : "border-violet-400/40 bg-violet-500/20 text-violet-200 hover:bg-violet-500/30"
                  }`}
                >
                  <UserX className="h-3.5 w-3.5" />
                  Unassigned ({visibleUnassignedJobs.length})
                </button>

                {/* View Mode */}
                <div
                  className={`inline-flex rounded-2xl border p-1 ${themeCfg.toolbarButton}`}
                >
                  {(["DAY", "WEEK", "MONTH", "AGENDA"] as CalendarView[]).map(
                    (v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setView(v)}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                          view === v
                            ? "bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow"
                            : "opacity-80 hover:opacity-100"
                        }`}
                      >
                        {v}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>

            {/* Unified Multi-Filter Row */}
            <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-8">
              <div className="relative xl:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-cyan-400" />
                <input
                  type="text"
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  placeholder="Search job code, title, site, worker..."
                  className={`w-full rounded-xl border pl-8 pr-3 py-2 text-xs font-semibold focus:outline-none ${themeCfg.toolbarInput}`}
                />
              </div>

              <select
                value={filterService}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setFilterService(nextCat);
                  if (
                    nextCat === "CLEANING" &&
                    filterSubtype &&
                    !cleaningTypes.includes(filterSubtype)
                  ) {
                    setFilterSubtype("");
                  } else if (
                    nextCat === "AC_PREVENTIVE" &&
                    filterSubtype &&
                    !acPreventiveTypes.includes(filterSubtype)
                  ) {
                    setFilterSubtype("");
                  } else if (
                    nextCat === "AC_REPAIR" &&
                    filterSubtype &&
                    !acRepairTypes.includes(filterSubtype)
                  ) {
                    setFilterSubtype("");
                  } else if (
                    nextCat === "ALL_AC" &&
                    filterSubtype &&
                    cleaningTypes.includes(filterSubtype)
                  ) {
                    setFilterSubtype("");
                  }
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${themeCfg.toolbarInput}`}
              >
                <option value="">All Categories</option>
                <option value="CLEANING">All Cleaning Services</option>
                <option value="ALL_AC">All AC Services</option>
                <option value="AC_PREVENTIVE">AC Preventive Service</option>
                <option value="AC_REPAIR">AC Repair</option>
              </select>

              <select
                value={filterSubtype}
                onChange={(e) => setFilterSubtype(e.target.value)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${themeCfg.toolbarInput}`}
              >
                <option value="">All Service Types</option>
                {availableSubtypeGroups.map((grp) => (
                  <optgroup key={grp.label} label={grp.label}>
                    {grp.items.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              <select
                value={filterWorker}
                onChange={(e) => setFilterWorker(e.target.value)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${themeCfg.toolbarInput}`}
              >
                <option value="">All Staff</option>
                <option value="UNASSIGNED">Unassigned Only</option>
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName} ({w.role})
                  </option>
                ))}
              </select>

              <select
                value={filterCustomer}
                onChange={(e) => {
                  const nextCust = e.target.value;
                  setFilterCustomer(nextCust);
                  if (
                    nextCust &&
                    filterSite &&
                    !sites.some(
                      (s) => s.id === filterSite && s.customerId === nextCust
                    )
                  ) {
                    setFilterSite("");
                  }
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${themeCfg.toolbarInput}`}
              >
                <option value="">All Customers</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={filterSite}
                onChange={(e) => setFilterSite(e.target.value)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${themeCfg.toolbarInput}`}
              >
                <option value="">All Sites</option>
                {sites
                  .filter(
                    (s) => !filterCustomer || s.customerId === filterCustomer
                  )
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.customerName} — {s.name}
                    </option>
                  ))}
              </select>

              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${themeCfg.toolbarInput}`}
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

              <select
                value={filterProvider}
                onChange={(e) => setFilterProvider(e.target.value)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${themeCfg.toolbarInput}`}
              >
                <option value="">All Providers</option>
                <option value="IN_HOUSE">In-House Crew</option>
                <option value="PARTNER_ALL">All Partner Companies</option>
                {partners.map((p) => (
                  <option key={p.id} value={`PARTNER:${p.id}`}>
                    Partner: {p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Active Filter Status & Quick Clear Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label
                className={`inline-flex cursor-pointer items-center gap-2 text-xs font-semibold ${themeCfg.toolbarSubtleText}`}
              >
                <input
                  type="checkbox"
                  checked={hideCancelled}
                  onChange={(e) => setHideCancelled(e.target.checked)}
                  className="rounded border-indigo-400 text-indigo-600"
                />
                Hide Cancelled Visits
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-[11px] font-semibold ${themeCfg.toolbarSubtleText}`}
                >
                  Sri Lanka Time (SLST · UTC+05:30)
                </span>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold ${
                      calendarTheme === "DAYLIGHT"
                        ? "border-rose-300 bg-rose-100 text-rose-800 hover:bg-rose-200"
                        : "border-rose-400/50 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                    }`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Filters ({activeFilterCount})
                  </button>
                )}
              </div>
            </div>

            {/* Service Type Color Key / Interactive Filter Pills */}
            {showColorLegend && (
              <div className="border-t border-white/10 pt-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 pr-1 text-[11px] font-extrabold uppercase tracking-wider ${themeCfg.toolbarSubtleText}`}
                  >
                    <Filter className="h-3 w-3 text-cyan-400" />
                    Service Type Colors (click to filter):
                  </span>
                  {[
                    ...cleaningTypes.map((st) => ({
                      st,
                      jobType: "CLEANING" as JobType,
                    })),
                    ...acPreventiveTypes.map((st) => ({
                      st,
                      jobType: "AC_PREVENTIVE" as JobType,
                    })),
                    ...acRepairTypes.map((st) => ({
                      st,
                      jobType: "AC_REPAIR" as JobType,
                    })),
                  ].map(({ st, jobType }) => {
                    const visual = getServiceSubtypeVisual(jobType, st);
                    const isSelected = filterSubtype === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          setFilterSubtype((prev) => (prev === st ? "" : st))
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                          isSelected
                            ? `${visual.blockClass} ring-2 ring-cyan-300 ring-offset-1 ring-offset-slate-900`
                            : `${visual.badgeClass} hover:brightness-95`
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            isSelected ? "bg-white" : visual.dotClass
                          }`}
                        />
                        {st}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div
            className={`grid gap-4 ${
              showUnassignedPanel ? "grid-cols-1 xl:grid-cols-4" : "grid-cols-1"
            }`}
          >
            {/* Full-Width Styled Calendar Surface */}
            <div
              className={`${
                showUnassignedPanel ? "xl:col-span-3" : "w-full"
              } overflow-x-auto rounded-3xl ${themeCfg.gridShell}`}
            >
              {(view === "DAY" || view === "WEEK") && (
                <div className="w-full min-w-[780px]">
                  <div
                    className={`grid ${themeCfg.headerBar}`}
                    style={{
                      gridTemplateColumns: `76px repeat(${weekDays.length}, minmax(0, 1fr))`,
                    }}
                  >
                    <div
                      className={`p-3 font-bold ${themeCfg.hourColText} ${fontCfg.hourText}`}
                    >
                      +05:30
                    </div>
                    {weekDays.map((d) => {
                      const isToday = d === toColomboDateString(new Date());
                      const wd = getWeekdayForDate(d);
                      const isWeekend = wd === 0 || wd === 6;
                      const chip = formatDayChip(d);
                      const dayCount = visibleJobs.filter(
                        (j) => j.dateColombo === d
                      ).length;
                      return (
                        <div
                          key={d}
                          className={`${themeCfg.cellBorder} p-2.5 text-center ${
                            isToday
                              ? themeCfg.todayHeaderBg
                              : isWeekend
                              ? themeCfg.cellWeekend
                              : ""
                          }`}
                        >
                          <div className="flex items-center justify-center gap-1.5">
                            <span
                              className={`font-extrabold ${fontCfg.headerText} ${
                                isToday
                                  ? themeCfg.todayHeaderText
                                  : themeCfg.headerText
                              }`}
                            >
                              {chip.weekday} {chip.shortDate}
                            </span>
                            {isToday && (
                              <span className="rounded-full bg-cyan-500 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                                TODAY
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[10px] font-semibold opacity-70">
                            {d} {dayCount > 0 ? `· ${dayCount} job${dayCount === 1 ? "" : "s"}` : ""}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {HOURS.map((hr) => {
                    const hh = `${String(hr).padStart(2, "0")}:00`;
                    const todayCol = toColomboDateString(new Date());
                    return (
                      <div
                        key={hr}
                        className={`grid ${themeCfg.rowBorder}`}
                        style={{
                          gridTemplateColumns: `76px repeat(${weekDays.length}, minmax(0, 1fr))`,
                        }}
                      >
                        <div
                          className={`p-2.5 text-right font-mono font-semibold ${themeCfg.hourColText} ${fontCfg.hourText}`}
                        >
                          {hh}
                        </div>
                        {weekDays.map((dayStr) => {
                          const slotJobs = visibleJobs.filter(
                            (j) =>
                              j.dateColombo === dayStr &&
                              Number(j.startTimeColombo.slice(0, 2)) === hr
                          );
                          const isToday = dayStr === todayCol;
                          const wd = getWeekdayForDate(dayStr);
                          const isWeekend = wd === 0 || wd === 6;
                          return (
                            <div
                              key={`${dayStr}-${hh}`}
                              onClick={() => openCreateFromSlot(dayStr, hh)}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => {
                                e.preventDefault();
                                const draggedId =
                                  e.dataTransfer.getData("text/job-id");
                                if (draggedId) {
                                  handleDragDropReschedule(
                                    draggedId,
                                    dayStr,
                                    hh
                                  );
                                }
                              }}
                              className={`${fontCfg.slotMinHeightClass} cursor-pointer ${themeCfg.cellBorder} ${
                                isToday
                                  ? themeCfg.cellToday
                                  : isWeekend
                                  ? themeCfg.cellWeekend
                                  : themeCfg.cellDefault
                              } p-1.5 transition`}
                            >
                              <div className="space-y-1.5">
                                {slotJobs.map((job) => {
                                  const visual = getServiceSubtypeVisual(
                                    job.jobType,
                                    job.serviceSubtype
                                  );
                                  const statusDot =
                                    JOB_STATUS_META[job.status]?.dotClass ||
                                    "bg-white";
                                  return (
                                    <div
                                      key={job.id}
                                      draggable={
                                        !["COMPLETED", "CANCELLED"].includes(
                                          job.status
                                        )
                                      }
                                      onDragStart={(e) => {
                                        e.dataTransfer.setData(
                                          "text/job-id",
                                          job.id
                                        );
                                      }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openEditJob(job);
                                      }}
                                      style={{
                                        fontSize: `${fontCfg.blockPrimaryPx}px`,
                                      }}
                                      className={`rounded-xl px-2.5 py-2 leading-snug transition hover:brightness-110 ${
                                        job.status === "CANCELLED"
                                          ? "bg-slate-600/60 text-slate-200 line-through"
                                          : visual.blockClass
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-1 font-bold">
                                        <span className="inline-flex items-center gap-1.5 truncate">
                                          <span
                                            className={`h-2 w-2 shrink-0 rounded-full ${
                                              job.status === "CANCELLED"
                                                ? "bg-slate-400"
                                                : statusDot
                                            }`}
                                          />
                                          {job.startTimeColombo} · {job.jobCode}
                                        </span>
                                        <GripVertical className="h-3.5 w-3.5 shrink-0 opacity-75" />
                                      </div>
                                      <p className="mt-0.5 truncate font-extrabold">
                                        {job.title}
                                      </p>
                                      <p
                                        style={{
                                          fontSize: `${fontCfg.blockSecondaryPx}px`,
                                        }}
                                        className="truncate font-semibold opacity-95"
                                      >
                                        {job.serviceSubtype}
                                      </p>
                                      {job.providerType === "PARTNER" && (
                                        <p
                                          style={{
                                            fontSize: `${fontCfg.blockSecondaryPx}px`,
                                          }}
                                          className="truncate font-bold text-amber-200"
                                        >
                                          Partner: {job.partnerCompanyName || "Outsourced"}
                                        </p>
                                      )}
                                      <p
                                        style={{
                                          fontSize: `${fontCfg.blockSecondaryPx}px`,
                                        }}
                                        className="truncate opacity-90"
                                      >
                                        {job.siteName} ·{" "}
                                        {job.assignedWorkers.length > 0
                                          ? job.assignedWorkers
                                              .map((w) => w.fullName.split(" ")[0])
                                              .join(", ")
                                          : "UNASSIGNED"}
                                      </p>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}

              {view === "MONTH" && (
                <div className="w-full p-4">
                  <div
                    className={`grid grid-cols-7 gap-2 text-center font-extrabold pb-2 ${themeCfg.monthDayHeader} ${fontCfg.headerText}`}
                  >
                    {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
                      (d) => (
                        <div key={d}>{d}</div>
                      )
                    )}
                  </div>
                  <div className="grid grid-cols-7 gap-2">
                    {monthCells.map((cell) => {
                      const dayJobs = visibleJobs.filter(
                        (j) => j.dateColombo === cell.date
                      );
                      const isToday =
                        cell.date === toColomboDateString(new Date());
                      return (
                        <div
                          key={cell.date}
                          onClick={() => openCreateFromSlot(cell.date, "09:00")}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const draggedId =
                              e.dataTransfer.getData("text/job-id");
                            if (draggedId) {
                              handleDragDropReschedule(draggedId, cell.date);
                            }
                          }}
                          className={`${fontCfg.monthCellMinHeightClass} cursor-pointer rounded-2xl border p-2 transition ${
                            isToday
                              ? themeCfg.monthCellToday
                              : cell.inCurrentMonth
                              ? themeCfg.monthCellDefault
                              : themeCfg.monthCellMuted
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span
                              className={`font-extrabold ${fontCfg.headerText} ${
                                isToday
                                  ? themeCfg.todayHeaderText
                                  : themeCfg.monthDayNum
                              }`}
                            >
                              {cell.date.slice(8)}
                            </span>
                            {dayJobs.length > 0 && (
                              <span className="rounded-full bg-indigo-500/25 border border-indigo-400/30 px-2 py-0.5 text-[11px] font-bold">
                                {dayJobs.length}
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 space-y-1">
                            {dayJobs
                              .slice(0, fontCfg.monthVisibleCount)
                              .map((j) => {
                                const visual = getServiceSubtypeVisual(
                                  j.jobType,
                                  j.serviceSubtype
                                );
                                return (
                                  <div
                                    key={j.id}
                                    draggable
                                    onDragStart={(e) =>
                                      e.dataTransfer.setData("text/job-id", j.id)
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEditJob(j);
                                    }}
                                    style={{
                                      fontSize: `${fontCfg.monthPillPx}px`,
                                    }}
                                    title={`${j.startTimeColombo} · ${j.serviceSubtype} — ${j.title}`}
                                    className={`truncate rounded-lg px-2 py-1 font-bold leading-tight ${
                                      j.status === "CANCELLED"
                                        ? "bg-slate-600/60 text-slate-200 line-through"
                                        : visual.blockClass
                                    }`}
                                  >
                                    {j.startTimeColombo} {j.title}
                                  </div>
                                );
                              })}
                            {dayJobs.length > fontCfg.monthVisibleCount && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAnchorDate(cell.date);
                                  setView("DAY");
                                }}
                                style={{
                                  fontSize: `${fontCfg.monthPillPx}px`,
                                }}
                                className={`font-bold hover:underline ${themeCfg.agendaTime}`}
                              >
                                +{dayJobs.length - fontCfg.monthVisibleCount} more
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {view === "AGENDA" && (
                <div className={`${themeCfg.agendaDivider} p-5`}>
                  {visibleJobs.length === 0 ? (
                    <p
                      className={`py-10 text-center text-sm ${themeCfg.agendaMeta}`}
                    >
                      No scheduled visits match your active filters in this 30-day agenda window.
                    </p>
                  ) : (
                    visibleJobs.map((job) => {
                      const visual = getServiceSubtypeVisual(
                        job.jobType,
                        job.serviceSubtype
                      );
                      return (
                        <div
                          key={job.id}
                          onClick={() => openEditJob(job)}
                          className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3.5 transition ${themeCfg.agendaRowHover} ${visual.borderAccentClass}`}
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`font-mono font-bold ${themeCfg.agendaTime} ${fontCfg.agendaMetaClass}`}
                              >
                                {job.dateColombo} · {job.startTimeColombo}–
                                {job.endTimeColombo}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${visual.badgeClass}`}
                              >
                                <span
                                  className={`h-2 w-2 rounded-full ${visual.dotClass}`}
                                />
                                {job.serviceSubtype}
                              </span>
                              <JobTypeBadge type={job.jobType} />
                              <ProviderBadge
                                providerType={job.providerType}
                                partnerCompanyName={job.partnerCompanyName}
                              />
                              <JobStatusBadge status={job.status} />
                            </div>
                            <p
                              className={`mt-1 font-extrabold ${themeCfg.agendaTitle} ${fontCfg.agendaTitleClass}`}
                            >
                              {job.jobCode} — {job.title}
                            </p>
                            <p
                              className={`${themeCfg.agendaMeta} ${fontCfg.agendaMetaClass}`}
                            >
                              {job.customerName} · {job.siteName} ({job.siteCity})
                            </p>
                          </div>
                          <div className={`text-right ${fontCfg.agendaMetaClass}`}>
                            {job.assignedWorkers.length > 0 ? (
                              <span
                                className={`font-semibold ${themeCfg.agendaTitle}`}
                              >
                                {job.assignedWorkers
                                  .map((w) => w.fullName)
                                  .join(", ")}
                              </span>
                            ) : (
                              <span className="font-bold text-rose-400">
                                Unassigned
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Collapsible Unassigned Jobs Queue Drawer */}
            {showUnassignedPanel && (
              <div className={`rounded-3xl p-4 ${themeCfg.unassignedCard}`}>
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2">
                    <UserX className="h-4 w-4 text-violet-400" />
                    <h3 className="text-sm font-extrabold">
                      Unassigned Jobs ({visibleUnassignedJobs.length})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowUnassignedPanel(false)}
                    className="rounded-lg p-1 opacity-70 hover:bg-white/15 hover:opacity-100"
                    title="Close Unassigned Queue (Full-Width Calendar)"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-2 text-[11px] opacity-75">
                  Click to assign staff or drag directly onto any calendar slot.
                </p>

                <div className="mt-3 max-h-[70vh] space-y-2.5 overflow-y-auto pr-1">
                  {visibleUnassignedJobs.length === 0 ? (
                    <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/20 p-3 text-xs font-semibold text-emerald-200">
                      No matching unassigned jobs!
                    </div>
                  ) : (
                    visibleUnassignedJobs.map((uj) => {
                      const visual = getServiceSubtypeVisual(
                        uj.jobType,
                        uj.serviceSubtype
                      );
                      return (
                        <div
                          key={uj.id}
                          draggable
                          onDragStart={(e) =>
                            e.dataTransfer.setData("text/job-id", uj.id)
                          }
                          onClick={() => openEditJob(uj)}
                          className={`cursor-pointer rounded-2xl border border-slate-700/40 bg-white/95 text-slate-900 p-3 shadow-sm transition hover:border-cyan-400 hover:shadow ${visual.borderAccentClass}`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-[11px] font-bold text-slate-500">
                              {uj.jobCode}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${visual.badgeClass}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${visual.dotClass}`}
                              />
                              {visual.label}
                            </span>
                          </div>
                          <p className="mt-1 text-xs font-extrabold text-slate-900">
                            {uj.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-600">
                            {uj.siteName}
                          </p>
                          <p className="mt-1 text-[11px] font-bold text-indigo-700">
                            {uj.dateColombo} · {uj.startTimeColombo}
                          </p>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Create / Edit Job + Staff Availability Modal */}
          {modalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-lg font-extrabold text-slate-900">
                      {editingJob
                        ? `Edit ${editingJob.jobCode} · ${editingJob.title}`
                        : "Create Job from Calendar Slot"}
                    </h3>
                    <p className="text-xs text-slate-500">
                      All dates and times use Asia/Colombo (UTC+05:30)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {modalError && (
                  <div className="mt-4 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
                    {modalError}
                  </div>
                )}

                <form onSubmit={handleSaveModal} className="mt-4 space-y-4">
                  {/* Recurring Visit Scope Selector */}
                  {editingJob?.planId && (
                    <div className="rounded-2xl border border-violet-200 bg-violet-50 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-violet-900">
                          Recurring Plan Visit ({editingJob.planTitle || "Plan"}) — Edit Scope:
                        </span>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={handleSkipSingleVisit}
                          className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600"
                        >
                          <SkipForward className="h-3.5 w-3.5" />
                          Skip This Visit
                        </button>
                      </div>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {(
                          [
                            ["THIS_VISIT", "Only this visit (preserve as exception)"],
                            ["THIS_AND_FUTURE", "This and future visits"],
                            ...(user.role === "ADMIN"
                              ? ([
                                  ["PLAN_SETTINGS", "Master plan settings"],
                                ] as Array<[VisitEditScope, string]>)
                              : []),
                          ] as Array<[VisitEditScope, string]>
                        ).map(([sc, label]) => (
                          <label
                            key={sc}
                            className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-bold ${
                              formScope === sc
                                ? "border-violet-600 bg-violet-600 text-white"
                                : "border-violet-200 bg-white text-violet-900"
                            }`}
                          >
                            <input
                              type="radio"
                              name="visitScope"
                              className="sr-only"
                              checked={formScope === sc}
                              onChange={() => setFormScope(sc)}
                            />
                            {label}
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Customer Site
                      </label>
                      <select
                        required
                        disabled={Boolean(editingJob)}
                        value={formSiteId}
                        onChange={(e) => {
                          setFormSiteId(e.target.value);
                          setFormAcUnitIds([]);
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
                        Service Category
                      </label>
                      <select
                        disabled={Boolean(editingJob)}
                        value={formJobType}
                        onChange={(e) => {
                          const next = e.target.value as JobType;
                          setFormJobType(next);
                          const defSub = getDefaultSubtypeForJobType(next);
                          setFormServiceSubtype(defSub);
                          if (next === "CLEANING") {
                            const preset =
                              CLEANING_PRESETS[defSub as CleaningServiceType];
                            if (preset) {
                              setFormAreasText(preset.areas.join(", "));
                              setFormTasksText(preset.tasks.join(", "));
                              setFormChecklistText(preset.checklist.join("\n"));
                            }
                          }
                        }}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                      >
                        <option value="CLEANING">Cleaning</option>
                        <option value="AC_PREVENTIVE">
                          AC Preventive Service
                        </option>
                        <option value="AC_REPAIR">AC Repair</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      Specific Service Type
                    </label>
                    <select
                      value={formServiceSubtype}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormServiceSubtype(val);
                        if (
                          formJobType === "CLEANING" &&
                          !editingJob &&
                          val in CLEANING_PRESETS
                        ) {
                          const preset =
                            CLEANING_PRESETS[val as CleaningServiceType];
                          setFormAreasText(preset.areas.join(", "));
                          setFormTasksText(preset.tasks.join(", "));
                          setFormChecklistText(preset.checklist.join("\n"));
                          setFormDuration(preset.defaultDurationMinutes);
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    >
                      {(formJobType === "CLEANING"
                        ? cleaningTypes
                        : formJobType === "AC_PREVENTIVE"
                        ? acPreventiveTypes
                        : acRepairTypes
                      ).map((sub) => (
                        <option key={sub} value={sub}>
                          {sub}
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
                      placeholder="e.g. Executive Office Deep Cleaning / Daikin AC Inverter Service"
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Date (Asia/Colombo)
                      </label>
                      <input
                        type="date"
                        required
                        value={formDate}
                        onChange={(e) => setFormDate(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Start Time (+05:30)
                      </label>
                      <input
                        type="time"
                        required
                        value={formTime}
                        onChange={(e) => setFormTime(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Duration (Minutes)
                      </label>
                      <input
                        type="number"
                        min={15}
                        max={720}
                        step={15}
                        required
                        value={formDuration}
                        onChange={(e) =>
                          setFormDuration(Number(e.target.value))
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                      />
                    </div>
                  </div>

                  {/* Type-Specific Fields */}
                  {formJobType === "CLEANING" && (
                    <div className="grid gap-3 sm:grid-cols-2 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                      <div>
                        <label className="block text-xs font-bold text-emerald-900">
                          Cleaning Areas (comma-separated)
                        </label>
                        <input
                          type="text"
                          value={formAreasText}
                          onChange={(e) => setFormAreasText(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-emerald-900">
                          Cleaning Tasks (comma-separated)
                        </label>
                        <input
                          type="text"
                          value={formTasksText}
                          onChange={(e) => setFormTasksText(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {(formJobType === "AC_PREVENTIVE" ||
                    formJobType === "AC_REPAIR") && (
                    <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-3.5 space-y-3">
                      <label className="block text-xs font-bold text-sky-900">
                        Site AC Equipment ({siteAcUnits.length} units at site)
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {siteAcUnits.map((unit) => {
                          const checked = formAcUnitIds.includes(unit.id);
                          return (
                            <label
                              key={unit.id}
                              className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                                checked
                                  ? "border-sky-600 bg-sky-600 text-white"
                                  : "border-sky-200 bg-white text-slate-700"
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="sr-only"
                                checked={checked}
                                onChange={() =>
                                  setFormAcUnitIds((prev) =>
                                    checked
                                      ? prev.filter((x) => x !== unit.id)
                                      : [...prev, unit.id]
                                  )
                                }
                              />
                              {unit.assetTag} · {unit.brand} {unit.model} (
                              {unit.installationLocation})
                            </label>
                          );
                        })}
                      </div>

                      {formJobType === "AC_REPAIR" && (
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-bold text-rose-900">
                              Reported Fault
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Water leaking / Error code E5"
                              value={formReportedFault}
                              onChange={(e) =>
                                setFormReportedFault(e.target.value)
                              }
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-rose-900">
                              Parts Used (Name:Qty, comma-separated)
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. 3.5uF Capacitor:1, R32 Top-up:1"
                              value={formPartsText}
                              onChange={(e) => setFormPartsText(e.target.value)}
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-rose-900">
                              Diagnosis
                            </label>
                            <input
                              type="text"
                              value={formDiagnosis}
                              onChange={(e) => setFormDiagnosis(e.target.value)}
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-rose-900">
                              Work Performed
                            </label>
                            <input
                              type="text"
                              value={formWorkPerformed}
                              onChange={(e) =>
                                setFormWorkPerformed(e.target.value)
                              }
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      Checklist Items (one item per line)
                    </label>
                    <textarea
                      rows={3}
                      value={formChecklistText}
                      onChange={(e) => setFormChecklistText(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>

                  {/* Service Provider Choice & Active Transfer Reason */}
                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                        <Building2 className="h-4 w-4 text-indigo-600" />
                        Service Provider Responsibility
                      </span>
                      <div className="inline-flex rounded-xl border border-indigo-200 bg-white p-1">
                        <button
                          type="button"
                          onClick={() => {
                            setFormProviderType("IN_HOUSE");
                            setFormPartnerCompanyId("");
                          }}
                          className={`rounded-lg px-3 py-1 text-xs font-extrabold ${
                            formProviderType === "IN_HOUSE"
                              ? "bg-indigo-600 text-white"
                              : "text-slate-600"
                          }`}
                        >
                          In-House Staff
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFormProviderType("PARTNER");
                            const eligible = partners.filter(
                              (p) =>
                                p.status === "ACTIVE" &&
                                doesPartnerSupportService(
                                  p.supportedServiceTypes,
                                  formJobType,
                                  formServiceSubtype
                                )
                            );
                            if (
                              eligible.length > 0 &&
                              !eligible.some((e) => e.id === formPartnerCompanyId)
                            ) {
                              setFormPartnerCompanyId(eligible[0].id);
                            }
                          }}
                          className={`rounded-lg px-3 py-1 text-xs font-extrabold ${
                            formProviderType === "PARTNER"
                              ? "bg-violet-600 text-white"
                              : "text-slate-600"
                          }`}
                        >
                          Partner Company
                        </button>
                      </div>
                    </div>

                    {formProviderType === "PARTNER" && (
                      <div>
                        <label className="block text-xs font-bold text-violet-900">
                          Assigned Partner Company
                        </label>
                        <select
                          required
                          value={formPartnerCompanyId}
                          onChange={(e) =>
                            setFormPartnerCompanyId(e.target.value)
                          }
                          className="mt-1 w-full rounded-xl border border-violet-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                        >
                          <option value="">Select active eligible partner...</option>
                          {partners
                            .filter(
                              (p) =>
                                (p.status === "ACTIVE" ||
                                  p.id === formPartnerCompanyId) &&
                                doesPartnerSupportService(
                                  p.supportedServiceTypes,
                                  formJobType,
                                  formServiceSubtype
                                )
                            )
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.status})
                              </option>
                            ))}
                        </select>
                      </div>
                    )}

                    {editingJob &&
                      (formProviderType !== editingJob.providerType ||
                        (formProviderType === "PARTNER" &&
                          formPartnerCompanyId !==
                            (editingJob.partnerCompanyId ?? ""))) && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                          <p className="text-[11px] font-bold text-amber-900">
                            Transferring provider revokes the previous provider&apos;s access, clears active worker assignments, preserves recorded work, and logs an audit entry.
                          </p>
                          <input
                            type="text"
                            required={["ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(
                              editingJob.status
                            )}
                            placeholder={
                              ["ON_THE_WAY", "IN_PROGRESS", "PAUSED"].includes(
                                editingJob.status
                              )
                                ? "Required: Reason for transferring an active job..."
                                : "Optional reason for provider transfer..."
                            }
                            value={formTransferReason}
                            onChange={(e) =>
                              setFormTransferReason(e.target.value)
                            }
                            className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                          />
                        </div>
                      )}

                    {formProviderType === "IN_HOUSE" ? (
                      <>
                        <div className="flex items-center justify-between pt-1">
                          <span className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                            <UserCheck className="h-4 w-4 text-indigo-600" />
                            Assign Multiple In-House Workers &amp; Review Live Availability
                          </span>
                          <span className="text-[11px] font-semibold text-indigo-700">
                            {formWorkerIds.length} selected
                          </span>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-2">
                          {availability.map((st) => {
                            const selected = formWorkerIds.includes(st.id);
                            return (
                              <label
                                key={st.id}
                                className={`flex cursor-pointer items-start justify-between rounded-xl border p-2.5 text-xs transition ${
                                  selected
                                    ? "border-indigo-600 bg-indigo-600 text-white"
                                    : st.isAvailable
                                    ? "border-slate-200 bg-white text-slate-800 hover:border-indigo-300"
                                    : "border-rose-200 bg-rose-50/70 text-rose-900"
                                }`}
                              >
                                <div className="flex items-start gap-2">
                                  <input
                                    type="checkbox"
                                    checked={selected}
                                    onChange={() =>
                                      setFormWorkerIds((prev) =>
                                        selected
                                          ? prev.filter((x) => x !== st.id)
                                          : [...prev, st.id]
                                      )
                                    }
                                    className="mt-0.5 rounded"
                                  />
                                  <div>
                                    <p className="font-bold">
                                      {st.fullName}{" "}
                                      <span className="opacity-80">({st.role})</span>
                                    </p>
                                    {st.conflictingBooking ? (
                                      <p
                                        className={`text-[11px] font-semibold ${
                                          selected ? "text-amber-200" : "text-rose-700"
                                        }`}
                                      >
                                        Busy: {st.conflictingBooking.jobCode} (
                                        {st.conflictingBooking.startTimeColombo}–
                                        {st.conflictingBooking.endTimeColombo})
                                      </p>
                                    ) : (
                                      <p
                                        className={`text-[11px] ${
                                          selected
                                            ? "text-indigo-100"
                                            : "text-emerald-700"
                                        }`}
                                      >
                                        Available ({st.dayBookings.length} booking
                                        {st.dayBookings.length === 1 ? "" : "s"} this day)
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <div className="rounded-xl border border-violet-200 bg-white p-3 text-xs text-violet-900">
                        {editingJob && editingJob.assignedWorkers.length > 0 ? (
                          <p>
                            <strong>Partner-Assigned Staff:</strong>{" "}
                            {editingJob.assignedWorkers
                              .map((w) => `${w.fullName} (${w.role})`)
                              .join(", ")}
                          </p>
                        ) : (
                          <p>
                            Workers are assigned by the Partner Admin in{" "}
                            <code className="font-mono font-bold">/partner</code>.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
                    >
                      {saving
                        ? "Saving..."
                        : editingJob
                        ? "Save Schedule Changes"
                        : "Create Scheduled Job"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          <ManualJobModal
            open={manualModalOpen}
            onClose={() => setManualModalOpen(false)}
            onCreated={loadCalendarJobs}
            initialDate={anchorDate}
          />
        </div>
      )}
    </AdminShell>
  );
}
