import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";

const KINDS = new Set(["fact", "proof", "rule", "voice"]);

/** Canonical company memory. Truthful by construction: everything here is
 *  already public on medyspace.co.ke or in the pricing page. Seeding is
 *  idempotent through the (workspace, kind, title) unique key. */
const DEFAULTS: Array<{ kind: string; title: string; body: string; source?: string }> = [
  {
    kind: "fact",
    title: "What the company does",
    body: "MEDYSPACE is a technology company in Nairobi. Four divisions: design and online presence, web and mobile development, counter and systems, cloud and care. Ten services: websites, branding, search visibility, social campaigns, web apps, mobile apps, POS with eTIMS, business systems, hardware and IT, hosting and care.",
    source: "https://medyspace.co.ke/services/",
  },
  {
    kind: "fact",
    title: "Where it works",
    body: "Based in Nairobi, working with businesses in Kenya and remotely worldwide.",
    source: "https://medyspace.co.ke/about/",
  },
  {
    kind: "fact",
    title: "Canonical links",
    body: "Site: medyspace.co.ke. Free homepage concept: /free-concept/. Scope and quoting: /pricing/. Work: /work/.",
    source: "https://medyspace.co.ke/",
  },
  {
    kind: "proof",
    title: "OTODRIVE",
    body: "A live site for an autogas workshop in Nairobi. It explains LPG conversion in plain language, shows the location and makes booking easy.",
    source: "https://medyspace.co.ke/work/otodrive/",
  },
  {
    kind: "proof",
    title: "CORE",
    body: "A business operations product for retail and wholesale teams: sales, stock, purchasing, payments and reporting in one system.",
    source: "https://medyspace.co.ke/work/core/",
  },
  {
    kind: "proof",
    title: "AWOS",
    body: "Brand and product story for an automotive operating system connecting front desk, workshop, stores, finance and group control. Planned capability is kept separate from live functionality.",
    source: "https://medyspace.co.ke/work/awos/",
  },
  {
    kind: "rule",
    title: "No public price list",
    body: "Work is scoped in writing first, then quoted. The homepage concept is free with one revision. Apps and custom platforms start with a 50% deposit. POS is quoted per site, and hardware is partner-quoted.",
    source: "https://medyspace.co.ke/pricing/",
  },
  {
    kind: "rule",
    title: "What we do not promise",
    body: "No guaranteed search rankings, no guaranteed social reach, and no promises about platform review timelines. Third-party costs are separate and shown as such.",
    source: "https://medyspace.co.ke/services/",
  },
  {
    kind: "voice",
    title: "Tone",
    body: "Direct, warm and specific. Sound like a competent person, not a brochure. Short sentences. No hype.",
  },
  {
    kind: "voice",
    title: "Message shape",
    body: "One specific observation, then one ask. No 'I hope this finds you well'. No invented claims, metrics or urgency.",
  },
  {
    kind: "voice",
    title: "Signature",
    body: "Write as MEDYSPACE. If the sender's name is known, sign with it. Never claim to be a human when asked directly.",
  },
  {
    kind: "voice",
    title: "Escalation",
    body: "Pricing negotiation, complaints and anything emotional go to a human. Offer a short call rather than arguing in text.",
  },
];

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

