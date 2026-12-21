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

const FREE_EMAIL_HOSTS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "ymail.com",
  "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "msn.com",
  "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com",
  "mail.com", "zoho.com",
]);
const GENERIC_EMAIL_LOCALS = new Set([
  "info", "contact", "contacts", "hello", "hi", "admin", "administrator", "sales", "support",
  "bookings", "booking", "reception", "office", "enquiries", "enquiry", "inquiries", "inquiry",
  "mail", "email", "team", "care", "customercare", "orders", "order", "service", "services",
  "frontdesk", "appointments", "appointment", "help", "marketing", "accounts", "billing",
]);
const PREMIUM_AREAS = new Set([
  "westlands", "kilimani", "kileleshwa", "lavington", "gigiri", "riverside", "parklands",
  "upper hill", "nairobi cbd", "cbd", "karen", "runda", "muthaiga", "spring valley",
  "hurlingham", "loresho", "kitisuru", "rosslyn", "nyari", "woodley",
]);
const ACCOUNT_CATEGORY_TIER: Record<string, number> = {
  professional: 45, property: 42, healthcare: 42, education: 41, industrial: 41,
  hospitality: 38, automotive: 38, creative: 36, dental: 38, pharmacy: 32,
  hardware: 30, salon: 20, restaurant: 14, other: 18,
};

function accountTierFor(score: number, closed = false): string {
  if (closed) return "closed";
  const n = scoreValue(score);
  if (n >= 85) return "enterprise";
  if (n >= 70) return "core";
  if (n >= 55) return "high_ticket_local";
  if (n >= 35) return "small";
  return "micro";
}

function yearsSinceIso(value: unknown): number | null {
  const raw = str(value);
  if (!raw) return null;
  const when = Date.parse(raw);
  if (!Number.isFinite(when)) return null;
  return Math.max(0, (Date.now() - when) / (365.25 * 86_400_000));
}

/** Mirror of computeAccountFit in tools/recon/recon-lib.mjs for old/imported cards. */
function accountFitValue(card: Json): { score: number; tier: string } {
  const existing = asObject(card.accountFit);
  const existingScore = Number(existing.score);
  if (existing.score != null && Number.isFinite(existingScore)) {
    return { score: scoreValue(existingScore), tier: str(existing.tier) || accountTierFor(existingScore) };
  }
  const identity = asObject(card.identity);
  const closed = str(identity.operatingStatus) === "permanently_closed";
  if (closed) return { score: 0, tier: "closed" };
  const group = str(identity.categoryGroup) || "other";
  const recon = asObject(card.recon);
  const site = asObject(recon.site);
  const liveWebsite = Boolean(site.reachable);
  const website = str(identity.website) || asArray(identity.websites).map(str).find(Boolean) || "";
  const hasWebsite = Boolean(website || liveWebsite);
  const emails = [
    ...asArray(identity.emails).map(str),
    ...asArray(card.contacts).map(asObject).filter((c) => str(c.type) === "email").map((c) => str(c.value)),
  ].filter(Boolean);
  const customDomains = emails
    .map((e) => e.slice(e.lastIndexOf("@") + 1).toLowerCase())
    .filter((d) => d && !FREE_EMAIL_HOSTS.has(d));
  const phoneList = [
    ...(str(asObject(identity.phone).e164) ? [str(asObject(identity.phone).e164)] : []),
    ...asArray(card.contacts).map(asObject).filter((c) => str(c.type) === "phone").map((c) => str(c.value)),
  ].filter(Boolean);
  const phoneCount = new Set(phoneList.map((p) => p.replace(/\D/g, ""))).size;
  const socialPlatforms = new Set(
    asArray(identity.socials).map(asObject).map((s) => str(s.platform)).filter((p) => p && p !== "google" && p !== "other"),
  );
  const namedEmail = emails.some((email) => {
    const local = email.split("@")[0]?.toLowerCase() ?? "";
    return local.length >= 3 && !GENERIC_EMAIL_LOCALS.has(local) && !/^\d+$/.test(local);
  });
  const domainYears = yearsSinceIso(asObject(asObject(recon.domain).rdap).registeredAt);
  const archiveYears = yearsSinceIso(asObject(recon.archive).firstSnapshotAt);
  const domainAge = domainYears == null ? 0 : domainYears >= 5 ? 4 : domainYears >= 2 ? 2 : 0;
  const archiveMaturity = archiveYears == null ? 0 : archiveYears >= 3 ? 2 : 1;
  const categoryTier = ACCOUNT_CATEGORY_TIER[group] ?? ACCOUNT_CATEGORY_TIER.other!;
  const digital =
    (hasWebsite ? 11 : 0) + (customDomains.length > 0 ? 8 : 0) +
    (Boolean(site.booking || site.whatsapp) ? 4 : 0) + (socialPlatforms.size > 0 ? 2 : 0);
  const maturity =
    (namedEmail ? 5 : 0) + (phoneCount > 0 ? 4 : 0) + (phoneCount > 1 ? 3 : 0) +
    (emails.length > 1 ? 2 : 0) + domainAge + archiveMaturity;
  const areaKey = str(identity.area).toLowerCase();
  const locationAccess = areaKey ? (PREMIUM_AREAS.has(areaKey) ? 12 : 6) : 2;
  const score = scoreValue(categoryTier + digital + maturity + locationAccess);
  return { score, tier: accountTierFor(score) };
}

