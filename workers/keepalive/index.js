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
        await ping("/v1/health");
        if (env.CRON_SECRET) {
          await ping("/v1/social/publish-due", {
            method: "POST",
            headers: { "x-cron-key": env.CRON_SECRET, "content-type": "application/json" },
            body: "{}",
          });
        }
        // Every 6 hours: automated Model Intelligence provider discovery + rankings refresh.
        if (event.cron === "23 */6 * * *" && env.CRON_SECRET) {
          await ping("/v1/model-intelligence/cron", {
            method: "POST",
            headers: { "x-cron-key": env.CRON_SECRET, "content-type": "application/json" },
            body: "{}",
          });
        }
        // Every 15 minutes (and at :07 hourly): score leads, draft replies and
        // let policy-governed autopilot send eligible messages within limits.
        if ((event.cron === "7 * * * *" || event.cron === "*/15 * * * *") && env.CRON_SECRET) {
          await ping("/v1/agents/cron-run", {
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
