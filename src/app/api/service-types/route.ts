import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  getAuthenticatedUser,
  handleApiError,
  requireRoles,
} from "@/lib/auth";
import { query } from "@/lib/db";
import {
  AC_PREVENTIVE_SUBTYPES,
  AC_REPAIR_SUBTYPES,
  CLEANING_SERVICE_TYPES,
} from "@/lib/service-catalog";
import { JobType } from "@/lib/types";

interface CustomServiceTypeDbRow {
  id: string;
  job_type: JobType;
  name: string;
  created_at: Date;
}

async function buildServiceTypesResponse() {
  const res = await query<CustomServiceTypeDbRow>(
    `SELECT id, job_type, name, created_at
       FROM custom_service_types
      ORDER BY created_at ASC, name ASC`
  );

  const cleaningSet = new Set<string>(CLEANING_SERVICE_TYPES);
  const acPrevSet = new Set<string>(AC_PREVENTIVE_SUBTYPES);
  const acRepSet = new Set<string>(AC_REPAIR_SUBTYPES);

  const customItems = res.rows.map((r) => {
    if (r.job_type === "CLEANING") cleaningSet.add(r.name);
    else if (r.job_type === "AC_PREVENTIVE") acPrevSet.add(r.name);
    else if (r.job_type === "AC_REPAIR") acRepSet.add(r.name);
    return {
      id: r.id,
      jobType: r.job_type,
      name: r.name,
      createdAtIso: new Date(r.created_at).toISOString(),
    };
  });

  return {
    cleaning: Array.from(cleaningSet),
    acPreventive: Array.from(acPrevSet),
    acRepair: Array.from(acRepSet),
    customItems,
  };
}

const createSchema = z.object({
  jobType: z.enum(["CLEANING", "AC_PREVENTIVE", "AC_REPAIR"]),
  name: z
    .string()
    .trim()
    .min(2, "Service type name must be at least 2 characters")
    .max(80, "Service type name must be 80 characters or fewer"),
});

export async function GET(req: NextRequest) {
  try {
    const actor = await getAuthenticatedUser(req);
    if (!actor) {
      throw new ApiError(401, "Authentication required", "UNAUTHENTICATED");
    }
    const data = await buildServiceTypesResponse();
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const body = createSchema.parse(await req.json());
    const cleanName = body.name.trim();

    await query(
      `INSERT INTO custom_service_types (job_type, name, created_by_user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (job_type, name) DO NOTHING`,
      [body.jobType, cleanName, actor.id]
    );

    const data = await buildServiceTypesResponse();
    return NextResponse.json(
      {
        ok: true,
        added: { jobType: body.jobType, name: cleanName },
        ...data,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: err.issues[0]?.message || "Invalid service type payload",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN"], "office");
    const id = req.nextUrl.searchParams.get("id")?.trim();
    if (!id) {
      throw new ApiError(400, "Missing custom service type id", "MISSING_ID");
    }

    const del = await query(
      `DELETE FROM custom_service_types WHERE id = $1 RETURNING id`,
      [id]
    );
    if (del.rowCount === 0) {
      throw new ApiError(404, "Custom service type not found", "NOT_FOUND");
    }

    const data = await buildServiceTypesResponse();
    return NextResponse.json({ ok: true, ...data });
  } catch (err) {
    return handleApiError(err);
  }
}
