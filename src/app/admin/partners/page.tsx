"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  KeyRound,
  Pencil,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  UserPlus,
  XCircle,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  ShareAppAccessModal,
  ShareAppTarget,
} from "@/components/ShareAppAccessModal";
import { useServiceTypes } from "@/hooks/useServiceTypes";

interface PartnerCompanyItem {
  id: string;
  name: string;
  contactPerson: string;
  phoneE164: string;
  email: string;
  supportedServiceTypes: string[];
  status: "ACTIVE" | "SUSPENDED";
  notes: string;
  workerCount?: number;
  activeJobCount?: number;
  admins?: Array<{
    id: string;
    fullName: string;
    email: string | null;
    phoneE164: string | null;
    mfaEnabled: boolean;
    isActive: boolean;
  }>;
}

export default function PartnerCompaniesAdminPage() {
  const { cleaningTypes, acPreventiveTypes, acRepairTypes } = useServiceTypes();
  const SERVICE_CAPABILITY_OPTIONS = [
    {
      group: "Service Categories",
      items: ["CLEANING", "AC_PREVENTIVE", "AC_REPAIR", "AC"],
    },
    { group: "Cleaning Service Types", items: cleaningTypes },
    {
      group: "AC Service Types",
      items: [...acPreventiveTypes, ...acRepairTypes],
    },
  ];
  const [partners, setPartners] = useState<PartnerCompanyItem[]>([]);
  const [showCreate, setShowCreate] = useState(false);

  // Create partner form
  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [supportedTypes, setSupportedTypes] = useState<string[]>([
    "CLEANING",
    "Office Cleaning Services",
  ]);
  const [notes, setNotes] = useState("");
  const [includeInitialAdmin, setIncludeInitialAdmin] = useState(true);
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPhone, setAdminPhone] = useState("");
  const [adminPassword, setAdminPassword] = useState("");

  // Invite additional admin modal state
  const [invitePartnerId, setInvitePartnerId] = useState<string | null>(null);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitePhone, setInvitePhone] = useState("");
  const [invitePassword, setInvitePassword] = useState("");
  const [latestOtpSetup, setLatestOtpSetup] = useState<{
    partnerName: string;
    email: string;
    phoneE164: string;
  } | null>(null);

  // Super Admin Edit Partner Company Modal
  const [editingPartner, setEditingPartner] = useState<PartnerCompanyItem | null>(
    null
  );
  const [epName, setEpName] = useState("");
  const [epContact, setEpContact] = useState("");
  const [epPhone, setEpPhone] = useState("");
  const [epEmail, setEpEmail] = useState("");
  const [epTypes, setEpTypes] = useState<string[]>([]);
  const [epNotes, setEpNotes] = useState("");

  // Super Admin Edit Partner Admin Modal
  const [editingAdmin, setEditingAdmin] = useState<{
    partnerId: string;
    id: string;
    fullName: string;
    email: string;
    phone: string;
    password: string;
    isActive: boolean;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Share App QR / WhatsApp / SMS Modal
  const [shareModal, setShareModal] = useState<{
    open: boolean;
    app: ShareAppTarget;
    name?: string;
    phone?: string;
    email?: string;
    companyName?: string;
  }>({ open: false, app: "PARTNER" });

  const loadPartners = useCallback(async () => {
    const res = await fetch("/api/partners?includeDetails=true", {
      cache: "no-store",
    });
    if (res.ok) {
      const d = await res.json();
      setPartners(d.partners ?? []);
    }
  }, []);

  useEffect(() => {
    loadPartners();
  }, [loadPartners]);

  function toggleCapability(cap: string) {
    setSupportedTypes((prev) =>
      prev.includes(cap) ? prev.filter((x) => x !== cap) : [...prev, cap]
    );
  }

  async function handleCreatePartner(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (supportedTypes.length === 0) {
      setError("Select at least one supported service type.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/partners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          contactPerson,
          phone,
          email,
          supportedServiceTypes: supportedTypes,
          notes,
          ...(includeInitialAdmin
            ? {
                initialAdmin: {
                  fullName: adminName,
                  email: adminEmail,
                  phone: adminPhone || null,
                  password: adminPassword,
                },
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to register partner company");
        return;
      }
      if (data.initialAdminSetup?.otpVerification) {
        setLatestOtpSetup({
          partnerName: data.partner.name,
          email: data.initialAdminSetup.user.email,
          phoneE164: data.initialAdminSetup.otpVerification.phoneE164,
        });
      }
      setShowCreate(false);
      setName("");
      setContactPerson("");
      setPhone("");
      setEmail("");
      setAdminName("");
      setAdminEmail("");
      setAdminPhone("");
      setAdminPassword("");
      await loadPartners();
    } finally {
      setBusy(false);
    }
  }

  async function togglePartnerStatus(p: PartnerCompanyItem) {
    const nextStatus = p.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    const res = await fetch(`/api/partners/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      await loadPartners();
    }
  }

  function openEditPartnerModal(p: PartnerCompanyItem) {
    setError("");
    setEditingPartner(p);
    setEpName(p.name);
    setEpContact(p.contactPerson);
    setEpPhone(p.phoneE164);
    setEpEmail(p.email);
    setEpTypes(p.supportedServiceTypes);
    setEpNotes(p.notes || "");
  }

  async function handleSaveEditPartner(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPartner) return;
    setError("");
    if (epTypes.length === 0) {
      setError("Select at least one supported service type.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/partners/${editingPartner.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: epName,
          contactPerson: epContact,
          phone: epPhone,
          email: epEmail,
          supportedServiceTypes: epTypes,
          notes: epNotes,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || "Could not update partner company");
        return;
      }
      setEditingPartner(null);
      await loadPartners();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePartner(p: PartnerCompanyItem) {
    if (
      !window.confirm(
        `Delete partner company "${p.name}" and its partner accounts? Past job history is preserved.`
      )
    ) {
      return;
    }
    setError("");
    const res = await fetch(`/api/partners/${p.id}`, { method: "DELETE" });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Could not delete partner company");
      return;
    }
    await loadPartners();
  }

  async function handleSaveEditAdmin(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAdmin) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch(
        `/api/partners/${editingAdmin.partnerId}/admins/${editingAdmin.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName: editingAdmin.fullName,
            email: editingAdmin.email,
            phone: editingAdmin.phone,
            ...(editingAdmin.password.trim()
              ? { password: editingAdmin.password.trim() }
              : {}),
            isActive: editingAdmin.isActive,
          }),
        }
      );
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || "Could not update partner admin");
        return;
      }
      setEditingAdmin(null);
      await loadPartners();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePartnerAdmin(
    partnerId: string,
    adminId: string,
    adminName: string
  ) {
    if (!window.confirm(`Delete Partner Admin "${adminName}"?`)) return;
    setError("");
    const res = await fetch(`/api/partners/${partnerId}/admins/${adminId}`, {
      method: "DELETE",
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Could not delete partner admin");
      return;
    }
    await loadPartners();
  }

  async function handleInviteAdmin(e: React.FormEvent) {
    e.preventDefault();
    if (!invitePartnerId) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/partners/${invitePartnerId}/admins`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: inviteName,
          email: inviteEmail,
          phone: invitePhone || null,
          password: invitePassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to invite partner admin");
        return;
      }
      const pName =
        partners.find((p) => p.id === invitePartnerId)?.name || "Partner";
      setLatestOtpSetup({
        partnerName: pName,
        email: data.user.email,
        phoneE164: data.otpVerification?.phoneE164 || data.user.phoneE164 || "",
      });
      setInvitePartnerId(null);
      setInviteName("");
      setInviteEmail("");
      setInvitePhone("");
      setInvitePassword("");
      await loadPartners();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminShell
      title="Partner Companies & Outsourced Dispatch"
      subtitle="Register subcontractor companies, manage supported Cleaning & AC services, suspend/activate access, and invite Partner Admins"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setShareModal({
                open: true,
                app: "PARTNER",
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-md hover:brightness-110"
          >
            <QrCode className="h-4 w-4" />
            App QR / WhatsApp / SMS
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCreate((v) => !v);
              setError("");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-extrabold text-white shadow-md hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            {showCreate ? "Close Form" : "Register Partner Company"}
          </button>
        </div>
      }
    >
      {({ user }) => (
        <div className="space-y-6">
          {error && (
            <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
              {error}
            </div>
          )}

          {latestOtpSetup && (
            <div className="rounded-3xl border border-emerald-300 bg-emerald-50 p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Partner Admin Invited
                  </span>
                  <h3 className="mt-2 text-sm font-extrabold text-slate-900">
                    Partner Login Ready for {latestOtpSetup.partnerName} (
                    {latestOtpSetup.email})
                  </h3>
                  <p className="mt-1 text-xs text-slate-700">
                    Partner Admins sign in directly at{" "}
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold">
                      /partner/login
                    </code>{" "}
                    with Email &amp; Password (and can reset forgotten passwords via SMS OTP to{" "}
                    <strong className="font-mono">{latestOtpSetup.phoneE164}</strong>).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLatestOtpSetup(null)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-900"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {showCreate && (
            <form
              onSubmit={handleCreatePartner}
              className="rounded-3xl border border-violet-200 bg-white p-6 shadow-lg space-y-5"
            >
              <h2 className="text-base font-extrabold text-slate-900">
                Register New Partner Company
              </h2>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Company Name
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. MetroClean Lanka (Pvt) Ltd"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Primary Contact Person
                  </label>
                  <input
                    required
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="e.g. Ruwan Perera"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Phone Number (+94 / 07X)
                  </label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+94778889900"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Company Email
                  </label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ops@metroclean.lk"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  Supported Service Categories &amp; Types
                </label>
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  {SERVICE_CAPABILITY_OPTIONS.map((grp) => (
                    <div key={grp.group}>
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        {grp.group}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {grp.items.map((cap) => {
                          const checked = supportedTypes.includes(cap);
                          return (
                            <button
                              key={cap}
                              type="button"
                              onClick={() => toggleCapability(cap)}
                              className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                                checked
                                  ? "bg-violet-600 text-white shadow-sm"
                                  : "border border-slate-300 bg-white text-slate-700 hover:border-violet-400"
                              }`}
                            >
                              {cap}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-extrabold text-slate-800">
                  <input
                    type="checkbox"
                    checked={includeInitialAdmin}
                    onChange={(e) => setIncludeInitialAdmin(e.target.checked)}
                    className="rounded border-slate-300 text-violet-600"
                  />
                  Invite Initial Partner Admin Account (TOTP MFA Required)
                </label>

                {includeInitialAdmin && (
                  <div className="mt-3 grid gap-3 rounded-2xl border border-violet-200 bg-violet-50/50 p-4 sm:grid-cols-2 lg:grid-cols-4">
                    <input
                      required
                      placeholder="Partner Admin Full Name"
                      value={adminName}
                      onChange={(e) => setAdminName(e.target.value)}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                    />
                    <input
                      required
                      type="email"
                      placeholder="Admin Email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                    />
                    <input
                      placeholder="Mobile (+94..., optional)"
                      value={adminPhone}
                      onChange={(e) => setAdminPhone(e.target.value)}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                    />
                    <input
                      required
                      type="password"
                      minLength={8}
                      placeholder="Temp Password (8+ chars)"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Internal Notes (optional)
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="SLA notes, region coverage, etc."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || user.role !== "ADMIN"}
                  className="rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow hover:brightness-110 disabled:opacity-50"
                >
                  {busy ? "Registering..." : "Save Partner Company"}
                </button>
              </div>
            </form>
          )}

          {/* Partner Companies Cards */}
          <div className="grid gap-4 lg:grid-cols-2">
            {partners.map((p) => (
              <div
                key={p.id}
                className={`rounded-3xl border bg-white p-5 shadow-sm transition ${
                  p.status === "ACTIVE"
                    ? "border-slate-200"
                    : "border-rose-200 bg-rose-50/40"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                        p.status === "ACTIVE"
                          ? "bg-violet-100 text-violet-700"
                          : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-extrabold text-slate-900">
                          {p.name}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                            p.status === "ACTIVE"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {p.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        {p.contactPerson} · {p.phoneE164} · {p.email}
                      </p>
                    </div>
                  </div>

                  {user.role === "ADMIN" && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditPartnerModal(p)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setInvitePartnerId(p.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        Invite Admin
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePartnerStatus(p)}
                        className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
                          p.status === "ACTIVE"
                            ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                        }`}
                      >
                        {p.status === "ACTIVE" ? (
                          <>
                            <XCircle className="h-3.5 w-3.5" />
                            Suspend
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Activate
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePartner(p)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {p.supportedServiceTypes.map((st) => (
                    <span
                      key={st}
                      className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-[11px] font-bold text-violet-800"
                    >
                      {st}
                    </span>
                  ))}
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 text-center">
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">
                      Partner Admins
                    </p>
                    <p className="text-sm font-extrabold text-slate-900">
                      {p.admins?.length ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">
                      Active Crew
                    </p>
                    <p className="text-sm font-extrabold text-slate-900">
                      {p.workerCount ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">
                      Active Jobs
                    </p>
                    <p className="text-sm font-extrabold text-indigo-700">
                      {p.activeJobCount ?? 0}
                    </p>
                  </div>
                </div>

                {p.admins && p.admins.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                      Partner Admins
                    </p>
                    {p.admins.map((a) => (
                      <div
                        key={a.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-1.5 text-xs"
                      >
                        <span className="font-bold text-slate-800">
                          {a.fullName}{" "}
                          <span className="font-normal text-slate-500">
                            ({a.email})
                          </span>
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700">
                            <KeyRound className="h-3 w-3" />
                            {a.phoneE164 || "Password Login"}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setShareModal({
                                open: true,
                                app: "PARTNER",
                                name: a.fullName,
                                phone: a.phoneE164 || p.phoneE164 || "",
                                email: a.email || "",
                                companyName: p.name,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                          >
                            <QrCode className="h-3 w-3" />
                            QR / Send
                          </button>
                          {user.role === "ADMIN" && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingAdmin({
                                    partnerId: p.id,
                                    id: a.id,
                                    fullName: a.fullName,
                                    email: a.email || "",
                                    phone: a.phoneE164 || "",
                                    password: "",
                                    isActive: a.isActive,
                                  })
                                }
                                className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDeletePartnerAdmin(
                                    p.id,
                                    a.id,
                                    a.fullName
                                  )
                                }
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {editingPartner && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <form
                onSubmit={handleSaveEditPartner}
                className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4"
              >
                <h3 className="text-base font-extrabold text-slate-900">
                  Edit Partner Company: {editingPartner.name}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    required
                    placeholder="Company Name"
                    value={epName}
                    onChange={(e) => setEpName(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                  <input
                    required
                    placeholder="Contact Person"
                    value={epContact}
                    onChange={(e) => setEpContact(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                  <input
                    required
                    placeholder="Phone (+94...)"
                    value={epPhone}
                    onChange={(e) => setEpPhone(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                  <input
                    required
                    type="email"
                    placeholder="Email"
                    value={epEmail}
                    onChange={(e) => setEpEmail(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-slate-700">
                    Supported Service Types
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {SERVICE_CAPABILITY_OPTIONS.flatMap((g) => g.items).map(
                      (cap) => {
                        const on = epTypes.includes(cap);
                        return (
                          <button
                            key={cap}
                            type="button"
                            onClick={() =>
                              setEpTypes((prev) =>
                                on
                                  ? prev.filter((x) => x !== cap)
                                  : [...prev, cap]
                              )
                            }
                            className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                              on
                                ? "bg-violet-600 text-white"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {cap}
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
                <textarea
                  rows={2}
                  placeholder="Notes"
                  value={epNotes}
                  onChange={(e) => setEpNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPartner(null)}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl bg-violet-600 px-5 py-2 text-xs font-extrabold text-white"
                  >
                    {busy ? "Saving..." : "Save Company"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {editingAdmin && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <form
                onSubmit={handleSaveEditAdmin}
                className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4"
              >
                <h3 className="text-base font-extrabold text-slate-900">
                  Edit Partner Admin
                </h3>
                <input
                  required
                  placeholder="Full Name"
                  value={editingAdmin.fullName}
                  onChange={(e) =>
                    setEditingAdmin({ ...editingAdmin, fullName: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                />
                <input
                  required
                  type="email"
                  placeholder="Email Address"
                  value={editingAdmin.email}
                  onChange={(e) =>
                    setEditingAdmin({ ...editingAdmin, email: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                />
                <input
                  placeholder="Mobile Number (+94...)"
                  value={editingAdmin.phone}
                  onChange={(e) =>
                    setEditingAdmin({ ...editingAdmin, phone: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                />
                <input
                  type="password"
                  minLength={8}
                  placeholder="New Password (optional, min 8 chars)"
                  value={editingAdmin.password}
                  onChange={(e) =>
                    setEditingAdmin({ ...editingAdmin, password: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={editingAdmin.isActive}
                    onChange={(e) =>
                      setEditingAdmin({
                        ...editingAdmin,
                        isActive: e.target.checked,
                      })
                    }
                  />
                  Partner Admin Active
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingAdmin(null)}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl bg-violet-600 px-5 py-2 text-xs font-extrabold text-white"
                  >
                    {busy ? "Saving..." : "Save Admin"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {invitePartnerId && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <form
                onSubmit={handleInviteAdmin}
                className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4"
              >
                <h3 className="text-base font-extrabold text-slate-900">
                  Invite Additional Partner Admin
                </h3>
                <input
                  required
                  placeholder="Full Name"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                />
                <input
                  required
                  type="email"
                  placeholder="Email Address"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                />
                <input
                  placeholder="Mobile Number (+94..., optional)"
                  value={invitePhone}
                  onChange={(e) => setInvitePhone(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                />
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="Temporary Password (8+ chars)"
                  value={invitePassword}
                  onChange={(e) => setInvitePassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setInvitePartnerId(null)}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl bg-violet-600 px-5 py-2 text-xs font-extrabold text-white"
                  >
                    {busy ? "Inviting..." : "Create Partner Admin"}
                  </button>
                </div>
              </form>
            </div>
          )}

          <ShareAppAccessModal
            open={shareModal.open}
            onClose={() => setShareModal((s) => ({ ...s, open: false }))}
            initialApp={shareModal.app}
            allowSwitchApp={true}
            realm="office"
            recipientName={shareModal.name}
            recipientPhone={shareModal.phone}
            recipientEmail={shareModal.email}
            companyName={shareModal.companyName}
          />
        </div>
      )}
    </AdminShell>
  );
}
