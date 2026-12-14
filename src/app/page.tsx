import Link from "next/link";
import {
  AirVent,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { getBrandingSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function LandingPortalPage() {
  const branding = await getBrandingSettings();

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-slate-900 to-teal-950 text-white">
      <div className="mx-auto max-w-6xl px-6 py-14">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
          <div className="flex items-center gap-3">
            {branding.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={branding.logoUrl}
                alt={branding.businessName}
                className="h-12 w-12 rounded-2xl border border-white/20 bg-white/10 object-contain p-1 shadow-lg shadow-cyan-500/20"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-400 via-cyan-400 to-indigo-500 shadow-lg shadow-cyan-500/30">
                <Sparkles className="h-6 w-6 text-slate-950" />
              </div>
            )}
            <div>
              <h1 className="text-xl font-bold tracking-tight">
                {branding.businessName}
              </h1>
              <p className="text-xs text-cyan-200/80">
                {branding.tagline}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-1.5 text-xs font-medium text-emerald-200">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            {branding.appName} · Live SSE + PostgreSQL Engine Ready
          </span>
        </div>

        <div className="mt-12 grid gap-8 lg:grid-cols-2">
          {/* Office Admin & Dispatch Console */}
          <Link
            href="/admin"
            className="group relative overflow-hidden rounded-3xl border border-indigo-400/30 bg-gradient-to-br from-indigo-600/30 via-violet-600/20 to-slate-900/90 p-8 shadow-2xl transition hover:-translate-y-1 hover:border-indigo-300/60"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 rounded-xl bg-indigo-500/30 px-3 py-1.5 text-xs font-semibold text-indigo-200">
                <ShieldCheck className="h-4 w-4" />
                Office Portal · Password + TOTP MFA
              </span>
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-mono text-indigo-200">
                /admin
              </span>
            </div>

            <h2 className="mt-6 text-3xl font-extrabold tracking-tight text-white">
              Admin &amp; Dispatch Console
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-indigo-100/80">
              Unified Day/Week/Month/Agenda calendar, drag-to-reschedule,
              multi-worker conflict-free booking, recurring plans with 90-day
              rolling generation, live SSE job monitor, AC asset history, and
              CSV reporting.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-3 text-xs text-indigo-100">
              <div className="flex items-center gap-2 rounded-xl bg-white/5 p-3">
                <CalendarClock className="h-4 w-4 text-cyan-300" />
                4-View Unified Calendar
              </div>
              <div className="flex items-center gap-2 rounded-xl bg-white/5 p-3">
                <AirVent className="h-4 w-4 text-amber-300" />
                AC Asset &amp; Repair Tracking
              </div>
            </div>

            <div className="mt-8 inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-500 to-cyan-500 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/30 transition group-hover:brightness-110">
              Launch Office Console
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
            </div>
          </Link>

          {/* Field Worker Mobile PWA */}
          <Link
            href="/app"
            className="group relative overflow-hidden rounded-3xl border border-emerald-400/30 bg-gradient-to-br from-emerald-600/30 via-teal-600/20 to-slate-900/90 p-8 shadow-2xl transition hover:-translate-y-1 hover:border-emerald-300/60"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 rounded-xl bg-emerald-500/30 px-3 py-1.5 text-xs font-semibold text-emerald-200">
                <Smartphone className="h-4 w-4" />
                Installable Android &amp; iPhone PWA · Text.lk SMS OTP
              </span>
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-mono text-emerald-200">
                /app
              </span>
            </div>

            <h2 className="mt-6 text-3xl font-extrabold tracking-tight text-white">
              Field Crew Mobile App
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-emerald-100/80">
              Thumb-friendly mobile workflow for Cleaners and AC Technicians.
              View Today &amp; Upcoming schedules, site access notes, complete
              checklists &amp; AC diagnostics with offline draft protection, and
              search personal work history.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-3 text-xs text-emerald-100">
              <div className="flex items-center gap-2 rounded-xl bg-white/5 p-3">
                <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                Offline Draft Preservation
              </div>
              <div className="flex items-center gap-2 rounded-xl bg-white/5 p-3">
                <Sparkles className="h-4 w-4 text-teal-300" />
                One-Handed Status Actions
              </div>
            </div>

            <div className="mt-8 inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/30 transition group-hover:brightness-110">
              Open Field Crew PWA
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
}
