import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requestFieldWorkerOtp } from "@/lib/auth";

const schema = z.object({
  phone: z.string().min(9),
});

export async function POST(req: NextRequest) {
  try {
    const body = schema.parse(await req.json());
    const result = await requestFieldWorkerOtp(body.phone);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Enter a valid Sri Lankan mobile number", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    return handleApiError(err);
  }
}
