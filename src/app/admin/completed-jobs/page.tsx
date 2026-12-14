"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  MessageCircle,
  Plus,
  Receipt,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { JobTypeBadge, ProviderBadge } from "@/components/ui-badges";
import { useBranding } from "@/hooks/useBranding";
import type {
  CompletedJobWithInvoice,
  InvoiceLineItem,
  InvoicePaymentStatus,
  JobInvoiceRecord,
} from "@/lib/invoices";
import {
  buildWhatsAppInvoiceUrl,
  downloadInvoicePdf,
  formatMoney,
} from "@/lib/invoice-pdf";
import {
  addCalendarDays,
  formatColomboDisplay,
  toColomboDateString,
} from "@/lib/timezone";

interface SummaryData {
  totalCompleted: number;
  paidCount: number;
  unpaidCount: number;
  partialCount: number;
  totalBilledAmount: number;
  paidAmount: number;
  currency: string;
}

function PaymentBadge({ status }: { status: InvoicePaymentStatus }) {
  if (status === "PAID") {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
        PAID
      </span>
    );
  }
  if (status === "PARTIAL") {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
        PARTIAL
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-[11px] font-extrabold text-rose-800">
      UNPAID
    </span>
  );
}

export default function CompletedJobsInvoicesPage() {
  const { branding } = useBranding();

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [jobType, setJobType] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");
  const [search, setSearch] = useState("");

  const [items, setItems] = useState<CompletedJobWithInvoice[]>([]);
  const [summary, setSummary] = useState<SummaryData>({
    totalCompleted: 0,
    paidCount: 0,
    unpaidCount: 0,
    partialCount: 0,
    totalBilledAmount: 0,
    paidAmount: 0,
    currency: "LKR",
  });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  // Selected item for Invoice Preview / Editor modal
  const [activeItem, setActiveItem] = useState<CompletedJobWithInvoice | null>(null);
  const [editInvoiceNumber, setEditInvoiceNumber] = useState("");
  const [editCurrency, setEditCurrency] = useState("LKR");
  const [editLineItems, setEditLineItems] = useState<InvoiceLineItem[]>([]);
  const [editTaxPercent, setEditTaxPercent] = useState(0);
  const [editDiscountAmount, setEditDiscountAmount] = useState(0);
  const [editPaymentStatus, setEditPaymentStatus] =
    useState<InvoicePaymentStatus>("UNPAID");
  const [editNotes, setEditNotes] = useState("");
  const [whatsAppPhone, setWhatsAppPhone] = useState("");
  const [savingInvoice, setSavingInvoice] = useState(false);

  const loadCompletedJobs = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (fromDate) sp.set("fromDate", fromDate);
      if (toDate) sp.set("toDate", toDate);
      if (jobType) sp.set("jobType", jobType);
      if (paymentStatus) sp.set("paymentStatus", paymentStatus);
      if (search.trim()) sp.set("search", search.trim());

      const res = await fetch(`/api/invoices?${sp.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setItems(data.items ?? []);
        if (data.summary) setSummary(data.summary);
      }
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, jobType, paymentStatus, search]);

  useEffect(() => {
    loadCompletedJobs();
  }, [loadCompletedJobs]);

  function openInvoiceModal(entry: CompletedJobWithInvoice) {
    setActiveItem(entry);
    setEditInvoiceNumber(entry.invoice.invoiceNumber);
    setEditCurrency(entry.invoice.currency || branding.invoiceCurrency || "LKR");
    setEditLineItems(
      entry.invoice.lineItems.length > 0
        ? entry.invoice.lineItems.map((x) => ({ ...x }))
        : [{ description: entry.job.title, qty: 1, unitPrice: 0 }]
    );
    setEditTaxPercent(entry.invoice.taxPercent);
    setEditDiscountAmount(entry.invoice.discountAmount);
    setEditPaymentStatus(entry.invoice.paymentStatus);
    setEditNotes(entry.invoice.notes);
    setWhatsAppPhone(entry.job.siteContactPhone || "");
  }

  function computeDraftInvoice(): JobInvoiceRecord | null {
    if (!activeItem) return null;
    const subtotal =
      Math.round(
        editLineItems.reduce(
          (sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0),
          0
        ) * 100
      ) / 100;
    const taxAmt = (subtotal * (Number(editTaxPercent) || 0)) / 100;
    const totalAmount = Math.max(
      0,
      Math.round((subtotal + taxAmt - (Number(editDiscountAmount) || 0)) * 100) /
        100
    );

    return {
      ...activeItem.invoice,
      invoiceNumber: editInvoiceNumber.trim() || activeItem.invoice.invoiceNumber,
      currency: editCurrency.trim().toUpperCase() || "LKR",
      lineItems: editLineItems,
      subtotal,
      taxPercent: Number(editTaxPercent) || 0,
      discountAmount: Number(editDiscountAmount) || 0,
      totalAmount,
      paymentStatus: editPaymentStatus,
      notes: editNotes,
    };
  }

  async function handleSaveInvoice(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!activeItem) return;
    setSavingInvoice(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/invoices/${activeItem.job.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceNumber: editInvoiceNumber.trim() || activeItem.invoice.invoiceNumber,
          currency: editCurrency.trim().toUpperCase() || "LKR",
          lineItems: editLineItems.map((it) => ({
            description: it.description.trim() || "Service Charge",
            qty: Number(it.qty) || 0,
            unitPrice: Number(it.unitPrice) || 0,
          })),
          taxPercent: Number(editTaxPercent) || 0,
          discountAmount: Number(editDiscountAmount) || 0,
          paymentStatus: editPaymentStatus,
          notes: editNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: data.error || "Failed to save invoice" });
        return;
      }
      const savedInvoice = data.invoice as JobInvoiceRecord;
      setActiveItem({ job: activeItem.job, invoice: savedInvoice });
      setNotice({
        type: "ok",
        text: `Invoice ${savedInvoice.invoiceNumber} saved (${formatMoney(
          savedInvoice.totalAmount,
          savedInvoice.currency
        )} · ${savedInvoice.paymentStatus}).`,
      });
      loadCompletedJobs();
    } finally {
      setSavingInvoice(false);
    }
  }

  function handleQuickRange(days: number | null) {
    if (days === null) {
      setFromDate("");
      setToDate("");
    } else {
      const today = toColomboDateString(new Date());
      setFromDate(addCalendarDays(today, -days));
      setToDate(today);
    }
  }

  const draftInvoice = computeDraftInvoice();

  return (
    <AdminShell
      title="Completed Job Works & Invoices"
      subtitle="View all completed jobs, edit billing charges, download PDF invoices, and share directly via WhatsApp"
    >
      {() => (
        <div className="space-y-6">
          {notice && (
            <div
              className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs font-bold ${
                notice.type === "ok"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-rose-300 bg-rose-50 text-rose-800"
              }`}
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {notice.text}
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="rounded p-0.5 hover:bg-black/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-600 p-4 text-white shadow">
              <span className="text-xs font-bold uppercase opacity-85">
                Completed Job Works
              </span>
              <p className="mt-1 text-2xl font-extrabold">
                {summary.totalCompleted}
              </p>
            </div>
            <div className="rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 p-4 text-white shadow">
              <span className="text-xs font-bold uppercase opacity-85">
                Total Billed
              </span>
              <p className="mt-1 text-2xl font-extrabold">
                {formatMoney(summary.totalBilledAmount, summary.currency)}
              </p>
            </div>
            <div className="rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 p-4 text-white shadow">
              <span className="text-xs font-bold uppercase opacity-85">
                Paid Invoices ({summary.paidCount})
              </span>
              <p className="mt-1 text-2xl font-extrabold">
                {formatMoney(summary.paidAmount, summary.currency)}
              </p>
            </div>
            <div className="rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 p-4 text-white shadow">
              <span className="text-xs font-bold uppercase opacity-85">
                Unpaid / Partial
              </span>
              <p className="mt-1 text-2xl font-extrabold">
                {summary.unpaidCount} / {summary.partialCount}
              </p>
            </div>
          </div>

          {/* Filters */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleQuickRange(null)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    !fromDate && !toDate
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  All Time
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickRange(7)}
                  className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
                >
                  Last 7 Days
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickRange(30)}
                  className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
                >
                  Last 30 Days
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickRange(90)}
                  className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
                >
                  Last 90 Days
                </button>
              </div>
              <span className="text-xs font-semibold text-slate-500">
                Showing {items.length} completed job{items.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="block text-[11px] font-bold text-slate-500">
                  From Date
                </label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500">
                  To Date
                </label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500">
                  Service Category
                </label>
                <select
                  value={jobType}
                  onChange={(e) => setJobType(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="">All Categories</option>
                  <option value="CLEANING">Cleaning</option>
                  <option value="AC_PREVENTIVE">AC Preventive</option>
                  <option value="AC_REPAIR">AC Repair</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500">
                  Payment Status
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="">All Payment Statuses</option>
                  <option value="PAID">Paid</option>
                  <option value="PARTIAL">Partial</option>
                  <option value="UNPAID">Unpaid</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500">
                  Search
                </label>
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Job code, customer, site..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2 pl-8 pr-3 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Completed Jobs Table */}
          <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-extrabold text-slate-900">
                  All Completed Job Works ({items.length})
                </h2>
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs font-semibold text-slate-500">
                Loading completed jobs...
              </div>
            ) : items.length === 0 ? (
              <div className="p-10 text-center space-y-1">
                <p className="text-sm font-bold text-slate-700">
                  No completed job works found for the current filters.
                </p>
                <p className="text-xs text-slate-500">
                  Once jobs are marked COMPLETED, they automatically appear here with ready-to-download PDF invoices and WhatsApp sharing.
                </p>
              </div>
            ) : (
              <table className="min-w-full divide-y divide-slate-100 text-xs">
                <thead className="bg-slate-50 text-left font-bold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Job &amp; Completed Date</th>
                    <th className="px-4 py-3">Service</th>
                    <th className="px-4 py-3">Customer &amp; Site</th>
                    <th className="px-4 py-3">Crew &amp; Duration</th>
                    <th className="px-4 py-3">Invoice &amp; Total</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((entry) => {
                    const { job, invoice } = entry;
                    return (
                      <tr key={job.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <span className="font-mono font-extrabold text-indigo-700">
                            {job.jobCode}
                          </span>
                          <p className="font-bold text-slate-900">{job.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {job.dateColombo} · Finished{" "}
                            {formatColomboDisplay(
                              job.actualEndAtIso || job.scheduledEndIso,
                              "time"
                            )}
                          </p>
                        </td>

                        <td className="px-4 py-3 space-y-1">
                          <div className="flex flex-wrap gap-1">
                            <JobTypeBadge type={job.jobType} />
                            <ProviderBadge
                              providerType={job.providerType}
                              partnerCompanyName={job.partnerCompanyName}
                            />
                          </div>
                          <p className="text-[11px] font-semibold text-slate-700">
                            {job.serviceSubtype}
                          </p>
                        </td>

                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-900">
                            {job.customerName}
                          </p>
                          <p className="text-slate-600">{job.siteName}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {job.siteContactPhone}
                          </p>
                        </td>

                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-800">
                            {job.assignedWorkers.length > 0
                              ? job.assignedWorkers.map((w) => w.fullName).join(", ")
                              : "Service Team"}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {job.actualDurationMinutes
                              ? `${job.actualDurationMinutes} mins actual`
                              : `${job.durationMinutes} mins planned`}
                          </p>
                        </td>

                        <td className="px-4 py-3 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-700">
                              {invoice.invoiceNumber}
                            </span>
                            <PaymentBadge status={invoice.paymentStatus} />
                          </div>
                          <p className="text-sm font-extrabold text-slate-900">
                            {formatMoney(invoice.totalAmount, invoice.currency)}
                          </p>
                          {!invoice.isSaved && (
                            <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                              Draft — Click Invoice to set price
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openInvoiceModal(entry)}
                              className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-extrabold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Invoice
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                downloadInvoicePdf(job, invoice, branding)
                              }
                              title="Download Invoice PDF"
                              className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white shadow-sm hover:brightness-110"
                            >
                              <Download className="h-3.5 w-3.5" />
                              PDF
                            </button>
                            <a
                              href={buildWhatsAppInvoiceUrl(job, invoice, branding)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Share Invoice on WhatsApp"
                              className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-emerald-500 to-green-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white shadow-sm hover:brightness-110"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              WhatsApp
                            </a>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Invoice Preview & Editor Modal */}
          {activeItem && draftInvoice && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl">
                {/* Branded Modal Header */}
                <div className="flex items-center justify-between bg-gradient-to-r from-indigo-950 via-slate-900 to-teal-950 px-6 py-4 text-white">
                  <div className="flex items-center gap-3">
                    {branding.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={branding.logoUrl}
                        alt={branding.businessName}
                        className="h-10 w-10 rounded-xl border border-white/20 bg-white/10 object-contain p-1"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-400/20 text-emerald-300">
                        <Receipt className="h-5 w-5" />
                      </div>
                    )}
                    <div>
                      <h3 className="text-base font-extrabold">
                        {branding.businessName} — Invoice
                      </h3>
                      <p className="text-xs text-cyan-200">
                        {activeItem.job.jobCode} · {activeItem.job.customerName} (
                        {activeItem.job.siteName})
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveItem(null)}
                    className="rounded-xl p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <form onSubmit={handleSaveInvoice} className="p-6 space-y-5">
                  {/* Job Summary Strip */}
                  <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
                    <div>
                      <p className="font-extrabold uppercase text-slate-500">
                        Bill To
                      </p>
                      <p className="mt-0.5 text-sm font-extrabold text-slate-900">
                        {activeItem.job.customerName}
                      </p>
                      <p className="text-slate-600">
                        {activeItem.job.siteName} — {activeItem.job.siteAddress}
                      </p>
                      <p className="text-slate-500">
                        Contact: {activeItem.job.siteContactName} (
                        {activeItem.job.siteContactPhone})
                      </p>
                    </div>
                    <div>
                      <p className="font-extrabold uppercase text-slate-500">
                        Work Completed
                      </p>
                      <p className="mt-0.5 font-bold text-slate-900">
                        {activeItem.job.serviceSubtype} — {activeItem.job.title}
                      </p>
                      <p className="text-slate-600">
                        Date: {activeItem.job.dateColombo} (
                        {activeItem.job.startTimeColombo}–
                        {activeItem.job.endTimeColombo})
                      </p>
                      <p className="text-slate-500">
                        Crew:{" "}
                        {activeItem.job.assignedWorkers
                          .map((w) => w.fullName)
                          .join(", ") || "Service Team"}
                      </p>
                    </div>
                  </div>

                  {/* Invoice Meta Fields */}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Invoice Number
                      </label>
                      <input
                        type="text"
                        required
                        value={editInvoiceNumber}
                        onChange={(e) => setEditInvoiceNumber(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Currency
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={16}
                        value={editCurrency}
                        onChange={(e) =>
                          setEditCurrency(e.target.value.toUpperCase())
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Payment Status
                      </label>
                      <select
                        value={editPaymentStatus}
                        onChange={(e) =>
                          setEditPaymentStatus(
                            e.target.value as InvoicePaymentStatus
                          )
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                      >
                        <option value="UNPAID">UNPAID</option>
                        <option value="PARTIAL">PARTIAL</option>
                        <option value="PAID">PAID</option>
                      </select>
                    </div>
                  </div>

                  {/* Line Items */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-extrabold text-slate-800">
                        Itemized Charges
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setEditLineItems((prev) => [
                            ...prev,
                            { description: "", qty: 1, unitPrice: 0 },
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Line Item
                      </button>
                    </div>

                    <div className="space-y-2">
                      {editLineItems.map((item, idx) => (
                        <div
                          key={idx}
                          className="grid items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-[1fr_75px_120px_110px_auto]"
                        >
                          <input
                            type="text"
                            required
                            placeholder="Service / parts description"
                            value={item.description}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditLineItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, description: val } : r
                                )
                              );
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="number"
                            min={0}
                            step="any"
                            placeholder="Qty"
                            value={item.qty}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setEditLineItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, qty: val } : r
                                )
                              );
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                          />
                          <input
                            type="number"
                            min={0}
                            step="any"
                            placeholder="Unit Price"
                            value={item.unitPrice}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setEditLineItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, unitPrice: val } : r
                                )
                              );
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                          />
                          <span className="text-right text-xs font-extrabold text-slate-800">
                            {formatMoney(
                              (Number(item.qty) || 0) *
                                (Number(item.unitPrice) || 0),
                              editCurrency
                            )}
                          </span>
                          <button
                            type="button"
                            disabled={editLineItems.length <= 1}
                            onClick={() =>
                              setEditLineItems((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-100 disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Tax, Discount & Grand Total */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-700">
                            Tax (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="any"
                            value={editTaxPercent}
                            onChange={(e) =>
                              setEditTaxPercent(Number(e.target.value))
                            }
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700">
                            Discount ({editCurrency})
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={editDiscountAmount}
                            onChange={(e) =>
                              setEditDiscountAmount(Number(e.target.value))
                            }
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700">
                          Invoice Notes
                        </label>
                        <textarea
                          rows={2}
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col justify-between rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 text-xs">
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-slate-600">
                          <span>Subtotal</span>
                          <span className="font-bold text-slate-900">
                            {formatMoney(draftInvoice.subtotal, draftInvoice.currency)}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Tax ({draftInvoice.taxPercent}%)</span>
                          <span className="font-bold text-slate-900">
                            {formatMoney(
                              (draftInvoice.subtotal * draftInvoice.taxPercent) / 100,
                              draftInvoice.currency
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Discount</span>
                          <span className="font-bold text-rose-600">
                            -
                            {formatMoney(
                              draftInvoice.discountAmount,
                              draftInvoice.currency
                            )}
                          </span>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-indigo-200 pt-3">
                        <span className="text-sm font-extrabold text-indigo-950">
                          Grand Total
                        </span>
                        <span className="text-lg font-extrabold text-indigo-700">
                          {formatMoney(
                            draftInvoice.totalAmount,
                            draftInvoice.currency
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* WhatsApp Recipient Phone */}
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                    <label className="block text-xs font-extrabold text-emerald-950">
                      WhatsApp Recipient Phone (optional — leave blank to pick contact in WhatsApp)
                    </label>
                    <input
                      type="text"
                      value={whatsAppPhone}
                      onChange={(e) => setWhatsAppPhone(e.target.value)}
                      placeholder="e.g. 0771234567 or +94771234567"
                      className="mt-1.5 w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-mono font-bold"
                    />
                  </div>

                  {/* Modal Footer Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="submit"
                      disabled={savingInvoice}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white shadow hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Save className="h-4 w-4" />
                      {savingInvoice ? "Saving..." : "Save Invoice"}
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          downloadInvoicePdf(
                            activeItem.job,
                            draftInvoice,
                            branding
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs font-extrabold text-white shadow hover:brightness-110"
                      >
                        <Download className="h-4 w-4" />
                        Download PDF
                      </button>

                      <a
                        href={buildWhatsAppInvoiceUrl(
                          activeItem.job,
                          draftInvoice,
                          branding,
                          whatsAppPhone
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-green-600 px-4 py-2.5 text-xs font-extrabold text-white shadow hover:brightness-110"
                      >
                        <MessageCircle className="h-4 w-4" />
                        Share on WhatsApp
                      </a>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}
    </AdminShell>
  );
}
