import { HydratedJob } from "./queries";

export function formatHms(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(
    2,
    "0"
  )}:${String(secs).padStart(2, "0")}`;
}

export function getLiveJobTelemetry(job: HydratedJob, nowMs: number) {
  const checklist = job.detailsPayload.checklist ?? [];
  const acChecks = Object.values(job.detailsPayload.equipmentChecks ?? {}).flat();
  const totalChecks = checklist.length + acChecks.length;
  const doneChecks =
    checklist.filter((c) => c.completed).length +
    acChecks.filter((c) => c.checked).length;

  const startMs = new Date(
    job.actualStartAtIso || job.scheduledStartIso
  ).getTime();
  const scheduledStartMs = new Date(job.scheduledStartIso).getTime();
  const plannedSeconds = Math.max(60, job.durationMinutes * 60);
  const pausedOffsetSec = Number(job.totalPausedSeconds ?? 0);
  const currentPauseSec =
    job.status === "PAUSED" && job.pausedAtIso
      ? Math.max(0, Math.floor((nowMs - new Date(job.pausedAtIso).getTime()) / 1000))
      : 0;
  const elapsedSeconds = Math.max(
    0,
    Math.floor((nowMs - startMs) / 1000) - pausedOffsetSec - currentPauseSec
  );

  let progressPercent = 0;
  if (job.status === "COMPLETED") {
    progressPercent = 100;
  } else if (job.status === "CANCELLED") {
    progressPercent = 0;
  } else if (job.status === "IN_PROGRESS" || job.status === "PAUSED") {
    const timePct = Math.min(
      100,
      Math.round((elapsedSeconds / plannedSeconds) * 100)
    );
    const checkPct =
      totalChecks > 0 ? Math.round((doneChecks / totalChecks) * 100) : timePct;
    progressPercent =
      totalChecks > 0
        ? Math.max(15, Math.min(98, Math.round(checkPct * 0.65 + timePct * 0.35)))
        : Math.max(15, Math.min(95, timePct));
  } else if (job.status === "ON_THE_WAY") {
    progressPercent = 30;
  } else if (job.status === "ASSIGNED") {
    progressPercent = 15;
  } else {
    progressPercent = 5;
  }

  let counterText = "";
  let counterSubtext = "";
  if (job.status === "IN_PROGRESS") {
    counterText = formatHms(elapsedSeconds);
    const remainingSec = plannedSeconds - elapsedSeconds;
    counterSubtext =
      remainingSec >= 0
        ? `${Math.ceil(remainingSec / 60)}m left of ${job.durationMinutes}m`
        : `+${Math.ceil(Math.abs(remainingSec) / 60)}m overtime`;
  } else if (job.status === "PAUSED") {
    counterText = formatHms(elapsedSeconds);
    counterSubtext = job.pauseReason ? `Paused · ${job.pauseReason}` : "Paused on site";
  } else if (job.status === "ON_THE_WAY") {
    const diffSec = Math.floor((scheduledStartMs - nowMs) / 1000);
    counterText = formatHms(Math.abs(diffSec));
    counterSubtext =
      diffSec >= 0 ? "En route · starts in" : "En route · past start";
  } else if (job.status === "COMPLETED") {
    counterText = job.actualDurationMinutes
      ? `${job.actualDurationMinutes}m`
      : `${job.durationMinutes}m`;
    counterSubtext = "Completed";
  } else {
    const diffSec = Math.floor((scheduledStartMs - nowMs) / 1000);
    counterText = formatHms(Math.abs(diffSec));
    counterSubtext = diffSec >= 0 ? "Starts in" : "Late by";
  }

  return {
    totalChecks,
    doneChecks,
    progressPercent,
    counterText,
    counterSubtext,
  };
}
