"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AC_PREVENTIVE_SUBTYPES,
  AC_REPAIR_SUBTYPES,
  CLEANING_SERVICE_TYPES,
} from "@/lib/service-catalog";
import { JobType } from "@/lib/types";

export interface CustomServiceTypeItem {
  id: string;
  jobType: JobType;
  name: string;
  createdAtIso: string;
}

const EVENT_NAME = "cls:service-types-updated";

export function useServiceTypes() {
  const [cleaningTypes, setCleaningTypes] = useState<string[]>([
    ...CLEANING_SERVICE_TYPES,
  ]);
  const [acPreventiveTypes, setAcPreventiveTypes] = useState<string[]>([
    ...AC_PREVENTIVE_SUBTYPES,
  ]);
  const [acRepairTypes, setAcRepairTypes] = useState<string[]>([
    ...AC_REPAIR_SUBTYPES,
  ]);
  const [customItems, setCustomItems] = useState<CustomServiceTypeItem[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/service-types", { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      if (Array.isArray(d.cleaning)) setCleaningTypes(d.cleaning);
      if (Array.isArray(d.acPreventive)) setAcPreventiveTypes(d.acPreventive);
      if (Array.isArray(d.acRepair)) setAcRepairTypes(d.acRepair);
      if (Array.isArray(d.customItems)) setCustomItems(d.customItems);
    } catch {
      // keep built-in defaults
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    const onUpdated = () => {
      reload();
    };
    window.addEventListener(EVENT_NAME, onUpdated);
    return () => window.removeEventListener(EVENT_NAME, onUpdated);
  }, [reload]);

  const addServiceType = useCallback(
    async (
      jobType: JobType,
      name: string
    ): Promise<{ ok: boolean; name?: string; error?: string }> => {
      const trimmed = name.trim();
      if (trimmed.length < 2) {
        return {
          ok: false,
          error: "Enter at least 2 characters for the Service Type name.",
        };
      }
      const res = await fetch("/api/service-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobType, name: trimmed }),
      });
      const d = await res.json();
      if (!res.ok) {
        return { ok: false, error: d.error || "Could not add service type" };
      }
      if (Array.isArray(d.cleaning)) setCleaningTypes(d.cleaning);
      if (Array.isArray(d.acPreventive)) setAcPreventiveTypes(d.acPreventive);
      if (Array.isArray(d.acRepair)) setAcRepairTypes(d.acRepair);
      if (Array.isArray(d.customItems)) setCustomItems(d.customItems);
      window.dispatchEvent(new Event(EVENT_NAME));
      return { ok: true, name: trimmed };
    },
    []
  );

  const deleteServiceType = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await fetch(`/api/service-types?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const d = await res.json();
      if (!res.ok) {
        return { ok: false, error: d.error || "Could not delete service type" };
      }
      if (Array.isArray(d.cleaning)) setCleaningTypes(d.cleaning);
      if (Array.isArray(d.acPreventive)) setAcPreventiveTypes(d.acPreventive);
      if (Array.isArray(d.acRepair)) setAcRepairTypes(d.acRepair);
      if (Array.isArray(d.customItems)) setCustomItems(d.customItems);
      window.dispatchEvent(new Event(EVENT_NAME));
      return { ok: true };
    },
    []
  );

  const getTypesForJobType = useCallback(
    (jobType: JobType) => {
      if (jobType === "CLEANING") return cleaningTypes;
      if (jobType === "AC_PREVENTIVE") return acPreventiveTypes;
      return acRepairTypes;
    },
    [cleaningTypes, acPreventiveTypes, acRepairTypes]
  );

  return {
    cleaningTypes,
    acPreventiveTypes,
    acRepairTypes,
    customItems,
    loading,
    reload,
    addServiceType,
    deleteServiceType,
    getTypesForJobType,
  };
}
