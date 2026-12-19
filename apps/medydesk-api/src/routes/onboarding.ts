import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { analyzeBusiness, inferBusinessNameFromUrl } from "../onboarding/analyze.js";
import { seedStarterProspects } from "../onboarding/starterProspects.js";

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
