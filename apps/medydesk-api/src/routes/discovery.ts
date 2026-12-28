import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { constantTimeEqual } from "@app/security";
import { env } from "../env.js";
import { cancelDiscoveryJob, enqueueDiscoveryJobs, getDiscoveryQueue, processDiscoveryTick } from "../discovery/queue.js";

type Json = Record<string, unknown>;

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}

function workspaceOf(req: FastifyRequest, body: Json = {}): string {
  const query = (req.query ?? {}) as Json;
  if (typeof query.workspaceId === "string" && query.workspaceId.trim()) return query.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}

function str(value: unknown, max = 120): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function discoveryRoutes(app: FastifyInstance, db: PrismaClient): void {
  app.get("/v1/recon/discovery/queue", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    try {
      const queue = await getDiscoveryQueue(db, workspaceId);
      return reply.send({ queue });
    } catch {
      return reply.status(503).send({ error: "discovery_queue_unavailable" });
    }
  });

  app.post("/v1/recon/discovery/queue", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rawRequests = Array.isArray(body.jobs)
      ? body.jobs
      : Array.isArray(body.queries)
        ? body.queries
        : body.category || body.area
          ? [{ category: body.category, area: body.area, limit: body.limit }]
          : [];
    const requests = rawRequests
      .filter((item): item is Json => typeof item === "object" && item !== null)
      .slice(0, 12);
    if (!requests.length) {
      return reply.status(400).send({ error: "jobs_required", hint: "Send [{ category, area, limit }] or { category, area }." });
    }
    try {
      const user = (req as unknown as { user?: { userId?: string } }).user;
      const result = await enqueueDiscoveryJobs(db, workspaceId, requests, { createdBy: user?.userId ?? null });
      if (!result.queued.length && result.skipped.length) {
        return reply.status(409).send({
          error: result.skipped.every((item) => item.reason === "already_queued") ? "already_queued" : "nothing_queued",
          skipped: result.skipped,
          totalQueued: result.totalQueued,
        });
      }
      const queue = await getDiscoveryQueue(db, workspaceId);
      return reply.status(201).send({ queued: result.queued, skipped: result.skipped, totalQueued: result.totalQueued, queue });
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      if (message.includes("workspace_not_found")) return reply.status(404).send({ error: "workspace_not_found" });
      return reply.status(500).send({ error: "discovery_queue_failed" });
    }
  });

  app.delete("/v1/recon/discovery/queue/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = str((req.params as { id?: string })?.id, 80);
    if (!id) return reply.status(400).send({ error: "id required" });
    try {
      const ok = await cancelDiscoveryJob(db, workspaceId, id);
      if (!ok) return reply.status(404).send({ error: "job_not_found_or_not_queued" });
      const queue = await getDiscoveryQueue(db, workspaceId);
      return reply.send({ ok: true, queue });
    } catch {
      return reply.status(500).send({ error: "discovery_cancel_failed" });
    }
  });

  /** Hosted worker tick: authenticated with CRON_SECRET, never a browser session. */
  app.post("/v1/recon/discovery/tick", async (req, reply) => {
    if (!env.cronSecret) return reply.status(404).send({ error: "not_found" });
    const provided = req.headers["x-cron-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.cronSecret)) {
      return reply.status(401).send({ error: "unauthorized" });
    }
    const body = bodyOf(req);
    const workspaceId = str(body.workspaceId, 120) || undefined;
    try {
      const result = await processDiscoveryTick(db, { ...(workspaceId ? { workspaceId } : {}) });
      return reply.send(result);
    } catch (error) {
      return reply.status(500).send({ error: "discovery_tick_failed", detail: String((error as Error)?.message ?? error).slice(0, 200) });
    }
  });
}
