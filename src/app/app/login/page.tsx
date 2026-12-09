"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  KeyRound,
  Lock,
  MessageSquareCode,
  Phone,
  Smartphone,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { InstallPwaButton } from "@/components/InstallPwaButton";

const DEMO_FIELD_ACCOUNTS = [
  { name: "Chaminda (In-House AC Tech)", phone: "+94774445566" },
  { name: "Ashan (In-House AC Tech)", phone: "+94775556677" },
  { name: "Kasun (In-House Cleaner)", phone: "+94771112233" },
  { name: "Dinesh (Partner Cleaner)", phone: "+94776112233" },
  { name: "Pradeep (Partner AC Tech)", phone: "+94777112233" },
];

type LoginTab = "PASSWORD" | "OTP";

export default function FieldWorkerLoginPage() {
  const router = useRouter();
  const [loginTab, setLoginTab] = useState<LoginTab>("PASSWORD");

  // Password login state (Mobile Number / Name + Password)
  const [identifier, setIdentifier] = useState("+94774445566");
  const [password, setPassword] = useState("Work@2026!");

  // SMS OTP login state
  const [step, setStep] = useState<"PHONE" | "OTP">("PHONE");
  const [phone, setPhone] = useState("+94774445566");
  const [otpCode, setOtpCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [mockOtpHint, setMockOtpHint] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => {
      setCooldown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  async function fetchDevMockInbox(targetPhone: string) {
    try {
      const res = await fetch(
        `/api/dev/sandbox?phone=${encodeURIComponent(targetPhone)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data.available && data.messages?.[0]?.otpCode) {
        setMockOtpHint(String(data.messages[0].otpCode));
      }
    } catch {
      // disabled in production / textlk mode
    }
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/field/login-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Invalid mobile number/name or password");
        return;
      }
      router.replace("/app");
    } catch {
      setError("Connection error signing in");
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestOtp(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setError("");
    setMockOtpHint(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/field/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to send SMS OTP");
        return;
      }
      setPhone(data.phoneE164 || phone);
      setCooldown(data.resendAvailableInSeconds || 60);
      setStep("OTP");
      await fetchDevMockInbox(data.phoneE164 || phone);
    } catch {
      setError("Connection required to request SMS OTP");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/field/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code: otpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Invalid verification code");
        return;
      }
      router.replace("/app");
    } catch {
      setError("Connection required to verify OTP code");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-950 via-slate-900 to-indigo-950 px-4 py-8 text-white">
      <div className="mx-auto max-w-md">
        <div className="flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-400 to-cyan-400 text-slate-950 shadow-lg">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">CLS Field Crew</h1>
              <p className="text-[11px] text-emerald-200">
                Technician &amp; Cleaner Mobile App
              </p>
            </div>
          </Link>
          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
            Asia/Colombo
          </span>
        </div>

        <div className="mt-6 rounded-3xl border border-white/15 bg-white p-6 text-slate-900 shadow-2xl">
          {/* Login Mode Switcher: Password OR SMS OTP */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 text-xs font-extrabold">
            <button
              type="button"
              onClick={() => {
                setLoginTab("PASSWORD");
                setError("");
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 transition ${
                loginTab === "PASSWORD"
                  ? "bg-white text-emerald-800 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Mobile / Name + PW
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginTab("OTP");
                setError("");
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 transition ${
                loginTab === "OTP"
                  ? "bg-white text-emerald-800 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              SMS OTP Login
            </button>
          </div>

          {error && (
            <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          {loginTab === "PASSWORD" ? (
            <form onSubmit={handlePasswordLogin} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Mobile Number, Username, or Name
                </label>
                <div className="relative mt-1.5">
                  <UserCheck className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    required
                    placeholder="0774445566 or Chaminda"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="w-full rounded-2xl border border-slate-300 py-3 pl-10 pr-4 text-sm font-bold text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    required
                    placeholder="Enter password (demo: Work@2026!)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-2xl border border-slate-300 py-3 pl-10 pr-4 text-sm font-bold text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 py-4 text-sm font-extrabold text-white shadow-lg shadow-emerald-500/30 transition hover:brightness-110 disabled:opacity-50"
              >
                {busy ? "Signing In..." : "Sign In to Work App →"}
              </button>

              <div className="rounded-2xl bg-slate-50 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Quick Demo Crew (Password: Work@2026!)
                </p>
                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {DEMO_FIELD_ACCOUNTS.map((d) => (
                    <button
                      key={d.phone}
                      type="button"
                      onClick={() => {
                        setIdentifier(d.phone);
                        setPassword("Work@2026!");
                        setPhone(d.phone);
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] hover:border-emerald-400"
                    >
                      <span className="block font-bold text-slate-800">
                        {d.name}
                      </span>
                      <span className="font-mono text-slate-500">{d.phone}</span>
                    </button>
                  ))}
                </div>
              </div>
            </form>
          ) : step === "PHONE" ? (
            <form onSubmit={handleRequestOtp} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Mobile Number (Sri Lanka)
                </label>
                <div className="relative mt-1.5">
                  <Phone className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    type="tel"
                    inputMode="tel"
                    required
                    placeholder="+94 77 111 2233 or 0771112233"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-2xl border border-slate-300 py-3 pl-10 pr-4 text-base font-bold text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 py-4 text-sm font-extrabold text-white shadow-lg shadow-emerald-500/30 transition hover:brightness-110 disabled:opacity-50"
              >
                {busy ? "Sending SMS OTP..." : "Send 6-Digit SMS OTP →"}
              </button>

              <div className="rounded-2xl bg-slate-50 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Registered Mobile Quick Fill
                </p>
                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {DEMO_FIELD_ACCOUNTS.map((d) => (
                    <button
                      key={d.phone}
                      type="button"
                      onClick={() => setPhone(d.phone)}
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] hover:border-emerald-400"
                    >
                      <span className="block font-bold text-slate-800">
                        {d.name}
                      </span>
                      <span className="font-mono text-slate-500">{d.phone}</span>
                    </button>
                  ))}
                </div>
              </div>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="mt-5 space-y-4">
              {mockOtpHint && (
                <div className="flex items-center justify-between rounded-2xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-950">
                  <div className="flex items-center gap-2">
                    <MessageSquareCode className="h-4 w-4 text-indigo-600" />
                    <span>
                      Local Mock SMS Handset:{" "}
                      <strong className="font-mono text-sm">
                        {mockOtpHint}
                      </strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOtpCode(mockOtpHint)}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Tap to Fill
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700">
                  6-Digit Verification Code ({phone})
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  placeholder="000000"
                  value={otpCode}
                  onChange={(e) =>
                    setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  className="mt-1.5 w-full rounded-2xl border border-slate-300 py-4 text-center font-mono text-3xl font-extrabold tracking-[0.35em] focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy || otpCode.length !== 6}
                className="w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 py-4 text-base font-extrabold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-50"
              >
                {busy ? "Verifying..." : "Verify & Open My Schedule"}
              </button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setStep("PHONE");
                    setOtpCode("");
                    setError("");
                  }}
                  className="font-bold text-slate-500"
                >
                  ← Change Number
                </button>
                <button
                  type="button"
                  disabled={cooldown > 0 || busy}
                  onClick={() => handleRequestOtp()}
                  className="font-bold text-emerald-700 disabled:text-slate-400"
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend SMS Code"}
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="mt-4 flex justify-center">
          <InstallPwaButton
            appName="CLS Field Crew App"
            label="Add Field App to Mobile Screen"
          />
        </div>
      </div>
    </div>
  );
}
