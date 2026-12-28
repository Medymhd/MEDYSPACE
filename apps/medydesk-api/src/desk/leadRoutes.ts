/**
 * MEDYSPACE Desk backend.
 *
 * Durable front-office state: leads, conversations, drafts waiting for a
 * human, and outbound sequences. Workspace-scoped, persisted in Postgres.
 *
 * Sending is deliberately honest: a draft can only move to `sent` when a
 * channel adapter is connected for that channel. In this standalone Desk API
 * the email adapter comes from Resend when configured.
 */
import type { FastifyInstance, FastifyReply } from "fastify";
import type { PrismaClient } from "@prisma/client";
import type { EmailSender } from "../integrations/resend.js";
import { emailVerificationInputForLead, verifyOutreachEmail } from "../agents/emailVerification.js";
import { appendComplianceFooter, buildFromHeader, recordSendingUse, selectSendingSender } from "../agents/sendingIdentity.js";
import { isManualChannel } from "../agents/channels.js";
import { appendStageHistory } from "../agents/lifecycle.js";
import { currentWorkspaceContext } from "../ai/workspaceContext.js";
import { deskAgents } from "./agents.js";

type Json = Record<string, unknown>;
type ReplyLike = FastifyReply;
interface LeadServices {
  db?: unknown;
  email?: EmailSender;
}
interface RouteRegistrar {
  get(path: string, handler: (req: any, reply: any) => unknown): void;
  post(path: string, handler: (req: any, reply: any) => unknown): void;
  patch(path: string, handler: (req: any, reply: any) => unknown): void;
  delete(path: string, handler: (req: any, reply: any) => unknown): void;
}

interface DbRow {
  id: string;
  [key: string]: unknown;
}

interface DeskDb {
  deskLead: {
    create(args: { data: Json }): Promise<DbRow>;
    findMany(args?: { where?: Json; orderBy?: Json; take?: number }): Promise<DbRow[]>;
    findFirst(args: { where: Json }): Promise<DbRow | null>;
    update(args: { where: { id: string }; data: Json }): Promise<DbRow>;
    delete(args: { where: { id: string } }): Promise<DbRow>;
    count(args?: { where?: Json }): Promise<number>;
  };
  deskThread: {
    create(args: { data: Json }): Promise<DbRow>;
    findMany(args?: { where?: Json; orderBy?: Json; take?: number; include?: Json }): Promise<DbRow[]>;
    findFirst(args: { where: Json; orderBy?: Json; select?: Json }): Promise<DbRow | null>;
    update(args: { where: { id: string }; data: Json }): Promise<DbRow>;
    delete(args: { where: { id: string } }): Promise<DbRow>;
    deleteMany(args: { where: Json }): Promise<{ count: number }>;
    count(args?: { where?: Json }): Promise<number>;
  };
  deskMessage: {
    create(args: { data: Json }): Promise<DbRow>;
    findMany(args?: { where?: Json; orderBy?: Json; take?: number }): Promise<DbRow[]>;
    deleteMany(args: { where: Json }): Promise<{ count: number }>;
  };
  deskDraft: {
    create(args: { data: Json }): Promise<DbRow>;
    findMany(args?: { where?: Json; orderBy?: Json; take?: number }): Promise<DbRow[]>;
    findFirst(args: { where: Json; orderBy?: Json; take?: number }): Promise<DbRow | null>;
    update(args: { where: { id: string }; data: Json }): Promise<DbRow>;
    updateMany(args: { where: Json; data: Json }): Promise<{ count: number }>;
    delete(args: { where: { id: string } }): Promise<DbRow>;
    deleteMany(args: { where: Json }): Promise<{ count: number }>;
    count(args?: { where?: Json }): Promise<number>;
  };
  deskCampaign: {
    create(args: { data: Json }): Promise<DbRow>;
    findMany(args?: { where?: Json; orderBy?: Json; take?: number }): Promise<DbRow[]>;
  };
  emailSuppression?: {
    findUnique(args: { where: Json }): Promise<DbRow | null>;
  };
}

async function emailIsSuppressed(db: DeskDb, workspaceId: string, email: string | null | undefined): Promise<boolean> {
  const normalized = String(email ?? "").trim().toLowerCase();
  if (!normalized || !db.emailSuppression) return false;
  try {
    const row = await db.emailSuppression.findUnique({
      where: { workspaceId_email: { workspaceId, email: normalized } },
    });
    return Boolean(row);
  } catch {
    return false;
  }
}

