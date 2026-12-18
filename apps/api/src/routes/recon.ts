import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { constantTimeEqual } from "@app/security";
import { env } from "../env.js";

type Json = Record<string, unknown>;

const ALLOWED_STATUS = new Set(["new", "screened", "qualified", "dismissed", "imported"]);
const IMPORT_LIMIT = 200;

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}

function queryOf(req: FastifyRequest): Json {
  const query = (req.query ?? {}) as unknown;
  return typeof query === "object" && query !== null ? (query as Json) : {};
}

function workspaceOf(req: FastifyRequest, body: Json): string {
  const query = queryOf(req);
  if (typeof query.workspaceId === "string" && query.workspaceId.trim()) return query.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asObject(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function scoreValue(raw: unknown): number {
  const obj = asObject(raw);
  const n = typeof raw === "number" ? raw : Number(obj.score ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function normaliseCard(raw: unknown): { ok: true; card: Json } | { ok: false; error: string } {
  const card = asObject(raw);
  const id = str(card.id);
  if (!/^rc_[a-z0-9]{8,32}$/i.test(id)) return { ok: false, error: "card id must look like rc_<hex>" };
  if (str(card.schemaVersion) !== "1.0") return { ok: false, error: "schemaVersion must be 1.0" };
  const identity = asObject(card.identity);
  const name = str(identity.name);
  if (!name) return { ok: false, error: "identity.name required" };
  const scores = asObject(card.scores);
  if (!scores.presence || !scores.reach || !scores.gap || !scores.fit) {
    return { ok: false, error: "scores.presence/reach/gap/fit required" };
  }
  if (!Array.isArray(card.evidence)) return { ok: false, error: "evidence array required" };
  return { ok: true, card };
}

function priorityValue(card: Json): number {
  const raw = asObject(card.priority);
  const explicit = Number(raw.score);
  if (Number.isFinite(explicit)) return scoreValue(explicit);
  const scores = asObject(card.scores);
  const value = scoreValue(scores.value);
  if (!value) return 0;
  const win = 0.45 * scoreValue(scores.fit) + 0.35 * scoreValue(scores.gap) + 0.20 * scoreValue(scores.confidence);
  return scoreValue((value * Math.min(100, win)) / 100);
}

/**
 * Opportunity fallback for cards screened before the top-level opportunity
 * block existed (or from third-party import). Mirrors computeOpportunity in
 * tools/recon/recon-lib.mjs.
 */
function opportunityValue(card: Json): number {
  const raw = asObject(card.opportunity);
  if (raw.score != null && Number.isFinite(Number(raw.score))) return scoreValue(raw);
  const identity = asObject(card.identity);
  if (str(identity.operatingStatus) === "permanently_closed") return 0;
  const scores = asObject(card.scores);
  const value = scoreValue(scores.value);
  const fit = scoreValue(scores.fit);
  const gap = scoreValue(scores.gap);
  const confidence = scoreValue(scores.confidence);
  const qualityRaw = scores.website == null ? null : scoreValue(scores.website);
  const recon = asObject(card.recon);
  const site = asObject(recon.site);
  const liveWebsite = Boolean(site.reachable) || qualityRaw != null;
  const emails = [
    ...asArray(identity.emails),
    ...asArray(card.contacts).map(asObject).filter((c) => str(c.type) === "email").map((c) => c.value),
  ].filter((v) => str(v));
  const phones = [
    ...(str(asObject(identity.phone).e164) ? [asObject(identity.phone).e164] : []),
    ...asArray(card.contacts).map(asObject).filter((c) => str(c.type) === "phone").map((c) => c.value),
  ].filter((v) => str(v));
  const socials = [
    ...asArray(identity.socials),
    ...asArray(card.contacts).map(asObject).filter((c) => ["instagram", "facebook", "whatsapp"].includes(str(c.type))),
  ];
  const qualityNeed = liveWebsite ? (qualityRaw == null ? gap : Math.max(0, 100 - qualityRaw)) : 100;
  const need = Math.max(gap, qualityNeed);
  const reachability = emails.length ? 100 : phones.length ? 60 : socials.length ? 35 : 0;
  const valueNudge = Math.round((value - 50) * 0.1);
  let score = scoreValue(0.55 * need + 0.20 * reachability + 0.15 * fit + 0.10 * confidence + valueNudge);
  if (!reachability) score = Math.min(score, 40);
  return score;
}

function rowFor(workspaceId: string, card: Json) {
  const identity = asObject(card.identity);
  const scores = asObject(card.scores);
  const recommendation = asObject(card.recommendation);
  const status = ALLOWED_STATUS.has(str(card.status)) ? str(card.status) : "screened";
  const observedAt = str(card.updatedAt) || str(card.generatedAt) || null;
  return {
    workspaceId,
    cardId: str(card.id),
    name: str(identity.name),
    categoryGroup: str(identity.categoryGroup) || null,
    area: str(identity.area) || null,
    status,
    summary: str(card.summary) || null,
    offer: str(recommendation.offer) || null,
    channel: str(recommendation.channel) || null,
    presence: scoreValue(scores.presence),
    reach: scoreValue(scores.reach),
    gap: scoreValue(scores.gap),
    fit: scoreValue(scores.fit),
    value: scoreValue(scores.value),
    priority: priorityValue(card),
    opportunity: opportunityValue(card),
    confidence: scoreValue(scores.confidence),
    cardJson: card as never,
    observedAt: observedAt && Number.isFinite(Date.parse(observedAt)) ? new Date(observedAt) : null,
  };
}

function presentRow(row: Record<string, unknown>): Json {
  const card = asObject(row.cardJson);
  return {
    id: row.id,
    cardId: row.cardId,
    name: row.name,
    categoryGroup: row.categoryGroup,
    area: row.area,
    status: row.status,
    summary: row.summary,
    offer: row.offer,
    channel: row.channel,
    scores: {
      presence: row.presence,
      reach: row.reach,
      gap: row.gap,
      fit: row.fit,
      value: row.value ?? 0,
      priority: row.priority ?? 0,
      opportunity: row.opportunity ?? 0,
      website: scoreValue(asObject(asObject(card).scores).website),
      confidence: row.confidence,
    },
    observedAt: row.observedAt instanceof Date ? row.observedAt.toISOString() : row.observedAt,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
    card,
  };
}

function pickContact(card: Json, type: string): string {
  for (const item of asArray(card.contacts)) {
    const contact = asObject(item);
    if (str(contact.type) === type && str(contact.value)) return str(contact.value);
  }
  return "";
}

function topEvidence(card: Json, limit = 6): string[] {
  const rows = asArray(card.evidence).map(asObject);
  const measured = rows.filter((e) => str(e.method) !== "overture_attr" && str(e.claim));
  const listing = rows.filter((e) => str(e.method) === "overture_attr" && str(e.kind) === "identity" && str(e.claim));
  return [...measured, ...listing].slice(0, limit).map((e) => str(e.claim));
}

/**
 * Recon Card intake + Desk promotion.
 *
 * Import is authenticated by CRON_SECRET (the worker / scheduler runs outside a
 * user session); every read and promote is workspace-guarded and scoped.
 * Promoting a card creates or refreshes a Desk lead only — it never drafts or
 * sends anything, so the draft -> human approval gate stays intact.
 */
export function reconRoutes(app: FastifyInstance, db: PrismaClient): void {
  app.post("/v1/recon/import", async (req, reply) => {
    if (!env.cronSecret) return reply.status(404).send({ error: "not_found" });
    const provided = req.headers["x-cron-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.cronSecret)) {
      return reply.status(401).send({ error: "unauthorized" });
    }
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || env.intakeWorkspace;
    if (!workspaceId) return reply.status(409).send({ error: "no_workspace_configured" });

    const incoming = Array.isArray(body.cards) ? body.cards : body.card ? [body.card] : [body];
    if (!incoming.length) return reply.status(400).send({ error: "cards required" });
    if (incoming.length > IMPORT_LIMIT) {
      return reply.status(413).send({ error: `max ${IMPORT_LIMIT} cards per import` });
    }

    let imported = 0;
    const errors: Array<{ index: number; error: string }> = [];
    for (let index = 0; index < incoming.length; index += 1) {
      const normalised = normaliseCard(incoming[index]);
      if (!normalised.ok) {
        errors.push({ index, error: normalised.error });
        continue;
      }
      const card = normalised.card;
      const data = rowFor(workspaceId, card);
      const { workspaceId: _ws, cardId: _cardId, status, ...update } = data;
      try {
        await db.reconCard.upsert({
          where: { workspaceId_cardId: { workspaceId, cardId: data.cardId } },
          create: data as never,
          // Keep the Desk workflow status (dismissed / imported) on refresh.
          update: update as never,
        });
        imported += 1;
      } catch (e) {
        errors.push({ index, error: String((e as Error)?.message ?? e).slice(0, 200) });
      }
    }
    return reply.send({
      workspaceId,
      received: incoming.length,
      imported,
      skipped: errors.length,
      errors: errors.slice(0, 10),
    });
  });

  app.post("/v1/recon/cards/recompute-opportunity", async (req, reply) => {
    if (!env.cronSecret) return reply.status(404).send({ error: "not_found" });
    const provided = req.headers["x-cron-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.cronSecret)) return reply.status(401).send({ error: "unauthorized" });
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || env.intakeWorkspace;
    if (!workspaceId) return reply.status(409).send({ error: "no_workspace_configured" });
    let cursor: string | undefined;
    let total = 0;
    let updated = 0;
    let maxOpportunity = 0;
    for (;;) {
      const rows = await db.reconCard.findMany({
        where: { workspaceId } as never,
        orderBy: { id: "asc" } as never,
        take: 500,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (!rows.length) break;
      for (const row of rows) {
        const record = row as unknown as Record<string, unknown>;
        total += 1;
        const next = opportunityValue(asObject(record.cardJson));
        if (Number(record.opportunity) !== next) {
          await db.reconCard.update({ where: { id: String(record.id) } as never, data: { opportunity: next } as never });
          updated += 1;
        }
        maxOpportunity = Math.max(maxOpportunity, next);
      }
      if (rows.length < 500) break;
      cursor = String((rows[rows.length - 1] as unknown as Record<string, unknown>).id);
    }
    return reply.send({ workspaceId, total, updated, maxOpportunity });
  });

  app.get("/v1/recon/cards", async (req, reply) => {
    const query = queryOf(req);
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const limitRaw = Number(query.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 200) : 50;
    const offsetRaw = Number(query.offset);
    const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0;
    const where: Json = { workspaceId };
    const category = str(query.category);
    if (category) where.categoryGroup = category;
    const offer = str(query.offer);
    if (offer) where.offer = offer;
    const status = str(query.status);
    if (status) where.status = status;
    if (str(query.q)) where.name = { contains: str(query.q), mode: "insensitive" };
    const minGap = Number(query.minGap);
    if (Number.isFinite(minGap) && minGap > 0) where.gap = { gte: Math.floor(minGap) };
    const minPriority = Number(query.minPriority);
    if (Number.isFinite(minPriority) && minPriority > 0) where.priority = { gte: Math.floor(minPriority) };
    const minOpportunity = Number(query.minOpportunity);
    if (Number.isFinite(minOpportunity) && minOpportunity > 0) where.opportunity = { gte: Math.floor(minOpportunity) };

    const sort = str(query.sort);
    const orderBy =
      sort === "recent" ? [{ updatedAt: "desc" }]
        : sort === "gap" ? [{ gap: "desc" }, { opportunity: "desc" }]
          : sort === "value" ? [{ value: "desc" }, { opportunity: "desc" }]
            : sort === "fit" ? [{ fit: "desc" }, { opportunity: "desc" }]
              : sort === "priority" ? [{ priority: "desc" }, { opportunity: "desc" }]
                : [{ opportunity: "desc" }, { priority: "desc" }, { gap: "desc" }, { updatedAt: "desc" }];
    const whereClause = { where: where as never, orderBy: orderBy as never, take: limit, skip: offset };
    const [rows, total, allTotal, screenedCount, promotedCount, highPriority, highOpportunity, highGap] = await Promise.all([
      db.reconCard.findMany(whereClause),
      db.reconCard.count({ where: where as never }),
      db.reconCard.count({ where: { workspaceId } as never }),
      db.reconCard.count({ where: { workspaceId, status: "screened" } as never }),
      db.reconCard.count({ where: { workspaceId, status: "imported" } as never }),
      db.reconCard.count({ where: { workspaceId, priority: { gte: 50 } } as never }),
      db.reconCard.count({ where: { workspaceId, opportunity: { gte: 90 } } as never }),
      db.reconCard.count({ where: { workspaceId, gap: { gte: 30 } } as never }),
    ]);
    return reply.send({
      workspaceId,
      total,
      limit,
      offset,
      stats: {
        total: allTotal,
        screened: screenedCount,
        promoted: promotedCount,
        highPriority,
        highOpportunity,
        highGap,
      },
      cards: rows.map((row) => presentRow(row as unknown as Record<string, unknown>)),
    });
  });

  app.get("/v1/recon/cards/:id", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const params = (req.params ?? {}) as { id?: string };
    const id = str(params.id);
    const row = await db.reconCard.findFirst({
      where: { workspaceId, OR: [{ id }, { cardId: id }] } as never,
    });
    if (!row) return reply.status(404).send({ error: "card_not_found" });
    return reply.send({ card: presentRow(row as unknown as Record<string, unknown>) });
  });

  app.post("/v1/recon/cards/:id/promote", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const params = (req.params ?? {}) as { id?: string };
    const id = str(params.id);
    const row = await db.reconCard.findFirst({
      where: { workspaceId, OR: [{ id }, { cardId: id }] } as never,
    });
    if (!row) return reply.status(404).send({ error: "card_not_found" });

    const record = row as unknown as Record<string, unknown>;
    const card = asObject(record.cardJson);
    const identity = asObject(card.identity);
    const recommendation = asObject(card.recommendation);
    const site = asObject(asObject(card.recon).site);
    const business = str(identity.name) || str(record.name);
    const email = str(asArray(identity.emails)[0]) || pickContact(card, "email") || null;
    const phone = str(asObject(identity.phone).e164) || pickContact(card, "phone") || null;
    const website = str(identity.website) || str(site.finalUrl) || str(site.url) || null;
    const claims = topEvidence(card);
    const cardScores = asObject(card.scores);
    const websiteScore = scoreValue(cardScores.website);
    const findingsRaw = asArray(card.findings).map(asObject).filter((f) => str(f.plainImpact) || str(f.claim));
    const severityOrder: Record<string, number> = { blocker: 0, high: 1, medium: 2, low: 3 };
    const findings = findingsRaw
      .slice()
      .sort((a, b) => (severityOrder[str(a.severity)] ?? 9) - (severityOrder[str(b.severity)] ?? 9) || (Number(b.impact) || 0) - (Number(a.impact) || 0))
      .slice(0, 8)
      .map((f) => ({
        code: str(f.code),
        title: str(f.title),
        category: str(f.category),
        severity: str(f.severity),
        confidence: typeof f.confidence === "number" ? f.confidence : null,
        claim: str(f.claim),
        plainImpact: str(f.plainImpact),
        impact: typeof f.impact === "number" ? f.impact : null,
        sourceUrl: str(f.sourceUrl) || null,
        observedAt: str(f.observedAt) || null,
      }));
    const reconMeta = {
      cardId: str(record.cardId),
      rowId: str(record.id),
      presence: record.presence,
      reach: record.reach,
      gap: record.gap,
      fit: record.fit,
      value: record.value,
      priority: record.priority,
      opportunity: record.opportunity,
      websiteScore: websiteScore || null,
      confidence: record.confidence,
      offer: record.offer,
      channel: record.channel,
      summary: str(record.summary) || null,
      rationale: str(recommendation.rationale) || null,
      evidenceClaims: claims,
      findings,
      promotedAt: new Date().toISOString(),
    };
    const noteLines = [
      str(record.summary) || `${business} — imported from Recon Card.`,
      "",
      "Recon evidence:",
      ...claims.map((claim) => `- ${claim}`),
      "",
      "Route: reach out with a draft grounded only in the evidence above. Nothing sends without approval.",
    ];

    // Match an existing lead on contact route or name so re-promotion is idempotent.
    let existing = email
      ? await db.deskLead.findFirst({ where: { workspaceId, email } })
      : null;
    if (!existing && phone) existing = await db.deskLead.findFirst({ where: { workspaceId, phone } });
    if (!existing) existing = await db.deskLead.findFirst({ where: { workspaceId, business } });

    const qualification = mergeQualification(existing?.qualificationJson, reconMeta);
    // Lead score follows the primary Opportunity ordering so Pipeline and
    // Approvals agree with the candidate queue. Fall back to the legacy
    // priority for older rows without an opportunity value.
    const rawOpportunity = Number(record.opportunity);
    const leadScore = Number.isFinite(rawOpportunity) && record.opportunity != null
      ? Math.max(0, Math.min(100, Math.round(rawOpportunity)))
      : Math.max(0, Math.min(100, Math.round(Number(record.priority) || Number(record.fit) || 0)));
    let lead;
    if (existing) {
      lead = await db.deskLead.update({
        where: { id: existing.id },
        data: {
          category: existing.category || str(identity.categoryGroup) || null,
          area: existing.area || str(identity.area) || null,
          source: existing.source || "recon",
          email: existing.email || email,
          phone: existing.phone || phone,
          website: existing.website || website,
          notes: existing.notes ? existing.notes : noteLines.join("\n"),
          qualificationJson: qualification as never,
          score: Math.max(Number(existing.score) || 0, leadScore),
        },
      });
    } else {
      lead = await db.deskLead.create({
        data: {
          workspaceId,
          business,
          category: str(identity.categoryGroup) || str(identity.category) || null,
          area: str(identity.area) || null,
          source: "recon",
          stage: "New",
          email,
          phone,
          website,
          notes: noteLines.join("\n"),
          ownerAgent: "reach",
          score: leadScore,
          qualificationJson: qualification as never,
        },
      });
    }
    const updatedCard = await db.reconCard.update({
      where: { id: str(record.id) },
      data: { status: "imported" },
    });
    return reply.send({
      lead,
      card: presentRow(updatedCard as unknown as Record<string, unknown>),
      recommendation: { offer: recommendation.offer ?? null, channel: recommendation.channel ?? null },
      draftCreated: false,
    });
  });

  /** Worker reports daily screening queue progress (CRON_SECRET). */
  app.post("/v1/recon/queue/report", async (req, reply) => {
    if (!env.cronSecret) return reply.status(404).send({ error: "not_found" });
    const provided = req.headers["x-cron-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.cronSecret)) return reply.status(401).send({ error: "unauthorized" });
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || env.intakeWorkspace;
    if (!workspaceId) return reply.status(409).send({ error: "no_workspace_configured" });
    const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);
    const lastRunRaw = typeof body.lastRunAt === "string" ? body.lastRunAt : "";
    const lastRunAt = lastRunRaw && Number.isFinite(Date.parse(lastRunRaw)) ? new Date(lastRunRaw) : new Date();
    const data = {
      inventoryTotal: num(body.inventoryTotal),
      processed: num(body.processed),
      remaining: num(body.remaining),
      lastBatchSize: num(body.lastBatchSize),
      lastRunAt,
      lastError: typeof body.lastError === "string" && body.lastError.trim() ? body.lastError.trim().slice(0, 300) : null,
    };
    const state = await db.reconQueueState.upsert({
      where: { workspaceId },
      update: data,
      create: { workspaceId, ...data },
    });
    return reply.send({ ok: true, queue: serializeQueue(state) });
  });

  /** Queue progress for the Desk. */
  app.get("/v1/recon/queue", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const [state, cardsCount] = await Promise.all([
      db.reconQueueState.findUnique({ where: { workspaceId } }),
      db.reconCard.count({ where: { workspaceId } }),
    ]);
    return reply.send({
      queue: state
        ? { ...serializeQueue(state), screenedCards: cardsCount }
        : { inventoryTotal: 0, processed: 0, remaining: 0, lastBatchSize: 0, lastRunAt: null, lastError: null, screenedCards: cardsCount, updatedAt: null },
    });
  });
}

function serializeQueue(row: {
  inventoryTotal: number;
  processed: number;
  remaining: number;
  lastBatchSize: number;
  lastRunAt: Date | null;
  lastError: string | null;
  updatedAt: Date;
}): Json {
  return {
    inventoryTotal: row.inventoryTotal,
    processed: row.processed,
    remaining: row.remaining,
    lastBatchSize: row.lastBatchSize,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
    lastError: row.lastError,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mergeQualification(raw: unknown, reconMeta: Json): Json {
  const current = asObject(raw);
  return { ...current, recon: reconMeta };
}
