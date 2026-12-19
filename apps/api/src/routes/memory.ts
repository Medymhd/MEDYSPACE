import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { buildBrief, writeDailyNote } from "../memory/brief.js";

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
    body: "Based in Nairobi, working with businesses across Kenya — Nairobi, Mombasa, Kisumu, Nakuru, Eldoret, Thika, Nyeri, Meru and other towns — plus remote and international businesses worldwide.",
    source: "https://medyspace.co.ke/about/",
  },
  {
    kind: "fact",
    title: "Canonical links",
    body: "Site: medyspace.co.ke. Guide rates and pricing: /pricing/. Free homepage concept: /free-concept/. Work: /work/.",
    source: "https://medyspace.co.ke/",
  },
  {
    kind: "fact",
    title: "Website packages & guide rates",
    body: "Published guide rates in KES (exclude VAT where applicable): Landing Page from KES 30,000; Presence Starter from KES 45,000; Business Growth from KES 75,000. These are indicative starting points only. Final pricing depends on scope and needs and is confirmed in a written quote. E-commerce, custom portals, apps, POS and other work are quoted after scope.",
    source: "https://medyspace.co.ke/pricing/",
  },
  {
    kind: "fact",
    title: "Care plans & guide rates",
    body: "Essential Care from KES 10,000/month for Presence Starter and Business Growth websites. Landing Care Lite from KES 5,000/month for a Landing Page. Growth Care (ongoing SEO, content, campaigns and conversion work) is quoted after scope. Care covers hosting/SSL coordination, backups, updates, monitoring, security, small edits and support, and starts after the included post-launch support period.",
    source: "https://medyspace.co.ke/pricing/",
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
    title: "Rates are indicative & subjective to scope",
    body: "Published rates are guide starting points only. They are subjective to scope, requirements, our understanding of the client's needs, third-party costs and any changes to the work, and may change. Never invent, discount or guarantee a price. Always say final pricing is confirmed only in a written quotation or proposal after the scope is agreed. Standard payment terms for websites, landing pages, apps and custom platforms are 50% deposit to start and 50% on delivery. Payment is by bank transfer or M-PESA only; do not offer card payments or payment links. POS is quoted per site, and hardware is partner-quoted.",
    source: "https://medyspace.co.ke/pricing/",
  },
  {
    kind: "rule",
    title: "Offer selection by fit and findings",
    body: "For a high-opportunity lead with no usable website, a free homepage concept may be offered, but it is delivered only after the lead replies or opts in; it is one desktop and mobile concept with one revision, not free development. For a live site with specific measured findings, prefer a free conversion or visibility check. For lower-fit or micro businesses, offer a free check or starter guide, not a custom concept. For corporate or enterprise leads, avoid free spec work and offer a paid discovery or audit, or a short call. Never promise free work beyond the recorded offer.",
    source: "https://medyspace.co.ke/pricing/",
  },
  {
    kind: "rule",
    title: "Target accounts & tiers",
    body: "Prioritise established SMEs, mid-market businesses and high-ticket local businesses that can invest in a proper website. Kenya countrywide is the home-market priority (Nairobi, Mombasa, Kisumu, Nakuru, Eldoret, Thika and other towns); international and remote English-speaking businesses are welcome when fit. Account fit is a public-proxy score: enterprise (85+), core mid-market (70–84), high-ticket local (55–69), small (35–54), micro (below 35). Target tiers are enterprise, core and high-ticket local. Small and micro leads stay low priority and only get a free check or starter guide. Enterprise/corporate leads get a paid audit/discovery or short call instead of free custom design. Account fit is never a verified revenue, headcount or budget measure; human review and the written quote confirm the scope.",
    source: "https://medyspace.co.ke/pricing/",
  },
  {
    kind: "rule",
    title: "Autopilot & approvals",
    body: "A workspace autopilot policy may auto-send grounded first-touch outreach, replies and due follow-ups only within target-tier, country, opportunity, confidence, contact-route, daily-cap and quiet-hour limits. Legal, pricing negotiation, complaints, contract edits, procurement, AI-identity questions and closing requests go to a human. Free concepts and non-standard contracts are never auto-sent; the owner approves concept sharing. Opt-outs stop all outreach immediately.",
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

    const { brief, lines } = await buildBrief(db, workspaceId);
    const note = await writeDailyNote(db, workspaceId, lines.join("\n"));
    return reply.send({ note, brief });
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
