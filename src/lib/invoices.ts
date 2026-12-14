import { recordAuditLog } from "./audit";
import { query } from "./db";
import { HydratedJob, listHydratedJobs } from "./queries";
import { getBrandingSettings } from "./settings";
import { AuthenticatedUser } from "./types";

export interface InvoiceLineItem {
  description: string;
  qty: number;
  unitPrice: number;
}

export type InvoicePaymentStatus = "UNPAID" | "PAID" | "PARTIAL";

export interface JobInvoiceRecord {
  id: string | null;
  jobId: string;
  invoiceNumber: string;
  currency: string;
  lineItems: InvoiceLineItem[];
  subtotal: number;
  taxPercent: number;
  discountAmount: number;
  totalAmount: number;
  paymentStatus: InvoicePaymentStatus;
  notes: string;
  issuedAtIso: string;
  isSaved: boolean;
}

export interface CompletedJobWithInvoice {
  job: HydratedJob;
  invoice: JobInvoiceRecord;
}

export function buildDefaultInvoiceForJob(
  job: HydratedJob,
  currency = "LKR"
): JobInvoiceRecord {
  const acCount = job.acUnits?.length ?? 0;
  const descParts = [job.serviceSubtype, job.title].filter(Boolean);
  const description =
    acCount > 0
      ? `${descParts.join(" — ")} (${acCount} AC unit${acCount > 1 ? "s" : ""})`
      : descParts.join(" — ");

  return {
    id: null,
    jobId: job.id,
    invoiceNumber: `INV-${job.jobCode}`,
    currency,
    lineItems: [
      {
        description,
        qty: acCount > 0 && job.jobType !== "CLEANING" ? acCount : 1,
        unitPrice: 0,
      },
    ],
    subtotal: 0,
    taxPercent: 0,
    discountAmount: 0,
    totalAmount: 0,
    paymentStatus: "UNPAID",
    notes: job.workerNotes || "Thank you for your business!",
    issuedAtIso: job.actualEndAtIso || job.scheduledEndIso,
    isSaved: false,
  };
}

function mapInvoiceRow(row: Record<string, unknown>): JobInvoiceRecord {
  const rawItems = Array.isArray(row.line_items) ? row.line_items : [];
  const lineItems: InvoiceLineItem[] = rawItems.map((it) => {
    const obj = it as Record<string, unknown>;
    return {
      description: String(obj.description ?? ""),
      qty: Number(obj.qty ?? 1),
      unitPrice: Number(obj.unitPrice ?? 0),
    };
  });

  return {
    id: String(row.id),
    jobId: String(row.job_id),
    invoiceNumber: String(row.invoice_number),
    currency: String(row.currency || "LKR"),
    lineItems,
    subtotal: Number(row.subtotal ?? 0),
    taxPercent: Number(row.tax_percent ?? 0),
    discountAmount: Number(row.discount_amount ?? 0),
    totalAmount: Number(row.total_amount ?? 0),
    paymentStatus: (row.payment_status as InvoicePaymentStatus) || "UNPAID",
    notes: String(row.notes ?? ""),
    issuedAtIso: new Date(row.issued_at as string | Date).toISOString(),
    isSaved: true,
  };
}

