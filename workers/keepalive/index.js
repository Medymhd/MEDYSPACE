const API = "https://api.medyspace.co.ke";

async function ping(path, init = {}) {
  try {
    await fetch(API + path, {
      ...init,
      headers: { "user-agent": "medyspace-keepalive", ...(init.headers ?? {}) },
    });
  } catch {
    /* next tick retries */
  }
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        // Liveness ping only: /v1/health never queries PostgreSQL, so this
        // keeps the Render web process warm without waking the Neon compute.
        await ping("/v1/health");
        if (!env.CRON_SECRET) return;

        // Work hours only (05:00-19:59 UTC = 08:00-22:59 EAT). Running the
        // DB-backed jobs every 5 minutes previously kept Neon active 24/7 and
        // exhausted the free project's 100 CU-hour monthly compute allowance.
        if (event.cron === "*/15 5-19 * * *") {
          await ping("/v1/social/publish-due", {
            method: "POST",
            headers: { "x-cron-key": env.CRON_SECRET, "content-type": "application/json" },
            body: "{}",
          });
          await ping("/v1/agents/cron-run", {
            method: "POST",
            headers: { "x-cron-key": env.CRON_SECRET, "content-type": "application/json" },
            body: "{}",
          });
          // Hosted discovery queue: one job every two hours on the :30 tick
          // (DB is already awake for the agent run, so this adds no extra wake).
          const scheduled = new Date(Number(event.scheduledTime) || Date.now());
          if (scheduled.getUTCMinutes() === 30 && scheduled.getUTCHours() % 2 === 0) {
            await ping("/v1/recon/discovery/tick", {
              method: "POST",
              headers: { "x-cron-key": env.CRON_SECRET, "content-type": "application/json" },
              body: "{}",
            });
          }
        }

        // Every 6 hours: automated Model Intelligence provider discovery + rankings refresh.
        if (event.cron === "23 */6 * * *") {
          await ping("/v1/social/publish-due", {
            method: "POST",
            headers: { "x-cron-key": env.CRON_SECRET, "content-type": "application/json" },
            body: "{}",
          });
          await ping("/v1/model-intelligence/cron", {
            method: "POST",
            headers: { "x-cron-key": env.CRON_SECRET, "content-type": "application/json" },
            body: "{}",
          });
        }
      })()
    );
  },

  async fetch() {
    return new Response("medyspace-keepalive", { status: 200 });
  },
};
