import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { analyzeBusiness, inferBusinessNameFromUrl } from "../onboarding/analyze.js";
import { rankStarterCards, seedStarterProspects } from "../onboarding/starterProspects.js";

type Json = Record<string, unknown>;

const attempts = new Map<string, { count: number; resetAt: number }>();
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

function rateLimited(key: string, max = 10): boolean {
  const entry = attempts.get(key);
  const now = Date.now();
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > max;
}

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}

function text(value: unknown, max = 4000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function filesOf(value: unknown): Array<{ filename: string; mimeType?: string; base64: string }> {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const row = (typeof item === "object" && item ? item : {}) as Record<string, unknown>;
      const filename = text(row.filename, 180);
      const base64 = text(row.base64, 9_000_000);
      if (!filename || !base64) return null;
      const mimeType = text(row.mimeType, 120).toLowerCase() || undefined;
      return { filename, base64, ...(mimeType ? { mimeType } : {}) };
    })
    .filter((f): f is { filename: string; mimeType?: string; base64: string } => Boolean(f));
}

export function onboardingRoutes(app: FastifyInstance, db: PrismaClient): void {
  /**
   * Public onboarding analysis: website URL, description and/or up to 3
   * poster/flyer/PDF uploads. No account is created and nothing is sent.
   */
  app.post("/v1/onboarding/analyze", { bodyLimit: 28 * 1024 * 1024 }, async (req, reply) => {
    const key = `onboarding:${req.ip ?? "unknown"}`;
    if (rateLimited(key)) return reply.status(429).send({ error: "too_many_requests", hint: "Please wait a few minutes and try again." });

    const body = bodyOf(req);
    const website = text(body.website, 400);
    const description = text(body.description, 5000);
    const files = filesOf(body.files);
    if (!website && !description && files.length === 0) {
      return reply.status(400).send({ error: "source_required", hint: "Add a website, a poster/PDF or a short description of your business." });
    }
    if (files.length > 3) {
      return reply.status(400).send({ error: "too_many_files", hint: "Upload up to 3 posters, flyers or PDFs." });
    }
    try {
      const analysis = await analyzeBusiness({
        ...(website ? { website } : {}),
        ...(description ? { description } : {}),
        ...(files.length ? { files } : {}),
      });
      return reply.send({ analysis });
    } catch (error) {
      const code = String((error as Error)?.message ?? error);
      const detectedName = website ? inferBusinessNameFromUrl(website) : "";
      if (code === "invalid_url") {
        return reply.status(400).send({ error: "invalid_url", hint: "Enter a valid public website address, e.g. yourbusiness.co.ke." });
      }
      if (code === "source_required" || code === "no_readable_sources") {
        return reply.status(422).send({ error: "no_readable_sources", hint: "We could not read enough from those sources. Add a short description of what you sell." });
      }
      if (code === "website_blocked") {
        return reply.status(422).send({
          error: "website_blocked",
          hint: `${website || "That website"} has a security check that blocked automatic reading. Add one sentence about what you sell or upload a screenshot/PDF and we'll continue.`,
          website,
          ...(detectedName ? { detectedName } : {}),
        });
      }
      if (code.startsWith("website_")) {
        return reply.status(422).send({
          error: "website_unreadable",
          hint: `We could not read ${website || "that website"} automatically. Add a short description or upload a screenshot/PDF and we'll continue.`,
          website,
          ...(detectedName ? { detectedName } : {}),
        });
      }
      return reply.status(500).send({ error: "analysis_failed", hint: "Something went wrong while reading your business. Please try again." });
    }
  });

  /**
   * Public, read-only live prospect preview for onboarding. Ranks the shared
   * screened inventory against the analysed business profile and returns a
   * small anonymised shortlist (no contact routes) so the user can see the
   * quality of matches before creating a workspace. Never copies cards.
   */
  app.post("/v1/onboarding/preview-prospects", async (req, reply) => {
    const key = `onboarding-preview:${req.ip ?? "unknown"}`;
    if (rateLimited(key, 20)) return reply.status(429).send({ error: "too_many_requests", hint: "Please wait a few minutes and try again." });
    const body = bodyOf(req);
    const limitRaw = Number(body.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(5, Math.floor(limitRaw)) : 3;
    const textParts: string[] = [];
    const collect = (value: unknown, depth = 0) => {
      if (depth > 4 || value == null) return;
      if (typeof value === "string") {
        if (value.trim()) textParts.push(value.trim().slice(0, 1200));
        return;
      }
      if (Array.isArray(value)) {
        for (const item of value) collect(item, depth + 1);
        return;
      }
      if (typeof value === "object") {
        for (const item of Object.values(value as Record<string, unknown>)) collect(item, depth + 1);
      }
    };
    for (const field of ["analysis", "profile", "icp", "text", "description"]) collect(body[field]);
    const workspaceText = textParts.join(" ").slice(0, 12_000).toLowerCase();
    if (!workspaceText) {
      return reply.status(400).send({ error: "analysis_required", hint: "Analyse the business first so we can match its ideal clients." });
    }
    try {
      const pool = await db.reconCard.findMany({
        where: { status: { in: ["screened", "imported"] } },
        orderBy: [{ opportunity: "desc" }, { priority: "desc" }],
        take: 1200,
        select: {
          cardId: true,
          name: true,
          categoryGroup: true,
          area: true,
          summary: true,
          offer: true,
          priority: true,
          opportunity: true,
          accountFit: true,
          value: true,
          contactQuality: true,
        },
      });
      if (!pool.length) {
        return reply.send({ preview: { available: true, items: [], inventorySize: 0, note: "The shared public prospect inventory is still being screened." } });
      }
      const ranked = rankStarterCards(pool, workspaceText, limit);
      const items = ranked.map((card) => {
        const category = String(card.categoryGroup ?? "").toLowerCase();
        const area = String(card.area ?? "").toLowerCase();
        const reasons: string[] = [];
        if (category && workspaceText.includes(category)) reasons.push("matches your target category");
        if (area && workspaceText.includes(area)) reasons.push("in your target area");
        if (Number(card.opportunity ?? 0) >= 85) reasons.push("high public-proxy opportunity");
        if (!reasons.length) reasons.push("screened public business listing");
        return {
          name: card.name,
          categoryGroup: card.categoryGroup ?? null,
          area: card.area ?? null,
          summary: card.summary ? String(card.summary).slice(0, 180) : null,
          offer: card.offer ?? null,
          opportunity: Number(card.opportunity ?? 0),
          accountFit: Number(card.accountFit ?? 0),
          contactQuality: Number(card.contactQuality ?? 0),
          why: reasons.join(" · "),
        };
      });
      return reply.send({
        preview: {
          available: true,
          items,
          inventorySize: pool.length,
          note: "Anonymised public listing preview. Create a workspace to unlock contact routes, full screening and drafts.",
        },
      });
    } catch {
      return reply.send({ preview: { available: false, items: [], reason: "database_unavailable", note: "Prospect preview will be ready when the workspace database is available." } });
    }
  });

  /**
   * Starter prospect search for a workspace. Ranks the shared screened
   * Recon Card inventory against this workspace's profile/ICP and copies a
   * shortlist into the workspace. Idempotent: only fills up to the limit.
   */
  app.post("/v1/desk/find-prospects", async (req, reply) => {
    const body = bodyOf(req);
    const query = (req.query ?? {}) as Json;
    const workspaceId = text(query.workspaceId, 120) || text(body.workspaceId, 120);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const limitRaw = Number(body.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(50, Math.floor(limitRaw)) : 20;
    try {
      const result = await seedStarterProspects(db, workspaceId, { limit });
      return reply.send({ ok: true, ...result });
    } catch {
      return reply.status(500).send({ error: "prospect_search_failed", hint: "Could not search the starter prospect inventory right now. Please try again." });
    }
  });
}
