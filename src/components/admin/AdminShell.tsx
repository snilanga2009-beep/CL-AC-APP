"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AirVent,
  BarChart3,
  Building2,
  CalendarDays,
  Clock,
  FileCheck2,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Smartphone,
  Sparkles,
  Users,
  Wifi,
  X,
} from "lucide-react";
import { AuthenticatedUser } from "@/lib/types";
import { ConnectionMode } from "@/hooks/useLiveEvents";
import { useBranding } from "@/hooks/useBranding";

interface AdminShellProps {
  children: (ctx: { user: AuthenticatedUser }) => React.ReactNode;
  connectionMode?: ConnectionMode;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  fullWidth?: boolean;
}

const NAV_ITEMS = [
  {
    href: "/admin",
    label: "Live Monitor",
    icon: LayoutDashboard,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-indigo-500 to-cyan-500",
  },
  {
    href: "/admin/hub",
    label: "Operations Hub (3-in-1)",
    icon: Layers,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-emerald-500 to-indigo-600",
  },
  {
    href: "/admin/calendar",
    label: "Unified Calendar",
    icon: CalendarDays,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-emerald-500 to-teal-500",
  },
  {
    href: "/admin/equipment",
    label: "AC Equipment",
    icon: AirVent,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-amber-500 to-orange-500",
  },
  {
    href: "/admin/partners",
    label: "Partner Companies",
    icon: Building2,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-violet-500 to-fuchsia-600",
  },
  {
    href: "/admin/live/partners",
    label: "Partner Job Monitor",
    icon: LayoutDashboard,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-fuchsia-600 to-indigo-600",
  },
  {
    href: "/admin/users",
    label: "Staff & Users",
    icon: Users,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-pink-500 to-rose-500",
  },
  {
    href: "/admin/completed-jobs",
    label: "Completed Jobs & Invoices",
    icon: FileCheck2,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-emerald-500 to-cyan-600",
  },
  {
    href: "/admin/reports",
    label: "Reports & Audit",
    icon: BarChart3,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-teal-500 to-emerald-500",
  },
  {
    href: "/admin/settings",
    label: "System Settings",
    icon: Settings,
    roles: ["ADMIN", "DISPATCHER"],
    accent: "from-indigo-500 to-violet-600",
  },
];

const OFFICE_USER_CACHE_KEY = "cls_office_user_cache_v1";
let memoryCachedOfficeUser: AuthenticatedUser | null = null;

