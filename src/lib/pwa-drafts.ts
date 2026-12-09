import { JobDetailsPayload } from "./types";

const DRAFT_PREFIX = "cls_field_draft:";
const PROFILE_CACHE_KEY = "cls_field_profile";

export interface LocalJobDraft {
  userId: string;
  jobId: string;
  jobCode: string;
  jobTitle: string;
  detailsPayload: JobDetailsPayload;
  workerNotes: string;
  dirty: boolean;
  savedLocallyAtIso: string;
}

export function getDraftKey(userId: string, jobId: string): string {
  return `${DRAFT_PREFIX}${userId}:${jobId}`;
}

export function loadLocalJobDraft(
  userId: string,
  jobId: string
): LocalJobDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(getDraftKey(userId, jobId));
    if (!raw) return null;
    return JSON.parse(raw) as LocalJobDraft;
  } catch {
    return null;
  }
}

export function saveLocalJobDraft(draft: LocalJobDraft): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      getDraftKey(draft.userId, draft.jobId),
      JSON.stringify(draft)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function clearLocalJobDraft(userId: string, jobId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(getDraftKey(userId, jobId));
  } catch {
    // ignore
  }
}

export function listAllUnsyncedDrafts(userId?: string): LocalJobDraft[] {
  if (typeof window === "undefined") return [];
  const results: LocalJobDraft[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(DRAFT_PREFIX)) continue;
      if (userId && !k.startsWith(`${DRAFT_PREFIX}${userId}:`)) continue;
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as LocalJobDraft;
      if (parsed.dirty) results.push(parsed);
    }
  } catch {
    // ignore
  }
  return results;
}

/**
 * Clears ALL locally stored staff data, drafts, and runtime Service Worker caches on sign-out.
 */
export async function wipeAllFieldStaffLocalData(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (
        k &&
        (k.startsWith(DRAFT_PREFIX) ||
          k === PROFILE_CACHE_KEY ||
          k.startsWith("cls_field_"))
      ) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
    window.sessionStorage.clear();

    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: "CLEAR_STAFF_CACHE",
      });
    }
  } catch {
    // ignore
  }
}