const CHANNELS = new Set(["email", "whatsapp", "linkedin", "instagram", "phone"]);
const AGENT_IDS = new Set<string>(deskAgents.map((a) => a.id));

function bodyOf(req: unknown): Json {
  return ((req as { body?: Json }).body ?? {}) as Json;
}

function paramsOf(req: unknown): { id?: string } {
  return ((req as { params?: { id?: string } }).params ?? {}) as { id?: string };
}

function queryOf(req: unknown): Json {
  return ((req as { query?: Json }).query ?? {}) as Json;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function optional(v: unknown): string | null {
  const s = str(v);
  return s ? s : null;
}

/** The authenticated workspace resolution mirrors the platform routes: the
 *  caller passes its workspaceId and we never trust an unscoped write. */
function workspaceIdOf(req: unknown, body?: Json): string {
  const q = queryOf(req);
  return str(q.workspaceId) || str(body?.workspaceId) || "";
}

function listLimit(raw: unknown, fallback = 100): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), 500);
}

function toIso(v: unknown): unknown {
  return v instanceof Date ? v.toISOString() : v;
}

function serialize(row: DbRow, extra: Json = {}): Json {
  const out: Json = { ...extra };
  for (const [k, v] of Object.entries(row)) out[k] = toIso(v);
  return out;
}

/** Connected channels come from workspace policy; absent means not connected.
 *  This is the single gate that keeps "sent" honest. */
function connectedChannels(req: unknown): Set<string> {
  const ws = (req as { workspace?: { connectedChannels?: unknown } }).workspace;
  const raw = ws?.connectedChannels;
  if (!Array.isArray(raw)) return new Set();
  return new Set(raw.filter((c): c is string => typeof c === "string"));
}

