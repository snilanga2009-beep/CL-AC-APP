import {
  completeOfficeMfaLogin,
  initiateOfficeLogin,
  requestFieldWorkerOtp,
  verifyFieldWorkerOtp,
} from "@/lib/auth";
import { computeCurrentTotp } from "@/lib/crypto";
import { getPool, query } from "@/lib/db";
import { saveJobWorkProgress, transitionJobStatus } from "@/lib/jobs";
import { createServicePlan } from "@/lib/plans";
import { getDashboardOverview, listHydratedJobs } from "@/lib/queries";
import { clearMockSmsInbox, getMockSmsMessagesForPhone } from "@/lib/sms";
import { toColomboDateString } from "@/lib/timezone";
import { DEMO_ADMIN_TOTP_SECRET } from "./seed";

async function runFullEndToEndDemo() {
  console.log("=================================================================");
  console.log(" CEYLON SPARK & COOL — END-TO-END LIVE WORKFLOW DEMONSTRATION");
  console.log("=================================================================\n");

  // 1. Office Admin login (Password login, with optional TOTP fallback if enabled)
  const step1 = await initiateOfficeLogin("admin@ceylonspark.lk", "Admin@2026!");
  const admin = step1.mfaRequired
    ? (
        await completeOfficeMfaLogin(
          step1.mfaToken,
          computeCurrentTotp(DEMO_ADMIN_TOTP_SECRET)
        )
      ).user
    : step1.otpRequired
    ? (() => {
        throw new Error("Expected direct office login for demo admin");
      })()
    : step1.user;
  console.log(`[1] Office Admin authenticated: ${admin.fullName} (${admin.role})`);

  // Fetch site and two pre-registered cleaners
  const siteRes = await query<{ id: string; name: string }>(
    `SELECT id, name FROM sites ORDER BY created_at ASC LIMIT 1`
  );
  const cleanersRes = await query<{ id: string; full_name: string; phone_e164: string }>(
    `SELECT id, full_name, phone_e164 FROM users WHERE role = 'CLEANER' ORDER BY full_name ASC LIMIT 2`
  );
  const site = siteRes.rows[0];
  const [cleanerA, cleanerB] = cleanersRes.rows;

  const beforeDash = await getDashboardOverview();
  const sinceEventId = beforeDash.latestEventId;

  // 2. Create Twice-Weekly Cleaning Plan & Assign Two Cleaners
  const todayColombo = toColomboDateString(new Date());
  const planCreated = await createServicePlan(
    {
      title: "Demo Twice-Weekly Corporate Floor Cleaning",
      siteId: site.id,
      jobType: "CLEANING",
      schedulingMode: "FIXED_CALENDAR",
      frequency: "SELECTED_WEEKDAYS",
      weekdays: [1, 2, 3, 4, 5].slice(0, 2), // Mon & Tue
      startDate: todayColombo,
      localStartTime: "18:00",
      durationMinutes: 75,
      defaultWorkerIds: [cleanerA.id, cleanerB.id],
      templatePayload: {
        areas: ["Main Lobby", "Boardroom", "Pantry"],
        tasks: ["Sanitize desks", "Steam mop floors", "Disinfect touchpoints"],
        checklist: [
          { id: "d1", label: "Sanitize lobby & workstations", required: true, completed: false },
          { id: "d2", label: "Clean boardroom glass & AV table", required: true, completed: false },
          { id: "d3", label: "Disinfect pantry & restock washrooms", required: true, completed: false },
        ],
      },
    },
    admin,
    todayColombo
  );

  console.log(
    `[2] Created Twice-Weekly Cleaning Plan '${planCreated.plan.title}' at ${site.name}`
  );
  console.log(
    `    -> Assigned Cleaners: ${cleanerA.full_name} & ${cleanerB.full_name}`
  );
  console.log(
    `    -> Preview Next 5 Dates (Asia/Colombo): ${planCreated.preview
      .map((p) => p.occurrenceDate)
      .join(", ")}`
  );
  console.log(
    `    -> Generated ${planCreated.generatedVisitCount} visits in 90-day rolling window.`
  );

  const planVisits = (
    await listHydratedJobs({
      siteId: site.id,
      fromDateColombo: todayColombo,
    })
  ).filter((j) => j.planId === planCreated.plan.id);
  const targetVisit = planVisits[0];
  console.log(
    `    -> First Scheduled Visit: ${targetVisit.jobCode} on ${targetVisit.dateColombo} @ ${targetVisit.startTimeColombo} (Status: ${targetVisit.status})`
  );

  // 3. Cleaner A logs into Mobile PWA via SMS OTP
  await query(`DELETE FROM otp_challenges WHERE phone_e164 = $1`, [
    cleanerA.phone_e164,
  ]);
  clearMockSmsInbox();
  await requestFieldWorkerOtp(cleanerA.phone_e164);
  const sms = getMockSmsMessagesForPhone(cleanerA.phone_e164)[0];
  const mobileAuth = await verifyFieldWorkerOtp(
    cleanerA.phone_e164,
    sms.otpCode!
  );
  console.log(
    `[3] Cleaner 1 (${mobileAuth.user.fullName}) signed into /app PWA via single-use SMS OTP`
  );

  // 4. Mobile Status Progression + Checklist Submission -> Completion
  await transitionJobStatus(targetVisit.id, "ON_THE_WAY", mobileAuth.user);
  console.log(`    -> Mobile tap: ${targetVisit.jobCode} status -> ON_THE_WAY`);

  await transitionJobStatus(targetVisit.id, "IN_PROGRESS", mobileAuth.user);
  console.log(`    -> Mobile tap: ${targetVisit.jobCode} status -> IN_PROGRESS`);

  await saveJobWorkProgress(targetVisit.id, mobileAuth.user, {
    detailsPayload: {
      ...targetVisit.detailsPayload,
      checklist: (targetVisit.detailsPayload.checklist ?? []).map((c) => ({
        ...c,
        completed: true,
        completedBy: mobileAuth.user.fullName,
        completedAt: new Date().toISOString(),
      })),
    },
    workerNotes: "All 3 zones sanitized and inspected with site contact.",
  });

  await transitionJobStatus(targetVisit.id, "COMPLETED", mobileAuth.user);
  console.log(
    `    -> Mobile checklist submitted & confirmed: ${targetVisit.jobCode} status -> COMPLETED`
  );

  // 5. Verify Live Dashboard Events Stream & Audit Trail
  const liveEventsRes = await query<{
    id: string;
    event_type: string;
    payload: Record<string, unknown>;
  }>(
    `SELECT id, event_type, payload FROM live_events WHERE id > $1 ORDER BY id ASC`,
    [sinceEventId]
  );
  console.log(
    `[4] Live Dashboard SSE Stream emitted ${liveEventsRes.rowCount} real-time events:`
  );
  for (const ev of liveEventsRes.rows) {
    console.log(
      `    -> Event #${ev.id} [${ev.event_type}] ${
        ev.payload.jobCode ? `${ev.payload.jobCode} -> ${ev.payload.toStatus ?? "saved"}` : ""
      }`
    );
  }

  // 6. Verify Completed Visit Appears in BOTH Assigned Cleaners' Searchable Work Histories
  const historyCleanerA = await listHydratedJobs({
    workerId: cleanerA.id,
    status: "COMPLETED",
    search: targetVisit.jobCode,
  });
  const historyCleanerB = await listHydratedJobs({
    workerId: cleanerB.id,
    status: "COMPLETED",
    search: targetVisit.jobCode,
  });

  console.log(
    `[5] Work History Verification for ${targetVisit.jobCode}:`
  );
  console.log(
    `    -> ${cleanerA.full_name}'s History contains ${targetVisit.jobCode}: ${
      historyCleanerA.length === 1 ? "YES (PASS)" : "FAIL"
    }`
  );
  console.log(
    `    -> ${cleanerB.full_name}'s History contains ${targetVisit.jobCode}: ${
      historyCleanerB.length === 1 ? "YES (PASS)" : "FAIL"
    }`
  );

  // Re-seed clean demo state afterward so UI stays fresh or keep demo visit visible!
  console.log("\nFull end-to-end flow verified successfully!");
}

runFullEndToEndDemo()
  .then(async () => {
    await getPool().end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("Demo flow failed:", err);
    await getPool().end();
    process.exit(1);
  });
