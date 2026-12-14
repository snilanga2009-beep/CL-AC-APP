"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  MessageSquareCode,
  Phone,
  ShieldCheck,
  Sparkles,
  Wand2,
} from "lucide-react";
import { useBranding } from "@/hooks/useBranding";

type LoginMode = "CREDENTIALS" | "MFA" | "FORGOT_REQUEST" | "FORGOT_VERIFY";

export default function AdminLoginPage() {
  const router = useRouter();
  const { branding } = useBranding();
  const [step, setStep] = useState<LoginMode>("CREDENTIALS");
  const [email, setEmail] = useState("admin@ceylonspark.lk");
  const [password, setPassword] = useState("Admin@2026!");
  const [mfaToken, setMfaToken] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [roleLabel, setRoleLabel] = useState("");

  // Forgot Password SMS OTP state
  const [resetIdentifier, setResetIdentifier] = useState("admin@ceylonspark.lk");
  const [resetMaskedPhone, setResetMaskedPhone] = useState("");
  const [resetOtpCode, setResetOtpCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mockResetOtp, setMockResetOtp] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  async function handleCredentialsSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setLoading(true);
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
      if (data.otpRequired) {
        router.push("/partner/login");
        return;
      }
      if (data.mfaRequired) {
        setMfaToken(data.mfaToken);
        setRoleLabel(data.role);
        setStep("MFA");
        return;
      }
      router.push(data.user?.role === "PARTNER_ADMIN" ? "/partner" : "/admin");
      router.refresh();
    } catch {
      setError("Network error contacting authentication server");
    } finally {
      setLoading(false);
    }
  }

  async function handleMfaSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/office/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mfaToken, totpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "MFA verification failed");
        return;
      }
      router.push(data.user?.role === "PARTNER_ADMIN" ? "/partner" : "/admin");
      router.refresh();
    } catch {
      setError("Network error verifying MFA code");
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestResetOtp(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setMockResetOtp(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/office/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: resetIdentifier }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not send password reset OTP");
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
          // ignore in production/textlk
        }
      }
    } catch {
      setError("Network error requesting password reset SMS OTP");
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setLoading(true);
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
      setSuccessMsg("Password reset via SMS OTP! You can sign in now.");
      setStep("CREDENTIALS");
    } catch {
      setError("Network error resetting password");
    } finally {
      setLoading(false);
    }
  }

  async function handleFillDevTotp() {
    try {
      const res = await fetch(
        `/api/dev/sandbox?mode=totp&email=${encodeURIComponent(email)}`
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data.available && data.totpCode) {
        setTotpCode(data.totpCode);
      }
    } catch {
      // ignore if disabled in production
    }
  }

  return (
    <div
      className="relative flex min-h-screen flex-col lg:flex-row"
      style={
        branding.adminLoginBgUrl
          ? {
              backgroundImage: `url(${branding.adminLoginBgUrl})`,
              backgroundSize: "cover",
              backgroundPosition: "center",
              backgroundRepeat: "no-repeat",
            }
          : undefined
      }
    >
      {branding.adminLoginBgUrl && (
        <div className="pointer-events-none absolute inset-0 bg-slate-950/55 backdrop-blur-[2px]" />
      )}
      {/* Vibrant Brand Panel */}
      <div
        className={`relative z-10 flex flex-col justify-between p-8 text-white lg:w-5/12 lg:p-12 ${
          branding.adminLoginBgUrl
            ? "bg-gradient-to-br from-indigo-950/80 via-slate-900/75 to-teal-950/80 backdrop-blur-md"
            : "bg-gradient-to-br from-indigo-900 via-violet-900 to-teal-900"
        }`}
      >
        <div>
          <Link href="/" className="inline-flex items-center gap-3">
            {branding.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={branding.logoUrl}
                alt={branding.businessName}
                className="h-12 w-12 rounded-2xl border border-white/25 bg-white/15 object-contain p-1 shadow-lg"
              />
            ) : (
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-400 to-cyan-400 text-slate-950 shadow-lg">
                <Sparkles className="h-6 w-6" />
              </div>
            )}
            <div>
              <span className="text-lg font-extrabold tracking-tight">
                {branding.businessName}
              </span>
              <span className="block text-xs text-cyan-200">
                {branding.appName} · Office Operations · Asia/Colombo
              </span>
            </div>
          </Link>

          <h1 className="mt-12 text-3xl font-extrabold leading-tight lg:text-4xl">
            Unified Cleaning &amp; AC Dispatch Control Center
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-indigo-100/85">
            {branding.tagline}
          </p>
        </div>

        {/* Demo Quick Switcher for Local Testing */}
        <div className="mt-8 rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur">
          <p className="text-xs font-bold uppercase tracking-wider text-cyan-200">
            Demo Office Accounts
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setEmail("admin@ceylonspark.lk");
                setPassword("Admin@2026!");
                setResetIdentifier("admin@ceylonspark.lk");
                setStep("CREDENTIALS");
                setError("");
              }}
              className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-left text-xs transition hover:bg-white/20"
            >
              <span className="block font-bold text-white">Admin Role</span>
              <span className="text-indigo-200">admin@ceylonspark.lk</span>
              <span className="block font-mono text-[10px] text-cyan-200">
                +94770001122
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEmail("dispatch@ceylonspark.lk");
                setPassword("Dispatch@2026!");
                setResetIdentifier("dispatch@ceylonspark.lk");
                setStep("CREDENTIALS");
                setError("");
              }}
              className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-left text-xs transition hover:bg-white/20"
            >
              <span className="block font-bold text-white">Dispatcher Role</span>
              <span className="text-indigo-200">dispatch@ceylonspark.lk</span>
              <span className="block font-mono text-[10px] text-cyan-200">
                +94770003344
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Login / Forgot Password Form Panel */}
      <div
        className={`relative z-10 flex flex-1 items-center justify-center p-6 lg:p-12 ${
          branding.adminLoginBgUrl ? "bg-transparent" : "bg-slate-50"
        }`}
      >
        <div
          className={`w-full max-w-md rounded-3xl border p-8 shadow-2xl ${
            branding.adminLoginBgUrl
              ? "border-white/30 bg-white/95 backdrop-blur-md"
              : "border-slate-200 bg-white"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
              {step === "CREDENTIALS" ? (
                <Lock className="h-5 w-5" />
              ) : step === "MFA" ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <Phone className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                {step === "CREDENTIALS"
                  ? "Office Staff Sign In"
                  : step === "MFA"
                  ? "Two-Factor Verification"
                  : "Forgot Password (SMS OTP)"}
              </h2>
              <p className="text-xs text-slate-500">
                {step === "CREDENTIALS"
                  ? "Sign in with your office email and password"
                  : step === "MFA"
                  ? `${roleLabel} TOTP Authenticator Verification`
                  : step === "FORGOT_REQUEST"
                  ? "Receive a 6-digit reset OTP on your registered mobile"
                  : `Enter the SMS OTP sent to ${resetMaskedPhone}`}
              </p>
            </div>
          </div>

          {successMsg && (
            <div className="mt-5 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {error && (
            <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {step === "CREDENTIALS" && (
            <form onSubmit={handleCredentialsSubmit} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Office Email
                </label>
                <div className="relative mt-1">
                  <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetIdentifier(email);
                      setError("");
                      setSuccessMsg("");
                      setStep("FORGOT_REQUEST");
                    }}
                    className="text-xs font-bold text-indigo-600 hover:text-indigo-800"
                  >
                    Forgot Password (SMS OTP)?
                  </button>
                </div>
                <div className="relative mt-1">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3 text-sm font-bold text-white shadow-md shadow-indigo-500/25 transition hover:brightness-110 disabled:opacity-50"
              >
                {loading ? "Signing in..." : "Sign In to Console →"}
              </button>
            </form>
          )}

          {step === "MFA" && (
            <form onSubmit={handleMfaSubmit} className="mt-6 space-y-4">
              <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3.5 text-xs text-indigo-900">
                Enter the 6-digit code from your Authenticator app for{" "}
                <strong className="font-semibold">{email}</strong>.
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    6-Digit Authenticator Code
                  </label>
                  <button
                    type="button"
                    onClick={handleFillDevTotp}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    Fill Demo TOTP (Dev)
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  placeholder="000000"
                  value={totpCode}
                  onChange={(e) =>
                    setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-300 py-3 text-center font-mono text-2xl tracking-[0.4em] text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <button
                type="submit"
                disabled={loading || totpCode.length !== 6}
                className="w-full rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-3 text-sm font-bold text-white shadow-md shadow-emerald-500/25 transition hover:brightness-110 disabled:opacity-50"
              >
                {loading ? "Checking code..." : "Verify & Open Console"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep("CREDENTIALS");
                  setTotpCode("");
                  setError("");
                }}
                className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                ← Back to password step
              </button>
            </form>
          )}

          {step === "FORGOT_REQUEST" && (
            <form onSubmit={handleRequestResetOtp} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Registered Mobile Phone Number (or Office Email)
                </label>
                <input
                  type="text"
                  required
                  placeholder="0770001122 or +94770001122 or admin@ceylonspark.lk"
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 py-3 text-sm font-bold text-white shadow-md hover:brightness-110 disabled:opacity-50"
              >
                {loading ? "Sending SMS OTP..." : "Send Password Reset OTP →"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep("CREDENTIALS");
                  setError("");
                }}
                className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                ← Back to Sign In
              </button>
            </form>
          )}

          {step === "FORGOT_VERIFY" && (
            <form
              onSubmit={handleConfirmResetPassword}
              className="mt-6 space-y-4"
            >
              {mockResetOtp && (
                <div className="flex items-center justify-between rounded-2xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-950">
                  <span className="flex items-center gap-1.5">
                    <MessageSquareCode className="h-4 w-4 text-indigo-600" />
                    Mock SMS OTP:{" "}
                    <strong className="font-mono text-sm">{mockResetOtp}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setResetOtpCode(mockResetOtp)}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Fill
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  6-Digit SMS OTP Code
                </label>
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
                  className="mt-1 w-full rounded-xl border border-slate-300 py-2.5 text-center font-mono text-xl tracking-[0.35em]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  New Password (min 8 characters)
                </label>
                <input
                  type="password"
                  minLength={8}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  minLength={8}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={loading || resetOtpCode.length !== 6}
                className="w-full rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-3 text-sm font-bold text-white shadow-md disabled:opacity-50"
              >
                {loading ? "Updating Password..." : "Verify OTP & Reset Password"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep("CREDENTIALS");
                  setError("");
                }}
                className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                ← Cancel &amp; Back to Sign In
              </button>
            </form>
          )}

          <div className="mt-6 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
            Field cleaner or AC technician?{" "}
            <Link
              href="/app/login"
              className="font-semibold text-emerald-600 hover:underline"
            >
              Sign in with SMS OTP at /app →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
