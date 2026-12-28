/**
 * Research dossier, relationship memory, critic review, eval harness and
 * hybrid workspace-memory search.
 *
 * All routes are workspace-guarded by the platform auth/workspace hooks; this
 * module only reads tenant-scoped rows and never sends anything.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { buildLeadContext } from "../agents/leadContext.js";
import { buildResearchDossier } from "../agents/dossier.js";
import { buildRelationshipMemory } from "../agents/relationshipMemory.js";
import { reviewDraft } from "../agents/critic.js";
import { runAgentEvals } from "../agents/evals.js";
import { rankMemoryItems, type MemorySearchItem } from "../memory/retrieval.js";

type Json = Record<string, unknown>;

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}

function queryOf(req: FastifyRequest): Json {
  const query = (req.query ?? {}) as unknown;
  return typeof query === "object" && query !== null ? (query as Json) : {};
}

function workspaceOf(req: FastifyRequest, body: Json = {}): string {
  const q = queryOf(req);
  if (typeof q.workspaceId === "string" && q.workspaceId.trim()) return q.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function loadLeadEvidence(db: PrismaClient, workspaceId: string, lead: {
  id: string;
  qualificationJson?: unknown;
}) {
  const qualification = (typeof lead.qualificationJson === "object" && lead.qualificationJson !== null
    ? lead.qualificationJson
    : {}) as Record<string, unknown>;
  const recon = (typeof qualification.recon === "object" && qualification.recon !== null
    ? qualification.recon
    : {}) as Record<string, unknown>;
  const cardId = str(recon.cardId);
  const rowId = str(recon.rowId);
  const ors: Array<Record<string, string>> = [];
  if (cardId) ors.push({ cardId });
  if (rowId) ors.push({ id: rowId });
  const [reconCard, threads, drafts] = await Promise.all([
    ors.length
      ? db.reconCard.findFirst({ where: { workspaceId, OR: ors } })
      : Promise.resolve(null),
    db.deskThread.findMany({ where: { workspaceId, leadId: lead.id }, orderBy: { lastActivityAt: "asc" }, take: 60 }),
    db.deskDraft.findMany({ where: { workspaceId, leadId: lead.id }, orderBy: { createdAt: "asc" }, take: 120 }),
  ]);
  const threadIds = threads.map((thread) => thread.id);
  const messages = threadIds.length
    ? await db.deskMessage.findMany({
        where: { threadId: { in: threadIds } },
        orderBy: { sentAt: "asc" },
        take: 600,
      })
    : [];
  return { reconCard: reconCard?.cardJson ?? null, threads, drafts, messages };
}

export function qualityRoutes(app: FastifyInstance, db: PrismaClient): void {
  app.get("/v1/agents/leads/:id/dossier", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = str((req.params as { id?: string })?.id);
    const lead = await db.deskLead.findFirst({ where: { id, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    const [ctx, evidence, factRows] = await Promise.all([
      buildLeadContext(db, workspaceId, lead),
      loadLeadEvidence(db, workspaceId, lead),
      db.workspaceFact.findMany({
        where: { workspaceId, active: true },
        select: { kind: true, title: true, body: true, source: true },
        orderBy: [{ kind: "asc" }, { title: "asc" }],
        take: 40,
      }),
    ]);
    const dossier = buildResearchDossier({
      lead,
      reconCard: evidence.reconCard,
      facts: factRows,
      threads: evidence.threads,
      messages: evidence.messages,
      drafts: evidence.drafts,
      playbook: ctx.playbook,
    });
    return reply.send({ dossier, memory: dossier.relationship });
  });

  app.get("/v1/agents/leads/:id/memory", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = str((req.params as { id?: string })?.id);
    const lead = await db.deskLead.findFirst({ where: { id, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    const evidence = await loadLeadEvidence(db, workspaceId, lead);
    const memory = buildRelationshipMemory({
      lead,
      threads: evidence.threads,
      messages: evidence.messages,
      drafts: evidence.drafts,
    });
    return reply.send({ memory });
  });

  app.get("/v1/agents/drafts/:id/review", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = str((req.params as { id?: string })?.id);
    const draft = await db.deskDraft.findFirst({ where: { id, workspaceId } });
    if (!draft) return reply.status(404).send({ error: "draft_not_found" });
    if (!draft.leadId) return reply.status(409).send({ error: "lead_not_found", hint: "This draft is not linked to a lead." });
    const lead = await db.deskLead.findFirst({ where: { id: draft.leadId, workspaceId } });
    if (!lead) return reply.status(409).send({ error: "lead_not_found" });
    const [ctx, priorSent] = await Promise.all([
      buildLeadContext(db, workspaceId, lead),
      db.deskDraft.findMany({
        where: { workspaceId, leadId: lead.id, status: "sent", id: { not: draft.id } },
        orderBy: { updatedAt: "desc" },
        select: { body: true },
        take: 5,
      }),
    ]);
    const review = reviewDraft({
      subject: String(draft.subject ?? ""),
      body: String(draft.body ?? ""),
      channel: String(draft.channel ?? "email"),
      kind: String(draft.kind ?? "new"),
      input: ctx.input,
      previousBodies: priorSent.map((row) => row.body),
    });
    return reply.send({ draftId: draft.id, channel: draft.channel, kind: draft.kind, review });
  });

  app.get("/v1/agents/evals", async (_req, reply) => {
    return reply.send({ evals: runAgentEvals() });
  });

  app.get("/v1/memory/search", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const q = queryOf(req);
    const query = str(q.q).slice(0, 300);
    const limitRaw = Number(q.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(20, Math.floor(limitRaw)) : 8;
    const [facts, notes, leads] = await Promise.all([
      db.workspaceFact.findMany({
        where: { workspaceId, active: true },
        orderBy: [{ kind: "asc" }, { title: "asc" }],
        take: 200,
      }),
      db.workspaceNote.findMany({ where: { workspaceId }, orderBy: { day: "desc" }, take: 40 }),
      db.deskLead.findMany({
        where: { workspaceId },
        orderBy: { updatedAt: "desc" },
        take: 300,
      }),
    ]);
    const items: MemorySearchItem[] = [];
    for (const fact of facts) {
      items.push({
        id: fact.id,
        kind: fact.kind,
        title: fact.title,
        text: fact.body,
        source: fact.source,
        updatedAt: fact.updatedAt.toISOString(),
        metadata: { factKind: fact.kind },
      });
    }
    for (const note of notes) {
      items.push({
        id: note.id,
        kind: "note",
        title: `Daily note · ${note.day.toISOString().slice(0, 10)}`,
        text: note.body,
        source: "Daily check-in",
        updatedAt: note.createdAt.toISOString(),
      });
    }
    for (const lead of leads) {
      const qualification = (typeof lead.qualificationJson === "object" && lead.qualificationJson !== null
        ? lead.qualificationJson
        : {}) as Record<string, unknown>;
      const recon = (typeof qualification.recon === "object" && qualification.recon !== null
        ? qualification.recon
        : {}) as Record<string, unknown>;
      const qualificationText = Object.entries(qualification)
        .filter(([key, value]) => !["recon", "persona", "stageHistory", "emailVerification"].includes(key) && typeof value === "string")
        .map(([key, value]) => `${key}: ${String(value)}`)
        .join("; ");
      const text = [
        lead.notes ?? "",
        qualificationText,
        Array.isArray(recon.evidenceClaims) ? recon.evidenceClaims.join("; ") : "",
        Array.isArray(recon.findings)
          ? recon.findings
              .map((finding) => (typeof finding === "object" && finding !== null ? String((finding as Record<string, unknown>).plainImpact ?? "") : ""))
              .filter(Boolean)
              .join("; ")
          : "",
      ].filter(Boolean).join("\n").slice(0, 3000);
      items.push({
        id: lead.id,
        kind: "lead",
        title: `${lead.business}${lead.category ? ` · ${lead.category}` : ""}${lead.area ? ` · ${lead.area}` : ""}`,
        text,
        source: `Lead · ${lead.stage}`,
        updatedAt: lead.updatedAt.toISOString(),
        metadata: { leadId: lead.id, stage: lead.stage },
      });
    }
    const results = query ? rankMemoryItems(query, items, { limit }) : [];
    return reply.send({
      query,
      indexed: { facts: facts.length, notes: notes.length, leads: leads.length, total: items.length },
      results,
      note: "Local hybrid retrieval: 65% hashed-embedding cosine + 35% lexical overlap. Tenant-scoped, no external embedding API.",
    });
  });
}
