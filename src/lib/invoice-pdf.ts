"use client";

import { jsPDF } from "jspdf";
import type { HydratedJob } from "@/lib/queries";
import type { JobInvoiceRecord } from "@/lib/invoices";
import type { SystemBrandingSettings } from "@/lib/settings";

export function formatMoney(amount: number, currency = "LKR"): string {
  const num = Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${num}`;
}

export function normalizeWhatsAppDigits(rawPhone: string | null | undefined): string {
  if (!rawPhone) return "";
  let digits = rawPhone.replace(/\D/g, "");
  if (!digits) return "";
  // Sri Lanka local format 07XXXXXXXX -> 947XXXXXXXX
  if (digits.startsWith("0") && digits.length === 10) {
    digits = `94${digits.slice(1)}`;
  }
  return digits;
}

export function buildWhatsAppInvoiceUrl(
  job: HydratedJob,
  invoice: JobInvoiceRecord,
  branding: SystemBrandingSettings,
  overridePhone?: string
): string {
  const phoneDigits = normalizeWhatsAppDigits(
    overridePhone !== undefined ? overridePhone : job.siteContactPhone
  );

  const lines: string[] = [
    `*${branding.businessName}*`,
    `🧾 *INVOICE: ${invoice.invoiceNumber}*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `• *Job Code:* ${job.jobCode}`,
    `• *Service:* ${job.serviceSubtype} — ${job.title}`,
    `• *Customer:* ${job.customerName}`,
    `• *Site:* ${job.siteName} (${job.siteCity})`,
    `• *Completed Date:* ${job.dateColombo}`,
    `• *Crew:* ${
      job.assignedWorkers.length > 0
        ? job.assignedWorkers.map((w) => w.fullName).join(", ")
        : "Service Team"
    }`,
    ``,
    `*Itemized Charges:*`,
  ];

  invoice.lineItems.forEach((item, idx) => {
    const lineTotal = item.qty * item.unitPrice;
    lines.push(
      `${idx + 1}. ${item.description} (${item.qty} × ${formatMoney(
        item.unitPrice,
        invoice.currency
      )}) = *${formatMoney(lineTotal, invoice.currency)}*`
    );
  });

  lines.push(`━━━━━━━━━━━━━━━━━━━━`);
  if (invoice.taxPercent > 0) {
    lines.push(`• Tax (${invoice.taxPercent}%): ${formatMoney((invoice.subtotal * invoice.taxPercent) / 100, invoice.currency)}`);
  }
  if (invoice.discountAmount > 0) {
    lines.push(`• Discount: -${formatMoney(invoice.discountAmount, invoice.currency)}`);
  }
  lines.push(`💰 *TOTAL AMOUNT: ${formatMoney(invoice.totalAmount, invoice.currency)}*`);
  lines.push(`📌 *Payment Status:* ${invoice.paymentStatus}`);

  if (invoice.notes?.trim()) {
    lines.push(``, `📝 *Notes:* ${invoice.notes.trim()}`);
  }

  lines.push(
    ``,
    `Thank you for choosing *${branding.businessName}*!`,
    `${branding.businessPhone} | ${branding.businessEmail}`
  );

  const encodedText = encodeURIComponent(lines.join("\n"));
  return phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

