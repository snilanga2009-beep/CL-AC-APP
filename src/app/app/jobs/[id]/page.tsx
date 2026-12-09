"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AirVent,
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  Key,
  MapPin,
  PartyPopper,
  Phone,
  Save,
  Sparkles,
  Users,
  WifiOff,
} from "lucide-react";
import { JobStatusBadge, JobTypeBadge } from "@/components/ui-badges";
import {
  clearLocalJobDraft,
  loadLocalJobDraft,
  saveLocalJobDraft,
} from "@/lib/pwa-drafts";
import { HydratedJob } from "@/lib/queries";
import {
  AcUnitServiceCheck,
  AuthenticatedUser,
  ChecklistItem,
  JobDetailsPayload,
  JobStatus,
} from "@/lib/types";

export default function FieldJobDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const jobId = params.id;

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [job, setJob] = useState<HydratedJob | null>(null);
  const [payload, setPayload] = useState<JobDetailsPayload>({});
  const [workerNotes, setWorkerNotes] = useState("");
  const [partsInput, setPartsInput] = useState("");
  const [pauseReasonInput, setPauseReasonInput] = useState("");

  const [isOnline, setIsOnline] = useState(true);
  const [hasUnsyncedDraft, setHasUnsyncedDraft] = useState(false);
  const [serverConfirmedMsg, setServerConfirmedMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [showDonePopup, setShowDonePopup] = useState(false);
  const [showPostponeModal, setShowPostponeModal] = useState(false);
  const [newChecklistLabel, setNewChecklistLabel] = useState("");

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener("online", onUp);
    window.addEventListener("offline", onDown);
    return () => {
      window.removeEventListener("online", onUp);
      window.removeEventListener("offline", onDown);
    };
  }, []);

  const loadJob = useCallback(async () => {
    try {
      const [meRes, res] = await Promise.all([
        fetch("/api/auth/me?realm=field", { cache: "no-store" }),
        fetch(`/api/jobs/${jobId}?realm=field`, { cache: "no-store" }),
      ]);
      if (!meRes.ok) {
        router.replace("/app/login");
        return;
      }
      const meData = await meRes.json();
      const currentUser = meData.user as AuthenticatedUser;
      setUser(currentUser);

      if (!res.ok) {
        setErrorMsg("Unable to load assigned job details.");
        return;
      }
      const data = await res.json();
      const serverJob = data.job as HydratedJob;
      setJob(serverJob);

      // Check if an unfinished local draft exists on this device
      const localDraft = loadLocalJobDraft(currentUser.id, serverJob.id);
      if (localDraft && localDraft.dirty && serverJob.status !== "COMPLETED") {
        setPayload(localDraft.detailsPayload);
        setWorkerNotes(localDraft.workerNotes);
        setPartsInput(
          (localDraft.detailsPayload.partsUsed ?? [])
            .map((p) => `${p.name}:${p.quantity}`)
            .join(", ")
        );
        setHasUnsyncedDraft(true);
      } else {
        setPayload(serverJob.detailsPayload ?? {});
        setWorkerNotes(serverJob.workerNotes ?? "");
        setPartsInput(
          (serverJob.detailsPayload.partsUsed ?? [])
            .map((p) => `${p.name}:${p.quantity}`)
            .join(", ")
        );
        setHasUnsyncedDraft(false);
      }
    } catch {
      setIsOnline(false);
    }
  }, [jobId, router]);

  useEffect(() => {
    loadJob();
  }, [loadJob]);

  function persistLocalDraft(
    nextPayload: JobDetailsPayload,
    nextNotes: string
  ) {
    setServerConfirmedMsg("");
    setHasUnsyncedDraft(true);
    if (user && job) {
      saveLocalJobDraft({
        userId: user.id,
        jobId: job.id,
        jobCode: job.jobCode,
        jobTitle: job.title,
        detailsPayload: nextPayload,
        workerNotes: nextNotes,
        dirty: true,
        savedLocallyAtIso: new Date().toISOString(),
      });
    }
  }

  function toggleChecklistItem(itemId: string) {
    const current = payload.checklist ?? [];
    const updated: ChecklistItem[] = current.map((item) =>
      item.id === itemId
        ? {
            ...item,
            completed: !item.completed,
            completedBy: user?.fullName,
            completedAt: new Date().toISOString(),
          }
        : item
    );
    const nextPayload = { ...payload, checklist: updated };
    setPayload(nextPayload);
    persistLocalDraft(nextPayload, workerNotes);
  }

  function toggleAcCheck(unitId: string, checkKey: string) {
    const unitChecks = payload.equipmentChecks?.[unitId] ?? [];
    const updated: AcUnitServiceCheck[] = unitChecks.map((c) =>
      c.key === checkKey ? { ...c, checked: !c.checked } : c
    );
    const nextPayload: JobDetailsPayload = {
      ...payload,
      equipmentChecks: {
        ...(payload.equipmentChecks ?? {}),
        [unitId]: updated,
      },
    };
    setPayload(nextPayload);
    persistLocalDraft(nextPayload, workerNotes);
  }

  function buildPayloadWithParts(): JobDetailsPayload {
    if (job?.jobType !== "AC_REPAIR") return payload;
    const partsUsed = partsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((tok) => {
        const [name, q] = tok.split(":");
        return { name: name.trim(), quantity: Math.max(1, Number(q) || 1) };
      });
    return { ...payload, partsUsed };
  }

  async function handleSaveProgressToServer() {
    if (!job || !user) return;
    setErrorMsg("");
    setServerConfirmedMsg("");
    if (!navigator.onLine) {
      setIsOnline(false);
      setErrorMsg(
        "No internet connection. Your checklist draft is preserved on this device until you reconnect."
      );
      return;
    }

    setBusy(true);
    const finalPayload = buildPayloadWithParts();
    try {
      const res = await fetch(`/api/jobs/${job.id}/progress`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          detailsPayload: finalPayload,
          workerNotes,
          realm: "field",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Server rejected update");
        return;
      }
      // Show success ONLY after server confirms!
      clearLocalJobDraft(user.id, job.id);
      setHasUnsyncedDraft(false);
      setJob(data.job);
      setServerConfirmedMsg("Progress confirmed and saved by server!");
    } catch {
      setIsOnline(false);
      setErrorMsg(
        "Connection dropped before server confirmation. Draft remains safely saved on your phone."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAdvanceStatus(
    nextStatus: JobStatus,
    explicitPauseReason?: string
  ) {
    if (!job || !user) return;
    setErrorMsg("");
    setServerConfirmedMsg("");
    const effectivePauseReason = (
      explicitPauseReason ?? pauseReasonInput
    ).trim();
    if (nextStatus === "PAUSED" && !effectivePauseReason) {
      setShowPostponeModal(true);
      setErrorMsg("Please enter a reason to postpone this job.");
      return;
    }
    if (!navigator.onLine) {
      setIsOnline(false);
      setErrorMsg(
        "Connection required to update job status. Draft changes remain saved on device."
      );
      return;
    }

    setBusy(true);
    const finalPayload = buildPayloadWithParts();
    try {
      const res = await fetch(`/api/jobs/${job.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          ...(nextStatus === "PAUSED"
            ? { pauseReason: effectivePauseReason }
            : {}),
          detailsPayload: finalPayload,
          workerNotes,
          realm: "field",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Status update failed");
        return;
      }
      // Confirmed by server!
      clearLocalJobDraft(user.id, job.id);
      setHasUnsyncedDraft(false);
      setJob(data.job);
      setShowPostponeModal(false);
      setPauseReasonInput("");
      setServerConfirmedMsg(
        nextStatus === "PAUSED"
          ? `Job postponed — Reason recorded: ${effectivePauseReason}`
          : `Server confirmed status: ${nextStatus.replace(/_/g, " ")}`
      );
      if (nextStatus === "COMPLETED") {
        setShowDonePopup(true);
      }
    } catch {
      setIsOnline(false);
      setErrorMsg(
        "Connection lost — status not confirmed yet. Retry once online."
      );
    } finally {
      setBusy(false);
    }
  }

  if (!job) {
    return (
      <div className="mx-auto min-h-screen max-w-md bg-slate-950 p-6 text-white">
        <Link
          href="/app"
          className="inline-flex items-center gap-2 text-xs font-bold text-emerald-300"
        >
          <ArrowLeft className="h-4 w-4" /> Back to My Jobs
        </Link>
        <p className="mt-8 text-sm">{errorMsg || "Loading job details..."}</p>
      </div>
    );
  }

  const isReadOnly = job.status === "COMPLETED" || job.status === "CANCELLED";
  const isWorkActive = job.status === "IN_PROGRESS";

  function handleAddCustomChecklistItem() {
    const label = newChecklistLabel.trim();
    if (!label) return;
    const nextChecklist = [
      ...(payload.checklist ?? []),
      {
        id: `custom-${Date.now()}`,
        label,
        required: false,
        completed: true,
      },
    ];
    const nextPayload = { ...payload, checklist: nextChecklist };
    setPayload(nextPayload);
    setNewChecklistLabel("");
    persistLocalDraft(nextPayload, workerNotes);
  }

  return (
    <div className="mx-auto min-h-screen max-w-md bg-slate-100 pb-32 shadow-2xl">
      {/* Sticky Mobile Top Bar */}
      <div className="sticky top-0 z-30 bg-gradient-to-r from-indigo-900 via-slate-900 to-teal-900 px-4 py-3.5 text-white shadow">
        <div className="flex items-center justify-between">
          <Link
            href="/app"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold"
          >
            <ArrowLeft className="h-4 w-4" />
            My Jobs
          </Link>
          <span className="font-mono text-xs font-bold text-cyan-200">
            {job.jobCode}
          </span>
          <JobStatusBadge status={job.status} />
        </div>
      </div>

      <div className="px-4 pt-4 space-y-4">
        {/* Connectivity & Draft Banners */}
        {!isOnline && (
          <div className="flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-100 p-3 text-xs font-extrabold text-amber-950">
            <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Offline: Status actions require a connection. Checklist edits are
              preserved on this device.
            </span>
          </div>
        )}

        {hasUnsyncedDraft && (
          <div className="flex items-center justify-between rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-900">
            <span className="flex items-center gap-1.5">
              <CloudOff className="h-4 w-4 text-amber-600" />
              Unsynced device draft (needs connection)
            </span>
            <button
              type="button"
              disabled={!isOnline || busy}
              onClick={handleSaveProgressToServer}
              className="rounded-xl bg-amber-500 px-2.5 py-1 text-[11px] font-extrabold text-white disabled:opacity-40"
            >
              Sync Now
            </button>
          </div>
        )}

        {serverConfirmedMsg && (
          <div className="flex items-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-extrabold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{serverConfirmedMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
            {errorMsg}
          </div>
        )}

        {job.status === "PAUSED" && (
          <div className="rounded-2xl border border-orange-300 bg-orange-50 px-4 py-3 text-xs font-bold text-orange-950">
            <p className="uppercase tracking-wider text-[10px] text-orange-700">
              Job Postponed / Paused
            </p>
            <p className="mt-0.5">
              Reason: {job.pauseReason || "Postponed on site"}
            </p>
          </div>
        )}

        {/* Site & Schedule Card */}
        <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <JobTypeBadge type={job.jobType} />
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                {job.serviceSubtype}
              </span>
              {job.isManual && (
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-extrabold text-indigo-700">
                  Manual
                </span>
              )}
            </div>
            <span className="text-xs font-extrabold text-indigo-700">
              {job.dateColombo} · {job.startTimeColombo}–{job.endTimeColombo}
            </span>
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">{job.title}</h1>
          <p className="flex items-start gap-1.5 text-xs font-semibold text-slate-700">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              {job.customerName} — {job.siteName}
              <span className="block font-normal text-slate-500">
                {job.siteAddress} ({job.siteCity})
              </span>
            </span>
          </p>

          <div className="grid grid-cols-1 gap-2 rounded-2xl bg-slate-50 p-3 text-xs">
            <a
              href={`tel:${job.siteContactPhone}`}
              className="flex items-center justify-between font-bold text-indigo-700"
            >
              <span className="flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5" />
                {job.siteContactName}: {job.siteContactPhone}
              </span>
              <span className="rounded-lg bg-indigo-100 px-2 py-0.5 text-[11px]">
                Call
              </span>
            </a>

            {job.siteAccessNotes && (
              <p className="flex items-start gap-1.5 text-slate-700">
                <Key className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>
                  <strong>Access:</strong> {job.siteAccessNotes}
                </span>
              </p>
            )}

            <p className="flex items-center gap-1.5 text-slate-600">
              <Users className="h-3.5 w-3.5 text-teal-600" />
              <strong>Assigned Crew:</strong>{" "}
              {job.assignedWorkers.map((w) => w.fullName).join(", ")}
            </p>
          </div>
        </div>

        {/* Cleaning Areas & Tasks */}
        {job.jobType === "CLEANING" &&
          ((payload.areas?.length ?? 0) > 0 ||
            (payload.tasks?.length ?? 0) > 0) && (
            <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs space-y-2">
              {payload.areas && payload.areas.length > 0 && (
                <div>
                  <strong className="text-emerald-950">Areas:</strong>{" "}
                  {payload.areas.join(" • ")}
                </div>
              )}
              {payload.tasks && payload.tasks.length > 0 && (
                <div>
                  <strong className="text-emerald-950">Tasks:</strong>{" "}
                  {payload.tasks.join(" • ")}
                </div>
              )}
            </div>
          )}

        {/* AC Equipment Service Checks */}
        {(job.jobType === "AC_PREVENTIVE" || job.jobType === "AC_REPAIR") &&
          job.acUnits.length > 0 && (
            <div className="rounded-3xl border border-sky-200 bg-white p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                  <AirVent className="h-4 w-4 text-sky-600" />
                  Site AC Equipment ({job.acUnits.length})
                </h2>
                {!isReadOnly && !isWorkActive && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                    Start Job to Check
                  </span>
                )}
              </div>
              {job.acUnits.map((u) => {
                const unitChecks = payload.equipmentChecks?.[u.id] ?? [];
                return (
                  <div
                    key={u.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-2"
                  >
                    <div>
                      <span className="font-mono font-extrabold text-sky-700">
                        {u.assetTag}
                      </span>{" "}
                      · <strong>{u.brand} {u.model}</strong>
                      <p className="text-[11px] text-slate-500">
                        SN: {u.serialNumber} · {u.installationLocation}
                      </p>
                    </div>
                    {unitChecks.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {unitChecks.map((chk) => (
                          <button
                            key={chk.key}
                            type="button"
                            disabled={isReadOnly || !isWorkActive}
                            onClick={() => toggleAcCheck(u.id, chk.key)}
                            className={`flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-left font-semibold disabled:opacity-60 ${
                              chk.checked
                                ? "border-emerald-400 bg-emerald-50 text-emerald-900"
                                : "border-slate-200 bg-white text-slate-800"
                            }`}
                          >
                            <input
                              type="checkbox"
                              readOnly
                              checked={chk.checked}
                              className="h-4 w-4 rounded"
                            />
                            <span>{chk.label}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

        {/* AC Repair Fault / Diagnosis / Work / Parts */}
        {job.jobType === "AC_REPAIR" && (
          <div className="rounded-3xl border border-rose-200 bg-white p-4 shadow-sm space-y-3 text-xs">
            <h2 className="text-sm font-extrabold text-rose-900">
              AC Repair Diagnostics &amp; Parts
            </h2>
            {payload.reportedFault && (
              <div className="rounded-xl bg-rose-50 p-2.5 text-rose-900">
                <strong>Reported Fault:</strong> {payload.reportedFault}
              </div>
            )}
            <div>
              <label className="block font-bold text-slate-700">Diagnosis</label>
              <input
                type="text"
                disabled={isReadOnly}
                value={payload.diagnosis ?? ""}
                onChange={(e) => {
                  const next = { ...payload, diagnosis: e.target.value };
                  setPayload(next);
                  persistLocalDraft(next, workerNotes);
                }}
                placeholder="Enter technical diagnosis..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700">
                Work Performed
              </label>
              <input
                type="text"
                disabled={isReadOnly}
                value={payload.workPerformed ?? ""}
                onChange={(e) => {
                  const next = { ...payload, workPerformed: e.target.value };
                  setPayload(next);
                  persistLocalDraft(next, workerNotes);
                }}
                placeholder="Describe repair work completed..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700">
                Parts Used (Name:Qty, comma-separated)
              </label>
              <input
                type="text"
                disabled={isReadOnly}
                value={partsInput}
                onChange={(e) => {
                  setPartsInput(e.target.value);
                  persistLocalDraft(payload, workerNotes);
                }}
                placeholder="e.g. 3.5uF Capacitor:1"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5"
              />
            </div>
          </div>
        )}

        {/* Interactive Checklist (Optional + Add Custom Work Item) */}
        <div
          id="job-work-checklist"
          className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Job Checklist
              </h2>
              <p className="text-[11px] font-semibold text-slate-500">
                Optional · Tick completed items or add custom work
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {!isReadOnly && !isWorkActive && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                  Start Job First
                </span>
              )}
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                {(payload.checklist ?? []).filter((c) => c.completed).length} /{" "}
                {(payload.checklist ?? []).length} Done
              </span>
            </div>
          </div>

          {(payload.checklist ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">
              No checklist items attached to this visit. You can still add custom
              items below or complete the job once work is done.
            </p>
          ) : (
            <div className="space-y-2">
              {(payload.checklist ?? []).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={isReadOnly || !isWorkActive}
                  onClick={() => toggleChecklistItem(item.id)}
                  className={`flex min-h-[48px] w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left text-xs font-bold transition active:scale-[0.99] disabled:opacity-60 ${
                    item.completed
                      ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                      : "border-slate-200 bg-slate-50 text-slate-800"
                  }`}
                >
                  <input
                    type="checkbox"
                    readOnly
                    checked={item.completed}
                    className="h-5 w-5 rounded accent-emerald-600"
                  />
                  <span className="flex-1">{item.label}</span>
                </button>
              ))}
            </div>
          )}

          {isWorkActive && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={newChecklistLabel}
                onChange={(e) => setNewChecklistLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCustomChecklistItem();
                  }
                }}
                placeholder="Add custom checklist / extra work item..."
                className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                disabled={!newChecklistLabel.trim()}
                onClick={handleAddCustomChecklistItem}
                className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                + Add
              </button>
            </div>
          )}
        </div>

        {/* Field Notes (No photo/camera inputs per specification) */}
        <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
          <label className="block text-sm font-extrabold text-slate-900">
            Field Notes &amp; Handover Remarks
          </label>
          <textarea
            rows={3}
            disabled={isReadOnly}
            placeholder="Write completion notes or observations..."
            value={workerNotes}
            onChange={(e) => {
              setWorkerNotes(e.target.value);
              persistLocalDraft(payload, e.target.value);
            }}
            className="w-full rounded-2xl border border-slate-300 p-3 text-xs"
          />
          {!isReadOnly && (
            <button
              type="button"
              disabled={!isOnline || busy}
              onClick={handleSaveProgressToServer}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 py-3 text-xs font-extrabold text-indigo-700 disabled:opacity-40"
            >
              <Save className="h-4 w-4" />
              {isOnline
                ? "Save Checklist & Notes to Server"
                : "Needs Connection to Save to Server"}
            </button>
          )}
        </div>
      </div>

      {/* One-Handed Sticky Primary Action Bar (Start -> Finish Work -> Complete) */}
      {!isReadOnly && (
        <div className="fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-slate-200 bg-white/95 p-3 backdrop-blur space-y-2">
          {job.status === "ASSIGNED" && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!isOnline || busy}
                  onClick={() => handleAdvanceStatus("ON_THE_WAY")}
                  className="rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 py-3.5 text-xs font-extrabold text-white shadow disabled:opacity-45"
                >
                  {!isOnline ? "Offline" : "On the Way"}
                </button>
                <button
                  type="button"
                  disabled={!isOnline || busy}
                  onClick={() => handleAdvanceStatus("IN_PROGRESS")}
                  className="rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 py-3.5 text-xs font-extrabold text-white shadow disabled:opacity-45"
                >
                  {!isOnline ? "Offline" : "Start Job →"}
                </button>
              </div>
              <button
                type="button"
                disabled={!isOnline || busy}
                onClick={() => {
                  setErrorMsg("");
                  setShowPostponeModal(true);
                }}
                className="w-full rounded-2xl border border-orange-300 bg-orange-50 py-2.5 text-xs font-extrabold text-orange-800 disabled:opacity-45"
              >
                Postpone Job
              </button>
            </div>
          )}

          {job.status === "ON_THE_WAY" && (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={!isOnline || busy}
                onClick={() => {
                  setErrorMsg("");
                  setShowPostponeModal(true);
                }}
                className="rounded-2xl border border-orange-300 bg-orange-50 py-3.5 text-xs font-extrabold text-orange-800 disabled:opacity-45"
              >
                Postpone
              </button>
              <button
                type="button"
                disabled={!isOnline || busy}
                onClick={() => handleAdvanceStatus("IN_PROGRESS")}
                className="col-span-2 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 py-3.5 text-sm font-extrabold text-white shadow disabled:opacity-45"
              >
                {!isOnline ? "Offline" : "Arrived & Start Job →"}
              </button>
            </div>
          )}

          {job.status === "IN_PROGRESS" && (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={!isOnline || busy}
                onClick={() => {
                  setErrorMsg("");
                  setShowPostponeModal(true);
                }}
                className="rounded-2xl border border-orange-300 bg-orange-50 py-3.5 text-xs font-extrabold text-orange-800 disabled:opacity-45"
              >
                Postpone Job
              </button>
              <button
                type="button"
                disabled={!isOnline || busy}
                onClick={() => handleAdvanceStatus("COMPLETED")}
                className="col-span-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 py-3.5 text-sm font-extrabold text-white shadow-lg disabled:opacity-45"
              >
                {!isOnline
                  ? "Complete (Needs Net)"
                  : busy
                  ? "Submitting..."
                  : "Complete Job ✓"}
              </button>
            </div>
          )}

          {job.status === "PAUSED" && (
            <button
              type="button"
              disabled={!isOnline || busy}
              onClick={() => handleAdvanceStatus("IN_PROGRESS")}
              className="w-full rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 py-3.5 text-sm font-extrabold text-white shadow disabled:opacity-45"
            >
              {!isOnline ? "Offline" : "Resume Job →"}
            </button>
          )}
        </div>
      )}

      {/* Postpone Job Reason Modal */}
      {showPostponeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-orange-200 bg-white p-5 text-slate-900 shadow-2xl space-y-4">
            <div>
              <span className="inline-block rounded-full bg-orange-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-orange-800">
                Postpone Job
              </span>
              <h3 className="mt-1 text-base font-extrabold text-slate-900">
                Why is this job being postponed?
              </h3>
              <p className="text-xs text-slate-500">
                Enter a reason so both Main Office &amp; Partner Admin dashboards show it immediately.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                "Customer not available",
                "Site locked / No access",
                "Spare parts required",
                "Weather / Heavy rain",
                "Client requested reschedule",
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPauseReasonInput(preset)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                    pauseReasonInput === preset
                      ? "border-orange-500 bg-orange-500 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-orange-50"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              required
              placeholder="Write the exact reason for postponing..."
              value={pauseReasonInput}
              onChange={(e) => setPauseReasonInput(e.target.value)}
              className="w-full rounded-2xl border border-slate-300 p-3 text-xs font-semibold focus:border-orange-500 focus:outline-none"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowPostponeModal(false)}
                className="rounded-2xl border border-slate-200 bg-slate-50 py-3 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !pauseReasonInput.trim()}
                onClick={() =>
                  handleAdvanceStatus("PAUSED", pauseReasonInput.trim())
                }
                className="rounded-2xl bg-gradient-to-r from-orange-500 to-rose-600 py-3 text-xs font-extrabold text-white shadow disabled:opacity-45"
              >
                {busy ? "Postponing..." : "Confirm Postpone"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Celebratory Animated "You're Done!" Popup */}
      {showDonePopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-emerald-300/40 bg-white p-6 text-center text-slate-900 shadow-2xl space-y-4">
            {/* Confetti / Sparkle Burst */}
            <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/35" />
              <span className="absolute -left-3 top-1 animate-bounce text-amber-400">
                <Sparkles className="h-5 w-5" />
              </span>
              <span className="absolute -right-3 top-2 animate-bounce text-cyan-500 [animation-delay:150ms]">
                <PartyPopper className="h-5 w-5" />
              </span>
              <span className="absolute -bottom-1 right-1 animate-pulse text-emerald-500">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="relative flex h-20 w-20 animate-bounce items-center justify-center rounded-full bg-gradient-to-tr from-emerald-500 via-teal-500 to-cyan-500 text-white shadow-xl shadow-emerald-500/40 [animation-duration:1.4s]">
                <CheckCircle2 className="h-11 w-11" />
              </div>
            </div>

            <div className="space-y-1">
              <span className="inline-block rounded-full bg-emerald-100 px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                Job Completed ✓
              </span>
              <h2 className="text-2xl font-extrabold text-slate-900">
                You&apos;re Done!
              </h2>
              <p className="text-xs font-semibold text-slate-600">
                Great work! Your checklist &amp; completion record have been
                synced to the main office live monitor.
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 text-left text-xs space-y-1">
              <p className="font-mono font-bold text-emerald-800">
                {job.jobCode} · {job.dateColombo}
              </p>
              <p className="font-extrabold text-slate-900">{job.title}</p>
              <p className="text-slate-600">
                {job.customerName} — {job.siteName}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowDonePopup(false);
                  router.push("/app");
                }}
                className="w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-emerald-500/30 hover:brightness-110"
              >
                Back to My Jobs →
              </button>
              <button
                type="button"
                onClick={() => setShowDonePopup(false)}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Stay &amp; View Job Summary
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