function timeOf(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

async function rejectOpenEmailDrafts(
  db: DeskDb,
  workspaceId: string,
  leadId: string,
  exceptId?: string,
): Promise<void> {
  const where: Json = {
    workspaceId,
    leadId,
    channel: "email",
    status: { in: ["pending", "approved"] },
  };
  if (exceptId) where.id = { not: exceptId };
  await db.deskDraft.updateMany({ where, data: { status: "rejected" } });
}

/** Server-side lifecycle guard before a human-approved email leaves. */
async function draftSendGuard(
  db: DeskDb,
  workspaceId: string,
  leadId: string,
  draft: DbRow,
): Promise<{ error: string; hint: string } | null> {
  const threads = await db.deskThread.findMany({
    where: { workspaceId, leadId, channel: "email" },
    take: 50,
  });
  const threadIds = threads.map((t) => String(t.id));
  const [outboundRows, inboundRows, sentDrafts] = await Promise.all([
    threadIds.length
      ? db.deskMessage.findMany({
          where: { threadId: { in: threadIds }, direction: "outbound" },
          orderBy: { sentAt: "desc" },
          take: 1,
        })
      : Promise.resolve([]),
    threadIds.length
      ? db.deskMessage.findMany({
          where: { threadId: { in: threadIds }, direction: "inbound" },
          orderBy: { sentAt: "desc" },
          take: 30,
        })
      : Promise.resolve([]),
    db.deskDraft.findMany({
      where: { workspaceId, leadId, channel: "email", status: "sent" },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),
  ]);

  // Automated acknowledgements/OOO/bounces are not human replies and must not
  // block or justify sending a reply. Legacy rows without the flag are checked
  // by content too.
  const looksAutomated = (row: DbRow): boolean => {
    if (row.isAutomated === true) return true;
    const body = String(row.body ?? "").slice(0, 1400);
    return /reference\s+(?:number|no\.?|#)\s+for this\s+(?:matter|request|enquiry|inquiry|email|issue|case)|thank you for contacting[\s\S]{0,200}(?:reference|ticket|case|team will|get back)|this is an? (?:automat(?:ed|ic)|auto[- ]?generated)|out of (?:the )?office|do not reply to this\s+(?:e-?mail|message)|mailbox is not monitored|we (?:have )?received your (?:email|message|enquiry|inquiry|request|application)|\bticket\s+(?:has been|was)\s+(?:created|opened)/i.test(body);
  };
  const inbound = inboundRows.find((row) => !looksAutomated(row));
  const outbound = outboundRows[0];
  const fallbackSent = !outbound
    ? sentDrafts.find((d) => String(d.id) !== String(draft.id))
    : null;
  const lastOutboundAt = outbound ? timeOf(outbound.sentAt) : fallbackSent ? timeOf(fallbackSent.updatedAt) : 0;
  const lastInboundAt = inbound ? timeOf(inbound.sentAt) : 0;
  const draftCreatedAt = timeOf(draft.createdAt);

  if (lastInboundAt > 0 && draftCreatedAt > 0 && lastInboundAt > draftCreatedAt) {
    return {
      error: "lead_replied",
      hint: "The lead replied after this draft was written. Reject it and reply in the Inbox instead.",
    };
  }
  if (lastOutboundAt > 0 && draftCreatedAt > 0 && lastOutboundAt > draftCreatedAt) {
    return {
      error: "newer_outreach_sent",
      hint: "A newer message was already sent after this draft was written. Nothing was sent.",
    };
  }
  const awaitingReply = lastOutboundAt > 0 && (lastInboundAt === 0 || lastOutboundAt > lastInboundAt);
  const kind = str(draft.kind) || "new";
  if (kind === "reply") {
    if (!(lastInboundAt > 0 && lastInboundAt > lastOutboundAt)) {
      return {
        error: "no_human_reply",
        hint: "There is no newer human reply to answer. Automated acknowledgements, out-of-office replies and bounces are not treated as replies.",
      };
    }
    if (lastOutboundAt > 0 && draftCreatedAt > 0 && draftCreatedAt < lastOutboundAt) {
      return {
        error: "stale_reply",
        hint: "This reply draft predates your latest message. Draft a fresh in-thread reply from the latest human message.",
      };
    }
  }
  if (awaitingReply && kind !== "follow_up") {
    return {
      error: "awaiting_reply",
      hint: "This lead is already contacted and waiting for a reply. Only a due follow-up can be sent.",
    };
  }
  return null;
}

function registerLeadRoutes(register: RouteRegistrar, services: LeadServices) {
    const db = services?.db as DeskDb | undefined;

    const noDb = (reply: ReplyLike) => reply.status(503).send({ error: "db_unavailable" });

    // ── health ────────────────────────────────────────────────────────────
    register.get("/health", async (req, reply) => {
      if (!db) return noDb(reply);
      const workspaceId = workspaceIdOf(req);
      const scope = workspaceId ? { workspaceId } : undefined;
      const [leads, threads, pendingDrafts] = await Promise.all([
        db.deskLead.count(scope ? { where: scope } : undefined),
        db.deskThread.count(scope ? { where: scope } : undefined),
        db.deskDraft.count({ where: { ...(scope ?? {}), status: "pending" } }),
      ]);
      reply.send({ ok: true, vertical: "desk", leads, threads, pendingDrafts, durable: true });
    });

    // ── leads ─────────────────────────────────────────────────────────────
    register.get("/leads", async (req, reply) => {
      if (!db) return noDb(reply);
      const workspaceId = workspaceIdOf(req);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const q = queryOf(req);
      const stage = str(q.stage);
      const rows = await db.deskLead.findMany({
        where: { workspaceId, ...(stage ? { stage } : {}) },
        orderBy: { createdAt: "desc" },
        take: listLimit(q.limit, 200),
      });
      reply.send({ leads: rows.map((r) => serialize(r)) });
    });

    register.post("/leads", async (req, reply) => {
      if (!db) return noDb(reply);
      const body = bodyOf(req);
      const workspaceId = workspaceIdOf(req, body);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const business = str(body.business);
      if (!business) return reply.status(400).send({ error: "business required" });

      const lead = await db.deskLead.create({
        data: {
          workspaceId,
          business,
          category: optional(body.category),
          area: optional(body.area),
          source: optional(body.source),
          stage: optional(body.stage) ?? "New",
          contactName: optional(body.contactName),
          email: optional(body.email),
          phone: optional(body.phone),
          website: optional(body.website),
          notes: optional(body.notes),
          ownerAgent: AGENT_IDS.has(str(body.ownerAgent)) ? str(body.ownerAgent) : null,
          optOut: body.optOut === true,
          demoted: body.demoted === true,
          escalated: body.escalated === true,
          escalationReason: body.escalated === true ? optional(body.escalationReason) : null,
        },
      });
      reply.status(201).send({ lead: serialize(lead) });
    });

    register.patch("/leads/:id", async (req, reply) => {
      if (!db) return noDb(reply);
      const body = bodyOf(req);
      const workspaceId = workspaceIdOf(req, body);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const id = paramsOf(req).id ?? "";
      const lead = await db.deskLead.findFirst({ where: { id, workspaceId } });
      if (!lead) return reply.status(404).send({ error: "lead not found" });

      const data: Json = {};
      for (const key of ["business", "category", "area", "source", "stage", "contactName", "email", "phone", "website", "notes"] as const) {
        if (key in body) data[key] = optional(body[key]);
      }
      if (typeof data.stage === "string" && data.stage && data.stage !== String(lead.stage ?? "")) {
        data.qualificationJson = appendStageHistory(lead.qualificationJson, lead.stage == null ? null : String(lead.stage), data.stage);
      }
      if ("optOut" in body) data.optOut = body.optOut === true;
      if ("demoted" in body) data.demoted = body.demoted === true;
      if ("escalated" in body) {
        data.escalated = body.escalated === true;
        data.escalationReason = data.escalated ? optional(body.escalationReason) : null;
      }
      if ("email" in body && String(data.email ?? "").toLowerCase() !== String(lead.email ?? "").toLowerCase()) {
        data.emailStatus = null;
      }
      if ("ownerAgent" in body) data.ownerAgent = AGENT_IDS.has(str(body.ownerAgent)) ? str(body.ownerAgent) : null;
      if (Object.keys(data).length === 0) return reply.status(400).send({ error: "nothing to update" });

      const updated = await db.deskLead.update({ where: { id }, data });
      // Opted-out, Won/Lost or demoted clients keep no open email drafts.
      if (updated.optOut === true || updated.demoted === true || ["Won", "Lost"].includes(String(updated.stage ?? ""))) {
        await rejectOpenEmailDrafts(db, workspaceId, id);
      }
      reply.send({ lead: serialize(updated) });
    });

    /** Remove a lead and everything attached to it (test/spam cleanup). */
    register.delete("/leads/:id", async (req, reply) => {
      if (!db) return noDb(reply);
      const workspaceId = workspaceIdOf(req);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const id = paramsOf(req).id ?? "";
      const lead = await db.deskLead.findFirst({ where: { id, workspaceId } });
      if (!lead) return reply.status(404).send({ error: "lead not found" });

      await db.deskDraft.deleteMany({ where: { workspaceId, leadId: id } });
      const threads = await db.deskThread.findMany({ where: { workspaceId, leadId: id } });
      for (const thread of threads) {
        await db.deskMessage.deleteMany({ where: { threadId: thread.id } });
        await db.deskThread.delete({ where: { id: thread.id } });
      }
      await db.deskLead.delete({ where: { id } });
      reply.send({ ok: true });
    });

    // ── threads & messages ────────────────────────────────────────────────
    register.get("/threads", async (req, reply) => {
      if (!db) return noDb(reply);
      const workspaceId = workspaceIdOf(req);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const rows = await db.deskThread.findMany({
        where: { workspaceId },
        orderBy: { lastActivityAt: "desc" },
        take: listLimit(queryOf(req).limit, 100),
      });
      reply.send({ threads: rows.map((r) => serialize(r)) });
    });

    register.post("/threads", async (req, reply) => {
      if (!db) return noDb(reply);
      const body = bodyOf(req);
      const workspaceId = workspaceIdOf(req, body);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const channel = str(body.channel) || "email";
      if (!CHANNELS.has(channel)) return reply.status(400).send({ error: "invalid channel" });

      const leadId = optional(body.leadId);
      if (leadId) {
        const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
        if (!lead) return reply.status(404).send({ error: "lead not found" });
      }

      const thread = await db.deskThread.create({
        data: { workspaceId, leadId, channel, subject: optional(body.subject), status: "open" },
      });
      reply.status(201).send({ thread: serialize(thread) });
    });

    register.delete("/threads/:id", async (req, reply) => {
      if (!db) return noDb(reply);
      const workspaceId = workspaceIdOf(req);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const id = paramsOf(req).id ?? "";
      const thread = await db.deskThread.findFirst({ where: { id, workspaceId } });
      if (!thread) return reply.status(404).send({ error: "thread not found" });
      await db.deskMessage.deleteMany({ where: { threadId: id } });
      await db.deskThread.delete({ where: { id } });
      reply.send({ ok: true });
    });

    register.get("/threads/:id/messages", async (req, reply) => {
      if (!db) return noDb(reply);
      const workspaceId = workspaceIdOf(req);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const id = paramsOf(req).id ?? "";
      const thread = await db.deskThread.findFirst({ where: { id, workspaceId } });
      if (!thread) return reply.status(404).send({ error: "thread not found" });
      const rows = await db.deskMessage.findMany({ where: { threadId: id }, orderBy: { sentAt: "asc" }, take: 500 });
      reply.send({ messages: rows.map((r) => serialize(r)) });
    });

    register.post("/threads/:id/messages", async (req, reply) => {
      if (!db) return noDb(reply);
      const body = bodyOf(req);
      const workspaceId = workspaceIdOf(req, body);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const id = paramsOf(req).id ?? "";
      const thread = await db.deskThread.findFirst({ where: { id, workspaceId } });
      if (!thread) return reply.status(404).send({ error: "thread not found" });

      const text = str(body.body);
      if (!text) return reply.status(400).send({ error: "body required" });
      const direction = str(body.direction) === "outbound" ? "outbound" : str(body.direction) === "note" ? "note" : "inbound";

      const message = await db.deskMessage.create({
        data: {
          threadId: id,
          direction,
          channel: str(body.channel) || str(thread.channel) || "email",
          body: text,
          agentId: AGENT_IDS.has(str(body.agentId)) ? str(body.agentId) : null,
        },
      });
      await db.deskThread.update({
        where: { id },
        data: { lastActivityAt: new Date(), status: direction === "inbound" ? "needs_reply" : "replied" },
      });
      reply.status(201).send({ message: serialize(message) });
    });

    // ── drafts ────────────────────────────────────────────────────────────
    register.get("/drafts", async (req, reply) => {
      if (!db) return noDb(reply);
      const workspaceId = workspaceIdOf(req);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const status = str(queryOf(req).status);
      const rows = await db.deskDraft.findMany({
        where: { workspaceId, ...(status ? { status } : {}) },
        orderBy: { createdAt: "desc" },
        take: listLimit(queryOf(req).limit, 100),
      });
      reply.send({ drafts: rows.map((r) => serialize(r)) });
    });

    register.post("/drafts", async (req, reply) => {
      if (!db) return noDb(reply);
      const body = bodyOf(req);
      const workspaceId = workspaceIdOf(req, body);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const text = str(body.body);
      if (!text) return reply.status(400).send({ error: "body required" });
      const channel = str(body.channel) || "email";
      if (!CHANNELS.has(channel)) return reply.status(400).send({ error: "invalid channel" });

      const leadId = optional(body.leadId);
      if (leadId) {
        const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
        if (!lead) return reply.status(404).send({ error: "lead not found" });
        if (lead.optOut === true) return reply.status(409).send({ error: "lead_opted_out" });
      }
      if (channel === "email") {
        const recipient = leadId ? await db.deskLead.findFirst({ where: { id: leadId, workspaceId } }) : null;
        const recipientEmail = recipient && typeof recipient.email === "string" ? recipient.email.trim() : "";
        if (!recipientEmail) {
          return reply.status(409).send({
            error: "missing_recipient",
            hint: "add an email address to the lead before creating an email draft",
          });
        }
        if (["bounced", "complained", "failed", "suppressed"].includes(String(recipient?.emailStatus ?? "").toLowerCase())
          || await emailIsSuppressed(db, workspaceId, recipientEmail)) {
          return reply.status(409).send({
            error: "email_blocked",
            hint: "this address bounced or complained and is suppressed; update the lead email before drafting",
          });
        }
      }

      // One open draft per lead and channel: edit or reject the open one first.
      if (leadId) {
        const existingOpen = await db.deskDraft.findFirst({
          where: {
            workspaceId,
            leadId,
            channel,
            status: { in: ["pending", "approved"] },
          },
          orderBy: { createdAt: "desc" },
        });
        if (existingOpen) {
          return reply.status(409).send({
            error: "open_draft_exists",
            hint: "This lead already has an open draft. Edit or reject it before creating another.",
            draftId: existingOpen.id,
          });
        }
      }

      const rawKind = str(body.kind);
      const kind = ["new", "follow_up", "reply"].includes(rawKind) ? rawKind : "new";
      const draft = await db.deskDraft.create({
        data: {
          workspaceId,
          leadId,
          threadId: optional(body.threadId),
          channel,
          subject: optional(body.subject),
          body: text,
          agentId: AGENT_IDS.has(str(body.agentId)) ? str(body.agentId) : null,
          kind,
          status: "pending",
        },
      });
      reply.status(201).send({ draft: serialize(draft) });
    });

    register.patch("/drafts/:id", async (req, reply) => {
      if (!db) return noDb(reply);
      const body = bodyOf(req);
      const workspaceId = workspaceIdOf(req, body);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const id = paramsOf(req).id ?? "";
      const draft = await db.deskDraft.findFirst({ where: { id, workspaceId } });
      if (!draft) return reply.status(404).send({ error: "draft not found" });
      if (draft.status === "sent") return reply.status(409).send({ error: "draft already sent" });

      const data: Json = {};
      if (typeof body.subject === "string") data.subject = optional(body.subject);
      if (typeof body.body === "string") {
        if (!str(body.body)) return reply.status(400).send({ error: "body cannot be empty" });
        data.body = str(body.body);
      }
      const status = str(body.status);
      if (status) {
        if (!["pending", "approved", "rejected"].includes(status)) {
          return reply.status(400).send({ error: "invalid status", hint: "sent is only set by the send route" });
        }
        data.status = status;
        data.reviewedAt = new Date();
        data.reviewedBy = optional(body.reviewedBy);
      }
      if (Object.keys(data).length === 0) return reply.status(400).send({ error: "nothing to update" });

      const updated = await db.deskDraft.update({ where: { id }, data });
      reply.send({ draft: serialize(updated) });
    });

    register.delete("/drafts/:id", async (req, reply) => {
      if (!db) return noDb(reply);
      const workspaceId = workspaceIdOf(req);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const id = paramsOf(req).id ?? "";
      const draft = await db.deskDraft.findFirst({ where: { id, workspaceId } });
      if (!draft) return reply.status(404).send({ error: "draft not found" });
      await db.deskDraft.delete({ where: { id } });
      reply.send({ ok: true });
    });

    /** Approve-and-send is gated on a connected channel. No channel adapter
     *  means no send — the draft stays approved, never silently "sent". */
    register.post("/drafts/:id/send", async (req, reply) => {
      if (!db) return noDb(reply);
      const body = bodyOf(req);
      const workspaceId = workspaceIdOf(req, body);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const id = paramsOf(req).id ?? "";
      const draft = await db.deskDraft.findFirst({ where: { id, workspaceId } });
      if (!draft) return reply.status(404).send({ error: "draft not found" });
      if (draft.status === "sent") return reply.status(409).send({ error: "already_sent" });
      if (draft.status === "rejected") return reply.status(409).send({ error: "draft_rejected" });
      if (draft.status !== "approved") return reply.status(409).send({ error: "not_approved", hint: "approve the draft before sending" });

      const channel = str(draft.channel);

      // Email is the one channel with a real adapter. It sends only to the
      // lead's own address, and only after a human approved the draft.
      if (channel === "email" && services.email) {
        const lead = draft.leadId
          ? await db.deskLead.findFirst({ where: { id: draft.leadId, workspaceId } })
          : null;
        if (!lead?.email) {
          return reply.status(409).send({
            error: "missing_recipient",
            hint: "add an email address to the lead before sending",
          });
        }
        if (lead.optOut === true) {
          return reply.status(409).send({ error: "lead_opted_out" });
        }
        if (["bounced", "complained", "failed", "suppressed"].includes(String(lead.emailStatus ?? "").toLowerCase())
          || await emailIsSuppressed(db, workspaceId, String(lead.email ?? ""))) {
          return reply.status(409).send({
            error: "email_blocked",
            hint: "this address bounced or complained and is suppressed; update the lead email before sending",
          });
        }

        if (str(draft.kind) !== "reply") {
          const verification = await verifyOutreachEmail(emailVerificationInputForLead({
            email: str(lead.email),
            business: str(lead.business),
            website: str(lead.website),
            area: str(lead.area),
            source: str(lead.source),
            qualificationJson: lead.qualificationJson,
          }));
          if (!verification.ok) {
            return reply.status(409).send({
              error: "email_unverified",
              reason: verification.reason,
              hint: verification.hint ?? "Verify this email address before sending.",
            });
          }
        }

        const guard = await draftSendGuard(db, workspaceId, lead.id, draft);
        if (guard) {
          return reply.status(409).send({ ...guard, draft: serialize(draft) });
        }

        try {
          const contextDb = currentWorkspaceContext()?.db;
          const now = new Date();
          const selected = contextDb ? await selectSendingSender(contextDb, workspaceId, now) : null;
          if (selected?.capped) {
            return reply.status(409).send({
              error: "mailbox_daily_cap",
              hint: "Every configured sender mailbox has reached its daily limit. Raise a mailbox cap, add another mailbox or try again tomorrow.",
            });
          }
          const identity = selected?.identity;
          if (!identity) {
            return reply.status(503).send({ error: "sending_identity_unavailable" });
          }
          const sent = await services.email.send({
            to: String(lead.email),
            subject: typeof draft.subject === "string" ? draft.subject : "",
            text: appendComplianceFooter(String(draft.body ?? ""), identity),
            from: buildFromHeader(identity),
            replyTo: identity.replyTo,
          });
          if (contextDb) await recordSendingUse(contextDb, workspaceId, identity.fromEmail, now);
          // Keep the conversation whole: reuse the thread, or create one for a
          // first-touch email so the sent message is visible in the Inbox.
          let thread = draft.threadId
            ? await db.deskThread.findFirst({ where: { id: draft.threadId, workspaceId } })
            : null;
          let createdNewThread = false;
          if (!thread && lead) {
            const existingThread = await db.deskThread.findFirst({
              where: { workspaceId, leadId: lead.id, channel: "email" },
              orderBy: { lastActivityAt: "desc" },
            });
            if (existingThread) {
              thread = existingThread;
            } else {
              thread = await db.deskThread.create({
                data: {
                  workspaceId,
                  leadId: lead.id,
                  channel: "email",
                  subject: typeof draft.subject === "string" ? draft.subject : null,
                  status: "open",
                },
              });
              createdNewThread = true;
            }
          }
          const updated = await db.deskDraft.update({
            where: { id: draft.id },
            data: {
              status: "sent",
              reviewedAt: now,
              providerMessageId: sent.id,
              deliveryStatus: "sent",
              ...(thread ? { threadId: thread.id } : {}),
            },
          });
          if (thread) {
            await db.deskMessage.create({
              data: {
                threadId: thread.id,
                direction: "outbound",
                channel,
                body: String(draft.body ?? ""),
                agentId: draft.agentId ?? "desk",
                sentAt: now,
              },
            });
            await db.deskThread.update({
              where: { id: thread.id },
              data: {
                lastActivityAt: now,
                status: !createdNewThread && thread.status === "needs_reply" ? "replied" : "open",
                ...(thread.subject ? {} : { subject: typeof draft.subject === "string" ? draft.subject : null }),
              },
            });
          }
          if (lead) {
            const stage = ["New", ""].includes(String(lead.stage ?? "")) ? "Contacted" : String(lead.stage ?? "");
            await db.deskLead.update({
              where: { id: lead.id },
              data: {
                stage,
                lastContactAt: now,
                escalated: false,
                escalationReason: null,
                ...(stage !== String(lead.stage ?? "") ? { qualificationJson: appendStageHistory(lead.qualificationJson, String(lead.stage ?? ""), stage, now) } : {}),
              },
            });
            // Sending closes any other queued email draft for the same lead.
            await rejectOpenEmailDrafts(db, workspaceId, lead.id, draft.id);
          }
          reply.send({ ok: true, channel, providerId: sent.id, draft: serialize(updated) });
          return;
        } catch (error) {
          reply.status(502).send({
            error: "send_failed",
            message: String((error as Error).message ?? error),
          });
          return;
        }
      }

      if (isManualChannel(channel)) {
        return reply.status(409).send({
          error: "manual_send_only",
          channel,
          hint: `${channel} is manual-assist: open the channel from Approvals, send the message yourself, then press Mark sent.`,
        });
      }

      if (!connectedChannels(req).has(channel)) {
        return reply.status(409).send({
          error: "channel_not_connected",
          channel,
          hint: `connect ${channel} in Settings before sending`,
        });
      }

      // The remaining channel adapters are not wired yet.
      return reply.status(501).send({ error: "adapter_not_implemented", channel });
    });

    /**
     * Manual-assist channels (WhatsApp, LinkedIn, phone, Instagram): the owner
     * sends the drafted message in the real app, then marks it sent here so the
     * conversation log, lead stage and analytics stay truthful. Email can never
     * use this route because email has a real provider delivery trail.
     */
    register.post("/drafts/:id/mark-sent", async (req, reply) => {
      if (!db) return noDb(reply);
      const body = bodyOf(req);
      const workspaceId = workspaceIdOf(req, body);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const id = paramsOf(req).id ?? "";
      const draft = await db.deskDraft.findFirst({ where: { id, workspaceId } });
      if (!draft) return reply.status(404).send({ error: "draft not found" });
      if (draft.status === "sent") return reply.status(409).send({ error: "already_sent" });
      if (draft.status === "rejected") return reply.status(409).send({ error: "draft_rejected" });
      const channel = str(draft.channel).toLowerCase() || "email";
      if (channel === "email") {
        return reply.status(400).send({
          error: "email_uses_send",
          hint: "Email sends go through the email provider so delivery and bounces are tracked. Use Send now instead.",
        });
      }
      if (!CHANNELS.has(channel)) return reply.status(400).send({ error: "invalid_channel" });

      const lead = draft.leadId
        ? await db.deskLead.findFirst({ where: { id: String(draft.leadId), workspaceId } })
        : null;
      if (lead?.optOut === true) return reply.status(409).send({ error: "lead_opted_out" });
      if (channel === "whatsapp" && lead && !str(lead.phone)) {
        return reply.status(409).send({ error: "missing_recipient", hint: "This lead has no phone / WhatsApp number on file." });
      }

      const now = new Date();
      const reviewedBy = str(body.reviewedBy) || "manual";
      let thread: DbRow | null = draft.threadId
        ? await db.deskThread.findFirst({ where: { id: String(draft.threadId), workspaceId } })
        : null;
      if (!thread && lead) {
        thread = await db.deskThread.findFirst({
          where: { workspaceId, leadId: String(lead.id), channel },
          orderBy: { lastActivityAt: "desc" },
        });
      }
      if (!thread) {
        thread = await db.deskThread.create({
          data: {
            workspaceId,
            leadId: lead ? String(lead.id) : null,
            channel,
            subject: draft.subject ?? null,
            status: "open",
            lastActivityAt: now,
          },
        });
      }
      const updated = await db.deskDraft.update({
        where: { id: String(draft.id) },
        data: {
          status: "sent",
          reviewedAt: now,
          reviewedBy,
          threadId: String(thread.id),
          deliveryStatus: null,
        },
      });
      await db.deskMessage.create({
        data: {
          threadId: String(thread.id),
          direction: "outbound",
          channel,
          body: String(draft.body ?? ""),
          agentId: draft.agentId ?? "desk",
          sentAt: now,
        },
      });
      await db.deskThread.update({
        where: { id: String(thread.id) },
        data: {
          lastActivityAt: now,
          status: thread.status === "needs_reply" ? "replied" : "open",
          ...(thread.subject ? {} : { subject: draft.subject ?? null }),
        },
      });
      if (lead) {
        const stage = ["New", ""].includes(String(lead.stage ?? "")) ? "Contacted" : String(lead.stage ?? "");
        await db.deskLead.update({
          where: { id: String(lead.id) },
          data: {
            stage,
            lastContactAt: now,
            ...(stage !== String(lead.stage ?? "") ? { qualificationJson: appendStageHistory(lead.qualificationJson, String(lead.stage ?? ""), stage, now) } : {}),
          },
        });
        await db.deskDraft.updateMany({
          where: {
            workspaceId,
            leadId: String(lead.id),
            channel,
            status: { in: ["pending", "approved"] },
            id: { not: String(draft.id) },
          },
          data: { status: "rejected" },
        });
      }
      reply.send({ ok: true, manual: true, channel, draft: serialize(updated), threadId: String(thread.id) });
    });

    // ── campaigns ─────────────────────────────────────────────────────────
    register.get("/campaigns", async (req, reply) => {
      if (!db) return noDb(reply);
      const workspaceId = workspaceIdOf(req);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const rows = await db.deskCampaign.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 100 });
      reply.send({ campaigns: rows.map((r) => serialize(r)) });
    });

    register.post("/campaigns", async (req, reply) => {
      if (!db) return noDb(reply);
      const body = bodyOf(req);
      const workspaceId = workspaceIdOf(req, body);
      if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
      const name = str(body.name);
      if (!name) return reply.status(400).send({ error: "name required" });
      const campaign = await db.deskCampaign.create({
        data: {
          workspaceId,
          name,
          channel: CHANNELS.has(str(body.channel)) ? str(body.channel) : "email",
          status: "draft",
          filtersJson: (body.filters as Json) ?? {},
          sequenceJson: (body.sequence as unknown[]) ?? [],
        },
      });
      reply.status(201).send({ campaign: serialize(campaign) });
    });
}

function registrarFor(app: FastifyInstance, prefix: string): RouteRegistrar {
  return {
    get: (path, handler) => { app.get(`${prefix}${path}`, handler as never); },
    post: (path, handler) => { app.post(`${prefix}${path}`, handler as never); },
    patch: (path, handler) => { app.patch(`${prefix}${path}`, handler as never); },
    delete: (path, handler) => { app.delete(`${prefix}${path}`, handler as never); },
  };
}

export function deskLeadRoutes(app: FastifyInstance, db: PrismaClient, email?: EmailSender): void {
  const services: LeadServices = { db, ...(email ? { email } : {}) };
  for (const prefix of ["/v1/desk", "/v1/verticals/desk"]) {
    registerLeadRoutes(registrarFor(app, prefix), services);
  }
}
