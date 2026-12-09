import { randomBytes } from "crypto";
import { recordAuditLog } from "./audit";
import { ApiError } from "./auth";
import {
  encryptMfaSecret,
  hashPassword,
  normalizeSriLankaPhone,
} from "./crypto";
import { query, withTransaction } from "./db";
import { doesPartnerSupportService } from "./service-catalog";
import { getWeekdayForDate } from "./timezone";
import {
  AuthenticatedUser,
  PartnerCompanyStatus,
  TimeOffRange,
  WorkingHoursConfig,
} from "./types";

export { doesPartnerSupportService };

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateBase32Secret(length = 32): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += BASE32_ALPHABET[bytes[i] % 32];
  }
  return out;
}

export const DEFAULT_WORKING_HOURS: WorkingHoursConfig = {
  start: "07:00",
  end: "19:00",
  days: [0, 1, 2, 3, 4, 5, 6],
};

export interface PartnerCompanyRecord {
  id: string;
  name: string;
  contactPerson: string;
  phoneE164: string;
  email: string;
  supportedServiceTypes: string[];
  status: PartnerCompanyStatus;
  notes: string;
  createdAtIso: string;
  admins?: Array<{
    id: string;
    fullName: string;
    email: string | null;
    phoneE164: string | null;
    mfaEnabled: boolean;
    isActive: boolean;
  }>;
  workerCount?: number;
  activeJobCount?: number;
}

export function evaluateWorkerScheduleWindow(
  workingHoursRaw: unknown,
  timeOffRaw: unknown,
  dateColombo: string,
  startTimeColombo: string,
  durationMinutes: number
): {
  withinWorkingHours: boolean;
  onLeave: boolean;
  leaveReason?: string;
} {
  const leaveList: TimeOffRange[] = Array.isArray(timeOffRaw)
    ? (timeOffRaw as TimeOffRange[])
    : [];
  const matchingLeave = leaveList.find(
    (r) =>
      Boolean(r?.startDate) &&
      Boolean(r?.endDate) &&
      dateColombo >= r.startDate &&
      dateColombo <= r.endDate
  );
  if (matchingLeave) {
    return {
      withinWorkingHours: true,
      onLeave: true,
      leaveReason: matchingLeave.reason || "Approved Leave",
    };
  }

  const wh: WorkingHoursConfig =
    workingHoursRaw &&
    typeof workingHoursRaw === "object" &&
    typeof (workingHoursRaw as WorkingHoursConfig).start === "string"
      ? (workingHoursRaw as WorkingHoursConfig)
      : DEFAULT_WORKING_HOURS;

  const weekday = getWeekdayForDate(dateColombo);
  const days = Array.isArray(wh.days) ? wh.days.map(Number) : [0, 1, 2, 3, 4, 5, 6];
  if (!days.includes(weekday)) {
    return { withinWorkingHours: false, onLeave: false };
  }

  const toMins = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };

  const slotStartMin = toMins(startTimeColombo);
  const slotEndMin = slotStartMin + Math.max(1, durationMinutes);
  const workStartMin = toMins(wh.start || "07:00");
  const workEndMin = toMins(wh.end || "19:00");

  const within = slotStartMin >= workStartMin && slotEndMin <= workEndMin;
  return { withinWorkingHours: within, onLeave: false };
}

