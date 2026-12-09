"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, History, Key, MapPin, Phone, Plus, X } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { JobStatusBadge, JobTypeBadge } from "@/components/ui-badges";
import { HydratedJob } from "@/lib/queries";

interface SiteSummary {
  id: string;
  name: string;
  city: string;
  address: string;
  contactName: string;
  contactPhone: string;
  accessNotes: string;
  acUnitCount: number;
  jobCount: number;
}

interface CustomerRow {
  id: string;
  name: string;
  companyCode: string | null;
  category: string;
  contactEmail: string | null;
  contactPhone: string | null;
  billingAddress: string | null;
  notes: string | null;
  sites: SiteSummary[];
}

export default function CustomersAndSitesPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [showCustForm, setShowCustForm] = useState(false);
  const [showSiteForm, setShowSiteForm] = useState(false);
  const [error, setError] = useState("");

  // Customer form
  const [custName, setCustName] = useState("");
  const [custCode, setCustCode] = useState("");
  const [custCategory, setCustCategory] = useState("CORPORATE");
  const [custEmail, setCustEmail] = useState("");
  const [custPhone, setCustPhone] = useState("");

  // Site form
  const [siteCustomerId, setSiteCustomerId] = useState("");
  const [siteName, setSiteName] = useState("");
  const [siteCity, setSiteCity] = useState("Colombo 03");
  const [siteAddress, setSiteAddress] = useState("");
  const [siteContactName, setSiteContactName] = useState("");
  const [siteContactPhone, setSiteContactPhone] = useState("");
  const [siteAccessNotes, setSiteAccessNotes] = useState("");

  // Site History Drawer
  const [inspectedSite, setInspectedSite] = useState<{
    site: SiteSummary & { customerName: string };
    history: HydratedJob[];
  } | null>(null);

  const loadCustomers = useCallback(async () => {
    const res = await fetch("/api/customers", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setCustomers(data.customers ?? []);
      if (!siteCustomerId && data.customers?.[0]) {
        setSiteCustomerId(data.customers[0].id);
      }
    }
  }, [siteCustomerId]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: custName,
        companyCode: custCode,
        category: custCategory,
        contactEmail: custEmail,
        contactPhone: custPhone,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to add customer");
      return;
    }
    setCustName("");
    setCustCode("");
    setShowCustForm(false);
    await loadCustomers();
  }

  async function handleCreateSite(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/sites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: siteCustomerId,
        name: siteName,
        city: siteCity,
        address: siteAddress,
        contactName: siteContactName,
        contactPhone: siteContactPhone,
        accessNotes: siteAccessNotes,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to add site");
      return;
    }
    setSiteName("");
    setSiteAddress("");
    setSiteAccessNotes("");
    setShowSiteForm(false);
    await loadCustomers();
  }

  async function openSiteHistory(siteId: string) {
    const res = await fetch(`/api/sites?siteId=${siteId}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const d = await res.json();
      setInspectedSite({
        site: d.site,
        history: d.serviceHistory ?? [],
      });
    }
  }

  return (
    <AdminShell
      title="Customers & Multi-Site Directory"
      subtitle="Manage client accounts, site contacts, access instructions, and per-site service history"
      actions={
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setShowCustForm((v) => !v);
              setShowSiteForm(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-600 to-blue-600 px-3.5 py-2 text-xs font-extrabold text-white shadow"
          >
            <Plus className="h-4 w-4" />
            Add Customer
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSiteForm((v) => !v);
              setShowCustForm(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 py-2 text-xs font-extrabold text-white shadow"
          >
            <Plus className="h-4 w-4" />
            Add Site
          </button>
        </div>
      }
    >
      {({ user }) => (
        <div className="space-y-6">
          {error && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          {showCustForm && (
            <form
              onSubmit={handleCreateCustomer}
              className="rounded-3xl border border-sky-200 bg-white p-5 shadow-md space-y-3"
            >
              <h3 className="text-sm font-extrabold text-slate-900">
                New Customer Account
              </h3>
              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  required
                  placeholder="Customer / Company Name"
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  placeholder="Code (e.g. LHH-04)"
                  value={custCode}
                  onChange={(e) => setCustCode(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="email"
                  placeholder="Billing Email"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <div className="flex gap-2">
                  <input
                    placeholder="Phone"
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={user.role !== "ADMIN"}
                    className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              </div>
            </form>
          )}

          {showSiteForm && (
            <form
              onSubmit={handleCreateSite}
              className="rounded-3xl border border-emerald-200 bg-white p-5 shadow-md space-y-3"
            >
              <h3 className="text-sm font-extrabold text-slate-900">
                Add New Site to Customer
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  required
                  value={siteCustomerId}
                  onChange={(e) => setSiteCustomerId(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Site Name (e.g. Rajagiriya Branch)"
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="City / Suburb"
                  value={siteCity}
                  onChange={(e) => setSiteCity(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Full Street Address"
                  value={siteAddress}
                  onChange={(e) => setSiteAddress(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Site Contact Name"
                  value={siteContactName}
                  onChange={(e) => setSiteContactName(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Site Contact Phone"
                  value={siteContactPhone}
                  onChange={(e) => setSiteContactPhone(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex gap-2">
                <input
                  placeholder="Access Notes (gate code, parking, security desk instructions)"
                  value={siteAccessNotes}
                  onChange={(e) => setSiteAccessNotes(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={user.role !== "ADMIN"}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-extrabold text-white disabled:opacity-50"
                >
                  Create Site
                </button>
              </div>
            </form>
          )}

          {/* Customer Cards with Multi-Site Grid */}
          <div className="space-y-5">
            {customers.map((c) => (
              <div
                key={c.id}
                className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-extrabold text-slate-900">
                          {c.name}
                        </h2>
                        <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                          {c.category}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {c.contactEmail || "—"} · {c.contactPhone || "—"}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-extrabold text-indigo-700">
                    {c.sites.length} Active Site{c.sites.length === 1 ? "" : "s"}
                  </span>
                </div>

                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  {c.sites.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">
                            {s.name}
                          </h3>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600">
                            <MapPin className="h-3.5 w-3.5 text-indigo-500" />
                            {s.address} ({s.city})
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openSiteHistory(s.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
                        >
                          <History className="h-3.5 w-3.5" />
                          History ({s.jobCount})
                        </button>
                      </div>

                      <div className="mt-3 space-y-1 text-xs text-slate-700">
                        <p className="flex items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5 text-emerald-600" />
                          <strong>Contact:</strong> {s.contactName} (
                          {s.contactPhone})
                        </p>
                        <p className="flex items-start gap-1.5">
                          <Key className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                          <span>
                            <strong>Access:</strong>{" "}
                            {s.accessNotes || "Standard reception entry"}
                          </span>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {inspectedSite && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-lg font-extrabold text-slate-900">
                      Site Service History · {inspectedSite.site.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {inspectedSite.site.customerName} —{" "}
                      {inspectedSite.site.address}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedSite(null)}
                    className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="mt-4 space-y-2.5">
                  {inspectedSite.history.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      No service visits recorded for this site yet.
                    </p>
                  ) : (
                    inspectedSite.history.map((j) => (
                      <div
                        key={j.id}
                        className="rounded-2xl border border-slate-200 p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-500">
                              {j.jobCode}
                            </span>
                            <JobTypeBadge type={j.jobType} />
                            <JobStatusBadge status={j.status} />
                          </div>
                          <span className="font-bold text-indigo-700">
                            {j.dateColombo} · {j.startTimeColombo}
                          </span>
                        </div>
                        <p className="mt-1 font-extrabold text-slate-900">
                          {j.title}
                        </p>
                        {j.workerNotes && (
                          <p className="mt-1 text-slate-600">
                            Notes: {j.workerNotes}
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