function contactQualityValue(card: Json): { score: number; label: string } {
  const existing = asObject(card.contactQuality);
  const existingScore = Number(existing.score);
  if (existing.score != null && Number.isFinite(existingScore)) {
    return { score: scoreValue(existingScore), label: str(existing.label) || "contact route" };
  }
  const identity = asObject(card.identity);
  const emails = [
    ...asArray(identity.emails).map((v) => str(v).toLowerCase()),
    ...asArray(card.contacts).map(asObject).filter((c) => str(c.type) === "email").map((c) => str(c.value).toLowerCase()),
  ].filter(Boolean);
  if (!emails.length) {
    const contacts = asArray(card.contacts).map(asObject);
    if (contacts.some((c) => str(c.type) === "whatsapp")) return { score: 55, label: "WhatsApp route" };
    if (contacts.some((c) => str(c.type) === "phone") || str(asObject(identity.phone).e164)) return { score: 45, label: "Phone only" };
    const socials = asArray(identity.socials).map(asObject);
    if (socials.length || contacts.some((c) => ["instagram", "facebook", "other"].includes(str(c.type)))) return { score: 25, label: "Social only" };
    return { score: 0, label: "No route" };
  }
  const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase();
  const customDomain = emails.some((email) => {
    const domain = domainOf(email);
    return Boolean(domain) && !FREE_EMAIL_HOSTS.has(domain);
  });
  const named = emails.some((email) => {
    const local = email.split("@")[0] ?? "";
    return local.length >= 3 && !GENERIC_EMAIL_LOCALS.has(local) && !/^\d+$/.test(local);
  });
  const contactRows = asArray(card.contacts).map(asObject).filter((c) => str(c.type) === "email");
  const observed = contactRows.some((c) => str(c.source) === "site_fetch" || str(c.verified) === "observed");
  let score = 35 + (customDomain ? 25 : 0) + (named ? 15 : 0) + (observed ? 20 : 0);
  if (str(asObject(identity.phone).e164)) score += 3;
  if (asArray(identity.socials).length) score += 2;
  const label = `${observed ? "website-observed" : "listing"} · ${customDomain ? "custom domain" : "free webmail"} · ${named ? "named inbox" : "role inbox"}`;
  return { score: scoreValue(Math.min(100, score)), label };
}

