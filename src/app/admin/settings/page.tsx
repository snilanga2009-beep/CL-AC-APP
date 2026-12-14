"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AirVent,
  CheckCircle2,
  KeyRound,
  MessageSquare,
  Plus,
  Send,
  ShieldOff,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { BrandingSettingsCard } from "@/components/admin/BrandingSettingsCard";
import { BackupRestoreCard } from "@/components/admin/BackupRestoreCard";
import { useServiceTypes } from "@/hooks/useServiceTypes";
import { JobType } from "@/lib/types";

interface SmsSettingsState {
  smsProvider: "mock" | "textlk";
  textlkApiUrl: string;
  textlkSenderId: string;
  hasTextlkToken: boolean;
  maskedTextlkToken: string | null;
  tokenSource: "database" | "env" | "none";
  requireOfficeMfa: boolean;
  updatedAtIso: string | null;
}

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<SmsSettingsState | null>(null);
  const [smsProvider, setSmsProvider] = useState<"mock" | "textlk">("mock");
  const [textlkApiUrl, setTextlkApiUrl] = useState(
    "https://app.text.lk/api/v3/sms/send"
  );
  const [textlkSenderId, setTextlkSenderId] = useState("CLSService");
  const [textlkApiToken, setTextlkApiToken] = useState("");
  const [requireOfficeMfa, setRequireOfficeMfa] = useState(false);

  // Test SMS box
  const [testPhone, setTestPhone] = useState("0771112233");
  const [testMessage, setTestMessage] = useState(
    "Ceylon Spark & Cool: Text.lk SMS gateway test message."
  );

  // Change Password box (Admin & Dispatcher)
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Custom Service Types Manager
  const {
    cleaningTypes,
    acPreventiveTypes,
    acRepairTypes,
    customItems,
    addServiceType,
    deleteServiceType,
  } = useServiceTypes();
  const [newServiceJobType, setNewServiceJobType] =
    useState<JobType>("CLEANING");
  const [newServiceName, setNewServiceName] = useState("");
  const [addingServiceType, setAddingServiceType] = useState(false);

  const [savingSettings, setSavingSettings] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadSettings = useCallback(async () => {
    const res = await fetch("/api/settings/sms", { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      const s = d.settings as SmsSettingsState;
      setSettings(s);
      setSmsProvider(s.smsProvider);
      setTextlkApiUrl(s.textlkApiUrl);
      setTextlkSenderId(s.textlkSenderId);
      setRequireOfficeMfa(s.requireOfficeMfa);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function handleSaveGatewaySettings(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setSavingSettings(true);
    try {
      const res = await fetch("/api/settings/sms", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          smsProvider,
          textlkApiUrl,
          textlkSenderId,
          requireOfficeMfa,
          ...(textlkApiToken.trim() ? { textlkApiToken: textlkApiToken.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: data.error || "Failed to save settings" });
        return;
      }
      setSettings(data.settings);
      setTextlkApiToken("");
      setNotice({
        type: "ok",
        text: `Saved! SMS Provider: ${data.settings.smsProvider.toUpperCase()} · Office MFA: ${
          data.settings.requireOfficeMfa ? "Required" : "Removed (Password Login)"
        }`,
      });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleClearToken() {
    setNotice(null);
    const res = await fetch("/api/settings/sms", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clearTextlkToken: true }),
    });
    const data = await res.json();
    if (res.ok) {
      setSettings(data.settings);
      setNotice({ type: "ok", text: "Cleared saved Text.lk Bearer token." });
    }
  }

  async function handleSendTestSms(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setSendingTest(true);
    try {
      const res = await fetch("/api/settings/sms/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: testPhone, message: testMessage }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({
          type: "err",
          text: data.error || "SMS gateway test failed",
        });
        return;
      }
      setNotice({
        type: "ok",
        text: `Test SMS dispatched via ${data.provider.toUpperCase()} to ${data.phoneE164}!`,
      });
    } finally {
      setSendingTest(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (newPassword !== confirmPassword) {
      setNotice({
        type: "err",
        text: "New password and confirmation do not match.",
      });
      return;
    }
    setChangingPw(true);
    try {
      const res = await fetch("/api/auth/office/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({
          type: "err",
          text: data.error || "Could not change password",
        });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice({
        type: "ok",
        text: "Your password has been changed successfully!",
      });
    } finally {
      setChangingPw(false);
    }
  }

  return (
    <AdminShell
      title="System Settings, Branding, Backup & Security"
      subtitle="Manage Business Name, Logo, Admin Login Background, Database Backup & Restore, SMS Gateway, and Service Types"
    >
      {({ user }) => (
        <div className="space-y-6">
          {notice && (
            <div
              className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-bold ${
                notice.type === "ok"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-rose-300 bg-rose-50 text-rose-800"
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{notice.text}</span>
            </div>
          )}

          {user.role === "ADMIN" && (
            <>
              <BrandingSettingsCard onNotice={setNotice} />
              <BackupRestoreCard onNotice={setNotice} />
            </>
          )}

          <div className="grid gap-6 xl:grid-cols-2">
            {/* 1. Text.lk SMS Gateway API Settings (Admin Only) */}
            {user.role === "ADMIN" && (
              <div className="space-y-6">
                <form
                  onSubmit={handleSaveGatewaySettings}
                  className="rounded-3xl border border-indigo-200 bg-white p-6 shadow-sm space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-600 text-white shadow">
                        <MessageSquare className="h-5 w-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-extrabold text-slate-900">
                          Text.lk SMS Gateway Settings
                        </h2>
                        <p className="text-xs text-slate-500">
                          Used for Field Staff SMS OTP &amp; Admin Forgot-Password OTP
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                        smsProvider === "textlk"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {smsProvider === "textlk" ? "Text.lk Live" : "Mock Mode"}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      SMS Provider Mode
                    </label>
                    <div className="mt-1.5 grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setSmsProvider("textlk")}
                        className={`rounded-2xl border-2 p-3 text-left text-xs font-extrabold transition ${
                          smsProvider === "textlk"
                            ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                            : "border-slate-200 bg-slate-50 text-slate-700"
                        }`}
                      >
                        Text.lk Gateway (Live)
                        <span className="mt-0.5 block font-normal text-slate-500">
                          Sends real SMS via app.text.lk
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSmsProvider("mock")}
                        className={`rounded-2xl border-2 p-3 text-left text-xs font-extrabold transition ${
                          smsProvider === "mock"
                            ? "border-amber-500 bg-amber-50 text-amber-950"
                            : "border-slate-200 bg-slate-50 text-slate-700"
                        }`}
                      >
                        Mock SMS (Local Dev)
                        <span className="mt-0.5 block font-normal text-slate-500">
                          No credits spent; in-app preview
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Text.lk API Endpoint URL
                      </label>
                      <input
                        type="url"
                        required
                        value={textlkApiUrl}
                        onChange={(e) => setTextlkApiUrl(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        Approved Sender ID (max 11 chars)
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={32}
                        placeholder="e.g. CeylonSpark or TextLKDemo"
                        value={textlkSenderId}
                        onChange={(e) => setTextlkSenderId(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-bold text-slate-700">
                        Text.lk API Bearer Token (Encrypted at Rest)
                      </label>
                      {settings?.hasTextlkToken && (
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="font-mono font-bold text-emerald-700">
                            Saved ({settings.maskedTextlkToken})
                          </span>
                          {settings.tokenSource === "database" && (
                            <button
                              type="button"
                              onClick={handleClearToken}
                              className="font-bold text-rose-600 hover:underline"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <input
                      type="password"
                      placeholder={
                        settings?.hasTextlkToken
                          ? "Leave blank to keep saved Bearer token, or paste new token"
                          : "Paste your Text.lk OAuth 2.0 API Bearer Token"
                      }
                      value={textlkApiToken}
                      onChange={(e) => setTextlkApiToken(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>

                  {/* Office MFA Removal / Toggle */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        {requireOfficeMfa ? (
                          <ShieldCheck className="h-5 w-5 text-indigo-600" />
                        ) : (
                          <ShieldOff className="h-5 w-5 text-emerald-600" />
                        )}
                        <div>
                          <p className="text-xs font-extrabold text-slate-900">
                            Office Login MFA (TOTP Authenticator)
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {requireOfficeMfa
                              ? "Enabled: Admins & Dispatchers must enter a TOTP code"
                              : "Removed: Admins & Dispatchers sign in directly with Email + Password"}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRequireOfficeMfa((v) => !v)}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-extrabold ${
                          requireOfficeMfa
                            ? "bg-rose-600 text-white"
                            : "bg-emerald-600 text-white"
                        }`}
                      >
                        {requireOfficeMfa ? "Remove MFA" : "MFA Removed ✓"}
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
                    >
                      {savingSettings
                        ? "Saving Settings..."
                        : "Save Gateway & Security Settings"}
                    </button>
                  </div>
                </form>

                {/* Send Test SMS Card */}
                <form
                  onSubmit={handleSendTestSms}
                  className="rounded-3xl border border-emerald-200 bg-white p-6 shadow-sm space-y-3"
                >
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Test Text.lk / SMS Gateway Delivery
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <input
                      required
                      placeholder="077XXXXXXX or +9477..."
                      value={testPhone}
                      onChange={(e) => setTestPhone(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
                    />
                    <input
                      required
                      placeholder="Test SMS message"
                      value={testMessage}
                      onChange={(e) => setTestMessage(e.target.value)}
                      className="sm:col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={sendingTest}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {sendingTest ? "Sending..." : "Send Test SMS"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* 2. Change Password Card (Both Admin & Dispatcher) */}
            <div>
              <form
                onSubmit={handleChangePassword}
                className="rounded-3xl border border-amber-200 bg-white p-6 shadow-sm space-y-4"
              >
                <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Change My Password
                    </h2>
                    <p className="text-xs text-slate-500">
                      Signed in as {user.email} ({user.role})
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Current Password
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    New Password (min 8 characters)
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={changingPw}
                    className="rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
                  >
                    {changingPw ? "Updating..." : "Update Password"}
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Custom Service Types Manager (Cleaning & AC Preventive / Repair) */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Sparkles className="h-5 w-5 text-emerald-600" />
                Service Types Catalog (Cleaning &amp; AC Services)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Manually add new Cleaning or AC Service Types here. Added types
                immediately appear across Manual Jobs, Recurring Plans,
                Calendar, Partner Companies, and Reports.
              </p>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setNotice(null);
                setAddingServiceType(true);
                try {
                  const res = await addServiceType(
                    newServiceJobType,
                    newServiceName
                  );
                  if (!res.ok) {
                    setNotice({
                      type: "err",
                      text: res.error || "Could not add service type",
                    });
                    return;
                  }
                  setNewServiceName("");
                  setNotice({
                    type: "ok",
                    text: `Added "${res.name}" to ${
                      newServiceJobType === "CLEANING"
                        ? "Cleaning Service Types"
                        : newServiceJobType === "AC_PREVENTIVE"
                        ? "AC Preventive Service Types"
                        : "AC Repair Service Types"
                    }.`,
                  });
                } finally {
                  setAddingServiceType(false);
                }
              }}
              className="grid gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 sm:grid-cols-[220px_1fr_auto]"
            >
              <select
                value={newServiceJobType}
                onChange={(e) =>
                  setNewServiceJobType(e.target.value as JobType)
                }
                className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-extrabold text-slate-800"
              >
                <option value="CLEANING">Cleaning Service Type</option>
                <option value="AC_PREVENTIVE">AC Preventive Service Type</option>
                <option value="AC_REPAIR">AC Repair Service Type</option>
              </select>
              <input
                required
                minLength={2}
                maxLength={80}
                value={newServiceName}
                onChange={(e) => setNewServiceName(e.target.value)}
                placeholder={
                  newServiceJobType === "CLEANING"
                    ? "e.g. Sofa & Carpet Shampooing, Post-Construction Cleaning"
                    : newServiceJobType === "AC_PREVENTIVE"
                    ? "e.g. Chiller Chemical Wash, AHU Coil Maintenance"
                    : "e.g. Duct Insulation Replacement, Thermostat Repair"
                }
                className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold"
              />
              <button
                type="submit"
                disabled={addingServiceType || newServiceName.trim().length < 2}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs font-extrabold text-white shadow hover:brightness-110 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {addingServiceType ? "Adding..." : "Add Service Type"}
              </button>
            </form>

            <div className="grid gap-4 lg:grid-cols-3">
              {[
                {
                  title: "Cleaning Service Types",
                  jobType: "CLEANING" as JobType,
                  items: cleaningTypes,
                  badge: "border-emerald-200 bg-emerald-50 text-emerald-900",
                },
                {
                  title: "AC Preventive Service Types",
                  jobType: "AC_PREVENTIVE" as JobType,
                  items: acPreventiveTypes,
                  badge: "border-sky-200 bg-sky-50 text-sky-900",
                },
                {
                  title: "AC Repair Service Types",
                  jobType: "AC_REPAIR" as JobType,
                  items: acRepairTypes,
                  badge: "border-rose-200 bg-rose-50 text-rose-900",
                },
              ].map((grp) => (
                <div
                  key={grp.jobType}
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5"
                >
                  <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    {grp.jobType === "CLEANING" ? (
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <AirVent className="h-3.5 w-3.5 text-sky-600" />
                    )}
                    {grp.title} ({grp.items.length})
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {grp.items.map((st) => {
                      const custom = customItems.find(
                        (c) => c.jobType === grp.jobType && c.name === st
                      );
                      return (
                        <span
                          key={st}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold ${grp.badge}`}
                        >
                          {st}
                          {custom && user.role === "ADMIN" && (
                            <button
                              type="button"
                              title="Delete custom service type"
                              onClick={async () => {
                                const del = await deleteServiceType(custom.id);
                                if (!del.ok) {
                                  setNotice({
                                    type: "err",
                                    text: del.error || "Failed to delete",
                                  });
                                } else {
                                  setNotice({
                                    type: "ok",
                                    text: `Removed custom service type "${st}".`,
                                  });
                                }
                              }}
                              className="rounded p-0.5 text-rose-600 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
