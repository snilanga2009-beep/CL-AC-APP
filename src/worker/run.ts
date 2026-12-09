import { getEnv } from "@/lib/env";
import { generateAllActivePlanVisits } from "@/lib/plans";
import {
  enqueueBackgroundTask,
  pollAndProcessNextBackgroundTasks,
} from "./processor";

const workerName = `cls-pg-worker-${process.pid}`;
let running = true;

async function main() {
  const env = getEnv();
  console.log(
    `[${workerName}] Starting PostgreSQL background worker (TZ=${env.APP_TIMEZONE}, rollingWindow=${env.RECURRING_WINDOW_DAYS}d)...`
  );

  // Initial recurring plan sweep on startup
  await enqueueBackgroundTask({
    taskType: "GENERATE_RECURRING_VISITS",
    dedupeKey: `startup-recurring-${new Date().toISOString().slice(0, 13)}`,
    payload: { windowDays: env.RECURRING_WINDOW_DAYS },
  });

  let tick = 0;
  while (running) {
    try {
      await pollAndProcessNextBackgroundTasks(10, workerName);
      tick++;
      // Every ~60 ticks, replenish recurring visits rolling window
      if (tick % 60 === 0) {
        await generateAllActivePlanVisits(env.RECURRING_WINDOW_DAYS);
      }
    } catch (err) {
      console.error(
        `[${workerName}] Worker loop error:`,
        err instanceof Error ? err.message : "Unknown error"
      );
    }
    await new Promise((r) => setTimeout(r, env.WORKER_POLL_INTERVAL_MS));
  }
}

process.on("SIGINT", () => {
  running = false;
  process.exit(0);
});
process.on("SIGTERM", () => {
  running = false;
  process.exit(0);
});

main().catch((err) => {
  console.error("Fatal worker startup error:", err);
  process.exit(1);
});
