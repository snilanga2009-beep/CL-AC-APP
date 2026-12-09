import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireRoles } from "@/lib/auth";
import { previewNextOccurrences } from "@/lib/recurrence";
import { parseLocalDate } from "@/lib/timezone";

const previewSchema = z.object({
  frequency: z.enum([
    "DAILY",
    "SELECTED_WEEKDAYS",
    "WEEKLY",
    "MONTHLY",
    "QUARTERLY",
    "SEMI_ANNUAL",
    "ANNUAL",
  ]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal("")),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  localStartTime: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(15).max(1440),
  count: z.number().int().min(1).max(20).optional(),
});

export async function POST(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const body = previewSchema.parse(await req.json());
    const parsed = parseLocalDate(body.startDate);

    const preview = previewNextOccurrences(
      {
        frequency: body.frequency,
        startDate: body.startDate,
        endDate: body.endDate || null,
        weekdays: body.weekdays ?? [],
        anchorDayOfMonth: parsed.day,
        localStartTime: body.localStartTime,
        durationMinutes: body.durationMinutes,
      },
      body.count ?? 5
    );

    return NextResponse.json({
      timezone: "Asia/Colombo",
      anchorDayOfMonth: parsed.day,
      preview,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "Invalid schedule parameters", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
