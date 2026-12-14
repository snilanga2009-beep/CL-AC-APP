"use client";

import { useCallback, useEffect, useState } from "react";
import type { SystemBrandingSettings } from "@/lib/settings";

const DEFAULT_CLIENT_BRANDING: SystemBrandingSettings = {
  businessName: "Ceylon Spark & Cool",
  appName: "CLS Field",
  tagline: "Cleaning & AC Operations Platform · Asia/Colombo (UTC+05:30)",
  logoUrl: null,
  adminLoginBgUrl: null,
  businessPhone: "+94 11 234 5678",
  businessEmail: "billing@ceylonspark.lk",
  businessAddress: "Colombo, Sri Lanka",
  invoiceCurrency: "LKR",
  updatedAtIso: null,
};

const BRANDING_EVENT = "cls:branding-updated";
let memoryBrandingCache: SystemBrandingSettings | null = null;

export function broadcastBrandingUpdate(next: SystemBrandingSettings) {
  memoryBrandingCache = next;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(BRANDING_EVENT, { detail: next }));
  }
}

export function useBranding() {
  const [branding, setBranding] = useState<SystemBrandingSettings>(
    () => memoryBrandingCache ?? DEFAULT_CLIENT_BRANDING
  );
  const [loaded, setLoaded] = useState<boolean>(() => memoryBrandingCache !== null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/branding", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.branding) {
        memoryBrandingCache = data.branding as SystemBrandingSettings;
        setBranding(data.branding as SystemBrandingSettings);
        setLoaded(true);
      }
    } catch {
      // ignore network error and keep default/cached branding
    }
  }, []);

  useEffect(() => {
    refresh();
    const onUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<SystemBrandingSettings>).detail;
      if (detail) {
        memoryBrandingCache = detail;
        setBranding(detail);
        setLoaded(true);
      } else {
        refresh();
      }
    };
    window.addEventListener(BRANDING_EVENT, onUpdate);
    return () => window.removeEventListener(BRANDING_EVENT, onUpdate);
  }, [refresh]);

  return { branding, loaded, refresh };
}
