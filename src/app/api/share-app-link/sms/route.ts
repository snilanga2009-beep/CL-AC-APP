import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleApiError, requireRoles } from "@/lib/auth";
import { normalizeSriLankaPhone } from "@/lib/crypto";
import { dispatchSms } from "@/lib/sms";
import { query } from "@/lib/db";

const shareSmsSchema = z.object({
  realm: z.enum(["office", "partner"]).default("office"),
  appType: z.enum(["TECHNICIAN", "PARTNER"]).default("TECHNICIAN"),
  phone: z.string().min(9, "Enter a valid mobile number"),
  recipientName: z.string().max(120).optional(),
  message: z.string().min(5, "Message cannot be empty").max(600),
});

export async function POST(req: NextRequest) {
  try {
    const body = shareSmsSchema.parse(await req.json());

    const actor =
      body.realm === "partner"
        ? await requireRoles(req, ["PARTNER_ADMIN"], "partner")
        : await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");

    if (actor.role === "PARTNER_ADMIN" && body.appType !== "TECHNICIAN") {
      throw new ApiError(
        403,
        "Partner admins can only send the Technician / Cleaner app link",
        "FORBIDDEN_APP_LINK"
      );
    }

    let phoneE164: string;
    try {
      phoneE164 = normalizeSriLankaPhone(body.phone);
    } catch (err) {
      throw new ApiError(
        400,
        err instanceof Error
          ? err.message
          : "Invalid Sri Lankan mobile number (use 07XXXXXXXX or +947XXXXXXXX)",
        "INVALID_PHONE"
      );
    }

    const result = await dispatchSms({
      recipientPhoneE164: phoneE164,
      message: body.message.trim(),
      purpose: "NOTIFICATION",
    });

    await query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, 'APP_LINK_SMS_SENT', 'app_access', $2, $3::jsonb)`,
      [
        actor.id,
        body.appType,
        JSON.stringify({
          appType: body.appType,
          recipientPhoneE164: phoneE164,
          recipientName: body.recipientName?.trim() || null,
          provider: result.provider,
        }),
      ]
    ).catch(() => {
      // Non-fatal audit logging failure
    });

    return NextResponse.json({
      ok: true,
      phoneE164,
      appType: body.appType,
      ...result,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: err.issues[0]?.message || "Invalid SMS share request",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