export async function listCompletedJobsWithInvoices(filters: {
  fromDateColombo?: string;
  toDateColombo?: string;
  jobType?: string;
  customerId?: string;
  paymentStatus?: string;
  search?: string;
  limit?: number;
}): Promise<{
  items: CompletedJobWithInvoice[];
  summary: {
    totalCompleted: number;
    paidCount: number;
    unpaidCount: number;
    partialCount: number;
    totalBilledAmount: number;
    paidAmount: number;
    currency: string;
  };
}> {
  const branding = await getBrandingSettings();
  const jobs = await listHydratedJobs({
    status: "COMPLETED",
    fromDateColombo: filters.fromDateColombo,
    toDateColombo: filters.toDateColombo,
    jobType: filters.jobType,
    customerId: filters.customerId,
    search: filters.search,
    limit: filters.limit ?? 500,
  });

  // Sort most recently completed first
  jobs.sort((a, b) => {
    const tA = new Date(a.actualEndAtIso || a.scheduledEndIso).getTime();
    const tB = new Date(b.actualEndAtIso || b.scheduledEndIso).getTime();
    return tB - tA;
  });

  const jobIds = jobs.map((j) => j.id);
  const invoiceMap = new Map<string, JobInvoiceRecord>();

  if (jobIds.length > 0) {
    const invRes = await query(
      `SELECT * FROM job_invoices WHERE job_id = ANY($1::uuid[])`,
      [jobIds]
    );
    for (const row of invRes.rows) {
      const mapped = mapInvoiceRow(row);
      invoiceMap.set(mapped.jobId, mapped);
    }
  }

  let items: CompletedJobWithInvoice[] = jobs.map((job) => ({
    job,
    invoice:
      invoiceMap.get(job.id) ??
      buildDefaultInvoiceForJob(job, branding.invoiceCurrency),
  }));

  if (
    filters.paymentStatus &&
    ["UNPAID", "PAID", "PARTIAL"].includes(filters.paymentStatus)
  ) {
    items = items.filter(
      (it) => it.invoice.paymentStatus === filters.paymentStatus
    );
  }

  const paidCount = items.filter((i) => i.invoice.paymentStatus === "PAID").length;
  const partialCount = items.filter(
    (i) => i.invoice.paymentStatus === "PARTIAL"
  ).length;
  const unpaidCount = items.filter(
    (i) => i.invoice.paymentStatus === "UNPAID"
  ).length;
  const totalBilledAmount = items.reduce(
    (sum, i) => sum + i.invoice.totalAmount,
    0
  );
  const paidAmount = items
    .filter((i) => i.invoice.paymentStatus === "PAID")
    .reduce((sum, i) => sum + i.invoice.totalAmount, 0);

  return {
    items,
    summary: {
      totalCompleted: items.length,
      paidCount,
      unpaidCount,
      partialCount,
      totalBilledAmount: Math.round(totalBilledAmount * 100) / 100,
      paidAmount: Math.round(paidAmount * 100) / 100,
      currency: branding.invoiceCurrency,
    },
  };
}

export async function upsertJobInvoice(
  jobId: string,
  input: {
    invoiceNumber?: string;
    currency?: string;
    lineItems: InvoiceLineItem[];
    taxPercent: number;
    discountAmount: number;
    paymentStatus: InvoicePaymentStatus;
    notes: string;
  },
  actor: AuthenticatedUser
): Promise<JobInvoiceRecord> {
  const jobRes = await query<{ id: string; job_code: string; status: string }>(
    `SELECT id, job_code, status FROM jobs WHERE id = $1`,
    [jobId]
  );
  if (jobRes.rowCount === 0) {
    throw new Error("Job not found");
  }
  const job = jobRes.rows[0];

  const cleanItems = input.lineItems
    .map((it) => ({
      description: it.description.trim() || "Service Charge",
      qty: Math.max(0, Number(it.qty) || 0),
      unitPrice: Math.max(0, Number(it.unitPrice) || 0),
    }))
    .filter((it) => it.description.length > 0);

  const subtotal =
    Math.round(
      cleanItems.reduce((sum, it) => sum + it.qty * it.unitPrice, 0) * 100
    ) / 100;
  const taxPercent = Math.min(100, Math.max(0, Number(input.taxPercent) || 0));
  const discountAmount = Math.max(0, Number(input.discountAmount) || 0);
  const taxAmount = (subtotal * taxPercent) / 100;
  const totalAmount = Math.max(
    0,
    Math.round((subtotal + taxAmount - discountAmount) * 100) / 100
  );

  const invoiceNumber =
    input.invoiceNumber?.trim() || `INV-${job.job_code}`;
  const currency = input.currency?.trim().toUpperCase() || "LKR";

  const saved = await query(
    `INSERT INTO job_invoices (
       job_id, invoice_number, currency, line_items,
       subtotal, tax_percent, discount_amount, total_amount,
       payment_status, notes, updated_by, updated_at
     ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, NOW())
     ON CONFLICT (job_id) DO UPDATE
       SET invoice_number = EXCLUDED.invoice_number,
           currency = EXCLUDED.currency,
           line_items = EXCLUDED.line_items,
           subtotal = EXCLUDED.subtotal,
           tax_percent = EXCLUDED.tax_percent,
           discount_amount = EXCLUDED.discount_amount,
           total_amount = EXCLUDED.total_amount,
           payment_status = EXCLUDED.payment_status,
           notes = EXCLUDED.notes,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()
     RETURNING *`,
    [
      jobId,
      invoiceNumber,
      currency,
      JSON.stringify(cleanItems),
      subtotal,
      taxPercent,
      discountAmount,
      totalAmount,
      input.paymentStatus,
      input.notes ?? "",
      actor.id,
    ]
  );

  await recordAuditLog(null, {
    actor,
    entityType: "JOB_INVOICE",
    entityId: jobId,
    action: "JOB_INVOICE_SAVED",
    metadata: {
      invoiceNumber,
      totalAmount,
      currency,
      paymentStatus: input.paymentStatus,
    },
  });

  return mapInvoiceRow(saved.rows[0]);
}