function pickBestEmail(card: Json): string | null {
  const identity = asObject(card.identity);
  const candidates: Array<{ email: string; source: string; verified: string }> = [];
  for (const raw of asArray(identity.emails)) {
    const email = str(raw).toLowerCase();
    if (email) candidates.push({ email, source: "overture", verified: "single_source" });
  }
  for (const item of asArray(card.contacts).map(asObject)) {
    if (str(item.type) !== "email") continue;
    const email = str(item.value).toLowerCase();
    if (email) candidates.push({ email, source: str(item.source), verified: str(item.verified) });
  }
  const seen = new Set<string>();
  let best: { email: string; rank: number } | null = null;
  for (const candidate of candidates) {
    if (seen.has(candidate.email)) continue;
    seen.add(candidate.email);
    const domain = candidate.email.slice(candidate.email.lastIndexOf("@") + 1);
    const local = candidate.email.split("@")[0] ?? "";
    let rank = 0;
    if (domain && !FREE_EMAIL_HOSTS.has(domain)) rank += 25;
    if (local.length >= 3 && !GENERIC_EMAIL_LOCALS.has(local) && !/^\d+$/.test(local)) rank += 15;
    if (candidate.source === "site_fetch" || candidate.verified === "observed") rank += 20;
    if (!best || rank > best.rank) best = { email: candidate.email, rank };
  }
  return best?.email ?? null;
}

function rowFor(workspaceId: string, card: Json) {
  const identity = asObject(card.identity);
  const scores = asObject(card.scores);
  const recommendation = asObject(card.recommendation);
  const status = ALLOWED_STATUS.has(str(card.status)) ? str(card.status) : "screened";
  const observedAt = str(card.updatedAt) || str(card.generatedAt) || null;
  const fit = accountFitValue(card);
  const contact = contactQualityValue(card);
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
    accountFit: fit.score,
    accountTier: fit.tier,
    contactQuality: contact.score,
    contactLabel: contact.label,
    confidence: scoreValue(scores.confidence),
    cardJson: card as never,
    observedAt: observedAt && Number.isFinite(Date.parse(observedAt)) ? new Date(observedAt) : null,
  };
}

