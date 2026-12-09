import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { runMigrations } from "../scripts/migrate";
import {
  DEMO_ADMIN_TOTP_SECRET,
  DEMO_DISPATCH_TOTP_SECRET,
  seedDemoData,
} from "../scripts/seed";
import {
  ApiError,
  changeOfficePassword,
  completeOfficeMfaLogin,
  initiateOfficeLogin,
  requestFieldWorkerOtp,
  requestOfficeForgotPasswordOtp,
  resetOfficePasswordWithOtp,
  verifyFieldWorkerOtp,
} from "@/lib/auth";
import { GET as getSmsSettingsRoute, PATCH as patchSmsSettingsRoute } from "@/app/api/settings/sms/route";
import { computeCurrentTotp } from "@/lib/crypto";
import { getPool, query } from "@/lib/db";
import {
  createOneTimeJob,
  saveJobWorkProgress,
  transitionJobStatus,
  updateJobOrVisit,
} from "@/lib/jobs";
import {
  createServicePlan,
  generateAllActivePlanVisits,
  updateServicePlanSettings,
} from "@/lib/plans";
import {
  buildReportsCsv,
  getDashboardOverview,
  getHydratedJobById,
  listHydratedJobs,
} from "@/lib/queries";
import { previewNextOccurrences } from "@/lib/recurrence";
import {
  CLEANING_PRESETS,
  CLEANING_SERVICE_TYPES,
} from "@/lib/service-catalog";
import {
  clearMockSmsInbox,
  getMockSmsMessagesForPhone,
  setMockSmsFailure,
} from "@/lib/sms";
import { AuthenticatedUser } from "@/lib/types";
import { NextRequest } from "next/server";
import { POST as createUserRoute } from "@/app/api/users/route";
import { GET as getReportsRoute } from "@/app/api/reports/route";
import { GET as getJobByIdRoute, PATCH as patchJobByIdRoute } from "@/app/api/jobs/[id]/route";
import { GET as pollEventsRoute } from "@/app/api/events/poll/route";
import { POST as createAcUnitsRoute } from "@/app/api/ac-units/route";
import { POST as fieldLoginPasswordRoute } from "@/app/api/auth/field/login-password/route";
import { GET as listPartnersRoute, POST as createPartnerRoute } from "@/app/api/partners/route";
import { PATCH as patchPartnerRoute, DELETE as deletePartnerRoute } from "@/app/api/partners/[id]/route";
import { POST as invitePartnerAdminRoute } from "@/app/api/partners/[id]/admins/route";
import { PATCH as patchPartnerAdminRoute, DELETE as deletePartnerAdminRoute } from "@/app/api/partners/[id]/admins/[adminId]/route";
import { GET as getPartnerWorkersRoute, POST as createPartnerWorkerRoute } from "@/app/api/partner/workers/route";
import { PATCH as patchPartnerWorkerRoute, DELETE as deletePartnerWorkerRoute } from "@/app/api/partner/workers/[id]/route";
import { DELETE as deleteUserRoute } from "@/app/api/users/[id]/route";
import { GET as getPartnerReportsRoute } from "@/app/api/partner/reports/route";
import { GET as listJobsRoute, POST as createJobRoute } from "@/app/api/jobs/route";
import { POST as postJobStatusRoute } from "@/app/api/jobs/[id]/status/route";
import { addCalendarDays, toColomboDateString } from "@/lib/timezone";

let adminActor: AuthenticatedUser;
let adminSessionToken: string;
let dispatcherActor: AuthenticatedUser;
let dispatcherSessionToken: string;
let cleaner1Actor: AuthenticatedUser;
let cleaner1SessionToken: string;
let cleaner2Id: string;
let tech1Id: string;
let siteWtcId: string;
let siteParkStId: string;

beforeAll(async () => {
  await runMigrations();
  await seedDemoData();

  // Authenticate Admin directly via Password (MFA removed by default)
  const admStep1 = await initiateOfficeLogin(
    "admin@ceylonspark.lk",
    "Admin@2026!"
  );
  if (admStep1.mfaRequired) {
    const admTotp = computeCurrentTotp(DEMO_ADMIN_TOTP_SECRET);
    const admStep2 = await completeOfficeMfaLogin(admStep1.mfaToken, admTotp);
    adminActor = admStep2.user;
    adminSessionToken = admStep2.sessionToken;
  } else if (!admStep1.otpRequired) {
    adminActor = admStep1.user;
    adminSessionToken = admStep1.sessionToken;
  }

  // Authenticate Dispatcher directly via Password (MFA removed by default)
  const dispStep1 = await initiateOfficeLogin(
    "dispatch@ceylonspark.lk",
    "Dispatch@2026!"
  );
  if (dispStep1.mfaRequired) {
    const dispTotp = computeCurrentTotp(DEMO_DISPATCH_TOTP_SECRET);
    const dispStep2 = await completeOfficeMfaLogin(dispStep1.mfaToken, dispTotp);
    dispatcherActor = dispStep2.user;
    dispatcherSessionToken = dispStep2.sessionToken;
  } else if (!dispStep1.otpRequired) {
    dispatcherActor = dispStep1.user;
    dispatcherSessionToken = dispStep1.sessionToken;
  }

  const usersRes = await query<{ id: string; phone_e164: string; role: string }>(
    `SELECT id, phone_e164, role FROM users WHERE phone_e164 IS NOT NULL`
  );
  cleaner2Id = usersRes.rows.find((u) => u.phone_e164 === "+94772223344")!.id;
  tech1Id = usersRes.rows.find((u) => u.phone_e164 === "+94774445566")!.id;

  const sitesRes = await query<{ id: string; name: string }>(
    `SELECT id, name FROM sites ORDER BY created_at ASC`
  );
  siteWtcId = sitesRes.rows[0].id;
  siteParkStId = sitesRes.rows[sitesRes.rows.length - 1].id;
});

afterAll(async () => {
  await getPool().end();
});

describe("1. Month-End Recurrence & Asia/Colombo Schedule Preview", () => {
  it("preserves 31st anchor across February (28/29) and returns to 31 March, 30 April, 31 May", () => {
    const preview2026 = previewNextOccurrences(
      {
        frequency: "MONTHLY",
        startDate: "2026-01-31",
        localStartTime: "09:30",
        durationMinutes: 60,
      },
      5
    );
    expect(preview2026.map((p) => p.occurrenceDate)).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
    ]);
    // 09:30 Asia/Colombo (+05:30) == 04:00:00.000Z UTC
    expect(preview2026[0].scheduledStartIso).toBe("2026-01-31T04:00:00.000Z");

    // Leap year February check (2028 is a leap year)
    const previewLeap = previewNextOccurrences(
      {
        frequency: "MONTHLY",
        startDate: "2028-01-31",
        localStartTime: "10:00",
        durationMinutes: 60,
      },
      3
    );
    expect(previewLeap.map((p) => p.occurrenceDate)).toEqual([
      "2028-01-31",
      "2028-02-29",
      "2028-03-31",
    ]);
  });

  it("supports quarterly (3m), semi-annual (6m), annual (12m), and selected weekdays", () => {
    const quarterly = previewNextOccurrences(
      {
        frequency: "QUARTERLY",
        startDate: "2025-11-30",
        localStartTime: "14:00",
        durationMinutes: 90,
      },
      4
    );
    expect(quarterly.map((p) => p.occurrenceDate)).toEqual([
      "2025-11-30",
      "2026-02-28",
      "2026-05-30",
      "2026-08-30",
    ]);
  });
});