export function downloadInvoicePdf(
  job: HydratedJob,
  invoice: JobInvoiceRecord,
  branding: SystemBrandingSettings
): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  let y = 16;

  // Top indigo/slate header bar
  doc.setFillColor(30, 27, 75); // indigo-950
  doc.rect(0, 0, pageWidth, 38, "F");

  // Optional raster logo (PNG/JPEG data URL)
  let textStartX = margin;
  if (
    branding.logoUrl &&
    (branding.logoUrl.startsWith("data:image/png") ||
      branding.logoUrl.startsWith("data:image/jpeg") ||
      branding.logoUrl.startsWith("data:image/jpg"))
  ) {
    try {
      const fmt = branding.logoUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(margin, 8, 22, 22, 3, 3, "F");
      doc.addImage(branding.logoUrl, fmt, margin + 1.5, 9.5, 19, 19);
      textStartX = margin + 26;
    } catch {
      textStartX = margin;
    }
  }

  // Business Name & contact in header
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(branding.businessName, textStartX, 16);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(199, 210, 254);
  doc.text(branding.businessAddress || "Colombo, Sri Lanka", textStartX, 22);
  doc.text(
    `${branding.businessPhone}  •  ${branding.businessEmail}`,
    textStartX,
    27
  );

  // Right side INVOICE badge
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("INVOICE", pageWidth - margin, 16, { align: "right" });

  doc.setFontSize(9.5);
  doc.setTextColor(165, 243, 252);
  doc.text(invoice.invoiceNumber, pageWidth - margin, 22.5, { align: "right" });

  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  const issuedStr = new Date(invoice.issuedAtIso).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  doc.text(`Issued: ${issuedStr}`, pageWidth - margin, 28, { align: "right" });

  // Payment status pill
  const statusColor: [number, number, number] =
    invoice.paymentStatus === "PAID"
      ? [16, 185, 129]
      : invoice.paymentStatus === "PARTIAL"
      ? [245, 158, 11]
      : [239, 68, 68];
  doc.setFillColor(...statusColor);
  doc.roundedRect(pageWidth - margin - 26, 30.5, 26, 5.5, 1.5, 1.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.text(invoice.paymentStatus, pageWidth - margin - 13, 34.2, {
    align: "center",
  });

  y = 48;

  // Two-column info box: Bill To vs Job Details
  const boxWidth = (pageWidth - margin * 2 - 6) / 2;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, boxWidth, 34, 2.5, 2.5, "FD");
  doc.roundedRect(margin + boxWidth + 6, y, boxWidth, 34, 2.5, 2.5, "FD");

  // Left box: Bill To
  doc.setTextColor(71, 85, 105);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text("BILL TO / SERVICE LOCATION", margin + 4, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10.5);
  doc.text(job.customerName, margin + 4, y + 12);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`${job.siteName} (${job.siteCity})`, margin + 4, y + 17.5);
  const addrLines = doc.splitTextToSize(job.siteAddress || "", boxWidth - 8);
  doc.text(addrLines.slice(0, 2), margin + 4, y + 22.5);
  doc.text(
    `Contact: ${job.siteContactName} (${job.siteContactPhone})`,
    margin + 4,
    y + 30.5
  );

  // Right box: Job Work Details
  const rx = margin + boxWidth + 10;
  doc.setTextColor(71, 85, 105);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text("COMPLETED WORK SUMMARY", rx, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(`${job.jobCode} — ${job.serviceSubtype}`, rx, y + 12);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Date: ${job.dateColombo} (${job.startTimeColombo}–${job.endTimeColombo})`,
    rx,
    y + 17.5
  );
  const durLabel = job.actualDurationMinutes
    ? `${job.actualDurationMinutes} mins actual`
    : `${job.durationMinutes} mins scheduled`;
  doc.text(`Duration: ${durLabel}`, rx, y + 22.5);
  const crewStr =
    job.assignedWorkers.length > 0
      ? job.assignedWorkers.map((w) => w.fullName).join(", ")
      : "Service Team";
  const crewLines = doc.splitTextToSize(`Crew: ${crewStr}`, boxWidth - 8);
  doc.text(crewLines.slice(0, 2), rx, y + 27.5);

  y += 42;

  // AC Units serviced (if any)
  if (job.acUnits && job.acUnits.length > 0) {
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(186, 230, 253);
    const acText = job.acUnits
      .map((u) => `${u.assetTag} (${u.brand} ${u.model})`)
      .join(", ");
    const acWrapped = doc.splitTextToSize(
      `AC Equipment Serviced: ${acText}`,
      pageWidth - margin * 2 - 8
    );
    const acH = 6 + acWrapped.length * 4.5;
    doc.roundedRect(margin, y, pageWidth - margin * 2, acH, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(3, 105, 161);
    doc.text(acWrapped, margin + 4, y + 5.5);
    y += acH + 6;
  }

  // Line Items Table Header
  doc.setFillColor(79, 70, 229); // indigo-600
  doc.rect(margin, y, pageWidth - margin * 2, 8.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("#", margin + 3, y + 5.7);
  doc.text("Description", margin + 12, y + 5.7);
  doc.text("Qty", pageWidth - margin - 62, y + 5.7, { align: "right" });
  doc.text("Unit Price", pageWidth - margin - 34, y + 5.7, { align: "right" });
  doc.text("Amount", pageWidth - margin - 3, y + 5.7, { align: "right" });
  y += 8.5;

  // Line Items Rows
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);

  invoice.lineItems.forEach((item, index) => {
    const descLines = doc.splitTextToSize(item.description, 95);
    const rowH = Math.max(8, descLines.length * 4.5 + 3.5);

    if (y + rowH > 250) {
      doc.addPage();
      y = 20;
    }

    if (index % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, pageWidth - margin * 2, rowH, "F");
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowH, pageWidth - margin, y + rowH);

    doc.setTextColor(51, 65, 85);
    doc.text(String(index + 1), margin + 3, y + 5.5);
    doc.setTextColor(15, 23, 42);
    doc.text(descLines, margin + 12, y + 5.5);
    doc.text(String(item.qty), pageWidth - margin - 62, y + 5.5, {
      align: "right",
    });
    doc.text(
      formatMoney(item.unitPrice, invoice.currency),
      pageWidth - margin - 34,
      y + 5.5,
      { align: "right" }
    );
    doc.setFont("helvetica", "bold");
    doc.text(
      formatMoney(item.qty * item.unitPrice, invoice.currency),
      pageWidth - margin - 3,
      y + 5.5,
      { align: "right" }
    );
    doc.setFont("helvetica", "normal");
    y += rowH;
  });

  y += 6;

  // Totals Box (right-aligned)
  const totalsX = pageWidth - margin - 76;
  const totalsW = 76;

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text("Subtotal:", totalsX, y + 4);
  doc.setTextColor(15, 23, 42);
  doc.text(formatMoney(invoice.subtotal, invoice.currency), pageWidth - margin - 2, y + 4, {
    align: "right",
  });
  y += 6;

  if (invoice.taxPercent > 0) {
    const taxAmt = (invoice.subtotal * invoice.taxPercent) / 100;
    doc.setTextColor(71, 85, 105);
    doc.text(`Tax (${invoice.taxPercent}%):`, totalsX, y + 4);
    doc.setTextColor(15, 23, 42);
    doc.text(formatMoney(taxAmt, invoice.currency), pageWidth - margin - 2, y + 4, {
      align: "right",
    });
    y += 6;
  }

  if (invoice.discountAmount > 0) {
    doc.setTextColor(71, 85, 105);
    doc.text("Discount:", totalsX, y + 4);
    doc.setTextColor(220, 38, 38);
    doc.text(
      `-${formatMoney(invoice.discountAmount, invoice.currency)}`,
      pageWidth - margin - 2,
      y + 4,
      { align: "right" }
    );
    y += 6;
  }

  // Grand Total Banner
  doc.setFillColor(30, 27, 75);
  doc.roundedRect(totalsX - 3, y + 1, totalsW + 3, 10, 2, 2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text("TOTAL DUE", totalsX + 1, y + 7.5);
  doc.text(
    formatMoney(invoice.totalAmount, invoice.currency),
    pageWidth - margin - 2,
    y + 7.5,
    { align: "right" }
  );

  y += 18;

  // Completion Notes & Invoice Notes
  if (job.workerNotes?.trim() || invoice.notes?.trim()) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    const noteText = [
      job.workerNotes?.trim() ? `Technician / Crew Notes: ${job.workerNotes.trim()}` : "",
      invoice.notes?.trim() ? `Invoice Notes: ${invoice.notes.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const wrappedNotes = doc.splitTextToSize(noteText, pageWidth - margin * 2 - 8);
    const noteH = 8 + wrappedNotes.length * 4.5;
    if (y + noteH < 275) {
      doc.roundedRect(margin, y, pageWidth - margin * 2, noteH, 2, 2, "FD");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(wrappedNotes, margin + 4, y + 6);
    }
  }

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, 280, pageWidth - margin, 280);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Thank you for choosing ${branding.businessName} · Generated on ${new Date().toLocaleString()}`,
    pageWidth / 2,
    286,
    { align: "center" }
  );

  const safeFilename = `${invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;
  doc.save(safeFilename);
}
