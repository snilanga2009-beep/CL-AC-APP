export type UserRole =
  | "ADMIN"
  | "DISPATCHER"
  | "PARTNER_ADMIN"
  | "CLEANER"
  | "TECHNICIAN";

export type JobType = "CLEANING" | "AC_PREVENTIVE" | "AC_REPAIR";

export type JobStatus =
  | "SCHEDULED"
  | "ASSIGNED"
  | "ON_THE_WAY"
  | "IN_PROGRESS"
  | "PAUSED"
  | "COMPLETED"
  | "CANCELLED";

export type ServiceProviderType = "IN_HOUSE" | "PARTNER";

export type PartnerCompanyStatus = "ACTIVE" | "SUSPENDED";

export interface WorkingHoursConfig {
  start: string; // HH:mm Asia/Colombo
  end: string; // HH:mm Asia/Colombo
  days: number[]; // 0=Sun..6=Sat
}

export interface TimeOffRange {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason?: string;
}

export type WorkerAvailabilityStatus =
  | "AVAILABLE"
  | "ALREADY_BOOKED"
  | "ON_LEAVE"
  | "OUTSIDE_WORKING_HOURS";

export type PlanFrequency =
  | "DAILY"
  | "SELECTED_WEEKDAYS"
  | "WEEKLY"
  | "MONTHLY"
  | "QUARTERLY"
  | "SEMI_ANNUAL"
  | "ANNUAL";

export type SchedulingMode = "FIXED_CALENDAR" | "COMPLETION_BASED";

export type PlanStatus = "ACTIVE" | "PAUSED" | "ENDED";

export type VisitEditScope = "THIS_VISIT" | "THIS_AND_FUTURE" | "PLAN_SETTINGS";

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  phoneE164: string | null;
  fullName: string;
  role: UserRole;
  avatarColor: string;
  isActive: boolean;
  partnerCompanyId?: string | null;
  partnerCompanyName?: string | null;
  sessionId?: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  area?: string;
  required?: boolean;
  completed: boolean;
  completedBy?: string;
  completedAt?: string;
  note?: string;
}

export interface AcUnitServiceCheck {
  key: string;
  label: string;
  checked: boolean;
  reading?: string;
  note?: string;
}

export interface PartUsedItem {
  name: string;
  partNumber?: string;
  quantity: number;
  unitNote?: string;
}

export interface JobDetailsPayload {
  // Cleaning fields
  areas?: string[];
  tasks?: string[];
  checklist?: ChecklistItem[];
  // AC Preventive & Repair fields
  acUnitIds?: string[];
  equipmentChecks?: Record<string, AcUnitServiceCheck[]>;
  // AC Repair specific fields
  reportedFault?: string;
  diagnosis?: string;
  workPerformed?: string;
  partsUsed?: PartUsedItem[];
  // General instructions
  specialInstructions?: string;
}