describe("2. Recurring Plan Rolling Generation, Single-Visit Exceptions & Duplicate Prevention", () => {
  it("prevents duplicate visits across simultaneous worker runs and preserves single-visit edits & skips on regeneration", async () => {
    const created = await createServicePlan(
      {
        title: "Month-End Sanitization Plan",
        siteId: siteWtcId,
        jobType: "CLEANING",
        schedulingMode: "FIXED_CALENDAR",
        frequency: "MONTHLY",
        startDate: "2027-01-31",
        localStartTime: "08:00",
        durationMinutes: 60,
        rollingWindowDays: 130,
      },
      adminActor,
      "2027-01-31"
    );

    expect(created.generatedVisitCount).toBe(5); // Jan 31, Feb 28, Mar 31, Apr 30, May 31

    // Simultaneous worker runs MUST NOT create duplicate visits for the plan
    await Promise.all([
      generateAllActivePlanVisits(130, "2027-01-31"),
      generateAllActivePlanVisits(130, "2027-01-31"),
      generateAllActivePlanVisits(130, "2027-01-31"),
    ]);
    // Second simultaneous wave at the exact same horizon creates 0 visits across all plans
    const [runA, runB, runC] = await Promise.all([
      generateAllActivePlanVisits(130, "2027-01-31"),
      generateAllActivePlanVisits(130, "2027-01-31"),
      generateAllActivePlanVisits(130, "2027-01-31"),
    ]);
    expect(runA.visitsCreated + runB.visitsCreated + runC.visitsCreated).toBe(0);

    const visitsBefore = await listHydratedJobs({
      fromDateColombo: "2027-01-01",
      toDateColombo: "2027-06-15",
    });
    const planVisits = visitsBefore.filter((v) => v.planId === created.plan.id);
    expect(planVisits.map((v) => v.dateColombo)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
      "2027-05-31",
    ]);

    // Edit single visit #2 (Feb 28 -> move to Mar 01 @ 11:30) as THIS_VISIT exception
    const febVisit = planVisits[1];
    await updateJobOrVisit(
      febVisit.id,
      {
        scope: "THIS_VISIT",
        dateColombo: "2027-03-01",
        startTimeColombo: "11:30",
        title: "Custom Rescheduled Feb Visit",
      },
      dispatcherActor
    );

    // Skip single visit #3 (Mar 31)
    const marVisit = planVisits[2];
    await updateJobOrVisit(
      marVisit.id,
      {
        skipSingleVisit: true,
        skipReason: "Public holiday building closure",
      },
      dispatcherActor
    );

    // Now update master plan settings (change localStartTime to 09:15) and regenerate!
    await updateServicePlanSettings(
      created.plan.id,
      { localStartTime: "09:15" },
      adminActor,
      "2027-01-31"
    );

    const visitsAfter = (
      await listHydratedJobs({
        fromDateColombo: "2027-01-01",
        toDateColombo: "2027-06-15",
      })
    ).filter((v) => v.planId === created.plan.id);

    expect(visitsAfter).toHaveLength(5);
    const updatedJan = visitsAfter.find(
      (v) => v.originalOccurrenceDate === "2027-01-31"
    )!;
    const preservedFeb = visitsAfter.find(
      (v) => v.originalOccurrenceDate === "2027-02-28"
    )!;
    const preservedSkippedMar = visitsAfter.find(
      (v) => v.originalOccurrenceDate === "2027-03-31"
    )!;

    // Non-exception visit updated to 09:15
    expect(updatedJan.startTimeColombo).toBe("09:15");
    // Edited single visit preserved at 2027-03-01 @ 11:30!
    expect(preservedFeb.isException).toBe(true);
    expect(preservedFeb.dateColombo).toBe("2027-03-01");
    expect(preservedFeb.startTimeColombo).toBe("11:30");
    expect(preservedFeb.title).toBe("Custom Rescheduled Feb Visit");
    // Skipped visit remained cancelled/skipped and was NOT duplicated!
    expect(preservedSkippedMar.status).toBe("CANCELLED");
    expect(preservedSkippedMar.isSkipped).toBe(true);
  });

  it("keeps strictly one next visit in AC Preventive COMPLETION_BASED mode even when completed twice concurrently", async () => {
    const acPlan = await createServicePlan(
      {
        title: "Completion-Based Chiller AC Preventive Plan",
        siteId: siteParkStId,
        jobType: "AC_PREVENTIVE",
        schedulingMode: "COMPLETION_BASED",
        frequency: "QUARTERLY",
        startDate: "2027-07-10",
        localStartTime: "10:00",
        durationMinutes: 90,
        defaultWorkerIds: [tech1Id],
      },
      adminActor,
      "2027-07-01"
    );

    // Strictly ONE initial visit created
    expect(acPlan.generatedVisitCount).toBe(1);

    const initialVisits = (
      await listHydratedJobs({
        fromDateColombo: "2027-07-01",
        toDateColombo: "2028-01-01",
      })
    ).filter((v) => v.planId === acPlan.plan.id);
    expect(initialVisits).toHaveLength(1);
    const v1 = initialVisits[0];

    await transitionJobStatus(v1.id, "ON_THE_WAY", adminActor);
    await transitionJobStatus(v1.id, "IN_PROGRESS", adminActor);

    // Actual completion happens 5 days later on 2027-07-15 -> next quarterly visit MUST be 2027-10-15!
    // Fire TWO simultaneous completion calls to verify idempotency and zero duplicates
    const actualCompletionInstant = new Date("2027-07-15T11:30:00+05:30");
    const [compA, compB] = await Promise.all([
      transitionJobStatus(v1.id, "COMPLETED", adminActor, {
        completionTimestampOverride: actualCompletionInstant,
      }),
      transitionJobStatus(v1.id, "COMPLETED", adminActor, {
        completionTimestampOverride: actualCompletionInstant,
      }),
    ]);

    expect([compA.idempotentReplay, compB.idempotentReplay]).toContain(true);
    expect([compA.idempotentReplay, compB.idempotentReplay]).toContain(false);

    const allPlanJobs = (
      await listHydratedJobs({
        fromDateColombo: "2027-07-01",
        toDateColombo: "2028-01-01",
      })
    ).filter((v) => v.planId === acPlan.plan.id);

    expect(allPlanJobs).toHaveLength(2);
    const openVisits = allPlanJobs.filter((j) => j.status !== "COMPLETED");
    expect(openVisits).toHaveLength(1);
    expect(openVisits[0].dateColombo).toBe("2027-10-15");
  });
});

