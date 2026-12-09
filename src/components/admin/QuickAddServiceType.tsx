"use client";

import React, { useState } from "react";
import { Plus } from "lucide-react";
import { JobType } from "@/lib/types";

interface QuickAddServiceTypeProps {
  jobType: JobType;
  onAdd: (
    jobType: JobType,
    name: string
  ) => Promise<{ ok: boolean; name?: string; error?: string }>;
  onAddedSelect?: (newName: string) => void;
  compact?: boolean;
}

export function QuickAddServiceType({
  jobType,
  onAdd,
  onAddedSelect,
  compact = false,
}: QuickAddServiceTypeProps) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const label =
    jobType === "CLEANING"
      ? "Cleaning Service Type"
      : jobType === "AC_PREVENTIVE"
      ? "AC Preventive Service Type"
      : "AC Repair Service Type";

  async function handleSave() {
    setErr("");
    setBusy(true);
    try {
      const res = await onAdd(jobType, value);
      if (!res.ok) {
        setErr(res.error || "Could not add service type");
        return;
      }
      if (res.name && onAddedSelect) {
        onAddedSelect(res.name);
      }
      setValue("");
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setErr("");
          setOpen(true);
        }}
        className={`inline-flex items-center gap-1 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/70 font-extrabold text-indigo-700 hover:bg-indigo-100 ${
          compact ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-xs"
        }`}
      >
        <Plus className="h-3.5 w-3.5" />
        Add Custom {label}
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSave();
            }
          }}
          placeholder={
            jobType === "CLEANING"
              ? "e.g. Sofa & Carpet Deep Cleaning"
              : jobType === "AC_PREVENTIVE"
              ? "e.g. Chiller Chemical Wash"
              : "e.g. Duct Insulation Replacement"
          }
          className="flex-1 min-w-[180px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
        />
        <button
          type="button"
          disabled={busy || value.trim().length < 2}
          onClick={handleSave}
          className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {busy ? "Saving..." : "Save"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setValue("");
            setErr("");
          }}
          className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600"
        >
          Cancel
        </button>
      </div>
      {err && <p className="text-[11px] font-bold text-rose-700">{err}</p>}
    </div>
  );
}
