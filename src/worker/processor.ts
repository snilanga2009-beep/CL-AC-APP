import { query, withTransaction } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { dispatchSms, redactSensitiveSmsText } from "@/lib/sms";
import { generateAllActivePlanVisits } from "@/lib/plans";

// Ephemeral in-memory map for pending OTP text during background_tasks execution
// so plaintext OTP codes are NEVER stored in PostgreSQL `background_tasks.payload`!
declare global {
  // eslint-disable-next-line no-var
  var __clsPendingOtpPayloads:
    | Map<
        string,
        {
          otpCode: string;
          providerOverride?: "mock" | "textlk";
          fetchImpl?: typeof fetch;
        }
      >
    | undefined;
}

function getPendingOtpMap() {
  if (!global.__clsPendingOtpPayloads) {
    global.__clsPendingOtpPayloads = new Map();
  }
  return global.__clsPendingOtpPayloads;
}

export async function enqueueBackgroundTask(input: {
  taskType: "SEND_SMS_OTP" | "GENERATE_RECURRING_VISITS";
  dedupeKey?: string;
  payload?: Record<string, unknown>;
  runAfterIso?: string;
}): Promise<string> {
  const res = await query<{ id: string }>(
    `INSERT INTO background_tasks (task_type, dedupe_key, payload, status, run_after)
     VALUES ($1, $2, $3::jsonb, 'PENDING', COALESCE($4::timestamptz, NOW()))
     ON CONFLICT (dedupe_key) DO UPDATE
       SET status = CASE WHEN background_tasks.status = 'COMPLETED' THEN 'PENDING' ELSE background_tasks.status END,
           payload = EXCLUDED.payload,
           updated_at = NOW()
     RETURNING id`,
    [
      input.taskType,
      input.dedupeKey ?? null,
      JSON.stringify(input.payload ?? {}),
      input.runAfterIso ?? null,
    ]
  );
  return res.rows[0].id;
}

export async function enqueueAndProcessOtpSmsTask(params: {
  challengeId: string;
  phoneE164: string;
  otpCode: string;
  ttlMinutes: number;
  purpose?: "FIELD_LOGIN" | "PASSWORD_RESET" | "PARTNER_LOGIN";
  providerOverride?: "mock" | "textlk";
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const pendingMap = getPendingOtpMap();
  pendingMap.set(params.challengeId, {
    otpCode: params.otpCode,
    providerOverride: params.providerOverride,
    fetchImpl: params.fetchImpl,
  });

  const taskId = await enqueueBackgroundTask({
    taskType: "SEND_SMS_OTP",
    dedupeKey: `otp-sms:${params.challengeId}`,
    // Notice: NO otpCode in DB payload!
    payload: {
      challengeId: params.challengeId,
      phoneE164: params.phoneE164,
      ttlMinutes: params.ttlMinutes,
      purpose: params.purpose ?? "FIELD_LOGIN",
    },
  });

  try {
    await processSpecificBackgroundTask(taskId, "inline-worker");
  } finally {
    pendingMap.delete(params.challengeId);
  }
}

export async function processSpecificBackgroundTask(
  taskId: string,
  workerId = "pg-worker"
): Promise<boolean> {
  const claimed = await withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      task_type: string;
      payload: Record<string, unknown>;
      attempts: number;
      max_attempts: number;
    }>(
      `UPDATE background_tasks
          SET status = 'PROCESSING',
              attempts = attempts + 1,
              locked_at = NOW(),
              locked_by = $2,
              updated_at = NOW()
        WHERE id = $1
          AND status = 'PENDING'
        RETURNING id, task_type, payload, attempts, max_attempts`,
      [taskId, workerId]
    );
    return res.rowCount ? res.rows[0] : null;
  });

  if (!claimed) return false;
  await executeClaimedTask(claimed, true);
  return true;
}

