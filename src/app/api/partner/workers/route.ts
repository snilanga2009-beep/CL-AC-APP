import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { hashPassword, normalizeSriLankaPhone } from "@/lib/crypto";
import { query, withTransaction } from "@/lib/db";
import { DEFAULT_WORKING_HOURS } from "@/lib/partners";
import { getStaffAvailability } from "@/lib/queries";
import { toColomboDateString } from "@/lib/timezone";

const workingHoursSchema = z.object({
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
  days: z.array(z.number().int().min(0).max(6)).min(1),
});

const timeOffSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().max(160).optional(),
});

const createPartnerWorkerSchema = z.object({
  fullName: z.string().min(2).max(160),
  phone: z.string().min(9).max(24),
  password: z.string().min(6).optional().or(z.literal("")),
  role: z.enum(["CLEANER", "TECHNICIAN"]),
  skills: z.array(z.string().min(1)).optional(),
  workingHours: workingHoursSchema.optional(),
  timeOffRanges: z.array(timeOffSchema).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["PARTNER_ADMIN"], "partner");
    if (!actor.partnerCompanyId) {
      throw new ApiError(403, "Partner company link required", "FORBIDDEN");
    }

    const sp = req.nextUrl.searchParams;
    const dateColombo = sp.get("date");
    const startTimeColombo = sp.get("startTime");
    const durationMinutes = Number(sp.get("durationMinutes") || "60");
    const excludeJobId = sp.get("excludeJobId") || undefined;

    if (dateColombo && startTimeColombo) {
      const availability = await getStaffAvailability(
        dateColombo,
        startTimeColombo,
        durationMinutes,
        excludeJobId,
        { partnerCompanyId: actor.partnerCompanyId }
      );
      return NextResponse.json({
        timezone: "Asia/Colombo",
        dateColombo,
        startTimeColombo,
        durationMinutes,
        workers: availability,
      });
    }

    const res = await query<{
      id: string;
      full_name: string;
      role: string;
      phone_e164: string | null;
      avatar_color: string;
      skills: string[];
      working_hours: unknown;
      time_off_ranges: unknown;
      is_active: boolean;
      created_at: Date;
    }>(
      `SELECT id, full_name, role, phone_e164, avatar_color, skills,
              working_hours, time_off_ranges, is_active, created_at
         FROM users
        WHERE partner_company_id = $1::uuid
          AND role IN ('CLEANER', 'TECHNICIAN')
        ORDER BY is_active DESC, role ASC, full_name ASC`,
      [actor.partnerCompanyId]
    );

    return NextResponse.json({
      timezone: "Asia/Colombo",
      todayColombo: toColomboDateString(new Date()),
      workers: res.rows.map((w) => ({
        id: w.id,
        fullName: w.full_name,
        role: w.role,
        phoneE164: w.phone_e164,
        avatarColor: w.avatar_color,
        skills: w.skills ?? [],
        workingHours: w.working_hours ?? DEFAULT_WORKING_HOURS,
        timeOffRanges: Array.isArray(w.time_off_ranges) ? w.time_off_ranges : [],
        isActive: w.is_active,
        createdAtIso: new Date(w.created_at).toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["PARTNER_ADMIN"], "partner");
    if (!actor.partnerCompanyId) {
      throw new ApiError(403, "Partner company link required", "FORBIDDEN");
    }

    const body = createPartnerWorkerSchema.parse(await req.json());
    let phoneE164: string;
    try {
      phoneE164 = normalizeSriLankaPhone(body.phone);
    } catch (err) {
      throw new ApiError(
        400,
        err instanceof Error ? err.message : "Invalid Sri Lankan phone number",
        "INVALID_PHONE"
      );
    }

    const worker = await withTransaction(async (client) => {
      const dup = await client.query(
        `SELECT id FROM users WHERE phone_e164 = $1 LIMIT 1`,
        [phoneE164]
      );
      if ((dup.rowCount ?? 0) > 0) {
        throw new ApiError(
          409,
          "This mobile number is already registered",
          "DUPLICATE_PHONE"
        );
      }

      const avatarColor = body.role === "CLEANER" ? "#14b8a6" : "#6366f1";
      const pwHash =
        body.password && body.password.trim()
          ? hashPassword(body.password.trim())
          : null;
      const ins = await client.query<{
        id: string;
        full_name: string;
        role: string;
        phone_e164: string;
        avatar_color: string;
        skills: string[];
        working_hours: unknown;
        time_off_ranges: unknown;
        is_active: boolean;
      }>(
        `INSERT INTO users (
           phone_e164, password_hash, full_name, role, avatar_color, skills,
           partner_company_id, working_hours, time_off_ranges, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6::text[], $7::uuid, $8::jsonb, $9::jsonb, $10)
         RETURNING id, full_name, role, phone_e164, avatar_color, skills, working_hours, time_off_ranges, is_active`,
        [
          phoneE164,
          pwHash,
          body.fullName.trim(),
          body.role,
          avatarColor,
          body.skills ?? [],
          actor.partnerCompanyId,
          JSON.stringify(body.workingHours ?? DEFAULT_WORKING_HOURS),
          JSON.stringify(body.timeOffRanges ?? []),
          body.isActive ?? true,
        ]
      );

      const row = ins.rows[0];
      await recordAuditLog(client, {
        actor,
        entityType: "USER",
        entityId: row.id,
        action: "PARTNER_WORKER_CREATED",
        toStatus: row.is_active ? "ACTIVE" : "INACTIVE",
        metadata: {
          partnerCompanyId: actor.partnerCompanyId,
          role: row.role,
          phoneE164: row.phone_e164,
        },
      });

      return {
        id: row.id,
        fullName: row.full_name,
        role: row.role,
        phoneE164: row.phone_e164,
        avatarColor: row.avatar_color,
        skills: row.skills ?? [],
        workingHours: row.working_hours,
        timeOffRanges: row.time_off_ranges ?? [],
        isActive: row.is_active,
        partnerCompanyId: actor.partnerCompanyId,
      };
    });

    return NextResponse.json({ worker }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid worker payload", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