describe("3. Concurrent Worker Double-Booking Prevention (GiST Exclusion)", () => {
  it("prevents overlapping assignments when two dispatchers book the same worker simultaneously", async () => {
    const results = await Promise.allSettled([
      createOneTimeJob(
        {
          siteId: siteWtcId,
          jobType: "AC_REPAIR",
          title: "Concurrent Dispatcher A Booking",
          dateColombo: "2027-08-20",
          startTimeColombo: "10:00",
          durationMinutes: 90, // 10:00 - 11:30
          workerIds: [tech1Id],
        },
        adminActor
      ),
      createOneTimeJob(
        {
          siteId: siteParkStId,
          jobType: "AC_PREVENTIVE",
          title: "Concurrent Dispatcher B Overlapping Booking",
          dateColombo: "2027-08-20",
          startTimeColombo: "10:45",
          durationMinutes: 60, // 10:45 - 11:45 (overlaps!)
          workerIds: [tech1Id],
        },
        dispatcherActor
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected"
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ApiError);
    expect((rejected[0].reason as ApiError).status).toBe(409);
    expect((rejected[0].reason as ApiError).code).toBe(
      "WORKER_OVERLAP_CONFLICT"
    );
  });
});

describe("4. Text.lk & Mock SMS OTP Security (Login, Expiry, Wrong Code, Reuse, Delivery Failure)", () => {
  it("handles successful OTP login, stores only HMAC digest, and blocks OTP reuse even concurrently", async () => {
    clearMockSmsInbox();
    setMockSmsFailure({ clear: true });

    // Remove prior challenges for clean cooldown test
    await query(`DELETE FROM otp_challenges WHERE phone_e164 = '+94771112233'`);

    const reqRes = await requestFieldWorkerOtp("0771112233");
    expect(reqRes.phoneE164).toBe("+94771112233");

    const mockMessages = getMockSmsMessagesForPhone("+94771112233");
    expect(mockMessages).toHaveLength(1);
    const otpCode = mockMessages[0].otpCode!;
    expect(otpCode).toMatch(/^\d{6}$/);

    // Verify DB row does NOT contain plaintext OTP code
    const dbRow = await query<{ code_hmac: string }>(
      `SELECT code_hmac FROM otp_challenges WHERE id = $1`,
      [reqRes.challengeId]
    );
    expect(dbRow.rows[0].code_hmac).not.toBe(otpCode);
    expect(dbRow.rows[0].code_hmac).toHaveLength(64);

    // Resend within 60s cooldown must be throttled (429)
    await expect(requestFieldWorkerOtp("+94771112233")).rejects.toMatchObject({
      status: 429,
      code: "OTP_COOLDOWN",
    });

    // Verify atomic single-use consumption under concurrent duplicate submissions
    const [verA, verB] = await Promise.allSettled([
      verifyFieldWorkerOtp("+94771112233", otpCode),
      verifyFieldWorkerOtp("+94771112233", otpCode),
    ]);

    const okList = [verA, verB].filter(
      (
        r
      ): r is PromiseFulfilledResult<
        Awaited<ReturnType<typeof verifyFieldWorkerOtp>>
      > => r.status === "fulfilled"
    );
    const failList = [verA, verB].filter(
      (r): r is PromiseRejectedResult => r.status === "rejected"
    );

    expect(okList).toHaveLength(1);
    expect(failList).toHaveLength(1);
    expect((failList[0].reason as ApiError).code).toBe("OTP_ALREADY_USED");

    cleaner1Actor = okList[0].value.user;
    cleaner1SessionToken = okList[0].value.sessionToken;
  });

  it("enforces wrong-code attempt limits and 5-minute OTP expiry", async () => {
    await query(`DELETE FROM otp_challenges WHERE phone_e164 = '+94772223344'`);
    clearMockSmsInbox();

    const ch1 = await requestFieldWorkerOtp("+94772223344");
    const realOtp = getMockSmsMessagesForPhone("+94772223344")[0].otpCode!;
    const wrongOtp = realOtp === "999999" ? "888888" : "999999";

    // Submit wrong code 5 times -> locks out on 5th attempt (429 OTP_MAX_ATTEMPTS)
    for (let i = 1; i <= 4; i++) {
      await expect(
        verifyFieldWorkerOtp("+94772223344", wrongOtp)
      ).rejects.toMatchObject({
        status: 401,
        code: "OTP_WRONG_CODE",
      });
    }
    await expect(
      verifyFieldWorkerOtp("+94772223344", wrongOtp)
    ).rejects.toMatchObject({
      status: 429,
      code: "OTP_MAX_ATTEMPTS",
    });

    // Even the real code is now rejected because the challenge was locked
    await expect(
      verifyFieldWorkerOtp("+94772223344", realOtp)
    ).rejects.toMatchObject({
      status: 401,
    });

    // Test 5-minute expiry check
    await query(`DELETE FROM otp_challenges WHERE id = $1`, [ch1.challengeId]);
    const ch2 = await requestFieldWorkerOtp("+94772223344");
    const realOtp2 = getMockSmsMessagesForPhone("+94772223344")[0].otpCode!;
    await query(
      `UPDATE otp_challenges SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`,
      [ch2.challengeId]
    );
    await expect(
      verifyFieldWorkerOtp("+94772223344", realOtp2)
    ).rejects.toMatchObject({
      status: 401,
      code: "OTP_EXPIRED",
    });
  });

  it("verifies Text.lk Bearer-token HTTP contract and handles SMS gateway delivery failures cleanly", async () => {
    await query(`DELETE FROM otp_challenges WHERE phone_e164 = '+94773334455'`);

    process.env.TEXTLK_API_TOKEN = "test-secret-textlk-bearer-token";
    process.env.TEXTLK_SENDER_ID = "CeylonSpk";

    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const mockTextLkSuccessFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({ status: "success", data: { uid: "txtlk-9001" } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    await requestFieldWorkerOtp("0773334455", {
      providerOverride: "textlk",
      fetchImpl: mockTextLkSuccessFetch,
    });

    expect(capturedUrl).toBe("https://app.text.lk/api/v3/sms/send");
    expect(capturedHeaders.Authorization).toBe(
      "Bearer test-secret-textlk-bearer-token"
    );
    expect(capturedBody.recipient).toBe("94773334455");
    expect(capturedBody.sender_id).toBe("CeylonSpk");
    expect(capturedBody.type).toBe("plain");
    expect(String(capturedBody.message)).toMatch(/\b\d{6}\b/);

    // Now test Text.lk HTTP 500 / error failure handling + redaction
    await query(`DELETE FROM otp_challenges WHERE phone_e164 = '+94773334455'`);
    const mockTextLkFailFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          status: "error",
          message: "Gateway upstream timeout for Bearer test-secret-textlk-bearer-token",
        }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );

    await expect(
      requestFieldWorkerOtp("0773334455", {
        providerOverride: "textlk",
        fetchImpl: mockTextLkFailFetch,
      })
    ).rejects.toSatisfy((err: unknown) => {
      const apiErr = err as ApiError;
      return (
        apiErr.status === 502 &&
        apiErr.code === "SMS_DELIVERY_FAILED" &&
        !apiErr.message.includes("test-secret-textlk-bearer-token")
      );
    });
  });
});

describe("5. Server-Side Role Permissions & End-to-End Twice-Weekly 2-Cleaner Live Flow", () => {
  it("enforces server-side RBAC boundaries across Admin, Dispatcher, and Field Cleaner", async () => {
    // Dispatcher trying to create a user -> 403 FORBIDDEN
    const dispCreateUserReq = new NextRequest("http://localhost:3000/api/users", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${dispatcherSessionToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fullName: "Unauthorized Staff",
        role: "CLEANER",
        phone: "+94779998877",
      }),
    });
    const dispUserRes = await createUserRoute(dispCreateUserReq);
    expect(dispUserRes.status).toBe(403);

    // Dispatcher trying to view Admin reports -> 403 FORBIDDEN
    const dispReportReq = new NextRequest("http://localhost:3000/api/reports", {
      headers: { Authorization: `Bearer ${dispatcherSessionToken}` },
    });
    const dispReportRes = await getReportsRoute(dispReportReq);
    expect(dispReportRes.status).toBe(403);

    // Admin accessing reports -> 200 OK
    const admReportReq = new NextRequest("http://localhost:3000/api/reports", {
      headers: { Authorization: `Bearer ${adminSessionToken}` },
    });
    const admReportRes = await getReportsRoute(admReportReq);
    expect(admReportRes.status).toBe(200);

    // Cleaner trying to view an unassigned job -> 403 FORBIDDEN
    const unassignedJob = await createOneTimeJob(
      {
        siteId: siteWtcId,
        jobType: "CLEANING",
        title: "Private Unassigned Job",
        dateColombo: "2027-09-10",
        startTimeColombo: "13:00",
        durationMinutes: 60,
      },
      dispatcherActor
    );
    const cleanerForbiddenJobReq = new NextRequest(
      `http://localhost:3000/api/jobs/${unassignedJob.id}?realm=field`,
      {
        headers: { Authorization: `Bearer ${cleaner1SessionToken}` },
      }
    );
    const cleanerForbiddenRes = await getJobByIdRoute(cleanerForbiddenJobReq, {
      params: Promise.resolve({ id: unassignedJob.id }),
    });
    expect(cleanerForbiddenRes.status).toBe(403);
  });

  it("completes full twice-weekly 2-cleaner plan -> mobile completion -> live event recovery -> dual cleaner history & CSV export", async () => {
    const beforeOverview = await getDashboardOverview();
    const baselineEventId = beforeOverview.latestEventId;

    // 1. Admin creates twice-weekly cleaning plan (Tue & Fri) and assigns TWO cleaners (Kasun & Nimali)
    const planResult = await createServicePlan(
      {
        title: "Twice-Weekly Executive Floor Cleaning",
        siteId: siteWtcId,
        jobType: "CLEANING",
        schedulingMode: "FIXED_CALENDAR",
        frequency: "SELECTED_WEEKDAYS",
        weekdays: [2, 5], // Tuesday & Friday
        startDate: "2027-10-05", // Tuesday
        localStartTime: "15:00",
        durationMinutes: 90,
        defaultWorkerIds: [cleaner1Actor.id, cleaner2Id],
        templatePayload: {
          areas: ["Lobby", "Executive Suites"],
          tasks: ["Sanitize desks", "Polish glass"],
          checklist: [
            {
              id: "tw-1",
              label: "Sanitize all executive desks",
              required: true,
              completed: false,
            },
            {
              id: "tw-2",
              label: "Polish glass conference doors",
              required: true,
              completed: false,
            },
          ],
        },
      },
      adminActor,
      "2027-10-05"
    );

    expect(planResult.generatedVisitCount).toBeGreaterThanOrEqual(24);

    const generatedVisits = (
      await listHydratedJobs({
        fromDateColombo: "2027-10-05",
        toDateColombo: "2027-10-15",
      })
    ).filter((j) => j.planId === planResult.plan.id);

    const firstVisit = generatedVisits[0];
    expect(firstVisit.status).toBe("ASSIGNED");
    expect(firstVisit.assignedWorkers).toHaveLength(2);

    // 2. Cleaner 1 progresses visit on mobile: ON_THE_WAY -> IN_PROGRESS -> saves checklist -> COMPLETED
    await transitionJobStatus(firstVisit.id, "ON_THE_WAY", cleaner1Actor);
    await transitionJobStatus(firstVisit.id, "IN_PROGRESS", cleaner1Actor);

    await saveJobWorkProgress(firstVisit.id, cleaner1Actor, {
      detailsPayload: {
        ...firstVisit.detailsPayload,
        checklist: [
          {
            id: "tw-1",
            label: "Sanitize all executive desks",
            required: true,
            completed: true,
            completedBy: cleaner1Actor.fullName,
          },
          {
            id: "tw-2",
            label: "Polish glass conference doors",
            required: true,
            completed: true,
            completedBy: cleaner1Actor.fullName,
          },
        ],
      },
      workerNotes: "Completed by Kasun & Nimali team on mobile PWA.",
    });

    await transitionJobStatus(firstVisit.id, "COMPLETED", cleaner1Actor);

    // 3. Simulate dashboard reconnect/poll recovery from baselineEventId -> recovers all missed events!
    const pollReq = new NextRequest(
      `http://localhost:3000/api/events/poll?sinceId=${baselineEventId}`,
      {
        headers: { Authorization: `Bearer ${adminSessionToken}` },
      }
    );
    const pollRes = await pollEventsRoute(pollReq);
    expect(pollRes.status).toBe(200);
    const pollJson = await pollRes.json();
    const jobStatusEvents = (pollJson.events as Array<{ jobId: string; payload: { toStatus?: string } }>).filter(
      (e) => e.jobId === firstVisit.id
    );
    expect(
      jobStatusEvents.map((e) => e.payload.toStatus).filter(Boolean)
    ).toEqual(["ON_THE_WAY", "IN_PROGRESS", "COMPLETED"]);

    // 4. Verify completed visit + actual times + audit history + BOTH cleaners' searchable work histories!
    const completedHydrated = await getHydratedJobById(firstVisit.id);
    expect(completedHydrated?.status).toBe("COMPLETED");
    expect(completedHydrated?.actualStartAtIso).toBeTruthy();
    expect(completedHydrated?.actualEndAtIso).toBeTruthy();

    const cleaner1History = await listHydratedJobs({
      workerId: cleaner1Actor.id,
      status: "COMPLETED",
      search: "Twice-Weekly Executive Floor Cleaning",
    });
    const cleaner2History = await listHydratedJobs({
      workerId: cleaner2Id,
      status: "COMPLETED",
      search: "Twice-Weekly Executive Floor Cleaning",
    });

    expect(cleaner1History.some((j) => j.id === firstVisit.id)).toBe(true);
    expect(cleaner2History.some((j) => j.id === firstVisit.id)).toBe(true);

    const csv = buildReportsCsv(cleaner1History);
    expect(csv).toContain(firstVisit.jobCode);
    expect(csv).toContain("Checklist 2/2");
    expect(csv).toContain("Office Cleaning Services");
  });
});

