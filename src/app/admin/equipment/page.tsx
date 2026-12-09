"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AirVent, History, MapPin, Plus, Wrench, X } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  MultiAcUnitForm,
  SiteWithCustomer,
} from "@/components/admin/MultiAcUnitForm";
import { JobStatusBadge, JobTypeBadge } from "@/components/ui-badges";
import { JobStatus, JobType } from "@/lib/types";

interface AcUnitItem {
  id: string;
  siteId: string;
  siteName: string;
  siteCity: string;
  customerId: string;
  customerName: string;
  assetTag: string;
  brand: string;
  model: string;
  serialNumber: string;
  btuCapacity: number;
  refrigerantType: string;
  installationLocation: string;
  status: string;
  notes: string;
  serviceRecordsCount: number;
}

export default function AcEquipmentPage() {
  const [units, setUnits] = useState<AcUnitItem[]>([]);
  const [sites, setSites] = useState<SiteWithCustomer[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [prefillSiteId, setPrefillSiteId] = useState<string | undefined>();
  const [prefillCustomerId, setPrefillCustomerId] = useState<
    string | undefined
  >();
  const [filterCustomerId, setFilterCustomerId] = useState("");
  const [filterSiteId, setFilterSiteId] = useState("");

  const [historyModal, setHistoryModal] = useState<{
    unit: AcUnitItem;
    records: Array<{
      jobId: string;
      jobCode: string;
      jobType: JobType;
      title: string;
      status: JobStatus;
      diagnosis: string;
      workPerformed: string;
      partsUsed: Array<{ name: string; quantity: number }>;
      conditionStatus: string;
      technicianName: string | null;
      displayDateColombo: string;
    }>;
  } | null>(null);

  const loadData = useCallback(async () => {
    const [uRes, sRes] = await Promise.all([
      fetch("/api/ac-units", { cache: "no-store" }),
      fetch("/api/sites"),
    ]);
    if (uRes.ok) {
      const d = await uRes.json();
      setUnits(d.acUnits ?? []);
    }
    if (sRes.ok) {
      const d = await sRes.json();
      setSites(d.sites ?? []);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const customers = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sites) map.set(s.customerId, s.customerName);
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [sites]);

  const filteredUnits = useMemo(
    () =>
      units.filter(
        (u) =>
          (!filterCustomerId || u.customerId === filterCustomerId) &&
          (!filterSiteId || u.siteId === filterSiteId)
      ),
    [units, filterCustomerId, filterSiteId]
  );

  async function openUnitHistory(unit: AcUnitItem) {
    const res = await fetch(`/api/ac-units?unitId=${unit.id}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const d = await res.json();
      setHistoryModal({
        unit,
        records: d.serviceHistory ?? [],
      });
    }
  }

  function openAddMoreForSite(customerId?: string, siteId?: string) {
    setPrefillCustomerId(customerId);
    setPrefillSiteId(siteId);
    setShowAdd(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <AdminShell
      title="AC Equipment Registry"
      subtitle="Add multiple AC units per customer/site with Brand & BTU auto-dropdowns and track full service history"
      actions={
        <button
          type="button"
          onClick={() => {
            setPrefillCustomerId(filterCustomerId || undefined);
            setPrefillSiteId(filterSiteId || undefined);
            setShowAdd((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-2 text-xs font-extrabold text-white shadow"
        >
          <Plus className="h-4 w-4" />
          {showAdd ? "Close Form" : "Add AC Units (Single / Multi)"}
        </button>
      }
    >
      {({ user }) => (
        <div className="space-y-6">
          {showAdd && (
            <MultiAcUnitForm
              key={`${prefillCustomerId || "any"}-${prefillSiteId || "any"}`}
              sites={sites}
              initialCustomerId={prefillCustomerId}
              initialSiteId={prefillSiteId}
              existingCountForSite={
                prefillSiteId
                  ? units.filter((u) => u.siteId === prefillSiteId).length
                  : units.length
              }
              canEdit={user.role === "ADMIN"}
              onSaved={async () => {
                await loadData();
              }}
              onCancel={() => setShowAdd(false)}
            />
          )}

          {/* Filter by Customer / Site */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={filterCustomerId}
                onChange={(e) => {
                  setFilterCustomerId(e.target.value);
                  setFilterSiteId("");
                }}
                className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"
              >
                <option value="">All Companies ({units.length} units)</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (
                    {units.filter((u) => u.customerId === c.id).length})
                  </option>
                ))}
              </select>

              <select
                value={filterSiteId}
                onChange={(e) => setFilterSiteId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"
              >
                <option value="">All Sites</option>
                {sites
                  .filter(
                    (s) => !filterCustomerId || s.customerId === filterCustomerId
                  )
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.customerName} — {s.name}
                    </option>
                  ))}
              </select>
            </div>

            {(filterCustomerId || filterSiteId) && (
              <button
                type="button"
                onClick={() =>
                  openAddMoreForSite(
                    filterCustomerId || undefined,
                    filterSiteId || undefined
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-extrabold text-amber-800 hover:bg-amber-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Add More AC Units for Selected Company/Site
              </button>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredUnits.map((u) => (
              <div
                key={u.id}
                className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow">
                      <AirVent className="h-5 w-5" />
                    </div>
                    <div>
                      <span className="font-mono text-xs font-extrabold text-amber-700">
                        {u.assetTag}
                      </span>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {u.brand} {u.model}
                      </h3>
                    </div>
                  </div>

                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      u.status === "OPERATIONAL"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {u.status}
                  </span>
                </div>

                <div className="mt-4 space-y-1.5 rounded-2xl bg-slate-50 p-3 text-xs text-slate-700">
                  <p>
                    <strong>Serial #:</strong>{" "}
                    <span className="font-mono">{u.serialNumber}</span>
                  </p>
                  <p>
                    <strong>Location:</strong> {u.installationLocation}
                  </p>
                  <p>
                    <strong>Spec:</strong> {u.btuCapacity.toLocaleString()} BTU ·{" "}
                    {u.refrigerantType}
                  </p>
                  <p className="flex items-center gap-1 text-slate-600">
                    <MapPin className="h-3.5 w-3.5 text-indigo-500" />
                    {u.customerName} — {u.siteName}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openAddMoreForSite(u.customerId, u.siteId)}
                    className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add More Here
                  </button>
                  <button
                    type="button"
                    onClick={() => openUnitHistory(u)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                  >
                    <History className="h-3.5 w-3.5" />
                    History ({u.serviceRecordsCount})
                  </button>
                </div>
              </div>
            ))}
          </div>

          {historyModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-lg font-extrabold text-slate-900">
                      {historyModal.unit.assetTag} · {historyModal.unit.brand}{" "}
                      {historyModal.unit.model}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Serial: {historyModal.unit.serialNumber} ·{" "}
                      {historyModal.unit.installationLocation}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHistoryModal(null)}
                    className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="mt-4 space-y-3">
                  {historyModal.records.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      No preventive or repair records logged for this unit yet.
                    </p>
                  ) : (
                    historyModal.records.map((rec) => (
                      <div
                        key={rec.jobId}
                        className="rounded-2xl border border-slate-200 p-4 text-xs space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-500">
                              {rec.jobCode}
                            </span>
                            <JobTypeBadge type={rec.jobType} />
                            <JobStatusBadge status={rec.status} />
                          </div>
                          <span className="font-bold text-indigo-700">
                            {rec.displayDateColombo}
                          </span>
                        </div>
                        <p className="font-extrabold text-slate-900">
                          {rec.title}
                        </p>
                        {rec.diagnosis && (
                          <p>
                            <strong>Diagnosis:</strong> {rec.diagnosis}
                          </p>
                        )}
                        {rec.workPerformed && (
                          <p>
                            <strong>Work Performed:</strong> {rec.workPerformed}
                          </p>
                        )}
                        {rec.partsUsed?.length > 0 && (
                          <p className="flex items-center gap-1 text-amber-800">
                            <Wrench className="h-3.5 w-3.5" />
                            <strong>Parts:</strong>{" "}
                            {rec.partsUsed
                              .map((p) => `${p.name} (x${p.quantity})`)
                              .join(", ")}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AdminShell>
  );
}