function presentRow(row: Record<string, unknown>): Json {
  const card = asObject(row.cardJson);
  const fallbackFit = accountFitValue(card);
  const storedFit = Number(row.accountFit);
  const accountFit = Number.isFinite(storedFit) && storedFit > 0 ? scoreValue(storedFit) : fallbackFit.score;
  const accountTier = str(row.accountTier) || fallbackFit.tier;
  const fallbackContact = contactQualityValue(card);
  const storedContact = Number(row.contactQuality);
  const contactQuality = Number.isFinite(storedContact) && storedContact > 0 ? scoreValue(storedContact) : fallbackContact.score;
  const contactLabel = str(row.contactLabel) || fallbackContact.label;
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
    accountFit,
    accountTier,
    contactQuality,
    contactLabel,
    scores: {
      presence: row.presence,
      reach: row.reach,
      gap: row.gap,
      fit: row.fit,
      value: row.value ?? 0,
      priority: row.priority ?? 0,
      opportunity: row.opportunity ?? 0,
      accountFit,
      contactQuality,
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
    let accountUpdated = 0;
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
        const card = asObject(record.cardJson);
        const next = opportunityValue(card);
        const fit = accountFitValue(card);
        const contact = contactQualityValue(card);
        const data: Json = {};
        if (Number(record.opportunity) !== next) data.opportunity = next;
        if (Number(record.accountFit) !== fit.score) data.accountFit = fit.score;
        if (str(record.accountTier) !== fit.tier) data.accountTier = fit.tier;
        if (Number(record.contactQuality) !== contact.score) data.contactQuality = contact.score;
        if (str(record.contactLabel) !== contact.label) data.contactLabel = contact.label;
        if (Object.keys(data).length) {
          await db.reconCard.update({ where: { id: String(record.id) } as never, data: data as never });
          if (data.opportunity !== undefined) updated += 1;
          if (data.accountFit !== undefined || data.accountTier !== undefined || data.contactQuality !== undefined) accountUpdated += 1;
        }
        maxOpportunity = Math.max(maxOpportunity, next);
      }
      if (rows.length < 500) break;
      cursor = String((rows[rows.length - 1] as unknown as Record<string, unknown>).id);
    }
    return reply.send({ workspaceId, total, updated, accountUpdated, maxOpportunity });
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
    const q = str(query.q);
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { categoryGroup: { contains: q, mode: "insensitive" } },
        { area: { contains: q, mode: "insensitive" } },
        { summary: { contains: q, mode: "insensitive" } },
      ];
    }
    const minGap = Number(query.minGap);
    if (Number.isFinite(minGap) && minGap > 0) where.gap = { gte: Math.floor(minGap) };
    const minPriority = Number(query.minPriority);
    if (Number.isFinite(minPriority) && minPriority > 0) where.priority = { gte: Math.floor(minPriority) };
    const minOpportunity = Number(query.minOpportunity);
    if (Number.isFinite(minOpportunity) && minOpportunity > 0) where.opportunity = { gte: Math.floor(minOpportunity) };
    const tier = str(query.tier);
    if (tier === "target") where.accountTier = { in: ["enterprise", "core", "high_ticket_local"] };
    else if (tier) where.accountTier = tier;
    const minAccountFit = Number(query.minAccountFit);
    if (Number.isFinite(minAccountFit) && minAccountFit > 0) where.accountFit = { gte: Math.floor(minAccountFit) };
    const minContactQuality = Number(query.minContactQuality);
    if (Number.isFinite(minContactQuality) && minContactQuality > 0) where.contactQuality = { gte: Math.floor(minContactQuality) };

    const sort = str(query.sort);
    const orderBy =
      sort === "recent" ? [{ updatedAt: "desc" }]
        : sort === "gap" ? [{ gap: "desc" }, { opportunity: "desc" }]
          : sort === "value" ? [{ value: "desc" }, { opportunity: "desc" }]
            : sort === "fit" ? [{ fit: "desc" }, { opportunity: "desc" }]
              : sort === "priority" ? [{ priority: "desc" }, { opportunity: "desc" }]
                : sort === "account" ? [{ accountFit: "desc" }, { opportunity: "desc" }]
                  : sort === "contact" ? [{ contactQuality: "desc" }, { opportunity: "desc" }]
                    : [{ opportunity: "desc" }, { priority: "desc" }, { gap: "desc" }, { updatedAt: "desc" }];
    const whereClause = { where: where as never, orderBy: orderBy as never, take: limit, skip: offset };
    const [rows, total, allTotal, screenedCount, promotedCount, highPriority, highOpportunity, highGap, targetAccounts, byTierRows] = await Promise.all([
      db.reconCard.findMany(whereClause),
      db.reconCard.count({ where: where as never }),
      db.reconCard.count({ where: { workspaceId } as never }),
      db.reconCard.count({ where: { workspaceId, status: "screened" } as never }),
      db.reconCard.count({ where: { workspaceId, status: "imported" } as never }),
      db.reconCard.count({ where: { workspaceId, priority: { gte: 50 } } as never }),
      db.reconCard.count({ where: { workspaceId, opportunity: { gte: 90 } } as never }),
      db.reconCard.count({ where: { workspaceId, gap: { gte: 30 } } as never }),
      db.reconCard.count({ where: { workspaceId, accountTier: { in: ["enterprise", "core", "high_ticket_local"] } } as never }),
      db.reconCard.groupBy({ by: ["accountTier"], where: { workspaceId } as never, _count: { _all: true } } as never),
    ]);
    const byTier: Record<string, number> = { enterprise: 0, core: 0, high_ticket_local: 0, small: 0, micro: 0, closed: 0 };
    for (const row of (byTierRows as unknown as Array<{ accountTier?: string | null; _count?: { _all?: number } }>) ?? []) {
      const key = row.accountTier || "unknown";
      byTier[key] = Number(row._count?._all ?? 0);
    }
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
        targetAccounts,
        byTier,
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
    const email = pickBestEmail(card);
    const phone = str(asObject(identity.phone).e164) || pickContact(card, "phone") || null;
    const contactInfo = contactQualityValue(card);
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
    const emailContact = asArray(card.contacts).map(asObject).find((c) => str(c.type) === "email" && str(c.value).toLowerCase() === String(email ?? "").toLowerCase());
    const emailSource = str(emailContact?.source) || "overture";
    const emailVerified = str(emailContact?.verified) || "single_source";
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
      accountFit: record.accountFit,
      accountTier: record.accountTier,
      contactQuality: contactInfo.score,
      contactLabel: contactInfo.label,
      emailSource,
      emailVerified,
      contactSource: emailSource,
      contactVerified: emailVerified,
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
          score: leadScore,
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