export async function listPartnerCompanies(options?: {
  activeOnly?: boolean;
  includeDetails?: boolean;
}): Promise<PartnerCompanyRecord[]> {
  const res = await query<{
    id: string;
    name: string;
    contact_person: string;
    phone_e164: string;
    email: string;
    supported_service_types: string[];
    status: PartnerCompanyStatus;
    notes: string;
    created_at: Date;
    worker_count: string;
    active_job_count: string;
    admins_json: unknown;
  }>(
    `SELECT
       pc.id,
       pc.name,
       pc.contact_person,
       pc.phone_e164,
       pc.email,
       pc.supported_service_types,
       pc.status,
       pc.notes,
       pc.created_at,
       (
         SELECT COUNT(*)
         FROM users u
         WHERE u.partner_company_id = pc.id
           AND u.role IN ('CLEANER', 'TECHNICIAN')
           AND u.is_active = TRUE
       )::text AS worker_count,
       (
         SELECT COUNT(*)
         FROM jobs j
         WHERE j.partner_company_id = pc.id
           AND j.status NOT IN ('COMPLETED', 'CANCELLED')
       )::text AS active_job_count,
       COALESCE(
         (
           SELECT json_agg(
             json_build_object(
               'id', adm.id,
               'fullName', adm.full_name,
               'email', adm.email,
               'phoneE164', adm.phone_e164,
               'mfaEnabled', adm.mfa_enabled,
               'isActive', adm.is_active
             ) ORDER BY adm.created_at ASC
           )
           FROM users adm
           WHERE adm.partner_company_id = pc.id
             AND adm.role = 'PARTNER_ADMIN'
         ),
         '[]'::json
       ) AS admins_json
     FROM partner_companies pc
     ${options?.activeOnly ? "WHERE pc.status = 'ACTIVE'" : ""}
     ORDER BY pc.status ASC, pc.name ASC`
  );

  return res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    contactPerson: r.contact_person,
    phoneE164: r.phone_e164,
    email: r.email,
    supportedServiceTypes: Array.isArray(r.supported_service_types)
      ? r.supported_service_types
      : [],
    status: r.status,
    notes: r.notes ?? "",
    createdAtIso: new Date(r.created_at).toISOString(),
    workerCount: Number(r.worker_count ?? 0),
    activeJobCount: Number(r.active_job_count ?? 0),
    ...(options?.includeDetails
      ? {
          admins: Array.isArray(r.admins_json)
            ? (r.admins_json as PartnerCompanyRecord["admins"])
            : [],
        }
      : {}),
  }));
}

export async function createPartnerCompany(
  input: {
    name: string;
    contactPerson: string;
    phone: string;
    email: string;
    supportedServiceTypes: string[];
    status?: PartnerCompanyStatus;
    notes?: string;
  },
  actor: AuthenticatedUser
): Promise<PartnerCompanyRecord> {
  let phoneE164: string;
  try {
    phoneE164 = normalizeSriLankaPhone(input.phone);
  } catch (err) {
    throw new ApiError(
      400,
      err instanceof Error ? err.message : "Invalid Sri Lankan phone number",
      "INVALID_PHONE"
    );
  }

  return withTransaction(async (client) => {
    const dup = await client.query(
      `SELECT id FROM partner_companies WHERE lower(name) = lower($1) LIMIT 1`,
      [input.name.trim()]
    );
    if ((dup.rowCount ?? 0) > 0) {
      throw new ApiError(
        409,
        "A partner company with this name already exists",
        "DUPLICATE_PARTNER"
      );
    }

    const res = await client.query<{
      id: string;
      name: string;
      contact_person: string;
      phone_e164: string;
      email: string;
      supported_service_types: string[];
      status: PartnerCompanyStatus;
      notes: string;
      created_at: Date;
    }>(
      `INSERT INTO partner_companies (
         name, contact_person, phone_e164, email, supported_service_types, status, notes, created_by
       ) VALUES ($1, $2, $3, $4, $5::text[], $6, $7, $8)
       RETURNING *`,
      [
        input.name.trim(),
        input.contactPerson.trim(),
        phoneE164,
        input.email.trim().toLowerCase(),
        Array.from(new Set(input.supportedServiceTypes)),
        input.status ?? "ACTIVE",
        input.notes?.trim() ?? "",
        actor.id,
      ]
    );

    const row = res.rows[0];
    await recordAuditLog(client, {
      actor,
      entityType: "PARTNER_COMPANY",
      entityId: row.id,
      action: "PARTNER_COMPANY_CREATED",
      toStatus: row.status,
      metadata: {
        name: row.name,
        supportedServiceTypes: row.supported_service_types,
      },
    });

    return {
      id: row.id,
      name: row.name,
      contactPerson: row.contact_person,
      phoneE164: row.phone_e164,
      email: row.email,
      supportedServiceTypes: row.supported_service_types ?? [],
      status: row.status,
      notes: row.notes ?? "",
      createdAtIso: new Date(row.created_at).toISOString(),
    };
  });
}

