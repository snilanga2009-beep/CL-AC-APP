import { ChecklistItem, JobType } from "./types";

export const CLEANING_SERVICE_TYPES = [
  "Commercial Cleaning Services",
  "Sweeping & Scrubbing Services",
  "Retail Cleaning Services",
  "Office Cleaning Services",
  "Institution Cleaning Services",
  "Window Cleaning Services",
  "Medical Facility Cleaning Services",
] as const;

export type CleaningServiceType = (typeof CLEANING_SERVICE_TYPES)[number];

export const AC_PREVENTIVE_SUBTYPES = [
  "AC Preventive Maintenance",
  "Split / Inverter AC Routine Service",
  "Cassette / Ducted AC Preventive Service",
  "VRV / VRF Seasonal Inspection",
] as const;

export const AC_REPAIR_SUBTYPES = [
  "AC Breakdown & Repair",
  "Water Leak & Drain Unclogging",
  "Compressor / Inverter PCB Repair",
  "Refrigerant Leak & Gas Top-Up",
] as const;

export const AC_BRAND_OPTIONS = [
  "Daikin",
  "Mitsubishi Electric",
  "LG",
  "Samsung",
  "Panasonic",
  "Carrier",
  "Midea",
  "Gree",
  "Singer",
  "Innovex",
  "Hisense",
  "Hitachi",
  "Toshiba",
  "Abans",
  "York",
  "Haier",
] as const;

export const AC_BTU_OPTIONS = [
  { value: 9000, label: "9,000 BTU (0.75 Ton)" },
  { value: 12000, label: "12,000 BTU (1.0 Ton)" },
  { value: 18000, label: "18,000 BTU (1.5 Ton)" },
  { value: 24000, label: "24,000 BTU (2.0 Ton)" },
  { value: 30000, label: "30,000 BTU (2.5 Ton)" },
  { value: 36000, label: "36,000 BTU (3.0 Ton)" },
  { value: 48000, label: "48,000 BTU (4.0 Ton)" },
  { value: 60000, label: "60,000 BTU (5.0 Ton)" },
] as const;

export const AC_REFRIGERANT_OPTIONS = [
  "R32",
  "R410A",
  "R22",
  "R290",
  "R134a",
] as const;

export interface CleaningPreset {
  areas: string[];
  tasks: string[];
  checklist: string[];
  defaultDurationMinutes: number;
}

export const CLEANING_PRESETS: Record<CleaningServiceType, CleaningPreset> = {
  "Commercial Cleaning Services": {
    areas: ["Main Lobby", "Common Corridors", "Loading Bay", "Restrooms"],
    tasks: ["High-traffic floor care", "Glass & chrome polishing", "Waste removal"],
    checklist: [
      "Sweep and mop main lobby & corridors",
      "Sanitize elevator buttons, handrails & doors",
      "Clean and restock commercial restrooms",
      "Empty all waste & recycling bins",
    ],
    defaultDurationMinutes: 120,
  },
  "Sweeping & Scrubbing Services": {
    areas: ["Warehouse / Floor Deck", "Parking Apron", "Walkways", "Service Ramp"],
    tasks: ["Industrial sweeping", "Auto-scrubber machine pass", "Grease spot degreaser"],
    checklist: [
      "Clear loose debris and dry sweep entire floor area",
      "Run mechanical scrubbing pass with neutral cleaner",
      "Degrease oil/tire marks and rinse edges",
      "Place wet-floor safety signage until dry",
    ],
    defaultDurationMinutes: 120,
  },
  "Retail Cleaning Services": {
    areas: ["Showroom Floor", "Display Shelves", "Fitting / Counter Zone", "Storefront Glass"],
    tasks: ["Display dusting", "Fingerprint removal", "Floor buffing"],
    checklist: [
      "Polish storefront glass doors & entrance handles",
      "Dust display counters and POS checkout desks",
      "Vacuum/mop showroom aisles without leaving streaks",
      "Sanitize staff backroom & customer washroom",
    ],
    defaultDurationMinutes: 90,
  },
  "Office Cleaning Services": {
    areas: ["Reception Lobby", "Workstations", "Boardroom", "Pantry & Washrooms"],
    tasks: ["Desk sanitization", "Carpet vacuuming", "Glass partition wipe-down"],
    checklist: [
      "Sanitize reception & workstation surfaces",
      "Clean boardroom glass & conference table",
      "Disinfect pantry counters & coffee station",
      "Sanitize washrooms & replenish consumables",
    ],
    defaultDurationMinutes: 90,
  },
  "Institution Cleaning Services": {
    areas: ["Lecture / Classrooms", "Admin Wing", "Library / Study Hall", "Washroom Blocks"],
    tasks: ["Desk & chair wipe-down", "Corridor mopping", "Sanitary disinfection"],
    checklist: [
      "Sweep and mop classrooms & hallways",
      "Wipe student desks, whiteboards & door handles",
      "Disinfect washroom blocks & water dispensers",
      "Collect and dispose bin liners across wings",
    ],
    defaultDurationMinutes: 120,
  },
  "Window Cleaning Services": {
    areas: ["Exterior Facade Glass", "Interior Partitions", "Atrium Skylights", "Window Frames"],
    tasks: ["Squeegee wash", "De-ionized water pole rinse", "Frame & sill detailing"],
    checklist: [
      "Set up safety cones and inspect harness/ladder/pole gear",
      "Wash and squeegee exterior & interior glass panels",
      "Wipe aluminum frames, tracks & window sills",
      "Inspect for streaks and remove water spots",
    ],
    defaultDurationMinutes: 90,
  },
  "Medical Facility Cleaning Services": {
    areas: ["Waiting Lounge", "Consultation Rooms", "Diagnostic / Lab Wing", "Sterile Washrooms"],
    tasks: ["Hospital-grade disinfection", "Color-coded microfiber mopping", "Clinical touchpoint sterilization"],
    checklist: [
      "Wear PPE & prepare hospital-grade disinfectant dilution",
      "Disinfect high-touch clinical surfaces, switches & beds",
      "Mop sterile zones using color-coded cleanroom mops",
      "Seal clinical waste bags & sign infection-control log",
    ],
    defaultDurationMinutes: 90,
  },
};

