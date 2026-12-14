import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireRoles } from "@/lib/auth";
import { getBrandingSettings, updateBrandingSettings } from "@/lib/settings";

const MAX_IMAGE_STR_LEN = 6 * 1024 * 1024; // ~4.5MB binary base64

const imageFieldSchema = z
  .string()
  .max(MAX_IMAGE_STR_LEN, "Image file is too large (max ~4MB)")
  .refine(
    (val) => {
      const v = val.trim();
      if (!v) return true;
      return (
        v.startsWith("data:image/") ||
        v.startsWith("https://") ||
        v.startsWith("http://") ||
        v.startsWith("/")
      );
    },
    { message: "Must be an uploaded image, https:// URL, or / path" }
  )
  .nullable()
  .optional();

const patchSchema = z.object({
  businessName: z.string().min(1).max(160).optional(),
  appName: z.string().min(1).max(160).optional(),
  tagline: z.string().max(240).optional(),
  logoUrl: imageFieldSchema,
  adminLoginBgUrl: imageFieldSchema,
  businessPhone: z.string().max(40).optional(),
  businessEmail: z.string().max(160).optional(),
  businessAddress: z.string().max(500).optional(),
  invoiceCurrency: z.string().min(1).max(16).optional(),
});

export async function GET() {
  try {
    const branding = await getBrandingSettings();
    return NextResponse.json({ branding });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const body = patchSchema.parse(await req.json());
    const branding = await updateBrandingSettings(body, actor);
    return NextResponse.json({ branding });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: err.issues[0]?.message || "Invalid branding settings payload",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