export async function updatePartnerCompany(
  partnerId: string,
  input: {
    name?: string;
    contactPerson?: string;
    phone?: string;
    email?: string;
    supportedServiceTypes?: string[];
    status?: PartnerCompanyStatus;
    notes?: string;
  },
  actor: AuthenticatedUser
): Promise<PartnerCompanyRecord> {
  let phoneE164: string | undefined;
  if (input.phone !== undefined) {
    try {
      phoneE164 = normalizeSriLankaPhone(input.phone);
    } catch (err) {
      throw new ApiError(
        400,
        err instanceof Error ? err.message : "Invalid Sri Lankan phone number",
        "INVALID_PHONE"
      );
    }
  }

  return withTransaction(async (client) => {
    const existing = await client.query<{
      id: string;
      status: PartnerCompanyStatus;
      name: string;
    }>(`SELECT id, status, name FROM partner_companies WHERE id = $1 FOR UPDATE`, [
      partnerId,
    ]);
    if (existing.rowCount === 0) {
      throw new ApiError(404, "Partner company not found", "PARTNER_NOT_FOUND");
    }

    const res = await client.query<{
      id: string;
      name: string;
      contact_person: string;
      phone_e164: string;
      email: string;
      supported_service_types: string[];
      status: PartnerCompanyStatus;
      notes: string;
      created_at: Date;
    }>(
      `UPDATE partner_companies
          SET name = COALESCE($2, name),
              contact_person = COALESCE($3, contact_person),
              phone_e164 = COALESCE($4, phone_e164),
              email = COALESCE($5, email),
              supported_service_types = COALESCE($6::text[], supported_service_types),
              status = COALESCE($7, status),
              notes = COALESCE($8, notes),
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [
        partnerId,
        input.name?.trim() ?? null,
        input.contactPerson?.trim() ?? null,
        phoneE164 ?? null,
        input.email?.trim().toLowerCase() ?? null,
        input.supportedServiceTypes
          ? Array.from(new Set(input.supportedServiceTypes))
          : null,
        input.status ?? null,
        input.notes !== undefined ? input.notes.trim() : null,
      ]
    );

    const row = res.rows[0];
    if (input.status === "SUSPENDED") {
      // Revoke active sessions for partner users immediately on suspension
      await client.query(
        `UPDATE user_sessions
            SET revoked_at = NOW()
          WHERE revoked_at IS NULL
            AND user_id IN (SELECT id FROM users WHERE partner_company_id = $1)`,
        [partnerId]
      );
    }

    await recordAuditLog(client, {
      actor,
      entityType: "PARTNER_COMPANY",
      entityId: partnerId,
      action:
        input.status && input.status !== existing.rows[0].status
          ? `PARTNER_${input.status}`
          : "PARTNER_COMPANY_UPDATED",
      fromStatus: existing.rows[0].status,
      toStatus: row.status,
      metadata: {
        name: row.name,
        supportedServiceTypes: row.supported_service_types,
      },
    });

    return {
      id: row.id,
      name: row.name,
      contactPerson: row.contact_person,
      phoneE164: row.phone_e164,
      email: row.email,
      supportedServiceTypes: row.supported_service_types ?? [],
      status: row.status,
      notes: row.notes ?? "",
      createdAtIso: new Date(row.created_at).toISOString(),
    };
  });
}

export async function invitePartnerAdmin(
  partnerId: string,
  input: {
    fullName: string;
    email: string;
    phone?: string | null;
    password: string;
    totpSecretOverride?: string;
  },
  actor: AuthenticatedUser
) {
  let phoneE164: string | null = null;
  if (input.phone?.trim()) {
    try {
      phoneE164 = normalizeSriLankaPhone(input.phone);
    } catch (err) {
      throw new ApiError(
        400,
        err instanceof Error ? err.message : "Invalid Sri Lankan phone number",
        "INVALID_PHONE"
      );
    }
  }

  return withTransaction(async (client) => {
    const pRes = await client.query<{ id: string; name: string; phone_e164: string }>(
      `SELECT id, name, phone_e164 FROM partner_companies WHERE id = $1`,
      [partnerId]
    );
    if (pRes.rowCount === 0) {
      throw new ApiError(404, "Partner company not found", "PARTNER_NOT_FOUND");
    }

    const effectivePhoneE164 = phoneE164 || pRes.rows[0].phone_e164;

    const emailClean = input.email.trim().toLowerCase();
    const dup = await client.query(
      `SELECT id FROM users WHERE lower(email) = $1 LIMIT 1`,
      [emailClean]
    );
    if ((dup.rowCount ?? 0) > 0) {
      throw new ApiError(
        409,
        "A user account with this email already exists",
        "DUPLICATE_EMAIL"
      );
    }

    const pwHash = hashPassword(input.password);

    const uRes = await client.query<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      phone_e164: string | null;
      mfa_enabled: boolean;
    }>(
      `INSERT INTO users (
         email, phone_e164, password_hash, mfa_secret_encrypted, mfa_enabled,
         full_name, role, avatar_color, partner_company_id, is_active
       ) VALUES ($1, $2, $3, NULL, FALSE, $4, 'PARTNER_ADMIN', '#7c3aed', $5, TRUE)
       RETURNING id, email, full_name, role, phone_e164, mfa_enabled`,
      [emailClean, effectivePhoneE164, pwHash, input.fullName.trim(), partnerId]
    );

    const admin = uRes.rows[0];
    await recordAuditLog(client, {
      actor,
      entityType: "USER",
      entityId: admin.id,
      action: "PARTNER_ADMIN_INVITED",
      toStatus: "ACTIVE",
      metadata: {
        partnerCompanyId: partnerId,
        partnerName: pRes.rows[0].name,
        email: admin.email,
        otpVerificationPhone: effectivePhoneE164,
      },
    });

    return {
      user: {
        id: admin.id,
        email: admin.email,
        fullName: admin.full_name,
        role: admin.role,
        phoneE164: admin.phone_e164,
        partnerCompanyId: partnerId,
        mfaEnabled: admin.mfa_enabled,
      },
      otpVerification: {
        phoneE164: effectivePhoneE164,
      },
    };
  });
}

export async function deletePartnerCompany(
  partnerId: string,
  actor: AuthenticatedUser
) {
  return withTransaction(async (client) => {
    const existing = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM partner_companies WHERE id = $1 FOR UPDATE`,
      [partnerId]
    );
    if (existing.rowCount === 0) {
      throw new ApiError(404, "Partner company not found", "PARTNER_NOT_FOUND");
    }

    // Preserve historical jobs & plans safely by detaching partner reference without breaking chk_*_provider
    await client.query(
      `UPDATE service_plans
          SET provider_type = 'IN_HOUSE',
              partner_company_id = NULL,
              updated_at = NOW()
        WHERE partner_company_id = $1`,
      [partnerId]
    );
    await client.query(
      `UPDATE jobs
          SET provider_type = 'IN_HOUSE',
              partner_company_id = NULL,
              updated_at = NOW()
        WHERE partner_company_id = $1`,
      [partnerId]
    );

    await client.query(
      `UPDATE user_sessions
          SET revoked_at = NOW()
        WHERE user_id IN (SELECT id FROM users WHERE partner_company_id = $1)`,
      [partnerId]
    );
    await client.query(`DELETE FROM partner_companies WHERE id = $1`, [partnerId]);

    await recordAuditLog(client, {
      actor,
      entityType: "PARTNER_COMPANY",
      entityId: partnerId,
      action: "PARTNER_COMPANY_DELETED",
      metadata: { deletedName: existing.rows[0].name },
    });

    return { deleted: true, id: partnerId, name: existing.rows[0].name };
  });
}
