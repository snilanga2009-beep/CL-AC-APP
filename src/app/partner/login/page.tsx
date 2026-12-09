"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  MessageSquareCode,
  Phone,
  ShieldCheck,
} from "lucide-react";
import { InstallPwaButton } from "@/components/InstallPwaButton";

type PartnerAuthStep = "CREDENTIALS" | "FORGOT_REQUEST" | "FORGOT_VERIFY";

export default function PartnerPortalLoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<PartnerAuthStep>("CREDENTIALS");
  const [email, setEmail] = useState("partners@metroclean.lk");
  const [password, setPassword] = useState("Partner@2026!");

  // Forgot Password via Mobile Phone + SMS OTP
  const [resetIdentifier, setResetIdentifier] = useState("+94776001122");
  const [resetMaskedPhone, setResetMaskedPhone] = useState("");
  const [resetOtpCode, setResetOtpCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mockResetOtp, setMockResetOtp] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/office/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign-in failed");
        return;
      }

      if (data.user?.role !== "PARTNER_ADMIN") {
        setError(
          "Main office users should sign in at /admin/login. This portal is for Partner Admins."
        );
        return;
      }

      router.replace("/partner");
    } catch {
      setError("Network error verifying credentials");
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestResetOtp(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setMockResetOtp(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/office/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: resetIdentifier }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not send password reset SMS OTP");
        return;
      }
      setResetMaskedPhone(data.maskedPhone || data.phoneE164);
      setStep("FORGOT_VERIFY");

      if (data.phoneE164) {
        try {
          const sb = await fetch(
            `/api/dev/sandbox?phone=${encodeURIComponent(data.phoneE164)}`,
            { cache: "no-store" }
          );
          if (sb.ok) {
            const sbd = await sb.json();
            if (sbd.available && sbd.messages?.[0]?.otpCode) {
              setMockResetOtp(String(sbd.messages[0].otpCode));
            }
          }
        } catch {
          // ignore in live Text.lk mode
        }
      }
    } catch {
      setError("Network error requesting password reset SMS OTP");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/office/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: resetIdentifier,
          code: resetOtpCode,
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Password reset failed");
        return;
      }
      if (data.email) setEmail(data.email);
      setPassword(newPassword);
      setResetOtpCode("");
      setNewPassword("");
      setConfirmPassword("");
      setMockResetOtp(null);
      setSuccessMsg("Password updated via SMS OTP! Sign in with your new password.");
      setStep("CREDENTIALS");
    } catch {
      setError("Connection error resetting password");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-violet-950 to-indigo-950 px-4 py-10 text-white">
      <div className="mx-auto max-w-md">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-tr from-violet-400 to-cyan-400 text-slate-950 shadow-lg">
              <Building2 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">Partner Portal PWA</h1>
              <p className="text-[11px] text-violet-200">
                Restricted Contractor Dispatch &amp; Crew Control
              </p>
            </div>
          </Link>
          <span className="rounded-full border border-indigo-400/30 bg-indigo-500/20 px-2.5 py-1 text-[11px] font-bold text-indigo-200">
            Partner Access
          </span>
        </div>

        <div className="mt-8 rounded-3xl border border-white/15 bg-white p-6 text-slate-900 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
              {step === "CREDENTIALS" ? (
                <ShieldCheck className="h-6 w-6" />
              ) : (
                <Phone className="h-6 w-6" />
              )}
            </div>
            <div>
              <h2 className="text-lg font-extrabold">
                {step === "CREDENTIALS"
                  ? "Partner Admin Sign In"
                  : "Forgot Password (Mobile OTP)"}
              </h2>
              <p className="text-xs text-slate-500">
                {step === "CREDENTIALS"
                  ? "Sign in directly with email and password"
                  : step === "FORGOT_REQUEST"
                  ? "Enter your registered phone number to receive an OTP"
                  : `Enter the SMS OTP sent to ${resetMaskedPhone}`}
              </p>
            </div>
          </div>

          {successMsg && (
            <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          {step === "CREDENTIALS" && (
            <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Partner Admin Email
                </label>
                <div className="relative mt-1">
                  <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm font-semibold"
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetIdentifier("");
                      setError("");
                      setSuccessMsg("");
                      setStep("FORGOT_REQUEST");
                    }}
                    className="text-xs font-bold text-violet-700 hover:underline"
                  >
                    Forgot Password (Phone OTP)?
                  </button>
                </div>
                <div className="relative mt-1">
                  <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <input
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm font-semibold"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 py-3.5 text-sm font-extrabold text-white shadow-lg hover:brightness-110 disabled:opacity-50"
              >
                {busy ? "Signing In..." : "Sign In to Partner Portal →"}
              </button>
              <div className="flex justify-between text-xs pt-2">
                <Link href="/work/login" className="font-bold text-emerald-700">
                  Worker OTP Login (/work)
                </Link>
                <Link href="/admin/login" className="font-bold text-slate-500">
                  Main Office Login
                </Link>
              </div>
            </form>
          )}

          {step === "FORGOT_REQUEST" && (
            <form onSubmit={handleRequestResetOtp} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Registered Mobile Phone Number (or Email)
                </label>
                <input
                  type="text"
                  required
                  placeholder="0776001122 or +94776001122"
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 py-3.5 text-sm font-extrabold text-white shadow-lg hover:brightness-110 disabled:opacity-50"
              >
                {busy ? "Sending SMS OTP..." : "Send OTP Code to Phone →"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep("CREDENTIALS");
                  setError("");
                }}
                className="w-full py-2 text-xs font-bold text-slate-500 hover:text-slate-800"
              >
                ← Back to Sign In
              </button>
            </form>
          )}

          {step === "FORGOT_VERIFY" && (
            <form onSubmit={handleConfirmResetPassword} className="mt-5 space-y-4">
              {mockResetOtp && (
                <div className="flex items-center justify-between rounded-2xl border border-violet-200 bg-violet-50 p-3 text-xs text-violet-950">
                  <span className="flex items-center gap-1.5">
                    <MessageSquareCode className="h-4 w-4 text-violet-600" />
                    Mock SMS OTP:{" "}
                    <strong className="font-mono text-sm">{mockResetOtp}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setResetOtpCode(mockResetOtp)}
                    className="rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Fill
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700">
                  6-Digit SMS OTP Code
                </label>
                <div className="relative mt-1">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    placeholder="000000"
                    value={resetOtpCode}
                    onChange={(e) =>
                      setResetOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    className="w-full rounded-xl border border-slate-300 py-2.5 text-center font-mono text-xl font-extrabold tracking-[0.35em]"
                  />
                </div>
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
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold"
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
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>

              <button
                type="submit"
                disabled={busy || resetOtpCode.length !== 6}
                className="w-full rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 py-3.5 text-sm font-extrabold text-white shadow-lg disabled:opacity-50"
              >
                {busy ? "Saving New Password..." : "Verify OTP & Save New Password"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep("CREDENTIALS");
                  setError("");
                }}
                className="w-full py-2 text-xs font-bold text-slate-500 hover:text-slate-800"
              >
                ← Cancel &amp; Back to Sign In
              </button>
            </form>
          )}
        </div>

        <div className="mt-4 flex justify-center">
          <InstallPwaButton
            appName="CLS Partner App"
            label="Add Partner App to Mobile Screen"
          />
        </div>
      </div>
    </div>
  );
}
