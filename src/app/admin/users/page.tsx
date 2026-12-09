"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  History,
  Pencil,
  Phone,
  Plus,
  QrCode,
  Search,
  Shield,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  ShareAppAccessModal,
  ShareAppTarget,
} from "@/components/ShareAppAccessModal";
import { JobStatusBadge, JobTypeBadge } from "@/components/ui-badges";
import { HydratedJob } from "@/lib/queries";
import { UserRole } from "@/lib/types";

interface UserItem {
  id: string;
  email: string | null;
  phoneE164: string | null;
  fullName: string;
  role: UserRole;
  avatarColor: string;
  skills: string[];
  mfaEnabled: boolean;
  isActive: boolean;
  completedJobsCount: number;
}

export default function UsersAndStaffPage() {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<UserRole>("CLEANER");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [totpProvisioned, setTotpProvisioned] = useState<{
    secret: string;
    uri: string;
    fullName: string;
  } | null>(null);
  const [error, setError] = useState("");

  // Worker Searchable History Drawer
  const [selectedWorker, setSelectedWorker] = useState<UserItem | null>(null);
  const [historySearch, setHistorySearch] = useState("");
  const [workerHistory, setWorkerHistory] = useState<HydratedJob[]>([]);

  // Super Admin Edit User / Technician Modal
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editSkills, setEditSkills] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  // Share App QR / WhatsApp / SMS Modal
  const [shareModal, setShareModal] = useState<{
    open: boolean;
    app: ShareAppTarget;
    name?: string;
    phone?: string;
    email?: string;
  }>({ open: false, app: "TECHNICIAN" });

  const loadUsers = useCallback(async () => {
    const res = await fetch("/api/users", { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setUsers(d.users ?? []);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const loadWorkerHistory = useCallback(
    async (workerId: string, q: string) => {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("search", q.trim());
      const res = await fetch(`/api/users/${workerId}?${sp.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const d = await res.json();
        setWorkerHistory(d.history ?? []);
      }
    },
    []
  );

  useEffect(() => {
    if (selectedWorker) {
      loadWorkerHistory(selectedWorker.id, historySearch);
    }
  }, [selectedWorker, historySearch, loadWorkerHistory]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setTotpProvisioned(null);
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName,
        role,
        phone,
        email,
        password,
        skills: skillsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Could not create user");
      return;
    }
    if (d.totpProvisioning) {
      setTotpProvisioned({
        ...d.totpProvisioning,
        fullName: d.user.fullName,
      });
    }
    setFullName("");
    setPhone("");
    setEmail("");
    setPassword("");
    setSkillsText("");
    setShowAdd(false);
    await loadUsers();
  }

  async function handleRemoveMfa(userId: string) {
    setError("");
    const res = await fetch(`/api/users/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mfaEnabled: false }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Could not remove MFA");
      return;
    }
    await loadUsers();
  }

  function openEditUserModal(u: UserItem) {
    setError("");
    setEditingUser(u);
    setEditName(u.fullName);
    setEditPhone(u.phoneE164 || "");
    setEditEmail(u.email || "");
    setEditPassword("");
    setEditSkills((u.skills ?? []).join(", "));
    setEditActive(u.isActive);
  }

  async function handleSaveEditUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setError("");
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/users/${editingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: editName,
          phone: editPhone || undefined,
          email: editEmail || undefined,
          ...(editPassword.trim() ? { password: editPassword.trim() } : {}),
          skills: editSkills
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          isActive: editActive,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || "Could not update user");
        return;
      }
      setEditingUser(null);
      await loadUsers();
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteUser(u: UserItem) {
    if (
      !window.confirm(
        `Delete ${u.role} "${u.fullName}" permanently? Active sessions and open assignments will be removed.`
      )
    ) {
      return;
    }
    setError("");
    const res = await fetch(`/api/users/${u.id}`, { method: "DELETE" });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Could not delete user");
      return;
    }
    await loadUsers();
  }

  return (
    <AdminShell
      title="Staff & Office Users"
      subtitle="Pre-register Sri Lankan mobile numbers for Text.lk SMS OTP field login, manage MFA office staff, and search worker history"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setShareModal({
                open: true,
                app: "TECHNICIAN",
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-2 text-xs font-extrabold text-white shadow hover:brightness-110"
          >
            <QrCode className="h-4 w-4" />
            App QR / WhatsApp / SMS
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 px-4 py-2 text-xs font-extrabold text-white shadow"
          >
            <Plus className="h-4 w-4" />
            Register User / Staff
          </button>
        </div>
      }
    >
      {({ user: currentUser }) => (
        <div className="space-y-6">
          {error && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          {totpProvisioned && (
            <div className="rounded-3xl border border-emerald-300 bg-emerald-50 p-5 text-xs text-emerald-950">
              <p className="font-extrabold">
                Office MFA Secret Provisioned for {totpProvisioned.fullName}:
              </p>
              <p className="mt-1 font-mono text-sm font-bold">
                Secret: {totpProvisioned.secret}
              </p>
              <p className="mt-1 break-all font-mono text-[11px] text-emerald-800">
                URI: {totpProvisioned.uri}
              </p>
            </div>
          )}

          {showAdd && (
            <form
              onSubmit={handleCreateUser}
              className="rounded-3xl border border-pink-200 bg-white p-5 shadow-md space-y-3"
            >
              <h3 className="text-sm font-extrabold text-slate-900">
                Register Field Worker (SMS OTP) or Office Account (Password + MFA)
              </h3>
              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  required
                  placeholder="Full Name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                >
                  <option value="CLEANER">Cleaner (SMS OTP /app)</option>
                  <option value="TECHNICIAN">
                    AC Technician (SMS OTP /app)
                  </option>
                  <option value="DISPATCHER">
                    Dispatcher (Password + MFA /admin)
                  </option>
                  <option value="ADMIN">Admin (Password + MFA /admin)</option>
                </select>

                {role === "CLEANER" || role === "TECHNICIAN" ? (
                  <>
                    <input
                      required
                      placeholder="Sri Lankan Mobile (e.g. +94771234567)"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                    <input
                      placeholder="Skills (comma-separated)"
                      value={skillsText}
                      onChange={(e) => setSkillsText(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                    <input
                      type="password"
                      minLength={6}
                      placeholder="Login Password (optional, 6+ chars)"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </>
                ) : (
                  <>
                    <input
                      required
                      type="email"
                      placeholder="Office Email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                    <input
                      required
                      type="password"
                      minLength={8}
                      placeholder="Initial Password (min 8 chars)"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                    <input
                      placeholder="Mobile for Forgot-Password OTP (e.g. 077...)"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
                    />
                  </>
                )}
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={currentUser.role !== "ADMIN"}
                  className="rounded-xl bg-rose-600 px-5 py-2 text-xs font-extrabold text-white disabled:opacity-50"
                >
                  Create Account
                </button>
              </div>
            </form>
          )}

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {users.map((u) => (
              <div
                key={u.id}
                className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-11 w-11 items-center justify-center rounded-2xl text-sm font-extrabold text-white shadow"
                      style={{ backgroundColor: u.avatarColor }}
                    >
                      {u.fullName
                        .split(" ")
                        .map((n) => n[0])
                        .join("")
                        .slice(0, 2)}
                    </div>
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {u.fullName}
                      </h3>
                      <span className="inline-block rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-extrabold text-indigo-800">
                        {u.role}
                      </span>
                    </div>
                  </div>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                    {u.completedJobsCount} Completed
                  </span>
                </div>

                <div className="mt-4 space-y-1 text-xs text-slate-600">
                  {u.phoneE164 && (
                    <p className="flex items-center gap-1.5 font-mono">
                      <Phone className="h-3.5 w-3.5 text-emerald-600" />
                      {u.phoneE164} (SMS OTP Enabled)
                    </p>
                  )}
                  {u.email && (
                    <p className="flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5 text-indigo-600" />
                      {u.email}{" "}
                      {u.mfaEnabled ? (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          MFA Active
                        </span>
                      ) : (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                          Password Login
                        </span>
                      )}
                    </p>
                  )}
                </div>

                {(u.role === "ADMIN" || u.role === "DISPATCHER") &&
                  u.mfaEnabled &&
                  currentUser.role === "ADMIN" && (
                    <div className="mt-4 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemoveMfa(u.id)}
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                      >
                        Remove MFA
                      </button>
                    </div>
                  )}

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                  {(u.role === "CLEANER" || u.role === "TECHNICIAN") && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setShareModal({
                            open: true,
                            app: "TECHNICIAN",
                            name: u.fullName,
                            phone: u.phoneE164 ?? "",
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        QR / Send
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedWorker(u);
                          setHistorySearch("");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                      >
                        <History className="h-3.5 w-3.5" />
                        History
                      </button>
                    </>
                  )}
                  {currentUser.role === "ADMIN" && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditUserModal(u)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {currentUser.id !== u.id && (
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          {editingUser && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <form
                onSubmit={handleSaveEditUser}
                className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="text-base font-extrabold text-slate-900">
                    Edit {editingUser.role}: {editingUser.fullName}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="space-y-3">
                  <input
                    required
                    placeholder="Full Name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                  <input
                    placeholder="Sri Lankan Mobile (+9477...)"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                  {(editingUser.role === "ADMIN" ||
                    editingUser.role === "DISPATCHER" ||
                    editingUser.email) && (
                    <input
                      type="email"
                      placeholder="Email Address"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                  )}
                  <input
                    type="password"
                    minLength={6}
                    placeholder="New Password (optional, leave blank to keep)"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Skills (comma-separated)"
                    value={editSkills}
                    onChange={(e) => setEditSkills(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={editActive}
                      onChange={(e) => setEditActive(e.target.checked)}
                    />
                    Account Active
                  </label>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white"
                  >
                    {savingEdit ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {selectedWorker && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-5 w-5 text-emerald-600" />
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        {selectedWorker.fullName} · Work History
                      </h3>
                      <p className="text-xs text-slate-500">
                        {selectedWorker.role} · {selectedWorker.phoneE164}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedWorker(null)}
                    className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="relative mt-4">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search jobs by code, title, site, customer, or notes..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs"
                  />
                </div>

                <div className="mt-4 space-y-2.5">
                  {workerHistory.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      No matching work history records found.
                    </p>
                  ) : (
                    workerHistory.map((job) => (
                      <div
                        key={job.id}
                        className="rounded-2xl border border-slate-200 p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-500">
                              {job.jobCode}
                            </span>
                            <JobTypeBadge type={job.jobType} />
                            <JobStatusBadge status={job.status} />
                          </div>
                          <span className="font-bold text-indigo-700">
                            {job.dateColombo} · {job.startTimeColombo}–
                            {job.endTimeColombo}
                          </span>
                        </div>
                        <p className="mt-1 font-extrabold text-slate-900">
                          {job.title}
                        </p>
                        <p className="text-slate-600">
                          {job.customerName} — {job.siteName}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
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
          />
        </div>
      )}
    </AdminShell>
  );
}