export async function pollAndProcessNextBackgroundTasks(
  limit = 10,
  workerId = `pg-worker-${process.pid}`
): Promise<number> {
  const claimedRows = await withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      task_type: string;
      payload: Record<string, unknown>;
      attempts: number;
      max_attempts: number;
    }>(
      `WITH next_tasks AS (
         SELECT id
           FROM background_tasks
          WHERE status = 'PENDING'
            AND run_after <= NOW()
          ORDER BY run_after ASC, created_at ASC
          LIMIT $1
          FOR UPDATE SKIP LOCKED
       )
       UPDATE background_tasks bt
          SET status = 'PROCESSING',
              attempts = bt.attempts + 1,
              locked_at = NOW(),
              locked_by = $2,
              updated_at = NOW()
         FROM next_tasks nt
        WHERE bt.id = nt.id
        RETURNING bt.id, bt.task_type, bt.payload, bt.attempts, bt.max_attempts`,
      [limit, workerId]
    );
    return res.rows;
  });

  for (const row of claimedRows) {
    await executeClaimedTask(row, false);
  }
  return claimedRows.length;
}

async function executeClaimedTask(
  task: {
    id: string;
    task_type: string;
    payload: Record<string, unknown>;
    attempts: number;
    max_attempts: number;
  },
  rethrowOnError: boolean
) {
  try {
    if (task.task_type === "SEND_SMS_OTP") {
      const challengeId = String(task.payload.challengeId || "");
      const phoneE164 = String(task.payload.phoneE164 || "");
      const ttlMinutes = Number(task.payload.ttlMinutes || 5);
      const purpose = String(task.payload.purpose || "FIELD_LOGIN");
      const mem = getPendingOtpMap().get(challengeId);
      if (!mem?.otpCode) {
        throw new Error("Ephemeral OTP payload expired before SMS dispatch");
      }

      const message =
        purpose === "PASSWORD_RESET"
          ? `Ceylon Spark & Cool: Your password reset OTP is ${mem.otpCode}. Valid for ${ttlMinutes} minutes. Do not share this code.`
          : purpose === "PARTNER_LOGIN"
          ? `Ceylon Spark & Cool Partner Portal: Your sign-in verification OTP is ${mem.otpCode}. Valid for ${ttlMinutes} minutes. Do not share this code.`
          : `Ceylon Spark & Cool: Your staff verification code is ${mem.otpCode}. Valid for ${ttlMinutes} minutes. Do not share this code.`;
      const sendRes = await dispatchSms(
        {
          recipientPhoneE164: phoneE164,
          message,
          purpose: "OTP",
          otpCodeForMockDevOnly: mem.otpCode,
        },
        {
          providerOverride: mem.providerOverride,
          fetchImpl: mem.fetchImpl,
        }
      );

      await query(
        `UPDATE otp_challenges
            SET delivery_status = 'SENT',
                delivery_provider = $2
          WHERE id = $1`,
        [challengeId, sendRes.provider]
      );
    } else if (task.task_type === "GENERATE_RECURRING_VISITS") {
      const windowDays =
        typeof task.payload.windowDays === "number"
          ? task.payload.windowDays
          : getEnv().RECURRING_WINDOW_DAYS;
      await generateAllActivePlanVisits(windowDays);
    }

    await query(
      `UPDATE background_tasks
          SET status = 'COMPLETED',
              completed_at = NOW(),
              updated_at = NOW(),
              last_error = NULL
        WHERE id = $1`,
      [task.id]
    );
  } catch (err) {
    const safeError = redactSensitiveSmsText(
      err instanceof Error ? err.message : "Task execution failed"
    );
    const shouldRetry =
      !rethrowOnError && task.attempts < task.max_attempts;
    await query(
      `UPDATE background_tasks
          SET status = $2,
              last_error = $3,
              run_after = CASE WHEN $2 = 'PENDING' THEN NOW() + INTERVAL '15 seconds' ELSE run_after END,
              updated_at = NOW()
        WHERE id = $1`,
      [task.id, shouldRetry ? "PENDING" : "FAILED", safeError]
    );
    if (rethrowOnError) {
      throw err;
    }
  }
}
