"use client";

import React, { useMemo, useState } from "react";
import { AirVent, Copy, Plus, Trash2 } from "lucide-react";
import {
  AC_BRAND_OPTIONS,
  AC_BTU_OPTIONS,
  AC_REFRIGERANT_OPTIONS,
} from "@/lib/service-catalog";

export interface SiteWithCustomer {
  id: string;
  customerId: string;
  customerName: string;
  name: string;
  city?: string;
}

interface AcDraftRow {
  key: string;
  assetTag: string;
  brandSelect: string;
  customBrand: string;
  model: string;
  serialNumber: string;
  btuSelect: string; // numeric string or "CUSTOM"
  customBtu: string;
  refrigerantType: string;
  installationLocation: string;
}

function makeEmptyRow(index: number, prefix = "AC"): AcDraftRow {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    assetTag: `${prefix}-${String(index).padStart(2, "0")}`,
    brandSelect: "Daikin",
    customBrand: "",
    model: "",
    serialNumber: "",
    btuSelect: "18000",
    customBtu: "",
    refrigerantType: "R32",
    installationLocation: "",
  };
}

export function MultiAcUnitForm({
  sites,
  initialSiteId,
  initialCustomerId,
  existingCountForSite = 0,
  canEdit,
  onSaved,
  onCancel,
}: {
  sites: SiteWithCustomer[];
  initialSiteId?: string;
  initialCustomerId?: string;
  existingCountForSite?: number;
  canEdit: boolean;
  onSaved: () => Promise<void> | void;
  onCancel?: () => void;
}) {
  const customers = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sites) {
      map.set(s.customerId, s.customerName);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [sites]);

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(() => {
    if (initialCustomerId) return initialCustomerId;
    if (initialSiteId) {
      const found = sites.find((s) => s.id === initialSiteId);
      if (found) return found.customerId;
    }
    return customers[0]?.id || "";
  });

  const filteredSites = useMemo(
    () =>
      selectedCustomerId
        ? sites.filter((s) => s.customerId === selectedCustomerId)
        : sites,
    [sites, selectedCustomerId]
  );

  const [siteId, setSiteId] = useState<string>(() => {
    if (initialSiteId) return initialSiteId;
    return filteredSites[0]?.id || sites[0]?.id || "";
  });

  const [rows, setRows] = useState<AcDraftRow[]>(() => [
    makeEmptyRow(existingCountForSite + 1),
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  function handleCustomerChange(nextCustId: string) {
    setSelectedCustomerId(nextCustId);
    const matching = sites.filter((s) => s.customerId === nextCustId);
    if (matching[0]) {
      setSiteId(matching[0].id);
    }
  }

  function updateRow(key: string, patch: Partial<AcDraftRow>) {
    setRows((prev) =>
      prev.map((r) => (r.key === key ? { ...r, ...patch } : r))
    );
  }

  function addRow() {
    setRows((prev) => [
      ...prev,
      makeEmptyRow(existingCountForSite + prev.length + 1),
    ]);
  }

  function duplicateLastRow() {
    setRows((prev) => {
      const last = prev[prev.length - 1] ?? makeEmptyRow(1);
      return [
        ...prev,
        {
          ...last,
          key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          assetTag: `AC-${String(existingCountForSite + prev.length + 1).padStart(2, "0")}`,
          serialNumber: "",
        },
      ];
    });
  }

  function removeRow(key: string) {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    if (!siteId) {
      setError("Please select a customer site first.");
      return;
    }

    const payloadUnits = rows.map((r) => {
      const brand =
        r.brandSelect === "CUSTOM" ? r.customBrand.trim() : r.brandSelect;
      const btu =
        r.btuSelect === "CUSTOM" ? Number(r.customBtu) : Number(r.btuSelect);
      return {
        assetTag: r.assetTag.trim(),
        brand,
        model: r.model.trim(),
        serialNumber: r.serialNumber.trim(),
        btuCapacity: btu,
        refrigerantType: r.refrigerantType,
        installationLocation: r.installationLocation.trim(),
      };
    });

    for (let i = 0; i < payloadUnits.length; i++) {
      const u = payloadUnits[i];
      if (!u.brand || !u.model || !u.serialNumber || !u.installationLocation) {
        setError(`Row #${i + 1}: Brand, Model, Serial #, and Location are required.`);
        return;
      }
      if (!Number.isFinite(u.btuCapacity) || u.btuCapacity < 5000) {
        setError(`Row #${i + 1}: Select a valid AC BTU capacity (minimum 5,000 BTU).`);
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch("/api/ac-units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId,
          units: payloadUnits,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not register AC units");
        return;
      }
      setSuccessMsg(
        `Registered ${data.createdCount || payloadUnits.length} AC unit(s) cleanly!`
      );
      setRows([makeEmptyRow(existingCountForSite + payloadUnits.length + 1)]);
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-3xl border border-amber-200 bg-white p-5 shadow-md space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <AirVent className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Add AC Equipment (Single or Multiple Units for Same Company/Site)
            </h3>
            <p className="text-[11px] text-slate-500">
              Use Brand &amp; BTU auto-dropdowns and add as many AC unit rows as needed before saving
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={duplicateLastRow}
            className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
          >
            <Copy className="h-3.5 w-3.5" />
            Duplicate Last Row
          </button>
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Another AC Unit
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800">
          {successMsg}
        </div>
      )}

      {/* Company -> Site Selector */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-bold text-slate-700">
            1. Company / Customer
          </label>
          <select
            value={selectedCustomerId}
            onChange={(e) => handleCustomerChange(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
          >
            <option value="">All Companies</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">
            2. Site Location
          </label>
          <select
            required
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
          >
            <option value="">Select site...</option>
            {filteredSites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.customerName} — {s.name} {s.city ? `(${s.city})` : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Multi-Unit Rows */}
      <div className="space-y-3">
        {rows.map((row, idx) => (
          <div
            key={row.key}
            className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-amber-700">
                AC Unit #{idx + 1}
              </span>
              {rows.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeRow(row.key)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {/* Asset Tag */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  Asset Tag
                </label>
                <input
                  required
                  placeholder="e.g. AC-WTC-03"
                  value={row.assetTag}
                  onChange={(e) =>
                    updateRow(row.key, { assetTag: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono font-bold"
                />
              </div>

              {/* AC Brand Auto Dropdown */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  AC Brand (Auto Dropdown)
                </label>
                <select
                  value={row.brandSelect}
                  onChange={(e) =>
                    updateRow(row.key, { brandSelect: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold"
                >
                  {AC_BRAND_OPTIONS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value="CUSTOM">Other / Custom Brand...</option>
                </select>
                {row.brandSelect === "CUSTOM" && (
                  <input
                    required
                    placeholder="Type brand name"
                    value={row.customBrand}
                    onChange={(e) =>
                      updateRow(row.key, { customBrand: e.target.value })
                    }
                    className="mt-1.5 w-full rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                )}
              </div>

              {/* AC BTU Auto Dropdown */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  AC BTU Capacity (Auto Dropdown)
                </label>
                <select
                  value={row.btuSelect}
                  onChange={(e) =>
                    updateRow(row.key, { btuSelect: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold"
                >
                  {AC_BTU_OPTIONS.map((opt) => (
                    <option key={opt.value} value={String(opt.value)}>
                      {opt.label}
                    </option>
                  ))}
                  <option value="CUSTOM">Other / Custom BTU...</option>
                </select>
                {row.btuSelect === "CUSTOM" && (
                  <input
                    required
                    type="number"
                    min={5000}
                    max={500000}
                    placeholder="e.g. 42000"
                    value={row.customBtu}
                    onChange={(e) =>
                      updateRow(row.key, { customBtu: e.target.value })
                    }
                    className="mt-1.5 w-full rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                )}
              </div>

              {/* Refrigerant Auto Dropdown */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  Refrigerant
                </label>
                <select
                  value={row.refrigerantType}
                  onChange={(e) =>
                    updateRow(row.key, { refrigerantType: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold"
                >
                  {AC_REFRIGERANT_OPTIONS.map((ref) => (
                    <option key={ref} value={ref}>
                      {ref}
                    </option>
                  ))}
                </select>
              </div>

              {/* Model */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  Model
                </label>
                <input
                  required
                  list="ac-model-suggestions"
                  placeholder="e.g. FTXM50RVM Inverter"
                  value={row.model}
                  onChange={(e) =>
                    updateRow(row.key, { model: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                />
              </div>

              {/* Serial Number */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  Serial Number
                </label>
                <input
                  required
                  placeholder="Unique Serial #"
                  value={row.serialNumber}
                  onChange={(e) =>
                    updateRow(row.key, { serialNumber: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono"
                />
              </div>

              {/* Installation Location */}
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600">
                  Installation Location
                </label>
                <input
                  required
                  placeholder="e.g. 2nd Floor Server Room / Main Reception"
                  value={row.installationLocation}
                  onChange={(e) =>
                    updateRow(row.key, { installationLocation: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      <datalist id="ac-model-suggestions">
        <option value="FTXM50RVM Inverter" />
        <option value="FCFC36DVM Cassette" />
        <option value="MSY-JW24VF" />
        <option value="CS-XU18ZKH-8 nanoeX" />
        <option value="42CTU048 Ducted" />
        <option value="Dual Inverter Split" />
      </datalist>

      <div className="flex items-center justify-end gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
          >
            Close
          </button>
        )}
        <button
          type="submit"
          disabled={!canEdit || saving}
          className="rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
        >
          {saving
            ? "Saving Units..."
            : `Save ${rows.length} AC Unit${rows.length === 1 ? "" : "s"}`}
        </button>
      </div>
    </form>
  );
}
