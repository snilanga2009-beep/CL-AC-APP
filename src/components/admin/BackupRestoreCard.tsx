"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Database,
  Download,
  RefreshCw,
  RotateCcw,
  Upload,
} from "lucide-react";
import type { BackupPeriod, DatabaseBackupBundle, RestoreMode } from "@/lib/backup";

interface BackupRestoreCardProps {
  onNotice: (notice: { type: "ok" | "err"; text: string }) => void;
}

const PERIOD_OPTIONS: Array<{ id: BackupPeriod; label: string; short: string }> = [
  { id: "1_WEEK", label: "Last 1 Week", short: "1 Week" },
  { id: "1_MONTH", label: "Last 1 Month", short: "1 Month" },
  { id: "3_MONTHS", label: "Last 3 Months", short: "3 Months" },
  { id: "6_MONTHS", label: "Last 6 Months", short: "6 Months" },
  { id: "1_YEAR", label: "Last 1 Year", short: "1 Year" },
  { id: "ALL", label: "Full Database (All Time)", short: "All Time" },
];

interface PreviewState {
  period: BackupPeriod;
  periodLabel: string;
  description: string;
  cutoffIso: string | null;
  counts: Record<string, number>;
}

export function BackupRestoreCard({ onNotice }: BackupRestoreCardProps) {
  const [period, setPeriod] = useState<BackupPeriod>("1_MONTH");
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Restore state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsedMeta, setParsedMeta] = useState<{
    exportedAt: string;
    exportedBy: string;
    periodLabel: string;
    rowCounts: Record<string, number>;
  } | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>("REPLACE");
  const [restoring, setRestoring] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [lastRestoreResult, setLastRestoreResult] = useState<{
    mode: RestoreMode;
    restoredAt: string;
    restoredCounts: Record<string, number>;
  } | null>(null);

  const loadPreview = useCallback(async (p: BackupPeriod) => {
    setLoadingPreview(true);
    try {
      const res = await fetch(`/api/settings/backup?period=${p}&preview=true`, {
        cache: "no-store",
      });
      if (res.ok) {
        const d = await res.json();
        setPreview(d.preview);
      }
    } finally {
      setLoadingPreview(false);
    }
  }, []);

  useEffect(() => {
    loadPreview(period);
  }, [period, loadPreview]);

  async function handleDownloadBackup() {
    setDownloading(true);
    try {
      const res = await fetch(`/api/settings/backup?period=${period}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        onNotice({
          type: "err",
          text: d.error || "Failed to generate database backup",
        });
        return;
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const match = cd.match(/filename="([^"]+)"/);
      const filename = match?.[1] || `cls-db-backup-${period.toLowerCase()}.json`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      onNotice({
        type: "ok",
        text: `Downloaded database backup (${PERIOD_OPTIONS.find((x) => x.id === period)?.label}) as ${filename}`,
      });
    } catch {
      onNotice({
        type: "err",
        text: "Network error downloading database backup",
      });
    } finally {
      setDownloading(false);
    }
  }

  async function handleBackupFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    e.target.value = "";
    setSelectedFile(null);
    setParsedMeta(null);
    setLastRestoreResult(null);
    setConfirmText("");

    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text) as DatabaseBackupBundle;
      if (json.format !== "CLS_DB_BACKUP_V1" || !json.tables) {
        onNotice({
          type: "err",
          text: "Invalid backup file. Please select a .json file downloaded from this system.",
        });
        return;
      }
      setSelectedFile(file);
      setParsedMeta({
        exportedAt: json.exportedAt,
        exportedBy: json.exportedBy,
        periodLabel: json.periodLabel || json.period,
        rowCounts: json.rowCounts || {},
      });
    } catch {
      onNotice({
        type: "err",
        text: "Could not parse selected file as valid JSON backup.",
      });
    }
  }

  async function handleRestoreSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;

    if (restoreMode === "REPLACE" && confirmText.trim().toUpperCase() !== "RESTORE") {
      onNotice({
        type: "err",
        text: 'Please type RESTORE to confirm full database replacement.',
      });
      return;
    }

    setRestoring(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("mode", restoreMode);

      const res = await fetch("/api/settings/backup/restore", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        onNotice({
          type: "err",
          text: data.error || "Database restore failed",
        });
        return;
      }

      setLastRestoreResult(data.result);
      setConfirmText("");
      loadPreview(period);
      onNotice({
        type: "ok",
        text: `Database restored successfully (${restoreMode} mode)! Reloading branding & counts.`,
      });
      // Notify branding hook to refresh in case restored DB changed branding
      window.dispatchEvent(new CustomEvent("cls:branding-updated"));
    } catch {
      onNotice({
        type: "err",
        text: "Network error during database restore",
      });
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div className="rounded-3xl border border-emerald-200 bg-white p-6 shadow-sm space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Database Backup Download &amp; System Restore
            </h2>
            <p className="text-xs text-slate-500">
              Download scheduled-period database backups (1 Week to 1 Year / Full) and restore your system anytime if data is lost
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        {/* LEFT: Download Backup */}
        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-5 space-y-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-emerald-950">
              <Download className="h-4 w-4 text-emerald-600" />
              1. Download Database Backup
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Select the time period to back up. All customers, sites, staff, equipment, and branding are always included for safe recovery.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`rounded-xl border-2 px-3 py-2.5 text-xs font-extrabold transition ${
                  period === opt.id
                    ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300"
                }`}
              >
                {opt.short}
              </button>
            ))}
          </div>

          {/* Preview counts */}
          <div className="rounded-xl border border-emerald-200 bg-white p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-slate-800">
                {preview?.periodLabel || "Loading..."}
              </span>
              <button
                type="button"
                onClick={() => loadPreview(period)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline"
              >
                <RefreshCw className={`h-3 w-3 ${loadingPreview ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
            {preview && (
              <>
                <p className="mt-1 text-[11px] text-slate-500">{preview.description}</p>
                <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-slate-50 p-2">
                    <span className="block text-[10px] font-bold uppercase text-slate-500">
                      Jobs
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {preview.counts.jobs ?? 0}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <span className="block text-[10px] font-bold uppercase text-slate-500">
                      Customers
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {preview.counts.customers ?? 0}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <span className="block text-[10px] font-bold uppercase text-slate-500">
                      Invoices
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {preview.counts.job_invoices ?? 0}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadBackup}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-3 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {downloading
              ? "Generating Backup File..."
              : `Download Backup (${PERIOD_OPTIONS.find((x) => x.id === period)?.short})`}
          </button>
        </div>

        {/* RIGHT: Restore Database */}
        <form
          onSubmit={handleRestoreSubmit}
          className="rounded-2xl border border-amber-200/90 bg-amber-50/40 p-5 space-y-4"
        >
          <div>
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-amber-950">
              <RotateCcw className="h-4 w-4 text-amber-600" />
              2. Restore Database from Backup File
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Upload a previously downloaded <code className="font-mono">.json</code> backup file to recover your system safely inside a PostgreSQL transaction.
            </p>
          </div>

          <div>
            <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-amber-300 bg-white px-4 py-5 text-center transition hover:border-amber-500 hover:bg-amber-50/40">
              <Upload className="h-5 w-5 text-amber-600" />
              <span className="text-xs font-extrabold text-slate-800">
                {selectedFile ? selectedFile.name : "Click to Select Backup File (.json)"}
              </span>
              <span className="text-[11px] text-slate-500">
                Format: CLS_DB_BACKUP_V1
              </span>
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleBackupFilePick}
                className="hidden"
              />
            </label>
          </div>

          {parsedMeta && (
            <div className="rounded-xl border border-amber-200 bg-white p-3.5 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="font-extrabold text-slate-900">
                  Backup Ready: {parsedMeta.periodLabel}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {new Date(parsedMeta.exportedAt).toLocaleString()}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
                  Users: {parsedMeta.rowCounts.users ?? 0}
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
                  Customers: {parsedMeta.rowCounts.customers ?? 0}
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
                  Jobs: {parsedMeta.rowCounts.jobs ?? 0}
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
                  Invoices: {parsedMeta.rowCounts.job_invoices ?? 0}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRestoreMode("REPLACE")}
                  className={`rounded-lg border px-2.5 py-2 text-left text-[11px] font-bold ${
                    restoreMode === "REPLACE"
                      ? "border-rose-500 bg-rose-50 text-rose-900"
                      : "border-slate-200 bg-slate-50 text-slate-700"
                  }`}
                >
                  Full Recovery (Replace)
                  <span className="block font-normal text-slate-500">
                    Replaces current DB with backup
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreMode("MERGE")}
                  className={`rounded-lg border px-2.5 py-2 text-left text-[11px] font-bold ${
                    restoreMode === "MERGE"
                      ? "border-indigo-500 bg-indigo-50 text-indigo-900"
                      : "border-slate-200 bg-slate-50 text-slate-700"
                  }`}
                >
                  Merge / Upsert
                  <span className="block font-normal text-slate-500">
                    Keeps newer data + restores missing
                  </span>
                </button>
              </div>

              {restoreMode === "REPLACE" && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 space-y-1.5">
                  <p className="flex items-center gap-1 text-[11px] font-bold text-rose-800">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Type RESTORE below to confirm full system replacement:
                  </p>
                  <input
                    type="text"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder="Type RESTORE"
                    className="w-full rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold uppercase"
                  />
                </div>
              )}
            </div>
          )}

          {lastRestoreResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[11px] text-emerald-900">
              <p className="font-extrabold">
                Last Restore Completed ({lastRestoreResult.mode})
              </p>
              <p className="mt-0.5 text-emerald-800">
                Restored {lastRestoreResult.restoredCounts.jobs ?? 0} jobs,{" "}
                {lastRestoreResult.restoredCounts.customers ?? 0} customers,{" "}
                {lastRestoreResult.restoredCounts.users ?? 0} users,{" "}
                {lastRestoreResult.restoredCounts.job_invoices ?? 0} invoices.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={
              !selectedFile ||
              restoring ||
              (restoreMode === "REPLACE" && confirmText.trim().toUpperCase() !== "RESTORE")
            }
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-3 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            {restoring
              ? "Restoring Database..."
              : restoreMode === "REPLACE"
              ? "Recover & Restore Full System"
              : "Merge Backup into System"}
          </button>
        </form>
      </div>
    </div>
  );
}
