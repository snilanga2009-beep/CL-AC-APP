"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2,
  ExternalLink,
  Image as ImageIcon,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { broadcastBrandingUpdate, useBranding } from "@/hooks/useBranding";

interface BrandingSettingsCardProps {
  onNotice: (notice: { type: "ok" | "err"; text: string }) => void;
}

function readFileAsDataUrl(file: File, maxBytes = 3.5 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Please select a valid image file (PNG, JPG, WebP, or SVG)."));
      return;
    }
    if (file.size > maxBytes) {
      reject(new Error("Image must be smaller than 3.5 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read selected image file."));
    reader.readAsDataURL(file);
  });
}

export function BrandingSettingsCard({ onNotice }: BrandingSettingsCardProps) {
  const { branding, loaded } = useBranding();
  const [businessName, setBusinessName] = useState(branding.businessName);
  const [appName, setAppName] = useState(branding.appName);
  const [tagline, setTagline] = useState(branding.tagline);
  const [logoUrl, setLogoUrl] = useState<string | null>(branding.logoUrl);
  const [adminLoginBgUrl, setAdminLoginBgUrl] = useState<string | null>(
    branding.adminLoginBgUrl
  );
  const [businessPhone, setBusinessPhone] = useState(branding.businessPhone);
  const [businessEmail, setBusinessEmail] = useState(branding.businessEmail);
  const [businessAddress, setBusinessAddress] = useState(branding.businessAddress);
  const [invoiceCurrency, setInvoiceCurrency] = useState(branding.invoiceCurrency);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loaded) return;
    setBusinessName(branding.businessName);
    setAppName(branding.appName);
    setTagline(branding.tagline);
    setLogoUrl(branding.logoUrl);
    setAdminLoginBgUrl(branding.adminLoginBgUrl);
    setBusinessPhone(branding.businessPhone);
    setBusinessEmail(branding.businessEmail);
    setBusinessAddress(branding.businessAddress);
    setInvoiceCurrency(branding.invoiceCurrency);
  }, [loaded, branding]);

  async function handleFileSelect(
    e: React.ChangeEvent<HTMLInputElement>,
    target: "logo" | "bg"
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (target === "logo") {
        setLogoUrl(dataUrl);
      } else {
        setAdminLoginBgUrl(dataUrl);
      }
    } catch (err) {
      onNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to load image",
      });
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/settings/branding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName,
          appName,
          tagline,
          logoUrl,
          adminLoginBgUrl,
          businessPhone,
          businessEmail,
          businessAddress,
          invoiceCurrency,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotice({
          type: "err",
          text: data.error || "Failed to update business branding settings",
        });
        return;
      }
      broadcastBrandingUpdate(data.branding);
      onNotice({
        type: "ok",
        text: `Business branding updated! Front Name: "${data.branding.businessName}" · App Name: "${data.branding.appName}"`,
      });
    } catch {
      onNotice({
        type: "err",
        text: "Network error saving branding settings",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSave}
      className="rounded-3xl border border-cyan-200 bg-white p-6 shadow-sm space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-600 to-indigo-600 text-white shadow">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Business Branding, Logo &amp; Admin Login Background
            </h2>
            <p className="text-xs text-slate-500">
              Edit Front Name, App Name, Company Logo, Invoice Info, and Admin Login Page Background Image
            </p>
          </div>
        </div>
        <Link
          href="/admin/login"
          target="_blank"
          className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
        >
          Preview Login Page
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Front Name, App Name, Tagline */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-bold text-slate-700">
            Front / Business Name *
          </label>
          <input
            type="text"
            required
            maxLength={160}
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="e.g. Ceylon Spark & Cool"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Shown on landing page, sidebar header, admin login, and PDF invoices
          </p>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700">
            App Name *
          </label>
          <input
            type="text"
            required
            maxLength={160}
            value={appName}
            onChange={(e) => setAppName(e.target.value)}
            placeholder="e.g. CLS Field"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Shown in PWA app manifest, mobile header, and sub-brand badge
          </p>
        </div>
      </div>

      <div>
        <label className="block text-xs font-bold text-slate-700">
          System Tagline / Subtitle
        </label>
        <input
          type="text"
          maxLength={240}
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          placeholder="Cleaning & AC Operations Platform · Asia/Colombo (UTC+05:30)"
          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
        />
      </div>

      {/* Invoice Contact Details */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <label className="block text-xs font-bold text-slate-700">
            Business Phone
          </label>
          <input
            type="text"
            maxLength={40}
            value={businessPhone}
            onChange={(e) => setBusinessPhone(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">
            Business Email
          </label>
          <input
            type="email"
            maxLength={160}
            value={businessEmail}
            onChange={(e) => setBusinessEmail(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">
            Invoice Currency
          </label>
          <input
            type="text"
            maxLength={16}
            value={invoiceCurrency}
            onChange={(e) => setInvoiceCurrency(e.target.value.toUpperCase())}
            placeholder="LKR"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">
            Business Address
          </label>
          <input
            type="text"
            maxLength={500}
            value={businessAddress}
            onChange={(e) => setBusinessAddress(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
        </div>
      </div>

      {/* Logo & Admin Login Background Image Uploads */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Company Logo */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
              <ImageIcon className="h-4 w-4 text-cyan-600" />
              Company Logo
            </span>
            {logoUrl && (
              <button
                type="button"
                onClick={() => setLogoUrl(null)}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-100"
              >
                <Trash2 className="h-3 w-3" />
                Remove
              </button>
            )}
          </div>

          <div className="flex items-center gap-4">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-300 bg-white p-1.5 shadow-inner">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logoUrl}
                  alt="Logo Preview"
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <span className="text-[11px] font-bold text-slate-400">
                  No Logo
                </span>
              )}
            </div>
            <div className="flex-1 space-y-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow hover:bg-indigo-700">
                <Upload className="h-3.5 w-3.5" />
                Upload Logo Image
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleFileSelect(e, "logo")}
                  className="hidden"
                />
              </label>
              <p className="text-[11px] text-slate-500">
                PNG, JPG, WebP, or SVG (max 3.5 MB). Stored in DB so it survives backup &amp; restore.
              </p>
            </div>
          </div>
        </div>

        {/* Admin Login Page Background Image */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
              <ImageIcon className="h-4 w-4 text-violet-600" />
              Admin Login Page Background Image
            </span>
            {adminLoginBgUrl && (
              <button
                type="button"
                onClick={() => setAdminLoginBgUrl(null)}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-100"
              >
                <Trash2 className="h-3 w-3" />
                Remove
              </button>
            )}
          </div>

          <div className="flex items-center gap-4">
            <div className="flex h-20 w-32 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-300 bg-gradient-to-br from-indigo-900 to-teal-900 shadow-inner">
              {adminLoginBgUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={adminLoginBgUrl}
                  alt="Login Background Preview"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-[11px] font-bold text-white/70">
                  Default Theme
                </span>
              )}
            </div>
            <div className="flex-1 space-y-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white shadow hover:bg-violet-700">
                <Upload className="h-3.5 w-3.5" />
                Upload Background
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleFileSelect(e, "bg")}
                  className="hidden"
                />
              </label>
              <p className="text-[11px] text-slate-500">
                Displayed full-screen behind the Admin Login page (/admin/login).
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? "Saving Branding..." : "Save Business Name, Logo & Login Background"}
        </button>
      </div>
    </form>
  );
}
