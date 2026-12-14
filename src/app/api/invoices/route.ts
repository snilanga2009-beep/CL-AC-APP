import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireRoles } from "@/lib/auth";
import { listCompletedJobsWithInvoices } from "@/lib/invoices";

export async function GET(req: NextRequest) {
  try {
    await requireRoles(req, ["ADMIN", "DISPATCHER"], "office");
    const sp = req.nextUrl.searchParams;

    const data = await listCompletedJobsWithInvoices({
      fromDateColombo: sp.get("fromDate") || undefined,
      toDateColombo: sp.get("toDate") || undefined,
      jobType: sp.get("jobType") || undefined,
      customerId: sp.get("customerId") || undefined,
      paymentStatus: sp.get("paymentStatus") || undefined,
      search: sp.get("search") || undefined,
      limit: 500,
    });

    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