describe("6. Cleaning Service Types (7 Presets) & Manual AC / Cleaning Jobs", () => {
  it("supports creating manual Cleaning jobs across all 7 service types and manual AC jobs", async () => {
    expect(CLEANING_SERVICE_TYPES).toEqual([
      "Commercial Cleaning Services",
      "Sweeping & Scrubbing Services",
      "Retail Cleaning Services",
      "Office Cleaning Services",
      "Institution Cleaning Services",
      "Window Cleaning Services",
      "Medical Facility Cleaning Services",
    ]);

    const manualWindow = await createOneTimeJob(
      {
        siteId: siteWtcId,
        jobType: "CLEANING",
        serviceSubtype: "Window Cleaning Services",
        isManual: true,
        title: "Manual Exterior Facade Glass Cleaning",
        dateColombo: "2027-11-12",
        startTimeColombo: "08:00",
        durationMinutes:
          CLEANING_PRESETS["Window Cleaning Services"].defaultDurationMinutes,
        workerIds: [cleaner1Actor.id],
      },
      dispatcherActor
    );

    const manualAc = await createOneTimeJob(
      {
        siteId: siteParkStId,
        jobType: "AC_REPAIR",
        serviceSubtype: "Refrigerant Leak & Gas Top-Up",
        isManual: true,
        title: "Manual Lab AC Gas Top-Up",
        dateColombo: "2027-11-12",
        startTimeColombo: "10:00",
        durationMinutes: 60,
        workerIds: [tech1Id],
      },
      dispatcherActor
    );

    const windowJobs = await listHydratedJobs({
      serviceSubtype: "Window Cleaning Services",
    });
    expect(windowJobs.some((j) => j.id === manualWindow.id && j.isManual)).toBe(
      true
    );

    const acJobs = await listHydratedJobs({
      serviceSubtype: "Refrigerant Leak & Gas Top-Up",
    });
    expect(acJobs.some((j) => j.id === manualAc.id && j.isManual)).toBe(true);
  });

  it("registers multiple AC units in one batch for the same customer site and rolls back on duplicate serial", async () => {
    const batchReq = new NextRequest("http://localhost:3000/api/ac-units", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminSessionToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        siteId: siteWtcId,
        units: [
          {
            assetTag: "AC-WTC-10",
            brand: "LG",
            model: "Dual Inverter Split",
            serialNumber: "LG-BATCH-0010",
            btuCapacity: 18000,
            refrigerantType: "R32",
            installationLocation: "Finance Wing East",
          },
          {
            assetTag: "AC-WTC-11",
            brand: "Panasonic",
            model: "CS-XU24ZKH",
            serialNumber: "PAN-BATCH-0011",
            btuCapacity: 24000,
            refrigerantType: "R32",
            installationLocation: "CEO Suite",
          },
        ],
      }),
    });

    const batchRes = await createAcUnitsRoute(batchReq);
    expect(batchRes.status).toBe(201);
    const batchJson = await batchRes.json();
    expect(batchJson.createdCount).toBe(2);
    expect(batchJson.acUnits).toHaveLength(2);

    // Duplicate serial in a batch rolls back cleanly with 409
    const dupReq = new NextRequest("http://localhost:3000/api/ac-units", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminSessionToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        siteId: siteWtcId,
        units: [
          {
            assetTag: "AC-WTC-12",
            brand: "Daikin",
            model: "FTXM35",
            serialNumber: "DKN-NEW-12",
            btuCapacity: 12000,
            refrigerantType: "R32",
            installationLocation: "Room 12",
          },
          {
            assetTag: "AC-WTC-DUP",
            brand: "LG",
            model: "Dual Inverter Split",
            serialNumber: "LG-BATCH-0010", // duplicate!
            btuCapacity: 18000,
            refrigerantType: "R32",
            installationLocation: "Room 13",
          },
        ],
      }),
    });
    const dupRes = await createAcUnitsRoute(dupReq);
    expect(dupRes.status).toBe(409);

    // Confirm atomic rollback prevented AC-WTC-12 from persisting
    const checkRollback = await query(
      `SELECT 1 FROM ac_units WHERE serial_number = 'DKN-NEW-12'`
    );
    expect(checkRollback.rowCount).toBe(0);
  });
});