export function buildPresetChecklistItems(labels: string[]): ChecklistItem[] {
  return labels.map((label, idx) => ({
    id: `chk-${idx + 1}-${Date.now()}`,
    label,
    required: true,
    completed: false,
  }));
}

export function getDefaultSubtypeForJobType(jobType: JobType): string {
  if (jobType === "CLEANING") return "Office Cleaning Services";
  if (jobType === "AC_PREVENTIVE") return "AC Preventive Maintenance";
  return "AC Breakdown & Repair";
}

export interface ServiceSubtypeVisual {
  label: string;
  blockClass: string;
  badgeClass: string;
  dotClass: string;
  borderAccentClass: string;
  hexBg: string;
}

export const SERVICE_SUBTYPE_VISUALS: Record<string, ServiceSubtypeVisual> = {
  // 7 Cleaning Service Types
  "Commercial Cleaning Services": {
    label: "Commercial Cleaning",
    blockClass:
      "bg-gradient-to-r from-emerald-600 to-teal-600 text-white border border-emerald-400/40 shadow-sm shadow-emerald-600/20",
    badgeClass: "bg-emerald-100 text-emerald-900 border border-emerald-300",
    dotClass: "bg-emerald-500",
    borderAccentClass: "border-l-4 border-l-emerald-600",
    hexBg: "#059669",
  },
  "Sweeping & Scrubbing Services": {
    label: "Sweeping & Scrubbing",
    blockClass:
      "bg-gradient-to-r from-amber-500 to-orange-600 text-white border border-amber-300/40 shadow-sm shadow-amber-500/20",
    badgeClass: "bg-amber-100 text-amber-950 border border-amber-300",
    dotClass: "bg-amber-500",
    borderAccentClass: "border-l-4 border-l-amber-500",
    hexBg: "#d97706",
  },
  "Retail Cleaning Services": {
    label: "Retail Cleaning",
    blockClass:
      "bg-gradient-to-r from-fuchsia-600 to-pink-600 text-white border border-fuchsia-300/40 shadow-sm shadow-fuchsia-600/20",
    badgeClass: "bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300",
    dotClass: "bg-fuchsia-500",
    borderAccentClass: "border-l-4 border-l-fuchsia-600",
    hexBg: "#c026d3",
  },
  "Office Cleaning Services": {
    label: "Office Cleaning",
    blockClass:
      "bg-gradient-to-r from-blue-600 to-cyan-600 text-white border border-blue-300/40 shadow-sm shadow-blue-600/20",
    badgeClass: "bg-blue-100 text-blue-900 border border-blue-300",
    dotClass: "bg-blue-600",
    borderAccentClass: "border-l-4 border-l-blue-600",
    hexBg: "#2563eb",
  },
  "Institution Cleaning Services": {
    label: "Institution Cleaning",
    blockClass:
      "bg-gradient-to-r from-violet-600 to-purple-700 text-white border border-violet-300/40 shadow-sm shadow-violet-600/20",
    badgeClass: "bg-violet-100 text-violet-900 border border-violet-300",
    dotClass: "bg-violet-600",
    borderAccentClass: "border-l-4 border-l-violet-600",
    hexBg: "#7c3aed",
  },
  "Window Cleaning Services": {
    label: "Window Cleaning",
    blockClass:
      "bg-gradient-to-r from-sky-500 to-teal-500 text-white border border-sky-300/40 shadow-sm shadow-sky-500/20",
    badgeClass: "bg-sky-100 text-sky-900 border border-sky-300",
    dotClass: "bg-sky-500",
    borderAccentClass: "border-l-4 border-l-sky-500",
    hexBg: "#0284c7",
  },
  "Medical Facility Cleaning Services": {
    label: "Medical Cleaning",
    blockClass:
      "bg-gradient-to-r from-rose-600 to-pink-700 text-white border border-rose-300/40 shadow-sm shadow-rose-600/20",
    badgeClass: "bg-rose-100 text-rose-900 border border-rose-300",
    dotClass: "bg-rose-600",
    borderAccentClass: "border-l-4 border-l-rose-600",
    hexBg: "#e11d48",
  },

  // 4 AC Preventive Subtypes
  "AC Preventive Maintenance": {
    label: "AC Preventive",
    blockClass:
      "bg-gradient-to-r from-indigo-600 to-blue-700 text-white border border-indigo-300/40 shadow-sm shadow-indigo-600/20",
    badgeClass: "bg-indigo-100 text-indigo-900 border border-indigo-300",
    dotClass: "bg-indigo-600",
    borderAccentClass: "border-l-4 border-l-indigo-600",
    hexBg: "#4f46e5",
  },
  "Split / Inverter AC Routine Service": {
    label: "Split / Inverter AC",
    blockClass:
      "bg-gradient-to-r from-cyan-600 to-sky-700 text-white border border-cyan-300/40 shadow-sm shadow-cyan-600/20",
    badgeClass: "bg-cyan-100 text-cyan-950 border border-cyan-300",
    dotClass: "bg-cyan-600",
    borderAccentClass: "border-l-4 border-l-cyan-600",
    hexBg: "#0891b2",
  },
  "Cassette / Ducted AC Preventive Service": {
    label: "Cassette / Ducted AC",
    blockClass:
      "bg-gradient-to-r from-teal-600 to-emerald-700 text-white border border-teal-300/40 shadow-sm shadow-teal-600/20",
    badgeClass: "bg-teal-100 text-teal-900 border border-teal-300",
    dotClass: "bg-teal-600",
    borderAccentClass: "border-l-4 border-l-teal-600",
    hexBg: "#0d9488",
  },
  "VRV / VRF Seasonal Inspection": {
    label: "VRV / VRF Inspection",
    blockClass:
      "bg-gradient-to-r from-slate-700 to-indigo-700 text-white border border-slate-400/40 shadow-sm shadow-slate-700/20",
    badgeClass: "bg-slate-200 text-slate-900 border border-slate-400",
    dotClass: "bg-slate-700",
    borderAccentClass: "border-l-4 border-l-slate-700",
    hexBg: "#334155",
  },

  // 4 AC Repair Subtypes
  "AC Breakdown & Repair": {
    label: "AC Breakdown",
    blockClass:
      "bg-gradient-to-r from-red-600 to-rose-700 text-white border border-red-300/40 shadow-sm shadow-red-600/20",
    badgeClass: "bg-red-100 text-red-900 border border-red-300",
    dotClass: "bg-red-600",
    borderAccentClass: "border-l-4 border-l-red-600",
    hexBg: "#dc2626",
  },
  "Water Leak & Drain Unclogging": {
    label: "Water Leak & Drain",
    blockClass:
      "bg-gradient-to-r from-orange-500 to-red-600 text-white border border-orange-300/40 shadow-sm shadow-orange-500/20",
    badgeClass: "bg-orange-100 text-orange-950 border border-orange-300",
    dotClass: "bg-orange-500",
    borderAccentClass: "border-l-4 border-l-orange-500",
    hexBg: "#ea580c",
  },
  "Compressor / Inverter PCB Repair": {
    label: "Compressor / PCB",
    blockClass:
      "bg-gradient-to-r from-purple-700 to-rose-600 text-white border border-purple-300/40 shadow-sm shadow-purple-700/20",
    badgeClass: "bg-purple-100 text-purple-900 border border-purple-300",
    dotClass: "bg-purple-700",
    borderAccentClass: "border-l-4 border-l-purple-700",
    hexBg: "#7e22ce",
  },
  "Refrigerant Leak & Gas Top-Up": {
    label: "Refrigerant / Gas",
    blockClass:
      "bg-gradient-to-r from-lime-600 to-emerald-700 text-white border border-lime-300/40 shadow-sm shadow-lime-600/20",
    badgeClass: "bg-lime-100 text-lime-950 border border-lime-400",
    dotClass: "bg-lime-600",
    borderAccentClass: "border-l-4 border-l-lime-600",
    hexBg: "#65a30d",
  },
};

export function getServiceSubtypeVisual(
  jobType: JobType,
  serviceSubtype?: string | null
): ServiceSubtypeVisual {
  const key = serviceSubtype?.trim() || getDefaultSubtypeForJobType(jobType);
  const direct = SERVICE_SUBTYPE_VISUALS[key];
  if (direct) return direct;
  return SERVICE_SUBTYPE_VISUALS[getDefaultSubtypeForJobType(jobType)];
}

export function doesPartnerSupportService(
  supportedTypes: string[],
  jobType: JobType,
  serviceSubtype?: string | null
): boolean {
  if (!supportedTypes || supportedTypes.length === 0) return false;
  if (supportedTypes.includes(jobType)) return true;
  if (
    (jobType === "AC_PREVENTIVE" || jobType === "AC_REPAIR") &&
    supportedTypes.includes("AC")
  ) {
    return true;
  }
  if (serviceSubtype && supportedTypes.includes(serviceSubtype)) {
    return true;
  }
  return false;
}
