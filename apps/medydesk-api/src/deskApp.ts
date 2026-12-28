import Fastify from "fastify";
import cors from "@fastify/cors";
import { env } from "./env.js";
import { prisma } from "./db.js";
import { registerAuth, registerWorkspaceGuard } from "./auth.js";
import { authRoutes } from "./routes/auth.js";
import { workspaceRoutes } from "./routes/workspaces.js";
import { memoryRoutes } from "./routes/memory.js";
import { emailEventsRoutes } from "./routes/emailEvents.js";
import { agentRoutes } from "./routes/agents.js";
import { reconRoutes } from "./routes/recon.js";
import { workspaceProfileRoutes } from "./routes/workspaceProfile.js";
import { documentRoutes } from "./routes/documents.js";
import { conceptRoutes } from "./routes/concepts.js";
import { modelIntelligenceRoutes } from "./routes/modelIntelligence.js";
import { closingRoutes } from "./routes/closing.js";
import { socialRoutes } from "./routes/social.js";
import { onboardingRoutes } from "./routes/onboarding.js";
import { providerConnectionRoutes } from "./routes/providerConnections.js";
import { workspaceContext } from "./ai/workspaceContext.js";
import { deskLeadRoutes } from "./desk/leadRoutes.js";
import { deskAnalyticsRoutes } from "./desk/analytics.js";
import { channelRoutes } from "./routes/channels.js";
import { qualityRoutes } from "./routes/quality.js";
import { discoveryRoutes } from "./routes/discovery.js";
import { socialStudioRoutes } from "./routes/socialStudio.js";
import { localRoutes } from "./routes/local.js";
import { crmRoutes } from "./routes/crm.js";
import { mediaRoutes } from "./routes/media.js";
import { growthRoutes } from "./routes/growth.js";
import { resendSender } from "./integrations/resend.js";
import { logger } from "@app/observability";

const log = logger({ svc: "medydesk-api" });

/**
 * MedyDesk API surface (MEDYSPACE Desk + Reach).
 *
 * Standalone product boundary: only Desk/Reach routes are mounted here.
 * No Velari vertical registry, websockets, STT, browser/session runtime or
 * Interview Intelligence routes are loaded.
 *
 * Surface:
 *   /v1/auth/*                 sign-in and session
 *   /v1/workspaces/*           workspace lookup and policy
 *   /v1/desk/*                 leads, threads, messages, drafts, campaigns
 *   /v1/verticals/desk/*       compatibility aliases for the same Desk routes
 *   /v1/memory/*               workspace memory facts and notes
 *   /v1/agents/*               profile, playbooks, pipeline, drafts, copilot, cron
 *   /v1/recon/*                Recon Cards, import, promote, queue
 *   /v1/social/*               social accounts and post approval/publishing
 *   /v1/documents/*            quotation and contract generators
 *   /v1/concepts/*             Concept Studio, assets, revisions, share links
 *   /v1/model-intelligence/*   provider/model discovery, rankings and benchmarks
 *   /v1/closing/*              quotes, contracts, signing, portal and payments
 *   /v1/integrations/email/*   inbound email webhooks
 */
export async function buildDeskApp() {
  const app = Fastify({
    logger: false,
    trustProxy: true,
  });

  await app.register(cors, {
    origin(origin, callback) {
      if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
      callback(null, false);
    },
    credentials: true,
  });

  // Empty JSON bodies (approvals, start/pause) and raw webhook signatures.
  app.addContentTypeParser<string>("application/json", { parseAs: "string" }, (req, body, done) => {
    (req as unknown as { rawBody?: string }).rawBody = typeof body === "string" ? body : "";
    if (body === "" || body === undefined) return done(null, {});
    try {
      done(null, JSON.parse(body));
    } catch (e) {
      done(e as Error, undefined);
    }
  });

  app.setErrorHandler((err: unknown, _req, reply) => {
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    const message = (err as Error).message ?? String(err) ?? "internal error";
    if (status >= 500) log.error("request failed", { status, message });
    void reply.status(status).send({ error: message });
  });

  async function databaseReady(timeoutMs = 2500): Promise<{ ok: boolean; error?: string }> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        prisma.$queryRaw`SELECT 1`,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("database_timeout")), timeoutMs);
        }),
      ]);
      return { ok: true };
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      const errorCode = /can't reach database|database server|timeout|timed out|econnrefused|enotfound/i.test(message)
        ? "database_unreachable"
        : "database_error";
      log.error("readiness check failed", { error: errorCode, message: message.slice(0, 300) });
      return { ok: false, error: errorCode };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  app.get("/health", async () => ({ ok: true, service: "desk-api", version: "0.1.0" }));
  app.get("/v1/health", async () => ({ ok: true, service: "desk-api" }));

  const readinessHandler = async (_req: unknown, reply: { status: (code: number) => { send: (body: unknown) => unknown }; send: (body: unknown) => unknown }) => {
    const db = await databaseReady();
    if (db.ok) return reply.send({ ok: true, service: "desk-api", database: "ok" });
    return reply.status(503).send({ ok: false, service: "desk-api", database: "unreachable", error: db.error ?? "database_unreachable" });
  };
  app.get("/health/ready", readinessHandler);
  app.get("/v1/health/ready", readinessHandler);

  // Wrap each route in its workspace context so BYOK keys resolve at call time.
  app.addHook("onRoute", (routeOptions) => {
    const original = routeOptions.handler;
    if (typeof original !== "function") return;
    routeOptions.handler = function (req, reply) {
      const query = (req.query ?? {}) as Record<string, unknown>;
      const body = (typeof req.body === "object" && req.body ? req.body : {}) as Record<string, unknown>;
      let workspaceId = typeof query.workspaceId === "string" && query.workspaceId.trim()
        ? query.workspaceId.trim()
        : typeof body.workspaceId === "string" && body.workspaceId.trim()
          ? body.workspaceId.trim()
          : "";
      if (!workspaceId && req.url.startsWith("/v1/agents/cron-run")) workspaceId = env.intakeWorkspace;
      if (!workspaceId) return original.call(this, req, reply);
      return workspaceContext.run({ workspaceId, db: prisma }, () => original.call(this, req, reply));
    };
  });

  authRoutes(app, prisma);
  registerAuth(app);
  registerWorkspaceGuard(app, prisma);

  onboardingRoutes(app, prisma);
  providerConnectionRoutes(app, prisma);
  memoryRoutes(app, prisma);
  emailEventsRoutes(app, prisma);
  agentRoutes(app, prisma);
  reconRoutes(app, prisma);
  workspaceProfileRoutes(app, prisma);
  documentRoutes(app, prisma);
  conceptRoutes(app, prisma);
  modelIntelligenceRoutes(app, prisma);
  closingRoutes(app, prisma);
  socialRoutes(app, prisma);
  socialStudioRoutes(app, prisma);
  localRoutes(app, prisma);
  crmRoutes(app, prisma);
  mediaRoutes(app, prisma);
  growthRoutes(app, prisma);
  const email = env.resendApiKey
    ? resendSender(env.resendApiKey, env.emailFrom, env.emailReplyTo)
    : undefined;
  deskLeadRoutes(app, prisma, email);
  deskAnalyticsRoutes(app, prisma);
  channelRoutes(app, prisma);
  qualityRoutes(app, prisma);
  discoveryRoutes(app, prisma);
  workspaceRoutes(app, prisma);

  app.addHook("onResponse", async (req, reply) => {
    log.info("request", { method: req.method, url: req.url, status: reply.statusCode });
  });

  return app;
}