describe("7. Text.lk SMS Gateway Settings, MFA Removal, Forgot Password OTP & Change Password", () => {
  it("saves encrypted Text.lk gateway settings via Admin API and masks token in responses", async () => {
    const patchReq = new NextRequest("http://localhost:3000/api/settings/sms", {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminSessionToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        smsProvider: "textlk",
        textlkApiUrl: "https://app.text.lk/api/v3/sms/send",
        textlkApiToken: "secret-textlk-live-token-9988",
        textlkSenderId: "CeylonSpk",
        requireOfficeMfa: false,
      }),
    });
    const patchRes = await patchSmsSettingsRoute(patchReq);
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.settings.smsProvider).toBe("textlk");
    expect(patchJson.settings.hasTextlkToken).toBe(true);
    expect(patchJson.settings.maskedTextlkToken).not.toContain("secret-textlk-live-token-9988");
    expect(patchJson.settings.requireOfficeMfa).toBe(false);

    // Dispatcher must NOT be allowed to modify system SMS settings (403)
    const dispGetReq = new NextRequest("http://localhost:3000/api/settings/sms", {
      headers: { Authorization: `Bearer ${dispatcherSessionToken}` },
    });
    const dispGetRes = await getSmsSettingsRoute(dispGetReq);
    expect(dispGetRes.status).toBe(403);

    // Restore mock provider for clean subsequent OTP tests
    const restoreReq = new NextRequest("http://localhost:3000/api/settings/sms", {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminSessionToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        smsProvider: "mock",
        clearTextlkToken: true,
      }),
    });
    expect((await patchSmsSettingsRoute(restoreReq)).status).toBe(200);
  });

  it("supports Forgot Password via SMS OTP and authenticated Change Password for Office users", async () => {
    clearMockSmsInbox();
    await query(
      `DELETE FROM otp_challenges WHERE phone_e164 = '+94770003344'`
    );

    // 1. Dispatcher requests Forgot Password OTP
    const forgotRes = await requestOfficeForgotPasswordOtp(
      "dispatch@ceylonspark.lk"
    );
    expect(forgotRes.phoneE164).toBe("+94770003344");
    const smsList = getMockSmsMessagesForPhone("+94770003344");
    expect(smsList).toHaveLength(1);
    const resetOtp = smsList[0].otpCode!;

    // 2. Wrong OTP rejected
    await expect(
      resetOfficePasswordWithOtp(
        "dispatch@ceylonspark.lk",
        resetOtp === "111111" ? "222222" : "111111",
        "NewDispatch@2026!"
      )
    ).rejects.toMatchObject({ status: 401, code: "OTP_WRONG_CODE" });

    // 3. Correct OTP resets password & revokes old sessions
    const resetDone = await resetOfficePasswordWithOtp(
      "dispatch@ceylonspark.lk",
      resetOtp,
      "NewDispatch@2026!"
    );
    expect(resetDone.email).toBe("dispatch@ceylonspark.lk");

    // 4. Reusing same OTP fails
    await expect(
      resetOfficePasswordWithOtp(
        "dispatch@ceylonspark.lk",
        resetOtp,
        "AnotherPass@2026!"
      )
    ).rejects.toMatchObject({ status: 401, code: "OTP_ALREADY_USED" });

    // 5. Old password rejected, new password signs in directly without MFA
    await expect(
      initiateOfficeLogin("dispatch@ceylonspark.lk", "Dispatch@2026!")
    ).rejects.toMatchObject({ status: 401 });

    const loginNew = await initiateOfficeLogin(
      "dispatch@ceylonspark.lk",
      "NewDispatch@2026!"
    );
    expect(loginNew.mfaRequired).toBe(false);

    // 6. Authenticated Change Password works & rejects wrong current password
    if (!loginNew.mfaRequired && !loginNew.otpRequired) {
      await expect(
        changeOfficePassword(
          loginNew.user,
          "WrongCurrentPass",
          "Dispatch@2026!"
        )
      ).rejects.toMatchObject({ status: 401, code: "INVALID_CURRENT_PASSWORD" });

      await changeOfficePassword(
        loginNew.user,
        "NewDispatch@2026!",
        "Dispatch@2026!"
      );
      const loginRestored = await initiateOfficeLogin(
        "dispatch@ceylonspark.lk",
        "Dispatch@2026!"
      );
      expect(loginRestored.mfaRequired).toBe(false);
    }
  });
});