function readCachedOfficeUser(): AuthenticatedUser | null {
  if (memoryCachedOfficeUser) return memoryCachedOfficeUser;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(OFFICE_USER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthenticatedUser;
    if (parsed?.id) {
      memoryCachedOfficeUser = parsed;
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedOfficeUser(u: AuthenticatedUser | null) {
  memoryCachedOfficeUser = u;
  if (typeof window === "undefined") return;
  try {
    if (u) {
      window.sessionStorage.setItem(OFFICE_USER_CACHE_KEY, JSON.stringify(u));
    } else {
      window.sessionStorage.removeItem(OFFICE_USER_CACHE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function AdminShell({
  children,
  connectionMode,
  title,
  subtitle,
  actions,
  fullWidth = false,
}: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { branding } = useBranding();
  const [user, setUser] = useState<AuthenticatedUser | null>(() =>
    readCachedOfficeUser()
  );
  const [loading, setLoading] = useState<boolean>(
    () => readCachedOfficeUser() === null
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopSidebarHidden, setDesktopSidebarHidden] = useState(false);
  const [colomboClock, setColomboClock] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me?realm=office", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          writeCachedOfficeUser(null);
          if (active) {
            setUser(null);
            setLoading(false);
            router.replace("/admin/login");
          }
          return;
        }
        const data = await res.json();
        if (active && data.user) {
          writeCachedOfficeUser(data.user);
          setUser(data.user);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active && !readCachedOfficeUser()) {
          router.replace("/admin/login");
        }
      });
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    const updateClock = () => {
      setColomboClock(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Colombo",
          weekday: "short",
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
        }).format(new Date())
      );
    };
    updateClock();
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, []);

  async function handleSignOut() {
    writeCachedOfficeUser(null);
    await fetch("/api/auth/me", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ realm: "office" }),
    });
    router.replace("/admin/login");
  }

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
        <div className="flex items-center gap-3 rounded-2xl border border-indigo-500/30 bg-slate-900/90 px-5 py-4 shadow-xl">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
          <span className="text-sm font-medium text-cyan-100">
            Opening Dispatch Console (Sri Lanka Time · UTC+05:30)...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-100">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-gradient-to-b from-indigo-950 via-slate-900 to-violet-950 text-white shadow-2xl transition-transform ${
          desktopSidebarHidden ? "lg:hidden" : "lg:static lg:translate-x-0"
        } ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
          <Link href="/admin" className="flex items-center gap-3 min-w-0">
            {branding.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={branding.logoUrl}
                alt={branding.businessName}
                className="h-10 w-10 shrink-0 rounded-xl border border-white/20 bg-white/10 object-contain p-1 shadow-md"
              />
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-emerald-400 via-cyan-400 to-indigo-500 text-slate-950 shadow-md">
                <Sparkles className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <span className="block truncate text-sm font-extrabold tracking-tight">
                {branding.businessName}
              </span>
              <span className="block truncate text-[11px] text-cyan-300">
                {branding.appName} · Asia/Colombo
              </span>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1 text-slate-300 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isLiveRoot = item.href === "/admin";
            const active = isLiveRoot
              ? pathname === "/admin" || pathname.startsWith("/admin/live")
              : pathname.startsWith(item.href);

            const linkEl = (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  active
                    ? `bg-gradient-to-r ${item.accent} text-white shadow-lg`
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );

            if (!isLiveRoot) return linkEl;

            const subTabs = [
              {
                href: "/admin/live/cleaning",
                label: "Cleaning Job Monitor",
                icon: Sparkles,
                accent: "from-emerald-500 to-teal-600",
              },
              {
                href: "/admin/live/ac",
                label: "AC Job Monitor",
                icon: AirVent,
                accent: "from-sky-500 to-indigo-600",
              },
            ];

            return (
              <div key={item.href}>
                {linkEl}
                <div className="ml-4 mt-1.5 space-y-1 border-l border-white/15 pl-3">
                  {subTabs.map((sub) => {
                    const SubIcon = sub.icon;
                    const subActive = pathname.startsWith(sub.href);
                    return (
                      <Link
                        key={sub.href}
                        href={sub.href}
                        onClick={() => setMobileOpen(false)}
                        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                          subActive
                            ? `bg-gradient-to-r ${sub.accent} text-white shadow-md`
                            : "text-slate-300 hover:bg-white/10 hover:text-white"
                        }`}
                      >
                        <SubIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>{sub.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 space-y-3">
          <Link
            href="/app"
            target="_blank"
            className="flex items-center justify-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
          >
            <Smartphone className="h-4 w-4" />
            Open Field PWA (/app)
          </Link>

          <div className="flex items-center justify-between rounded-xl bg-white/10 px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-white">
                {user.fullName}
              </p>
              <span
                className={`mt-0.5 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                  user.role === "ADMIN"
                    ? "bg-amber-400/20 text-amber-200"
                    : "bg-cyan-400/20 text-cyan-200"
                }`}
              >
                {user.role}
              </span>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              title="Sign Out"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 px-4 py-3.5 backdrop-blur lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-xl border border-slate-200 p-2 text-slate-700 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              {fullWidth && (
                <button
                  type="button"
                  onClick={() => setDesktopSidebarHidden((v) => !v)}
                  title={desktopSidebarHidden ? "Show Sidebar" : "Full-Width View (Hide Sidebar)"}
                  className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 lg:inline-flex"
                >
                  {desktopSidebarHidden ? (
                    <>
                      <PanelLeftOpen className="h-4 w-4 text-indigo-600" />
                      <span>Show Menu</span>
                    </>
                  ) : (
                    <>
                      <PanelLeftClose className="h-4 w-4 text-slate-600" />
                      <span>Hide Menu</span>
                    </>
                  )}
                </button>
              )}
              <div>
                <h1 className="text-lg font-extrabold text-slate-900 lg:text-xl">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-xs text-slate-500">{subtitle}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {connectionMode && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                    connectionMode === "SSE_LIVE"
                      ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                      : connectionMode === "POLLING_FALLBACK"
                      ? "bg-amber-100 text-amber-800 border border-amber-300"
                      : "bg-slate-100 text-slate-700 border border-slate-300"
                  }`}
                >
                  <Wifi className="h-3.5 w-3.5" />
                  {connectionMode === "SSE_LIVE"
                    ? "Live SSE Stream"
                    : connectionMode === "POLLING_FALLBACK"
                    ? "Polling Fallback"
                    : "Connecting..."}
                </span>
              )}

              <span className="hidden items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 sm:inline-flex">
                <Clock className="h-3.5 w-3.5 text-indigo-600" />
                {colomboClock || "Asia/Colombo"}
              </span>

              {actions}
            </div>
          </div>
        </header>

        <main className={`flex-1 ${fullWidth ? "p-2 sm:p-3 lg:p-4" : "p-4 lg:p-8"}`}>
          {children({ user })}
        </main>
      </div>
    </div>
  );
}