export function memoryRoutes(app: FastifyInstance, db: PrismaClient): void {
  app.get("/v1/memory/facts", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const kind = text((req.query as Record<string, unknown>).kind);
    const rows = await db.workspaceFact.findMany({
      where: { workspaceId, ...(KINDS.has(kind) ? { kind } : {}) },
      orderBy: [{ kind: "asc" }, { title: "asc" }],
    });
    return reply.send({ facts: rows });
  });

  app.post("/v1/memory/facts", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const kind = text(body.kind) || "fact";
    const title = text(body.title);
    const factBody = text(body.body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!KINDS.has(kind)) return reply.status(400).send({ error: "invalid kind" });
    if (!title || !factBody) return reply.status(400).send({ error: "title and body required" });

    const row = await db.workspaceFact.upsert({
      where: { workspaceId_kind_title: { workspaceId, kind, title } },
      update: { body: factBody, source: text(body.source) || null, active: true },
      create: { workspaceId, kind, title, body: factBody, source: text(body.source) || null },
    });
    return reply.status(201).send({ fact: row });
  });

  app.patch("/v1/memory/facts/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const id = (req.params as { id?: string }).id ?? "";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const row = await db.workspaceFact.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "fact not found" });

    const data: Record<string, unknown> = {};
    if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim();
    if (typeof body.body === "string" && body.body.trim()) data.body = body.body.trim();
    if (typeof body.source === "string") data.source = body.source.trim() || null;
    if (typeof body.active === "boolean") data.active = body.active;
    if (Object.keys(data).length === 0) return reply.status(400).send({ error: "nothing to update" });

    const updated = await db.workspaceFact.update({ where: { id }, data });
    return reply.send({ fact: updated });
  });

  app.delete("/v1/memory/facts/:id", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    const id = (req.params as { id?: string }).id ?? "";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const row = await db.workspaceFact.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "fact not found" });
    await db.workspaceFact.delete({ where: { id } });
    return reply.send({ ok: true });
  });

  /** Idempotent load of the canonical facts (safe to press twice). */
  app.post("/v1/memory/seed", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });

    let created = 0;
    let updated = 0;
    for (const fact of DEFAULTS) {
      const existing = await db.workspaceFact.findUnique({
        where: { workspaceId_kind_title: { workspaceId, kind: fact.kind, title: fact.title } },
      });
      if (existing) {
        await db.workspaceFact.update({
          where: { id: existing.id },
          data: { body: fact.body, source: fact.source ?? null, active: true },
        });
        updated += 1;
      } else {
        await db.workspaceFact.create({
          data: {
            workspaceId,
            kind: fact.kind,
            title: fact.title,
            body: fact.body,
            source: fact.source ?? null,
          },
        });
        created += 1;
      }
    }
    return reply.send({ created, updated, total: DEFAULTS.length });
  });

  app.get("/v1/memory/notes", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.workspaceNote.findMany({
      where: { workspaceId },
      orderBy: { day: "desc" },
      take: 30,
    });
    return reply.send({ notes: rows });
  });

  /**
   * A deterministic check-in: reads what is actually waiting, writes today's
   * note and returns the same brief. No model call, so it is free and cannot
   * invent a number.
   */
  app.post("/v1/memory/heartbeat", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });

    const [leadRows, draftRows, postRows, accountRows] = await Promise.all([
      db.deskLead.findMany({ where: { workspaceId }, select: { stage: true } }),
      db.deskDraft.findMany({ where: { workspaceId }, select: { status: true } }),
      db.socialPost.findMany({ where: { workspaceId }, select: { status: true } }),
      db.socialAccount.findMany({ where: { workspaceId, status: "connected" }, select: { platform: true } }),
    ]);

    const leads = leadRows.length;
    const replied = leadRows.filter((row) => ["Replied", "Call booked", "Won"].includes(row.stage)).length;
    const meetings = leadRows.filter((row) => ["Call booked", "Won"].includes(row.stage)).length;
    const pendingDrafts = draftRows.filter((row) => row.status === "pending").length;
    const awaitingPosts = postRows.filter((row) => ["draft", "pending_approval", "approved"].includes(row.status)).length;
    const scheduledPosts = postRows.filter((row) => row.status === "scheduled").length;
    const failedPosts = postRows.filter((row) => row.status === "failed").length;
    const channels = accountRows.map((row) => row.platform);

    const suggestion =
      pendingDrafts > 0
        ? "Review the drafts in Approvals; nothing sends without a human."
        : awaitingPosts > 0
          ? "Approve or reject the queued social posts."
          : failedPosts > 0
            ? "Fix the failed posts: connect the channel or correct the media URL."
            : leads > 0
              ? "Work the pipeline: open WhatsApp from a lead, send, then log the stage."
              : "Add prospects with the screener, then review the brief.";

    const now = new Date();
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const lines = [
      `Leads: ${leads} total, ${replied} replied, ${meetings} calls booked.`,
      `Drafts: ${pendingDrafts} waiting for approval.`,
      `Social: ${awaitingPosts} awaiting approval, ${scheduledPosts} scheduled, ${failedPosts} failed.`,
      `Channels: ${channels.length ? channels.join(", ") : "none connected"}.`,
      `Next: ${suggestion}`,
    ];

    const note = await db.workspaceNote.upsert({
      where: { workspaceId_day: { workspaceId, day } },
      update: { body: lines.join("\n") },
      create: { workspaceId, day, body: lines.join("\n") },
    });

    return reply.send({
      note,
      brief: {
        leads,
        replied,
        meetings,
        pendingDrafts,
        awaitingPosts,
        scheduledPosts,
        failedPosts,
        channels,
        suggestion,
      },
    });
  });

  app.put("/v1/memory/notes", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const day = text(body.day);
    const noteBody = text(body.body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!day || !noteBody) return reply.status(400).send({ error: "day and body required" });
    const parsed = new Date(`${day}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return reply.status(400).send({ error: "invalid day" });

    const row = await db.workspaceNote.upsert({
      where: { workspaceId_day: { workspaceId, day: parsed } },
      update: { body: noteBody },
      create: { workspaceId, day: parsed, body: noteBody },
    });
    return reply.send({ note: row });
  });
}