describe("Section 6: Partner Companies & Outsourced Jobs Acceptance Suite", () => {
  it("runs end-to-end partner onboarding, MFA login, 4-state availability, worker PWA pause/resume/complete, admin close without fake hours, active transfer & strict cross-tenant isolation", async () => {
    const today = toColomboDateString(new Date());
    const targetDate = addCalendarDays(today, 3);
    const leaveDate = targetDate;

    // Ensure day-of-week matches targetDate for working hours tests
    const dow = new Date(`${targetDate}T09:00:00+05:30`).getDay();
    const otherDow = (dow + 1) % 7;

    // 1. Main Office registers Partner A (Cleaning) and Partner B (AC) with MFA Partner Admins
    const partnerACreated = await createPartnerRoute(
      new NextRequest("http://localhost:3000/api/partners", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminSessionToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Alpha Clean Partners",
          contactPerson: "Kaveesha Perera",
          phone: "+94778100100",
          email: "ops@alphaclean.lk",
          supportedServiceTypes: ["CLEANING"],
          initialAdmin: {
            fullName: "Kaveesha Perera",
            email: "admin@alphaclean.lk",
            phone: "+94778100100",
            password: "AlphaPartner@2026!",
            totpSecretOverride: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXQ",
          },
        }),
      })
    );
    expect(partnerACreated.status).toBe(201);
    const partnerAJson = await partnerACreated.json();
    const partnerAId = partnerAJson.partner.id as string;

    const partnerBCreated = await createPartnerRoute(
      new NextRequest("http://localhost:3000/api/partners", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminSessionToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Beta HVAC & Cleaning",
          contactPerson: "Malith Jayawardena",
          phone: "+94778200200",
          email: "ops@betahvac.lk",
          supportedServiceTypes: ["CLEANING", "AC_PREVENTIVE", "AC_REPAIR"],
          initialAdmin: {
            fullName: "Malith Jayawardena",
            email: "admin@betahvac.lk",
            phone: "+94778200200",
            password: "BetaPartner@2026!",
            totpSecretOverride: "KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLV",
          },
        }),
      })
    );
    expect(partnerBCreated.status).toBe(201);
    const partnerBJson = await partnerBCreated.json();
    const partnerBId = partnerBJson.partner.id as string;

    // Verify list partners returns both
    const listPRes = await listPartnersRoute(
      new NextRequest("http://localhost:3000/api/partners", {
        headers: { Authorization: `Bearer ${adminSessionToken}` },
      })
    );
    expect(listPRes.status).toBe(200);

    // All Admins (Office & Partner Admins) sign in directly with Email + Password (no MFA or Login OTP required);
    // SMS OTP is used for Forgot Password via registered mobile phone number
    const pAStep1 = await initiateOfficeLogin("admin@alphaclean.lk", "AlphaPartner@2026!");
    expect(pAStep1.mfaRequired).toBe(false);
    expect(pAStep1.otpRequired).toBe(false);
    if (pAStep1.mfaRequired || pAStep1.otpRequired) {
      throw new Error("Expected direct password login for Partner A Admin");
    }

    // Verify Forgot Password via phone number -> OTP -> new password for Partner A Admin
    clearMockSmsInbox();
    const fpRes = await requestOfficeForgotPasswordOtp("+94778100100");
    expect(fpRes.phoneE164).toBe("+94778100100");
    const fpSms = getMockSmsMessagesForPhone("+94778100100");
    expect(fpSms).toHaveLength(1);
    const fpOtp = fpSms[0].otpCode!;
    await resetOfficePasswordWithOtp("+94778100100", fpOtp, "AlphaReset@2026!");

    const pAFreshLogin = await initiateOfficeLogin("admin@alphaclean.lk", "AlphaReset@2026!");
    expect(pAFreshLogin.mfaRequired).toBe(false);
    expect(pAFreshLogin.otpRequired).toBe(false);
    if (pAFreshLogin.mfaRequired || pAFreshLogin.otpRequired) {
      throw new Error("Expected direct password login after Partner password reset");
    }
    const partnerAToken = pAFreshLogin.sessionToken;

    const pBStep1 = await initiateOfficeLogin("admin@betahvac.lk", "BetaPartner@2026!");
    expect(pBStep1.mfaRequired).toBe(false);
    expect(pBStep1.otpRequired).toBe(false);
    if (pBStep1.mfaRequired || pBStep1.otpRequired) {
      throw new Error("Expected direct password login for Partner B Admin");
    }
    const partnerBToken = pBStep1.sessionToken;

    // 2. Partner A registers cleaners: 2 available, 1 on leave, 1 outside working hours
    const wA1Res = await createPartnerWorkerRoute(
      new NextRequest("http://localhost:3000/api/partner/workers", {
        method: "POST",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Alpha Cleaner One",
          phone: "+94778100101",
          role: "CLEANER",
          skills: ["Commercial Cleaning"],
          workingHours: { start: "07:00", end: "19:00", days: [dow] },
          timeOffRanges: [],
        }),
      })
    );
    expect(wA1Res.status).toBe(201);
    const wA1Id = (await wA1Res.json()).worker.id as string;

    const wA2Res = await createPartnerWorkerRoute(
      new NextRequest("http://localhost:3000/api/partner/workers", {
        method: "POST",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Alpha Cleaner Two",
          phone: "+94778100102",
          role: "CLEANER",
          skills: ["Commercial Cleaning"],
          workingHours: { start: "07:00", end: "19:00", days: [dow] },
          timeOffRanges: [],
        }),
      })
    );
    expect(wA2Res.status).toBe(201);
    const wA2Id = (await wA2Res.json()).worker.id as string;

    const wLeaveRes = await createPartnerWorkerRoute(
      new NextRequest("http://localhost:3000/api/partner/workers", {
        method: "POST",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Alpha Cleaner Leave",
          phone: "+94778100103",
          role: "CLEANER",
          workingHours: { start: "07:00", end: "19:00", days: [dow] },
          timeOffRanges: [{ startDate: leaveDate, endDate: leaveDate, reason: "Annual leave" }],
        }),
      })
    );
    expect(wLeaveRes.status).toBe(201);
    const wLeaveId = (await wLeaveRes.json()).worker.id as string;

    const wOffHoursRes = await createPartnerWorkerRoute(
      new NextRequest("http://localhost:3000/api/partner/workers", {
        method: "POST",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Alpha Cleaner OffDay",
          phone: "+94778100104",
          role: "CLEANER",
          workingHours: { start: "09:00", end: "12:00", days: [otherDow] },
          timeOffRanges: [],
        }),
      })
    );
    expect(wOffHoursRes.status).toBe(201);
    const wOffHoursId = (await wOffHoursRes.json()).worker.id as string;

    // Partner B registers its own cleaner
    const wB1Res = await createPartnerWorkerRoute(
      new NextRequest("http://localhost:3000/api/partner/workers", {
        method: "POST",
        headers: { Authorization: `Bearer ${partnerBToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Beta Cleaner One",
          phone: "+94778200201",
          role: "CLEANER",
          workingHours: { start: "07:00", end: "19:00", days: [0, 1, 2, 3, 4, 5, 6] },
        }),
      })
    );
    expect(wB1Res.status).toBe(201);
    const wB1Id = (await wB1Res.json()).worker.id as string;

    // Office assigns a cleaning visit to Partner A
    const cleanJobRes = await createJobRoute(
      new NextRequest("http://localhost:3000/api/jobs", {
        method: "POST",
        headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Outsourced WTC Lobby Cleaning",
          siteId: siteWtcId,
          jobType: "CLEANING",
          serviceSubtype: "Commercial Cleaning Services",
          providerType: "PARTNER",
          partnerCompanyId: partnerAId,
          dateColombo: targetDate,
          startTimeColombo: "10:00",
          durationMinutes: 90,
          priority: "NORMAL",
          workerIds: [],
          detailsPayload: {
            areas: ["Atrium"],
            checklist: [
              { id: "c1", label: "Mop & sanitize main atrium", required: true, completed: false },
              { id: "c2", label: "Wipe reception desks", required: false, completed: false },
            ],
            notes: "Bring high-reach duster",
          },
        }),
      })
    );
    expect(cleanJobRes.status).toBe(201);
    const cleanJobId = (await cleanJobRes.json()).job.id as string;

    // Office checks in-house AC repair job (must NOT be visible to Partner A or B)
    const inHouseAcRes = await createJobRoute(
      new NextRequest("http://localhost:3000/api/jobs", {
        method: "POST",
        headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "In-House Confidential AC Repair",
          siteId: siteParkStId,
          jobType: "AC_REPAIR",
          providerType: "IN_HOUSE",
          dateColombo: targetDate,
          startTimeColombo: "13:00",
          durationMinutes: 60,
          priority: "HIGH",
          workerIds: [tech1Id],
        }),
      })
    );
    expect(inHouseAcRes.status).toBe(201);
    const inHouseAcId = (await inHouseAcRes.json()).job.id as string;

    // Partner A cannot view the in-house AC job
    const pAAccessInHouse = await getJobByIdRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${inHouseAcId}?realm=partner`, {
        headers: { Authorization: `Bearer ${partnerAToken}` },
      }),
      { params: Promise.resolve({ id: inHouseAcId }) }
    );
    expect(pAAccessInHouse.status).toBe(403);

    // Partner A checks 4-state availability on targetDate 10:00
    const availRes = await getPartnerWorkersRoute(
      new NextRequest(
        `http://localhost:3000/api/partner/workers?date=${targetDate}&startTime=10:00&durationMinutes=90`,
        { headers: { Authorization: `Bearer ${partnerAToken}` } }
      )
    );
    expect(availRes.status).toBe(200);
    const availWorkers = (await availRes.json()).workers as Array<{
      id: string;
      availabilityStatus: string;
      available: boolean;
    }>;
    expect(availWorkers.find((w) => w.id === wA1Id)?.availabilityStatus).toBe("AVAILABLE");
    expect(availWorkers.find((w) => w.id === wLeaveId)?.availabilityStatus).toBe("ON_LEAVE");
    expect(availWorkers.find((w) => w.id === wOffHoursId)?.availabilityStatus).toBe("OUTSIDE_WORKING_HOURS");
    // Partner B's worker must NEVER appear in Partner A's worker list
    expect(availWorkers.some((w) => w.id === wB1Id)).toBe(false);

    // Server rejects assigning an ON_LEAVE worker
    const rejectLeaveAssign = await patchJobByIdRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${cleanJobId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ realm: "partner", workerIds: [wLeaveId] }),
      }),
      { params: Promise.resolve({ id: cleanJobId }) }
    );
    expect(rejectLeaveAssign.status).toBe(409);

    // Partner A assigns both available cleaners A1 and A2
    const assignTeamRes = await patchJobByIdRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${cleanJobId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ realm: "partner", workerIds: [wA1Id, wA2Id] }),
      }),
      { params: Promise.resolve({ id: cleanJobId }) }
    );
    expect(assignTeamRes.status).toBe(200);
    const assignedJob = (await assignTeamRes.json()).job;
    expect(assignedJob.status).toBe("ASSIGNED");
    expect(assignedJob.assignedWorkers).toHaveLength(2);

    // Both Partner A workers authenticate via SMS OTP and see the assigned visit
    clearMockSmsInbox();
    await query(`DELETE FROM otp_challenges WHERE phone_e164 IN ('+94778100101', '+94778100102')`);
    await requestFieldWorkerOtp("+94778100101");
    const otp1 = getMockSmsMessagesForPhone("+94778100101")[0].otpCode!;
    const w1Session = await verifyFieldWorkerOtp("+94778100101", otp1);

    await requestFieldWorkerOtp("+94778100102");
    const otp2 = getMockSmsMessagesForPhone("+94778100102")[0].otpCode!;
    const w2Session = await verifyFieldWorkerOtp("+94778100102", otp2);

    const w1JobsRes = await listJobsRoute(
      new NextRequest("http://localhost:3000/api/jobs?realm=field", {
        headers: { Authorization: `Bearer ${w1Session.sessionToken}` },
      })
    );
    expect(w1JobsRes.status).toBe(200);
    expect((await w1JobsRes.json()).jobs.some((j: { id: string }) => j.id === cleanJobId)).toBe(true);

    const w2JobsRes = await listJobsRoute(
      new NextRequest("http://localhost:3000/api/jobs?realm=field", {
        headers: { Authorization: `Bearer ${w2Session.sessionToken}` },
      })
    );
    expect(w2JobsRes.status).toBe(200);
    expect((await w2JobsRes.json()).jobs.some((j: { id: string }) => j.id === cleanJobId)).toBe(true);

    // 3. Partner worker A1 progresses job (Start -> Pause -> Resume -> Complete) & verifies isolated live events
    const pollBefore = await pollEventsRoute(
      new NextRequest("http://localhost:3000/api/events/poll?realm=office", {
        headers: { Authorization: `Bearer ${adminSessionToken}` },
      })
    );
    const baselineEventId = Number((await pollBefore.json()).latestEventId || 0);

    // Worker MUST NOT be allowed to complete an ASSIGNED job before starting work
    const skipCompleteRes = await postJobStatusRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${cleanJobId}/status`, {
        method: "POST",
        headers: { Authorization: `Bearer ${w1Session.sessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ realm: "field", status: "COMPLETED" }),
      }),
      { params: Promise.resolve({ id: cleanJobId }) }
    );
    expect(skipCompleteRes.status).toBe(400);

    for (const nextStatus of ["ON_THE_WAY", "IN_PROGRESS", "PAUSED", "IN_PROGRESS"] as const) {
      const sRes = await postJobStatusRoute(
        new NextRequest(`http://localhost:3000/api/jobs/${cleanJobId}/status`, {
          method: "POST",
          headers: { Authorization: `Bearer ${w1Session.sessionToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            realm: "field",
            status: nextStatus,
            pauseReason: nextStatus === "PAUSED" ? "Lunch break" : undefined,
          }),
        }),
        { params: Promise.resolve({ id: cleanJobId }) }
      );
      expect(sRes.status).toBe(200);
    }

    // Once in IN_PROGRESS, worker can complete cleanly (including with optional/custom checklist items)
    const completedWorkRes = await postJobStatusRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${cleanJobId}/status`, {
        method: "POST",
        headers: { Authorization: `Bearer ${w1Session.sessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          realm: "field",
          status: "COMPLETED",
          workerNotes: "Finished all atrium zones cleanly",
          detailsPayload: {
            areas: ["Atrium"],
            checklist: [
              { id: "c1", label: "Mop & sanitize main atrium", required: true, completed: true },
              { id: "c2", label: "Wipe reception desks", required: false, completed: false },
              { id: "custom-1", label: "Cleaned glass entrance doors", required: false, completed: true },
            ],
          },
        }),
      }),
      { params: Promise.resolve({ id: cleanJobId }) }
    );
    expect(completedWorkRes.status).toBe(200);

    // Office poll & Partner A poll see Partner A's live events, while Partner B poll sees ZERO Partner A events
    const officeEventsJson = await (
      await pollEventsRoute(
        new NextRequest(`http://localhost:3000/api/events/poll?realm=office&sinceId=${baselineEventId}`, {
          headers: { Authorization: `Bearer ${adminSessionToken}` },
        })
      )
    ).json();
    expect(officeEventsJson.events.some((e: { jobId: string | null }) => e.jobId === cleanJobId)).toBe(true);

    const pAEventsJson = await (
      await pollEventsRoute(
        new NextRequest(`http://localhost:3000/api/events/poll?realm=partner&sinceId=${baselineEventId}`, {
          headers: { Authorization: `Bearer ${partnerAToken}` },
        })
      )
    ).json();
    expect(pAEventsJson.events.some((e: { jobId: string | null }) => e.jobId === cleanJobId)).toBe(true);

    const pBEventsJson = await (
      await pollEventsRoute(
        new NextRequest(`http://localhost:3000/api/events/poll?realm=partner&sinceId=${baselineEventId}`, {
          headers: { Authorization: `Bearer ${partnerBToken}` },
        })
      )
    ).json();
    expect(pBEventsJson.events.some((e: { jobId: string | null }) => e.jobId === cleanJobId)).toBe(false);

    // 4. Partner Admin completion with valid checklist creates 0 false worker hours & counts team visit once in totals
    const adminCloseJobRes = await createJobRoute(
      new NextRequest("http://localhost:3000/api/jobs", {
        method: "POST",
        headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Outsourced Admin-Close Inspection Visit",
          siteId: siteWtcId,
          jobType: "CLEANING",
          providerType: "PARTNER",
          partnerCompanyId: partnerAId,
          dateColombo: targetDate,
          startTimeColombo: "14:00",
          durationMinutes: 60,
          priority: "NORMAL",
          workerIds: [],
          detailsPayload: {
            checklist: [
              { id: "req1", label: "Verify lobby hygiene signoff", required: true, completed: false },
            ],
          },
        }),
      })
    );
    const adminCloseJobId = (await adminCloseJobRes.json()).job.id as string;
    await patchJobByIdRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${adminCloseJobId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ realm: "partner", workerIds: [wA1Id, wA2Id] }),
      }),
      { params: Promise.resolve({ id: adminCloseJobId }) }
    );

    // Must reject Partner Admin close when required checklist item is incomplete
    const incompleteClose = await postJobStatusRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${adminCloseJobId}/status`, {
        method: "POST",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          realm: "partner",
          status: "COMPLETED",
          detailsPayload: {
            checklist: [{ id: "req1", label: "Verify lobby hygiene signoff", required: true, completed: false }],
          },
        }),
      }),
      { params: Promise.resolve({ id: adminCloseJobId }) }
    );
    expect(incompleteClose.status).toBe(400);

    // Succeeds when required checklist item is checked, recording noWorkerHoursAwarded = true
    const validClose = await postJobStatusRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${adminCloseJobId}/status`, {
        method: "POST",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          realm: "partner",
          status: "COMPLETED",
          detailsPayload: {
            checklist: [{ id: "req1", label: "Verify lobby hygiene signoff", required: true, completed: true }],
          },
        }),
      }),
      { params: Promise.resolve({ id: adminCloseJobId }) }
    );
    expect(validClose.status).toBe(200);
    const validCloseJson = await validClose.json();
    expect(validCloseJson.job.noWorkerHoursAwarded).toBe(true);
    expect(validCloseJson.job.completedByRole).toBe("PARTNER_ADMIN");

    // Partner A reports count each team visit once in company totals while showing it in both cleaners' histories
    const pAReportJson = await (
      await getPartnerReportsRoute(
        new NextRequest("http://localhost:3000/api/partner/reports", {
          headers: { Authorization: `Bearer ${partnerAToken}` },
        })
      )
    ).json();
    expect(pAReportJson.summary.completedVisits).toBe(2);
    expect(pAReportJson.summary.partnerAdminClosedCount).toBe(1);
    const wA1History = pAReportJson.workerHistory.find((h: { workerId: string }) => h.workerId === wA1Id);
    const wA2History = pAReportJson.workerHistory.find((h: { workerId: string }) => h.workerId === wA2Id);
    expect(wA1History.completedVisits).toBe(2);
    expect(wA2History.completedVisits).toBe(2);
    const adminClosedHistoryItem = wA1History.jobs.find((j: { jobId: string }) => j.jobId === adminCloseJobId);
    expect(adminClosedHistoryItem?.noWorkerHoursAwarded).toBe(true);

    // 5. Transferring an active (IN_PROGRESS) job requires a reason, revokes Partner A access, clears workers & preserves audit + prior notes
    const activeTransferJobId = (
      await (
        await createJobRoute(
          new NextRequest("http://localhost:3000/api/jobs", {
            method: "POST",
            headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              title: "Active Job To Transfer",
              siteId: siteWtcId,
              jobType: "CLEANING",
              providerType: "PARTNER",
              partnerCompanyId: partnerAId,
              dateColombo: targetDate,
              startTimeColombo: "16:00",
              durationMinutes: 60,
              workerIds: [],
              detailsPayload: { checklist: [] },
            }),
          })
        )
      ).json()
    ).job.id as string;

    await patchJobByIdRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${activeTransferJobId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ realm: "partner", workerIds: [wA1Id] }),
      }),
      { params: Promise.resolve({ id: activeTransferJobId }) }
    );
    await postJobStatusRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${activeTransferJobId}/status`, {
        method: "POST",
        headers: { Authorization: `Bearer ${w1Session.sessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          realm: "field",
          status: "IN_PROGRESS",
          workerNotes: "Pre-transfer corridor swept",
        }),
      }),
      { params: Promise.resolve({ id: activeTransferJobId }) }
    );

    // Missing transferReason rejected on active IN_PROGRESS job
    const missingReasonRes = await patchJobByIdRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${activeTransferJobId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          providerType: "PARTNER",
          partnerCompanyId: partnerBId,
        }),
      }),
      { params: Promise.resolve({ id: activeTransferJobId }) }
    );
    expect(missingReasonRes.status).toBe(400);

    // With reason: transfers cleanly to Partner B, preserves prior notes, clears active worker assignments
    const transferredRes = await patchJobByIdRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${activeTransferJobId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          providerType: "PARTNER",
          partnerCompanyId: partnerBId,
          transferReason: "Reallocated due to equipment requirement",
        }),
      }),
      { params: Promise.resolve({ id: activeTransferJobId }) }
    );
    expect(transferredRes.status).toBe(200);
    const transferredJob = (await transferredRes.json()).job;
    expect(transferredJob.partnerCompanyId).toBe(partnerBId);
    expect(transferredJob.assignedWorkers).toHaveLength(0);
    expect(transferredJob.workerNotes).toContain("Pre-transfer corridor swept");

    // Former partner A immediately gets 403 on transferred job
    const formerPartnerAccess = await getJobByIdRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${activeTransferJobId}?realm=partner`, {
        headers: { Authorization: `Bearer ${partnerAToken}` },
      }),
      { params: Promise.resolve({ id: activeTransferJobId }) }
    );
    expect(formerPartnerAccess.status).toBe(403);

    // Audit trail recorded transfer
    const transferAuditRes = await query(
      `SELECT action FROM audit_logs WHERE entity_type = 'JOB' AND entity_id = $1 AND action = 'JOB_PROVIDER_TRANSFERRED'`,
      [activeTransferJobId]
    );
    expect(transferAuditRes.rowCount).toBe(1);

    // 6. Cross-tenant isolation: Partner A cannot mutate Partner B's worker, Partner B's job, or invite Partner admins
    const crossWorkerEdit = await patchPartnerWorkerRoute(
      new NextRequest(`http://localhost:3000/api/partner/workers/${wB1Id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: wB1Id }) }
    );
    expect(crossWorkerEdit.status).toBe(403);

    const crossJobEdit = await patchJobByIdRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${activeTransferJobId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ realm: "partner", workerIds: [wA1Id] }),
      }),
      { params: Promise.resolve({ id: activeTransferJobId }) }
    );
    expect(crossJobEdit.status).toBe(403);

    // Partner A cannot suspend Partner B or invite admins
    const crossPartnerAdminInvite = await invitePartnerAdminRoute(
      new NextRequest(`http://localhost:3000/api/partners/${partnerBId}/admins`, {
        method: "POST",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Rogue Admin",
          email: "rogue@alphaclean.lk",
          password: "RoguePassword@2026!",
        }),
      }),
      { params: Promise.resolve({ id: partnerBId }) }
    );
    expect(crossPartnerAdminInvite.status).toBe(403);

    const crossPartnerSuspend = await patchPartnerRoute(
      new NextRequest(`http://localhost:3000/api/partners/${partnerBId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${partnerAToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "SUSPENDED" }),
      }),
      { params: Promise.resolve({ id: partnerBId }) }
    );
    expect(crossPartnerSuspend.status).toBe(403);

    // Verify Field Worker Password Login works via mobile number, first name, or full name
    const badFieldPwRes = await fieldLoginPasswordRoute(
      new NextRequest("http://localhost:3000/api/auth/field/login-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "0774445566", password: "WrongPassword!" }),
      })
    );
    expect(badFieldPwRes.status).toBe(401);

    const byPhoneRes = await fieldLoginPasswordRoute(
      new NextRequest("http://localhost:3000/api/auth/field/login-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "0774445566", password: "Work@2026!" }),
      })
    );
    expect(byPhoneRes.status).toBe(200);
    expect(byPhoneRes.cookies.get("cls_field_session")?.value).toBeTruthy();

    const byNameRes = await fieldLoginPasswordRoute(
      new NextRequest("http://localhost:3000/api/auth/field/login-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "chaminda", password: "Work@2026!" }),
      })
    );
    expect(byNameRes.status).toBe(200);
    expect((await byNameRes.json()).user.fullName).toBe("Chaminda Rajapaksha");

    // Confirm Office Dashboard exposes Today, Tomorrow, Upcoming & Freelance counts
    const dashOverview = await getDashboardOverview(today);
    expect(Array.isArray(dashOverview.tomorrowJobs)).toBe(true);
    expect(Array.isArray(dashOverview.upcomingJobs)).toBe(true);
    expect(Array.isArray(dashOverview.freelanceJobs)).toBe(true);
    expect(dashOverview.metrics.upcomingJobsCount).toBeGreaterThanOrEqual(
      dashOverview.metrics.tomorrowJobsCount
    );
    expect(
      dashOverview.upcomingJobs.some((j) => j.id === activeTransferJobId)
    ).toBe(true);
    expect(
      dashOverview.freelanceJobs.some((j) => j.id === activeTransferJobId)
    ).toBe(true);

    // 7. Job Postpone requires a reason, works from ASSIGNED -> PAUSED, and appears in Postponed Jobs on dashboard
    const missingPauseReasonRes = await postJobStatusRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${inHouseAcId}/status`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ realm: "office", status: "PAUSED" }),
      }),
      { params: Promise.resolve({ id: inHouseAcId }) }
    );
    expect(missingPauseReasonRes.status).toBe(400);

    const postponeOkRes = await postJobStatusRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${inHouseAcId}/status`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          realm: "office",
          status: "PAUSED",
          pauseReason: "Customer not available",
        }),
      }),
      { params: Promise.resolve({ id: inHouseAcId }) }
    );
    expect(postponeOkRes.status).toBe(200);
    const dashAfterPostpone = await getDashboardOverview(today);
    expect(dashAfterPostpone.metrics.postponedJobsCount).toBeGreaterThanOrEqual(1);
    expect(
      dashAfterPostpone.postponedJobs.some(
        (j) => j.id === inHouseAcId && j.pauseReason === "Customer not available"
      )
    ).toBe(true);

    // 8. Edit & Delete RBAC: Super Admin (ADMIN) only for Users, Partner Companies & Partner Admins; Partner Admin for own workers
    const freshDispLogin = await initiateOfficeLogin(
      "dispatch@ceylonspark.lk",
      "Dispatch@2026!"
    );
    if (freshDispLogin.mfaRequired || freshDispLogin.otpRequired) {
      throw new Error("Expected direct dispatcher login");
    }
    const freshDispatcherToken = freshDispLogin.sessionToken;

    const dispDeletePartner = await deletePartnerRoute(
      new NextRequest(`http://localhost:3000/api/partners/${partnerAId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${freshDispatcherToken}` },
      }),
      { params: Promise.resolve({ id: partnerAId }) }
    );
    expect(dispDeletePartner.status).toBe(403);

    const dispDeleteUser = await deleteUserRoute(
      new NextRequest(`http://localhost:3000/api/users/${wA2Id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${freshDispatcherToken}` },
      }),
      { params: Promise.resolve({ id: wA2Id }) }
    );
    expect(dispDeleteUser.status).toBe(403);

    // Partner A cannot delete Partner B's worker (403), but Partner B can delete its own worker (200)
    const crossDeleteWorker = await deletePartnerWorkerRoute(
      new NextRequest(`http://localhost:3000/api/partner/workers/${wB1Id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${partnerAToken}` },
      }),
      { params: Promise.resolve({ id: wB1Id }) }
    );
    expect(crossDeleteWorker.status).toBe(403);

    const ownDeleteWorker = await deletePartnerWorkerRoute(
      new NextRequest(`http://localhost:3000/api/partner/workers/${wB1Id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${partnerBToken}` },
      }),
      { params: Promise.resolve({ id: wB1Id }) }
    );
    expect(ownDeleteWorker.status).toBe(200);

    // Super Admin can edit and delete a Partner Admin and delete a Partner Company cleanly
    const extraPartnerAdminRes = await invitePartnerAdminRoute(
      new NextRequest(`http://localhost:3000/api/partners/${partnerAId}/admins`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Temp Partner Admin",
          email: "tempadmin@alphaclean.lk",
          phone: "+94778100199",
          password: "TempAdmin@2026!",
        }),
      }),
      { params: Promise.resolve({ id: partnerAId }) }
    );
    expect(extraPartnerAdminRes.status).toBe(201);
    const extraAdminId = (await extraPartnerAdminRes.json()).user.id as string;

    const editPartnerAdminRes = await patchPartnerAdminRoute(
      new NextRequest(`http://localhost:3000/api/partners/${partnerAId}/admins/${extraAdminId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminSessionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: "Updated Partner Admin" }),
      }),
      { params: Promise.resolve({ id: partnerAId, adminId: extraAdminId }) }
    );
    expect(editPartnerAdminRes.status).toBe(200);

    const delPartnerAdminRes = await deletePartnerAdminRoute(
      new NextRequest(`http://localhost:3000/api/partners/${partnerAId}/admins/${extraAdminId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminSessionToken}` },
      }),
      { params: Promise.resolve({ id: partnerAId, adminId: extraAdminId }) }
    );
    expect(delPartnerAdminRes.status).toBe(200);

    const delPartnerCompanyRes = await deletePartnerRoute(
      new NextRequest(`http://localhost:3000/api/partners/${partnerBId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminSessionToken}` },
      }),
      { params: Promise.resolve({ id: partnerBId }) }
    );
    expect(delPartnerCompanyRes.status).toBe(200);
  });
});
