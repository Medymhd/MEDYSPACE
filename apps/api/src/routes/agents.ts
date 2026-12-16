import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { constantTimeEqual } from "@app/security";
import { env } from "../env.js";
import { channelFor, missingFields, qualificationDraft, runPipeline, scoreLead, type Qualification } from "../agents/pipeline.js";

function bodyOf(req: FastifyRequest): Record<string, unknown> {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}

function workspaceOf(req: FastifyRequest, body: Record<string, unknown>): string {
  const query = (req.query ?? {}) as Record<string, unknown>;
  if (typeof query.workspaceId === "string") return query.workspaceId;
  if (typeof body.workspaceId === "string") return body.workspaceId;
  return "";
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function agentRoutes(app: FastifyInstance, db: PrismaClient): void {
  /**
   * Hourly pipeline run from the Cloudflare Worker cron. Authenticated by the
   * shared CRON_SECRET, scoped to the intake workspace.
   */
  app.post("/v1/agents/cron-run", async (req, reply) => {
    if (!env.cronSecret) return reply.status(404).send({ error: "not_found" });
    const provided = req.headers["x-cron-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.cronSecret)) {
      return reply.status(401).send({ error: "unauthorized" });
    }
    const workspaceId = env.intakeWorkspace || env.telegramWorkspace;
    if (!workspaceId) return reply.status(409).send({ error: "no_workspace_configured" });

    const result = await runPipeline(db, workspaceId);
    return reply.send({ stats: result.stats, summary: result.summary });
  });

  /** Run the deterministic pipeline once: score, ask the next question, chase due follow-ups. */
  app.post("/v1/agents/run", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const result = await runPipeline(db, workspaceId);
    return reply.send({ run: result.run, stats: result.stats, summary: result.summary });
  });

  app.get("/v1/agents/runs", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.agentRun.findMany({ where: { workspaceId }, orderBy: { startedAt: "desc" }, take: 20 });
    return reply.send({ runs: rows });
  });

  /** Record answers to qualification questions and queue the next one. */
  app.post("/v1/agents/leads/:id/qualify", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const id = (req.params as { id?: string }).id ?? "";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const lead = await db.deskLead.findFirst({ where: { id, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead not found" });

    const current = (lead.qualificationJson ?? {}) as Qualification;
    const answers = (typeof body.answers === "object" && body.answers !== null ? body.answers : {}) as Record<string, unknown>;
    const next: Qualification = { ...current };
    for (const [key, value] of Object.entries(answers)) {
      if (typeof value === "string" && value.trim()) next[key] = value.trim();
    }
    if (typeof body.message === "string" && body.message.trim()) {
      next.lastMessage = body.message.trim();
    }

    const merged = { ...lead, qualificationJson: next };
    const score = scoreLead(merged);
    const missing = missingFields({ qualificationJson: next });
    const stage = score >= 60 && missing.length === 0 ? "Call booked" : missing.length < (missingFields(lead).length) ? "Replied" : lead.stage;

    const updated = await db.deskLead.update({
      where: { id },
      data: { qualificationJson: next as never, score, stage },
    });

    let draft = null;
    const field = missing[0];
    if (field && !lead.optOut) {
      const channel = channelFor(updated);
      draft = qualificationDraft({ business: updated.business, field, channel });
      await db.deskDraft.create({
        data: {
          workspaceId,
          leadId: id,
          channel,
          subject: draft.subject,
          body: draft.body,
          agentId: "reception",
          status: "pending",
        },
      });
    }

    return reply.send({ lead: updated, missing: missing.map((f) => f.key), draft });
  });

  /**
   * Public capture for the marketing site. Authenticated by INTAKE_SECRET in
   * the x-intake-key header, never by a browser token.
   */
  app.post("/v1/agents/capture", async (req, reply) => {
    if (!env.intakeSecret || !env.intakeWorkspace) {
      return reply.status(404).send({ error: "not_found" });
    }
    const provided = req.headers["x-intake-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.intakeSecret)) {
      return reply.status(401).send({ error: "unauthorized" });
    }

    const body = bodyOf(req);
    const business = text(body.business) || text(body.name) || "Website enquiry";
    const email = text(body.email);
    const phone = text(body.phone);
    const message = text(body.message);
    if (!email && !phone) return reply.status(400).send({ error: "email or phone required" });

    const qualification: Qualification = {};
    if (message) qualification.pain = message;
    if (text(body.need)) qualification.need = text(body.need);
    if (text(body.timeline)) qualification.timeline = text(body.timeline);
    if (text(body.area)) qualification.location = text(body.area);
    if (text(body.contactName)) qualification.contactName = text(body.contactName);

    const lead = await db.deskLead.create({
      data: {
        workspaceId: env.intakeWorkspace,
        business,
        category: text(body.category) || null,
        area: text(body.area) || null,
        source: "Website intake",
        stage: "New",
        contactName: text(body.contactName) || null,
        email: email || null,
        phone: phone || null,
        website: text(body.website) || null,
        notes: message || null,
        ownerAgent: "reception",
        qualificationJson: qualification as never,
        score: scoreLead({ qualificationJson: qualification, email: email || null, phone: phone || null }),
      },
    });

    const channel = channelFor(lead);
    const thread = await db.deskThread.create({
      data: { workspaceId: env.intakeWorkspace, leadId: lead.id, channel, subject: "Website enquiry", status: "needs_reply" },
    });
    if (message) {
      await db.deskMessage.create({
        data: { threadId: thread.id, direction: "inbound", channel, body: message, agentId: "reception" },
      });
    }

    // First reception draft asks the next missing question. It waits for approval.
    const field = missingFields(lead)[0];
    let draft = null;
    if (field) {
      const drafted = qualificationDraft({ business: lead.business, field, channel });
      draft = await db.deskDraft.create({
        data: {
          workspaceId: env.intakeWorkspace,
          leadId: lead.id,
          threadId: thread.id,
          channel,
          subject: drafted.subject,
          body: drafted.body,
          agentId: "reception",
          status: "pending",
        },
      });
    }

    await db.agentRun.create({
      data: {
        workspaceId: env.intakeWorkspace,
        verticalId: "desk",
        agentId: "reception",
        status: "done",
        inputJson: { kind: "capture", leadId: lead.id },
        outputJson: { summary: `Captured enquiry from ${business} via website intake.` },
        completedAt: new Date(),
      },
    });

    return reply.status(201).send({ lead, thread, draft });
  });
}
