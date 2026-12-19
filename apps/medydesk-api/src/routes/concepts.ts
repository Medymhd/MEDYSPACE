/**
 * Concept Studio routes: UI/UX model scoreboard, project-memory concepts,
 * grounded copy generation, real interactive previews, QA and owner approval.
 *
 * Nothing here sends anything to a lead. Approval only marks a concept as
 * approved-to-share; sharing remains a separate explicit action.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { env } from "../env.js";
import { prepareUploadImage } from "@app/ai-runtime";
import { completeWithChain, completeWithModel, configuredProviders, type ConfiguredProvider } from "../agents/composer.js";
import { configuredProviderKeys } from "../modelIntelligence/providers.js";
import { loadProfile } from "../agents/profile.js";
import {
  ART_DIRECTIONS,
  DIRECTION_KEYS,
  MOMENT_KEYS,
  SECTION_LIBRARY,
  SIGNATURE_MOMENTS,
  isArtDirectionKey,
  isSignatureMomentKey,
} from "../concepts/designSystem.js";
import {
  CONCEPT_TASKS,
  availableConceptProviders,
  isConceptTask,
  scoreBoardHealth,
  selectBestModel,
  type ConceptModelScoreRow,
  type ModelSelection,
} from "../concepts/modelRouter.js";
import {
  buildDifferentiationPlan,
  chooseDirectionAndMoment,
  findSimilarProjects,
  type MemoryProject,
  type SimilarProject,
} from "../concepts/memory.js";
import {
  buildConceptPreviewHtml,
  buildFallbackCopy,
  inspectConceptPreview,
  type ConceptCopy,
} from "../concepts/previewBuilder.js";
import { buildConceptCopyPrompts, parseAndCleanConceptCopy } from "../concepts/copy.js";
import { isVideoUpload, prepareUploadVideo } from "../concepts/videoAssets.js";
import { selectBestFreeModel } from "../modelIntelligence/selector.js";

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

function str(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asRecord(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function scoreInt(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function compactProject(row: Record<string, unknown>) {
  const shareExpires = row.shareTokenExpiresAt instanceof Date
    ? row.shareTokenExpiresAt
    : row.shareTokenExpiresAt
      ? new Date(String(row.shareTokenExpiresAt))
      : null;
  return {
    id: row.id,
    leadId: row.leadId ?? null,
    business: row.business,
    category: row.category ?? null,
    city: row.city ?? null,
    title: row.title,
    artDirection: row.artDirection,
    artDirectionLabel: ART_DIRECTIONS[String(row.artDirection)]?.label ?? row.artDirection,
    signatureMoment: row.signatureMoment,
    signatureMomentLabel: SIGNATURE_MOMENTS[String(row.signatureMoment)]?.label ?? row.signatureMoment,
    tier: row.tier,
    status: row.status,
    shareStatus: row.shareStatus,
    approvedAt: row.approvedAt instanceof Date ? row.approvedAt.toISOString() : row.approvedAt ?? null,
    approvedBy: row.approvedBy ?? null,
    briefJson: row.briefJson,
    storyboardJson: row.storyboardJson,
    tokensJson: row.tokensJson,
    modelRoutingJson: row.modelRoutingJson,
    memoryJson: row.memoryJson,
    similarityJson: row.similarityJson,
    qaJson: row.qaJson,
    feedbackJson: row.feedbackJson,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
    hasPreview: Boolean(String(row.previewHtml ?? "").length),
    shareLinkActive: Boolean(row.shareStatus === "approved_to_share" && row.shareTokenHash && shareExpires && Number.isFinite(shareExpires.getTime()) && shareExpires.getTime() > Date.now()),
    shareLinkExpiresAt: shareExpires && Number.isFinite(shareExpires.getTime()) ? shareExpires.toISOString() : null,
  };
}

function compactRevision(row: Record<string, unknown>) {
  return {
    id: row.id,
    projectId: row.projectId,
    version: row.version,
    title: row.title,
    artDirection: row.artDirection,
    signatureMoment: row.signatureMoment,
    tier: row.tier,
    instruction: row.instruction ?? null,
    reason: row.reason ?? null,
    qaJson: row.qaJson ?? {},
    createdBy: row.createdBy ?? null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt ?? null,
    hasPreview: Boolean(String(row.previewHtml ?? "").length),
  };
}

function briefList(value: unknown, max = 12, itemMax = 120): string[] | null {
  if (typeof value === "string") {
    const vals = value.split(/[,;\n]/).map((v) => v.trim().slice(0, itemMax)).filter(Boolean).slice(0, max);
    return vals.length ? vals : null;
  }
  if (!Array.isArray(value)) return null;
  const vals = value.map((v) => str(v, itemMax)).filter(Boolean).slice(0, max);
  return vals.length ? vals : null;
}

async function generateConceptCopy(input: {
  business: string;
  category: string | null;
  city: string | null;
  summary: string;
  findings: string[];
  evidence: string[];
  tone: string[];
  bannedClaims: string[];
  directionLabel: string;
  directionMood: string;
  route: ModelSelection;
  previousCopy?: ConceptCopy | null;
  revisionInstruction?: string | null;
}): Promise<{ copy: ConceptCopy; routeUsed: ModelSelection; status: "model" | "fallback_chain" | "fallback_deterministic" | "fallback_previous"; error?: string }> {
  const fallback = input.previousCopy ?? buildFallbackCopy({ business: input.business, category: input.category, city: input.city });
  const { system, user } = buildConceptCopyPrompts({
    business: input.business,
    category: input.category,
    city: input.city,
    summary: input.summary,
    findings: input.findings,
    evidence: input.evidence,
    tone: input.tone,
    bannedClaims: input.bannedClaims,
    directionLabel: input.directionLabel,
    directionMood: input.directionMood,
    previousCopy: input.previousCopy ?? null,
    revisionInstruction: input.revisionInstruction ?? null,
  });

  if (input.route.provider && input.route.model) {
    try {
      const completion = await completeWithModel({
        provider: input.route.provider as ConfiguredProvider,
        model: input.route.model,
        system,
        user,
        temperature: 0.72,
        maxTokens: 4200,
      });
      const copy = parseAndCleanConceptCopy(completion.text, fallback);
      if (copy) return { copy, routeUsed: input.route, status: "model" };
    } catch {
      // Fall through to the configured chain / deterministic copy.
    }
  }
  try {
    const completion = await completeWithChain({ system, user, temperature: 0.72, maxTokens: 4200 });
    const chosen = input.route;
    const copy = parseAndCleanConceptCopy(completion.text, fallback);
    if (copy) {
      return {
        copy,
        routeUsed: {
          ...chosen,
          provider: completion.provider as ConfiguredProvider,
          model: completion.model,
          reason: "fallback_unranked",
          notes: `${chosen.notes} Routed through configured chain (${completion.provider}/${completion.model}).`,
        },
        status: "fallback_chain",
      };
    }
  } catch (error) {
    return { copy: fallback, routeUsed: input.route, status: input.previousCopy ? "fallback_previous" : "fallback_deterministic", error: String((error as Error)?.message ?? error).slice(0, 160) };
  }
  return { copy: fallback, routeUsed: input.route, status: input.previousCopy ? "fallback_previous" : "fallback_deterministic" };
}

async function snapshotConceptProject(
  db: PrismaClient,
  project: Record<string, unknown>,
  opts: { reason: string; instruction?: string | null; createdBy?: string | null },
) {
  const projectId = String(project.id);
  const last = await db.conceptRevision.findFirst({ where: { projectId }, orderBy: { version: "desc" }, select: { version: true } });
  const version = (last?.version ?? 0) + 1;
  const existingCopy = asRecord(project.copyJson);
  const snapshotCopy = typeof existingCopy.headline === "string" && Array.isArray(existingCopy.services)
    ? existingCopy
    : buildFallbackCopy({
        business: str(project.business, 160) || "Business",
        category: project.category != null ? str(project.category, 120) : null,
        city: project.city != null ? str(project.city, 120) : null,
      });
  return db.conceptRevision.create({
    data: {
      workspaceId: String(project.workspaceId),
      projectId,
      version,
      title: str(project.title, 240) || "Untitled concept",
      artDirection: str(project.artDirection, 60) || "monochrome_precision",
      signatureMoment: str(project.signatureMoment, 60) || "spatial_orbit",
      tier: str(project.tier, 30) || "signature",
      storyboardJson: (project.storyboardJson ?? {}) as never,
      tokensJson: (project.tokensJson ?? {}) as never,
      copyJson: snapshotCopy as never,
      modelRoutingJson: (project.modelRoutingJson ?? {}) as never,
      memoryJson: (project.memoryJson ?? {}) as never,
      similarityJson: (project.similarityJson ?? {}) as never,
      qaJson: (project.qaJson ?? {}) as never,
      feedbackJson: (project.feedbackJson ?? {}) as never,
      previewHtml: String(project.previewHtml ?? ""),
      instruction: opts.instruction ?? null,
      reason: opts.reason,
      createdBy: opts.createdBy ?? "owner",
    },
  });
}

function previewSecurityHeaders(reply: FastifyReply): FastifyReply {
  return reply
    .header("content-type", "text/html; charset=utf-8")
    .header("x-content-type-options", "nosniff")
    .header("referrer-policy", "no-referrer")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'unsafe-inline'; img-src data:; media-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'");
}

export function conceptRoutes(app: FastifyInstance, db: PrismaClient): void {
  /** Upload + validate a client image asset (logo/photo/brand) for previews. */
  app.post("/v1/concepts/assets", { bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const kindRaw = str(body.kind, 20).toLowerCase() || "photo";
    const kind = ["logo", "photo", "brand", "video"].includes(kindRaw) ? kindRaw : "photo";
    const filename = str(body.filename, 180) || `${kind}.${kind === "video" ? "mp4" : "png"}`;
    const rawBase64 = str(body.base64, 13_000_000).replace(/^data:(?:image|video)\/[a-z0-9.+-]+;base64,/i, "");
    if (!rawBase64) return reply.status(400).send({ error: "base64 required" });
    if (rawBase64.length > 12_000_000) return reply.status(413).send({ error: "asset_too_large", hint: "max ~8MB before base64 encoding" });
    const leadId = str(body.leadId, 80) || null;
    const projectId = str(body.projectId, 80) || null;
    if (leadId) {
      const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId }, select: { id: true } });
      if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    }
    if (projectId) {
      const project = await db.conceptProject.findFirst({ where: { id: projectId, workspaceId }, select: { id: true } });
      if (!project) return reply.status(404).send({ error: "concept_not_found" });
    }
    if (kind === "video" || isVideoUpload({ kind, filename, base64: rawBase64 })) {
      let prepared;
      try {
        prepared = prepareUploadVideo(rawBase64);
      } catch (error) {
        return reply.status(400).send({ error: "invalid_video", detail: String((error as Error)?.message ?? error).slice(0, 160), hint: "Upload an MP4 or WebM video up to 8MB." });
      }
      const validation = { ok: true, kind: "video", format: prepared.format, width: null, height: null, sizeBytes: prepared.bytes, warnings: prepared.warnings };
      const row = await db.conceptAsset.create({
        data: {
          workspaceId, leadId, projectId, kind: "video", filename, mimeType: prepared.mimeType, sizeBytes: prepared.bytes,
          width: null, height: null, data: Buffer.from(prepared.base64, "base64"), validationJson: validation as never,
        },
        select: { id: true, leadId: true, projectId: true, kind: true, filename: true, mimeType: true, sizeBytes: true, width: true, height: true, validationJson: true, createdAt: true },
      });
      return reply.status(201).send({ asset: row });
    }
    let prepared;
    try {
      prepared = await prepareUploadImage(rawBase64, { maxLongEdge: kind === "photo" ? 1400 : 900, quality: 74 });
    } catch (error) {
      return reply.status(400).send({ error: "invalid_image", detail: String((error as Error)?.message ?? error).slice(0, 160), hint: "Upload a JPG, PNG, WebP or AVIF raster image." });
    }
    const warnings: string[] = [];
    if (kind === "photo" && prepared.width < 700) warnings.push(`Small image (${prepared.width}px wide) — may look soft on large screens.`);
    if (kind === "logo" && Math.max(prepared.width, prepared.height) < 160) warnings.push("Logo is small; a larger source gives a sharper result.");
    if (prepared.originalWidth > 6000 || prepared.originalHeight > 6000) warnings.push("Large source downscaled for preview performance.");
    const validation = { ok: true, kind, width: prepared.width, height: prepared.height, originalWidth: prepared.originalWidth, originalHeight: prepared.originalHeight, format: prepared.format, warnings };
    const row = await db.conceptAsset.create({
      data: {
        workspaceId, leadId, projectId, kind, filename,
        mimeType: "image/webp", sizeBytes: prepared.bytes,
        width: prepared.width, height: prepared.height,
        data: Buffer.from(prepared.base64, "base64"),
        validationJson: validation as never,
      },
      select: { id: true, leadId: true, projectId: true, kind: true, filename: true, mimeType: true, sizeBytes: true, width: true, height: true, validationJson: true, createdAt: true },
    });
    return reply.status(201).send({ asset: row });
  });

  /** List validated assets (no binary payload). */
  app.get("/v1/concepts/assets", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const q = queryOf(req);
    const leadId = str(q.leadId, 80) || null;
    const projectId = str(q.projectId, 80) || null;
    const rows = await db.conceptAsset.findMany({
      where: { workspaceId, ...(leadId ? { leadId } : {}), ...(projectId ? { projectId } : {}) },
      orderBy: { createdAt: "desc" },
      take: 80,
      select: { id: true, leadId: true, projectId: true, kind: true, filename: true, mimeType: true, sizeBytes: true, width: true, height: true, validationJson: true, createdAt: true },
    });
    return reply.send({ assets: rows });
  });

  /** Raw image bytes for thumbnails (workspace-guarded, token via query allowed). */
  app.get("/v1/concepts/assets/:id/content", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptAsset.findFirst({ where: { id, workspaceId }, select: { data: true, mimeType: true } });
    if (!row) return reply.status(404).send({ error: "asset_not_found" });
    return reply
      .header("content-type", row.mimeType || "image/webp")
      .header("cache-control", "private, max-age=300")
      .header("x-content-type-options", "nosniff")
      .send(Buffer.from(row.data));
  });

  app.delete("/v1/concepts/assets/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptAsset.findFirst({ where: { id, workspaceId }, select: { id: true } });
    if (!row) return reply.status(404).send({ error: "asset_not_found" });
    await db.conceptAsset.delete({ where: { id } });
    return reply.send({ ok: true });
  });

  /** Scoreboard + available providers + current per-task winners. */
  app.get("/v1/concepts/models", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.conceptModelScore.findMany({ where: { workspaceId }, orderBy: [{ task: "asc" }, { uiUxScore: "desc" }] });
    const scores = rows as unknown as ConceptModelScoreRow[];
    const providers = availableConceptProviders();
    return reply.send({
      tasks: CONCEPT_TASKS,
      providers,
      configuredProviderCount: configuredProviders().length,
      scores: rows,
      health: scoreBoardHealth(scores),
      selections: Object.fromEntries(CONCEPT_TASKS.map((task) => [task, selectBestModel(task, scores, { available: providers })])),
    });
  });

  /** Upsert measured model scores (0-100) for one or more task/model rows. */
  app.put("/v1/concepts/models", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const incoming = Array.isArray(body.scores) ? body.scores : body.score ? [body.score] : [];
    if (!incoming.length) return reply.status(400).send({ error: "scores required" });
    if (incoming.length > 100) return reply.status(413).send({ error: "max 100 scores per request" });
    const allowedProviders = new Set(configuredProviderKeys());
    let saved = 0;
    for (const raw of incoming) {
      const item = asRecord(raw);
      const task = str(item.task, 60);
      const provider = str(item.provider, 40).toLowerCase();
      const model = str(item.model, 160);
      if (!isConceptTask(task) || !allowedProviders.has(provider) || !model) continue;
      const data = {
        uiUxScore: scoreInt(item.uiUxScore),
        reliabilityScore: scoreInt(item.reliabilityScore),
        accessibilityScore: scoreInt(item.accessibilityScore),
        performanceScore: scoreInt(item.performanceScore),
        responsivenessScore: scoreInt(item.responsivenessScore),
        costPerConcept: item.costPerConcept == null ? null : Number.isFinite(Number(item.costPerConcept)) ? Number(item.costPerConcept) : null,
        latencyMs: item.latencyMs == null ? null : Number.isFinite(Number(item.latencyMs)) ? Math.max(0, Math.round(Number(item.latencyMs))) : null,
        sampleCount: item.sampleCount == null ? 0 : Math.max(0, Math.round(Number(item.sampleCount) || 0)),
        evaluatorVersion: str(item.evaluatorVersion, 80) || null,
        notes: str(item.notes, 500) || null,
        active: item.active !== false,
      };
      await db.conceptModelScore.upsert({
        where: { workspaceId_task_provider_model: { workspaceId, task, provider, model } },
        create: { workspaceId, task, provider, model, ...data },
        update: data,
      });
      saved += 1;
    }
    if (!saved) return reply.status(400).send({ error: "no valid score rows", hint: "task must be a concept.* task; provider must be groq/gemini/openrouter" });
    const rows = await db.conceptModelScore.findMany({ where: { workspaceId }, orderBy: [{ task: "asc" }, { uiUxScore: "desc" }] });
    return reply.send({ saved, scores: rows });
  });

  /** Project memory list. */
  app.get("/v1/concepts/projects", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.conceptProject.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: {
        id: true, leadId: true, business: true, category: true, city: true, title: true,
        artDirection: true, signatureMoment: true, tier: true, status: true, shareStatus: true,
        approvedAt: true, approvedBy: true, briefJson: true, storyboardJson: true, tokensJson: true,
        modelRoutingJson: true, memoryJson: true, similarityJson: true, qaJson: true,
        feedbackJson: true, createdAt: true, updatedAt: true, previewHtml: true,
        shareTokenHash: true, shareTokenExpiresAt: true,
      },
    });
    return reply.send({ projects: rows.map((row) => compactProject(row as unknown as Record<string, unknown>)), total: rows.length });
  });

  /** Generate a new concept preview from a lead or brief, with memory + scoreboard routing. */
  app.post("/v1/concepts/projects", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const leadId = str(body.leadId, 80) || null;
    let business = str(body.business, 160);
    let category = str(body.category, 100) || null;
    let city = str(body.city, 100) || null;
    let email = str(body.email, 160) || null;
    let phone = str(body.phone, 60) || null;
    let website = str(body.website, 300) || null;
    let summary = "";
    const findings: string[] = [];
    const evidence: string[] = [];
    const briefInput = asRecord(body.brief);

    if (leadId) {
      const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
      if (!lead) return reply.status(404).send({ error: "lead_not_found" });
      business = business || lead.business;
      category = category || lead.category || null;
      city = city || lead.area || null;
      email = email || lead.email || null;
      phone = phone || lead.phone || null;
      website = website || lead.website || null;
      const qualification = asRecord(lead.qualificationJson);
      const recon = asRecord(qualification.recon);
      summary = summary || str(recon.summary, 400);
      for (const f of asArray(recon.findings).map(asRecord)) {
        const t = str(f.plainImpact, 240) || str(f.title, 160) || str(f.claim, 240);
        if (t) findings.push(t);
      }
      for (const e of asArray(recon.evidenceClaims)) {
        const t = str(e, 280);
        if (t) evidence.push(t);
      }
    }
    if (!business) return reply.status(400).send({ error: "leadId or business required" });
    if (!summary) summary = str(briefInput.summary, 400) || str(body.summary, 400);
    if (!findings.length) for (const f of asArray(briefInput.findings)) { const t = str(f, 240); if (t) findings.push(t); }
    if (!evidence.length) for (const e of asArray(briefInput.evidence)) { const t = str(e, 280); if (t) evidence.push(t); }

    const requestedTier = str(body.tier, 30) === "flagship" ? "flagship" : "signature";
    const requestedDirection = str(body.artDirection, 60) || null;
    const requestedMoment = str(body.signatureMoment, 60) || null;

    const existingRows = await db.conceptProject.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 120,
      select: { id: true, business: true, category: true, city: true, artDirection: true, signatureMoment: true, tier: true, status: true, briefJson: true, feedbackJson: true },
    });
    const memoryProjects = existingRows as unknown as MemoryProject[];
    const briefAudience = briefList(briefInput.audience);
    const briefServices = briefList(briefInput.services);
    const briefTags = briefList(briefInput.tags);
    const briefKeywords = briefList(briefInput.keywords);
    const briefNotes = str(briefInput.notes, 1000) || null;
    const neighbors: SimilarProject[] = findSimilarProjects(memoryProjects, {
      category, city,
      audience: briefAudience,
      services: briefServices,
      tags: briefTags,
      keywords: briefKeywords,
      notes: briefNotes,
    });
    const choice = chooseDirectionAndMoment({
      category,
      requestedDirection,
      requestedMoment,
      neighbors,
    });
    if (!isArtDirectionKey(choice.direction) || !isSignatureMomentKey(choice.moment)) {
      return reply.status(500).send({ error: "invalid_direction" });
    }
    const direction = ART_DIRECTIONS[choice.direction]!;
    const differentiation = buildDifferentiationPlan(choice.direction, choice.moment, neighbors);

    const scoreRows = (await db.conceptModelScore.findMany({ where: { workspaceId } })) as unknown as ConceptModelScoreRow[];
    const providers = availableConceptProviders();
    const routing: Record<string, ModelSelection> = {};
    for (const task of CONCEPT_TASKS) routing[task] = selectBestModel(task, scoreRows, { available: providers });

    if (body.preferFree === true) {
      try {
        const freeScan = await selectBestFreeModel(db, workspaceId, {
          task: "concept.copy",
          autoScan: body.autoScanModels !== false,
          maxAgeMinutes: Number.isFinite(Number(body.modelMaxAgeMinutes)) ? Number(body.modelMaxAgeMinutes) : 60,
        });
        const chosen = freeScan.selected;
        if (chosen) {
          routing["concept.copy"] = {
            task: "concept.copy",
            provider: chosen.providerKey as ConfiguredProvider,
            model: chosen.modelId,
            uiUxScore: chosen.evidence === "measured_ranking" ? chosen.score : null,
            reliabilityScore: null,
            accessibilityScore: null,
            reason: "free_task_scan",
            candidatesConsidered: freeScan.candidatesConsidered,
            notes: `Selected by pre-task free model scan (${chosen.evidence}, score ${chosen.score}${chosen.evidence === "catalogue_fit_unbenchmarked" ? ", provisional/catalogue-fit" : ""}; ${chosen.reasons.slice(0, 2).join("; ")}).`,
          };
        }
      } catch {
        // Keep scoreboard selection if pre-task scan fails.
      }
    }

    const profile = await loadProfile(db, workspaceId).catch(() => null);
    const generated = await generateConceptCopy({
      business,
      category,
      city,
      summary,
      findings: findings.slice(0, 6),
      evidence: evidence.slice(0, 5),
      tone: profile?.tone ?? [],
      bannedClaims: profile?.bannedClaims ?? [],
      directionLabel: direction.label,
      directionMood: direction.mood,
      route: routing["concept.copy"]!,
    });
    routing["concept.copy"] = generated.routeUsed;
    routing["concept.copy"] = {
      ...generated.routeUsed,
      notes: `${generated.routeUsed.notes} Copy generation status: ${generated.status}.`,
    };
    const copy = generated.copy;
    const selectedAssetIds = asArray(body.assetIds).map((v) => str(v, 80)).filter(Boolean).slice(0, 12);
    const assetRows = selectedAssetIds.length
      ? await db.conceptAsset.findMany({ where: { workspaceId, id: { in: selectedAssetIds } }, orderBy: { createdAt: "asc" }, take: 12 })
      : leadId
        ? await db.conceptAsset.findMany({ where: { workspaceId, leadId }, orderBy: { createdAt: "asc" }, take: 12 })
        : [];
    const orderedAssets = [...assetRows].sort((a, b) => (Number(b.kind === "logo") - Number(a.kind === "logo")) || a.createdAt.getTime() - b.createdAt.getTime());
    const previewAssets = orderedAssets.slice(0, 8).map((a) => ({
      id: a.id,
      kind: a.kind,
      filename: a.filename,
      width: a.width,
      height: a.height,
      dataUrl: `data:${a.mimeType || "image/webp"};base64,${Buffer.from(a.data).toString("base64")}`,
    }));
    const html = buildConceptPreviewHtml({
      business,
      category,
      city,
      email,
      phone,
      website,
      direction,
      momentKey: choice.moment,
      copy,
      conceptLabel: "Concept preview",
      tier: requestedTier,
      assets: previewAssets,
    });
    const qa = inspectConceptPreview(html, copy, choice.moment, { tier: requestedTier, assetCount: previewAssets.length });
    const distinct = !(neighbors[0] && neighbors[0].artDirection === choice.direction && neighbors[0].signatureMoment === choice.moment);
    qa.checks.push({
      id: "differentiation",
      label: "Differentiation from memory",
      passed: distinct,
      detail: distinct
        ? differentiation.nearestBusiness
          ? `Distinct from nearest project ${differentiation.nearestBusiness} (${differentiation.nearestSimilarity}% similar).`
          : "No close historical project found."
        : "Same art direction and signature moment as the nearest project.",
    });
    if (!distinct) qa.passed = false;

    const storyboard = {
      order: ["hero", "quick_actions", "facts_strip", "statement", "services", "experience", "approach", "gallery", "faq", "editorial_band", "contact", "footer"],
      sectionLibrary: SECTION_LIBRARY.map((s) => s.key),
      signatureMoment: choice.moment,
      signatureMomentLabel: SIGNATURE_MOMENTS[choice.moment]!.label,
      generativeArt: true,
      ambientSound: requestedTier === "flagship",
      assets: previewAssets.map((a) => ({ id: a.id, kind: a.kind, filename: a.filename })),
      hero: { headline: copy.headline, headlineAccent: copy.headlineAccent, subheadline: copy.subheadline, cta: copy.primaryCta },
      services: copy.services,
      approach: copy.approach,
      direction: direction.key,
      layout: {
        heroAlign: direction.hero.align,
        reveal: direction.motion.reveal,
        pace: direction.motion.pace,
        cards: copy.services.length,
        steps: copy.approach.length,
      },
    };
    const tokens = {
      direction: direction.key,
      fonts: { display: direction.fonts.display, body: direction.fonts.body, mono: direction.fonts.mono ?? null },
      palette: direction.palette,
      shape: direction.shape,
      motion: direction.motion,
      motifs: direction.motifs,
    };
    const memory = {
      similarProjects: neighbors.slice(0, 3).map((n) => ({
        id: n.id, business: n.business, similarity: n.similarity,
        artDirection: n.artDirection, signatureMoment: n.signatureMoment,
        shared: n.shared, feedback: n.feedback,
      })),
      differentiation,
      rulesApplied: [
        "Nearest projects retrieved before generation",
        "Art direction + signature moment verified distinct",
        "Reuse design-system primitives, never a previous full page",
        "Client preferences persisted in project memory",
      ],
    };
    const title = `${business} — ${copy.headline} ${copy.headlineAccent}`.replace(/\s+/g, " ").trim();
    const created = await db.conceptProject.create({
      data: {
        workspaceId,
        leadId,
        business,
        category,
        city,
        title,
        artDirection: choice.direction,
        signatureMoment: choice.moment,
        tier: requestedTier,
        status: "draft",
        shareStatus: "not_shared",
        briefJson: {
          business, category, city, email, phone, website, summary,
          findings: findings.slice(0, 6), evidence: evidence.slice(0, 5),
          audience: briefAudience,
          services: briefServices,
          tags: briefTags,
          notes: briefNotes,
          assets: previewAssets.map((a) => ({ id: a.id, kind: a.kind, filename: a.filename, width: a.width, height: a.height })),
        } as never,
        storyboardJson: storyboard as never,
        copyJson: copy as never,
        tokensJson: tokens as never,
        modelRoutingJson: {
          scorecardHealth: scoreBoardHealth(scoreRows),
          copyGenerationStatus: generated.status,
          tasks: routing,
        } as never,
        memoryJson: memory as never,
        similarityJson: { neighbors: neighbors.slice(0, 5), choice, differentiation } as never,
        qaJson: qa as never,
        previewHtml: html,
      },
    });
    if (previewAssets.length) {
      await db.conceptAsset.updateMany({ where: { workspaceId, id: { in: previewAssets.map((a) => a.id) } }, data: { projectId: created.id } }).catch(() => null);
    }
    return reply.status(201).send({ project: compactProject(created as unknown as Record<string, unknown>) });
  });

  /** Single project metadata (project memory detail). */
  app.get("/v1/concepts/projects/:id", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "concept_not_found" });
    return reply.send({ project: compactProject(row as unknown as Record<string, unknown>) });
  });

  /** Issue a client-facing preview share link for an OWNER-APPROVED concept only. */
  app.post("/v1/concepts/projects/:id/share-link", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "concept_not_found" });
    if (row.status !== "approved" || row.shareStatus !== "approved_to_share") {
      return reply.status(409).send({ error: "not_approved_to_share", hint: "Approve the concept before creating a client share link." });
    }
    const expiryDays = Number.isFinite(Number(body.expiryDays)) ? Math.max(1, Math.min(60, Math.round(Number(body.expiryDays)))) : 14;
    const token = randomBytes(24).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + expiryDays * 86_400_000);
    const feedback = {
      ...asRecord(row.feedbackJson),
      shareLinkIssuedAt: now.toISOString(),
      shareLinkExpiresAt: expiresAt.toISOString(),
      shareLinkIssuedBy: (req as unknown as { user?: { userId?: string } }).user?.userId ?? "owner",
    };
    const updated = await db.conceptProject.update({
      where: { id },
      data: {
        shareTokenHash: tokenHash,
        shareTokenIssuedAt: now,
        shareTokenExpiresAt: expiresAt,
        feedbackJson: feedback as never,
      },
    });
    const base = env.publicUrl.replace(/\/+$/, "");
    return reply.send({
      project: compactProject(updated as unknown as Record<string, unknown>),
      shareUrl: `${base}/client/concept/${encodeURIComponent(token)}`,
      expiresAt: expiresAt.toISOString(),
      note: "Share this link manually with the client. It opens the approved preview read-only; regenerate or revise to invalidate it. Nothing was sent automatically.",
    });
  });

  /** Revoke an existing client share link. */
  app.delete("/v1/concepts/projects/:id/share-link", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptProject.findFirst({ where: { id, workspaceId }, select: { id: true } });
    if (!row) return reply.status(404).send({ error: "concept_not_found" });
    const updated = await db.conceptProject.update({
      where: { id },
      data: { shareTokenHash: null, shareTokenIssuedAt: null, shareTokenExpiresAt: null },
    });
    return reply.send({ project: compactProject(updated as unknown as Record<string, unknown>), ok: true });
  });

  /** Public read-only client preview for an approved concept with an active share token. */
  app.get("/client/concept/:token", async (req, reply) => {
    const token = String((req.params as { token?: string })?.token ?? "").trim();
    if (!token || token.length < 16) return reply.status(404).type("text/plain").send("This preview link is invalid or has expired.");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const now = Date.now();
    const row = await db.conceptProject.findFirst({
      where: {
        shareTokenHash: tokenHash,
        status: "approved",
        shareStatus: "approved_to_share",
        shareTokenExpiresAt: { gt: new Date(now) },
      },
      select: { previewHtml: true },
    });
    if (!row || !row.previewHtml) return reply.status(404).type("text/plain").send("This preview link is invalid or has expired.");
    return previewSecurityHeaders(reply).header("cache-control", "no-store").send(row.previewHtml);
  });

  /** Owner approval / rejection. Never shares or sends anything. */
  app.post("/v1/concepts/projects/:id/approve", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "concept_not_found" });
    const approved = body.approved !== false;
    const notes = str(body.notes, 800);
    const feedback = { ...asRecord(row.feedbackJson), ownerNotes: notes || (asRecord(row.feedbackJson).ownerNotes ?? null), decisionAt: new Date().toISOString() };
    const updated = await db.conceptProject.update({
      where: { id: row.id },
      data: approved
        ? {
            status: "approved",
            shareStatus: "approved_to_share",
            approvedAt: new Date(),
            approvedBy: (req as unknown as { user?: { userId?: string } }).user?.userId ?? "owner",
            feedbackJson: feedback as never,
          }
        : {
            status: "rejected",
            shareStatus: "rejected",
            approvedAt: null,
            approvedBy: null,
            feedbackJson: feedback as never,
          },
    });
    return reply.send({
      project: compactProject(updated as unknown as Record<string, unknown>),
      note: approved ? "Approved to share. Nothing was sent automatically; sharing remains your explicit action." : "Concept marked rejected.",
    });
  });

  /** Raw generated preview HTML (owner-only, workspace-guarded). */
  app.get("/v1/concepts/projects/:id/preview", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptProject.findFirst({ where: { id, workspaceId }, select: { previewHtml: true } });
    if (!row) return reply.status(404).send({ error: "concept_not_found" });
    return reply
      .header("content-type", "text/html; charset=utf-8")
      .header("x-content-type-options", "nosniff")
      .header("referrer-policy", "no-referrer")
      .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'unsafe-inline'; img-src data:; media-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
      .send(row.previewHtml);
  });

  /** Revise an existing concept using owner instruction + conversation/project memory. Creates a new unapproved draft. */
  app.post("/v1/concepts/projects/:id/revise", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const project = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!project) return reply.status(404).send({ error: "concept_not_found" });
    const instruction = str(body.instruction, 1200);
    if (!instruction) return reply.status(400).send({ error: "instruction_required", hint: "Describe what to change, e.g. shorter hero, warmer tone, different section order." });

    const requestedDirection = str(body.artDirection, 60);
    const requestedMoment = str(body.signatureMoment, 60);
    const directionKey = isArtDirectionKey(requestedDirection) ? requestedDirection : project.artDirection;
    const momentKey = isSignatureMomentKey(requestedMoment) ? requestedMoment : project.signatureMoment;
    if (!isArtDirectionKey(directionKey) || !isSignatureMomentKey(momentKey)) {
      return reply.status(400).send({ error: "invalid_direction" });
    }
    const requestedTier = str(body.tier, 30);
    const tier = requestedTier === "flagship" ? "flagship" : requestedTier === "signature" ? "signature" : project.tier === "flagship" ? "flagship" : "signature";
    const direction = ART_DIRECTIONS[directionKey]!;

    const brief = asRecord(project.briefJson);
    const business = str(brief.business, 160) || project.business;
    const category = str(brief.category, 120) || project.category || null;
    const city = str(brief.city, 120) || project.city || null;
    const summary = str(brief.summary, 400);
    const findings = (Array.isArray(brief.findings) ? brief.findings : []).map((v) => str(v, 240)).filter(Boolean).slice(0, 6);
    const evidence = (Array.isArray(brief.evidence) ? brief.evidence : []).map((v) => str(v, 280)).filter(Boolean).slice(0, 5);
    const email = str(brief.email, 160) || null;
    const phone = str(brief.phone, 60) || null;
    const website = str(brief.website, 300) || null;

    const existingCopyRaw = asRecord(project.copyJson);
    const previousCopy = typeof existingCopyRaw.headline === "string" && Array.isArray(existingCopyRaw.services)
      ? (existingCopyRaw as unknown as ConceptCopy)
      : null;

    const routing = asRecord(project.modelRoutingJson);
    const tasks = asRecord(routing.tasks);
    let route = tasks["concept.copy"] as ModelSelection | undefined;
    if (!route || typeof route !== "object") {
      const scoreRows = (await db.conceptModelScore.findMany({ where: { workspaceId } })) as unknown as ConceptModelScoreRow[];
      route = selectBestModel("concept.copy", scoreRows, { available: availableConceptProviders() });
    }
    const profile = await loadProfile(db, workspaceId).catch(() => null);
    const generated = await generateConceptCopy({
      business, category, city, summary, findings, evidence,
      tone: profile?.tone ?? [], bannedClaims: profile?.bannedClaims ?? [],
      directionLabel: direction.label, directionMood: direction.mood,
      route: route as ModelSelection,
      previousCopy,
      revisionInstruction: instruction,
    });
    const copy = generated.copy;
    const routeUsed: ModelSelection = {
      ...generated.routeUsed,
      notes: `${generated.routeUsed.notes} Revised with owner instruction (${generated.status}).`,
    };

    const snapshot = await snapshotConceptProject(db, project as unknown as Record<string, unknown>, {
      reason: "before_revision",
      instruction,
      createdBy: (req as unknown as { user?: { userId?: string } }).user?.userId ?? "owner",
    });

    const selectedAssetIds = asArray(body.assetIds).map((v) => str(v, 80)).filter(Boolean).slice(0, 12);
    let assetRows = selectedAssetIds.length
      ? await db.conceptAsset.findMany({ where: { workspaceId, id: { in: selectedAssetIds } }, orderBy: { createdAt: "asc" }, take: 12 })
      : await db.conceptAsset.findMany({ where: { workspaceId, projectId: id }, orderBy: { createdAt: "asc" }, take: 12 });
    if (!assetRows.length && project.leadId) {
      assetRows = await db.conceptAsset.findMany({ where: { workspaceId, leadId: project.leadId }, orderBy: { createdAt: "asc" }, take: 12 });
    }
    const orderedAssets = [...assetRows].sort((a, b) => (Number(b.kind === "logo") - Number(a.kind === "logo")) || a.createdAt.getTime() - b.createdAt.getTime());
    const previewAssets = orderedAssets.slice(0, 8).map((a) => ({
      id: a.id, kind: a.kind, filename: a.filename, width: a.width, height: a.height,
      dataUrl: `data:${a.mimeType || "image/webp"};base64,${Buffer.from(a.data).toString("base64")}`,
    }));
    const html = buildConceptPreviewHtml({
      business, category, city, email, phone, website, direction, momentKey, copy,
      conceptLabel: "Concept preview · revised", tier, assets: previewAssets,
    });
    const qa = inspectConceptPreview(html, copy, momentKey, { tier, assetCount: previewAssets.length });
    const storyboard = {
      order: ["hero", "quick_actions", "facts_strip", "statement", "services", "experience", "approach", "gallery", "faq", "editorial_band", "contact", "footer"],
      sectionLibrary: SECTION_LIBRARY.map((s) => s.key),
      signatureMoment: momentKey,
      signatureMomentLabel: SIGNATURE_MOMENTS[momentKey]!.label,
      generativeArt: true,
      ambientSound: tier === "flagship",
      assets: previewAssets.map((a) => ({ id: a.id, kind: a.kind, filename: a.filename })),
      hero: { headline: copy.headline, headlineAccent: copy.headlineAccent, subheadline: copy.subheadline, cta: copy.primaryCta },
      services: copy.services,
      approach: copy.approach,
      direction: directionKey,
      layout: { heroAlign: direction.hero.align, reveal: direction.motion.reveal, pace: direction.motion.pace, cards: copy.services.length, steps: copy.approach.length },
    };
    const tokens = {
      direction: directionKey,
      fonts: { display: direction.fonts.display, body: direction.fonts.body, mono: direction.fonts.mono ?? null },
      palette: direction.palette, shape: direction.shape, motion: direction.motion, motifs: direction.motifs,
    };
    const prevFeedback = asRecord(project.feedbackJson);
    const nextFeedback = {
      ...prevFeedback,
      lastRevisionInstruction: instruction,
      lastRevisedAt: new Date().toISOString(),
      revisionCount: Number(prevFeedback.revisionCount ?? 0) + 1,
    };
    const updated = await db.conceptProject.update({
      where: { id },
      data: {
        business, category, city,
        title: `${business} — ${copy.headline} ${copy.headlineAccent}`.replace(/\s+/g, " ").trim(),
        artDirection: directionKey, signatureMoment: momentKey, tier,
        status: "draft", shareStatus: "not_shared", approvedAt: null, approvedBy: null,
        shareTokenHash: null, shareTokenIssuedAt: null, shareTokenExpiresAt: null,
        copyJson: copy as never,
        storyboardJson: storyboard as never,
        tokensJson: tokens as never,
        modelRoutingJson: {
          ...routing,
          tasks: { ...tasks, "concept.copy": routeUsed },
          revision: { instruction, directionKey, momentKey, generatedAt: new Date().toISOString(), snapshotVersion: snapshot.version },
        } as never,
        qaJson: qa as never,
        feedbackJson: nextFeedback as never,
        previewHtml: html,
      },
    });
    if (previewAssets.length) {
      await db.conceptAsset.updateMany({ where: { workspaceId, id: { in: previewAssets.map((a) => a.id) } }, data: { projectId: id } }).catch(() => null);
    }
    return reply.send({
      project: compactProject(updated as unknown as Record<string, unknown>),
      revision: compactRevision(snapshot as unknown as Record<string, unknown>),
      copyGenerationStatus: generated.status,
      note: "Revised concept saved as a new draft. Owner approval is required again before sharing; nothing was auto-sent.",
    });
  });

  /** Version history for one concept project (newest first). */
  app.get("/v1/concepts/projects/:id/revisions", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const project = await db.conceptProject.findFirst({ where: { id, workspaceId }, select: { id: true } });
    if (!project) return reply.status(404).send({ error: "concept_not_found" });
    const rows = await db.conceptRevision.findMany({ where: { workspaceId, projectId: id }, orderBy: { version: "desc" }, take: 50 });
    return reply.send({ revisions: rows.map((row) => compactRevision(row as unknown as Record<string, unknown>)) });
  });

  /** Raw HTML of a historical revision (owner-only). */
  app.get("/v1/concepts/projects/:id/revisions/:version/preview", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const version = Number((req.params as { version?: string })?.version);
    if (!Number.isFinite(version) || version < 1) return reply.status(400).send({ error: "invalid_version" });
    const row = await db.conceptRevision.findFirst({ where: { workspaceId, projectId: id, version: Math.round(version) }, select: { previewHtml: true } });
    if (!row) return reply.status(404).send({ error: "revision_not_found" });
    return previewSecurityHeaders(reply).send(row.previewHtml);
  });

  /** Restore a historical revision into the project as a fresh unapproved draft. */
  app.post("/v1/concepts/projects/:id/revisions/:version/restore", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const version = Number((req.params as { version?: string })?.version);
    if (!Number.isFinite(version) || version < 1) return reply.status(400).send({ error: "invalid_version" });
    const project = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!project) return reply.status(404).send({ error: "concept_not_found" });
    const revision = await db.conceptRevision.findFirst({ where: { workspaceId, projectId: id, version: Math.round(version) } });
    if (!revision) return reply.status(404).send({ error: "revision_not_found" });
    await snapshotConceptProject(db, project as unknown as Record<string, unknown>, {
      reason: `before_restore_v${revision.version}`,
      createdBy: (req as unknown as { user?: { userId?: string } }).user?.userId ?? "owner",
    });
    const currentFeedback = asRecord(project.feedbackJson);
    const feedback = {
      ...asRecord(revision.feedbackJson),
      ...(currentFeedback.outcome ? { outcome: currentFeedback.outcome, outcomeAt: currentFeedback.outcomeAt } : {}),
      restoredAt: new Date().toISOString(),
      restoredFromVersion: revision.version,
    };
    const updated = await db.conceptProject.update({
      where: { id },
      data: {
        title: revision.title, artDirection: revision.artDirection, signatureMoment: revision.signatureMoment, tier: revision.tier,
        storyboardJson: revision.storyboardJson as never, tokensJson: revision.tokensJson as never,
        copyJson: revision.copyJson as never, modelRoutingJson: revision.modelRoutingJson as never,
        memoryJson: revision.memoryJson as never, similarityJson: revision.similarityJson as never,
        qaJson: revision.qaJson as never, feedbackJson: feedback as never, previewHtml: revision.previewHtml,
        status: "draft", shareStatus: "not_shared", approvedAt: null, approvedBy: null,
        shareTokenHash: null, shareTokenIssuedAt: null, shareTokenExpiresAt: null,
      },
    });
    return reply.send({
      project: compactProject(updated as unknown as Record<string, unknown>),
      restoredVersion: revision.version,
      note: "Revision restored as a new draft. Owner approval is required again before sharing.",
    });
  });

  /** Static design system metadata for the studio UI. */
  app.get("/v1/concepts/system", async (_req, reply) => {
    return reply.send({
      directions: Object.values(ART_DIRECTIONS),
      moments: Object.values(SIGNATURE_MOMENTS),
      sections: SECTION_LIBRARY,
      tasks: CONCEPT_TASKS,
    });
  });
}
