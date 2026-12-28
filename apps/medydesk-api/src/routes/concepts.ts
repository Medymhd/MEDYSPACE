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
  QUALITY_BENCHMARKS,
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
  validateConceptCopy,
  type ConceptCopy,
} from "../concepts/previewBuilder.js";
import {
  enquiryReference,
  liveSiteHeaders,
  newSiteSlug,
  parseConceptCopy,
  parseEnquiryContact,
  readSiteState,
  renderProjectHtml,
  sitePublicUrl,
} from "../concepts/site.js";
import { pushWorkspaceNotification } from "../workspaceState.js";
import { attributionFromRequest, recordGrowthEvent } from "../growth/events.js";
import { buildConceptCopyPrompts, parseAndCleanConceptCopy } from "../concepts/copy.js";
import { isVideoUpload, prepareUploadVideo } from "../concepts/videoAssets.js";
import { selectBestFreeModel } from "../modelIntelligence/selector.js";
import { buildProjectExportFiles, buildProjectExportZip } from "../concepts/exporter.js";
import {
  REVISION_CHAT_SUGGESTIONS,
  appendConversation,
  describeRevisionReply,
  inferRevisionHints,
  readConversation,
  type ConceptChatMessage,
} from "../concepts/revisionChat.js";

/** Public site enquiry rate limiter (per site + IP). */
const siteEnquiryHits = new Map<string, { count: number; resetAt: number }>();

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
    copyJson: row.copyJson,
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
    site: (() => {
      const site = readSiteState(row.feedbackJson);
      return site ? { ...site, url: site.status === "live" ? sitePublicUrl(site.slug, env.publicUrl) : null } : null;
    })(),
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
  briefNotes?: string | null;
  mood?: string | null;
  audience?: string[];
  services?: string[];
  tags?: string[];
  highlights?: string[];
  assets?: Array<{ kind: string; filename?: string | null | undefined; description?: string | null | undefined; caption?: string | null | undefined; role?: string | null | undefined }>;
  conversationContext?: Array<{ role: string; content: string }>;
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
    briefNotes: input.briefNotes ?? null,
    mood: input.mood ?? null,
    audience: input.audience,
    services: input.services,
    tags: input.tags,
    highlights: input.highlights,
    assets: input.assets,
    conversationContext: input.conversationContext,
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

function assetMeta(asset: Record<string, unknown>) {
  const validation = asRecord(asset.validationJson);
  const kind = str(asset.kind, 20) || "photo";
  return {
    kind,
    filename: str(asset.filename, 180),
    description: typeof validation.description === "string" ? validation.description : null,
    caption: typeof validation.caption === "string" ? validation.caption : null,
    role: typeof validation.role === "string" ? validation.role : kind === "logo" ? "logo" : kind === "video" ? "video" : "gallery",
  };
}

async function reviseProjectInternal(
  db: PrismaClient,
  project: Record<string, unknown>,
  params: {
    instruction: string;
    artDirection?: string | null;
    signatureMoment?: string | null;
    tier?: string | null;
    defaultTheme?: string | null;
    assetIds?: string[];
    chatMode?: boolean;
  },
  userId: string,
) {
  const workspaceId = str(project.workspaceId, 80);
  const id = str(project.id, 80);
  const brief = asRecord(project.briefJson);
  const business = str(brief.business, 160) || str(project.business, 160);
  const category = str(brief.category, 120) || (project.category != null ? str(project.category, 120) : null) || null;
  const city = str(brief.city, 120) || (project.city != null ? str(project.city, 120) : null) || null;
  const summary = str(brief.summary, 400);
  const findings = (Array.isArray(brief.findings) ? brief.findings : []).map((v) => str(v, 240)).filter(Boolean).slice(0, 6);
  const evidence = (Array.isArray(brief.evidence) ? brief.evidence : []).map((v) => str(v, 280)).filter(Boolean).slice(0, 5);
  const email = str(brief.email, 160) || null;
  const phone = str(brief.phone, 60) || null;
  const website = str(brief.website, 300) || null;
  const briefNotes = str(brief.notes, 1000) || null;
  const briefMood = str(brief.mood, 120) || null;
  const briefAudience = Array.isArray(brief.audience) ? brief.audience.map((v) => str(v, 120)).filter(Boolean).slice(0, 12) : [];
  const briefServices = Array.isArray(brief.services) ? brief.services.map((v) => str(v, 120)).filter(Boolean).slice(0, 12) : [];
  const briefTags = Array.isArray(brief.tags) ? brief.tags.map((v) => str(v, 120)).filter(Boolean).slice(0, 12) : [];
  const briefHighlights = Array.isArray(brief.highlights) ? brief.highlights.map((v) => str(v, 120)).filter(Boolean).slice(0, 6) : [];

  const previousTokensForHints = asRecord(project.tokensJson);
  const hints = params.chatMode
    ? inferRevisionHints(params.instruction, {
        artDirection: str(project.artDirection, 60),
        signatureMoment: str(project.signatureMoment, 60),
        tier: str(project.tier, 30),
        defaultTheme: str(brief.themeDefault, 10) || str(previousTokensForHints.defaultTheme, 10),
      })
    : { applied: [] as string[] };

  const requestedDirection = params.artDirection || hints.artDirection || str(project.artDirection, 60);
  const requestedMoment = params.signatureMoment || hints.signatureMoment || str(project.signatureMoment, 60);
  const directionKey = isArtDirectionKey(requestedDirection) ? requestedDirection : str(project.artDirection, 60);
  const momentKey = isSignatureMomentKey(requestedMoment) ? requestedMoment : str(project.signatureMoment, 60);
  if (!isArtDirectionKey(directionKey) || !isSignatureMomentKey(momentKey)) throw new Error("invalid_direction");
  const requestedTier = params.tier || hints.tier || str(project.tier, 30);
  const tier = requestedTier === "flagship" ? "flagship" : "signature";
  const direction = ART_DIRECTIONS[directionKey]!;
  const previousTokens = asRecord(project.tokensJson);
  const prevTheme = str(brief.themeDefault, 10) || str(previousTokens.defaultTheme, 10);
  const requestedTheme = str(params.defaultTheme, 10) || ("defaultTheme" in hints ? hints.defaultTheme ?? "" : "");
  const themeDefault: "paper" | "dark" = requestedTheme === "dark" || requestedTheme === "paper"
    ? requestedTheme
    : prevTheme === "dark" || prevTheme === "paper"
      ? prevTheme
      : direction.defaultTheme === "dark" ? "dark" : "paper";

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

  const prevFeedback = asRecord(project.feedbackJson);
  const priorConversation = readConversation(prevFeedback, 10).map((message) => ({ role: message.role, content: message.content }));
  const selectedAssetIds = (params.assetIds ?? []).map((value) => str(value, 80)).filter(Boolean).slice(0, 12);
  let assetRows = selectedAssetIds.length
    ? await db.conceptAsset.findMany({ where: { workspaceId, kind: { in: ["logo", "photo", "brand", "video", "generated"] }, id: { in: selectedAssetIds } }, orderBy: { createdAt: "asc" }, take: 12 })
    : await db.conceptAsset.findMany({ where: { workspaceId, kind: { in: ["logo", "photo", "brand", "video", "generated"] }, projectId: id }, orderBy: { createdAt: "asc" }, take: 12 });
  if (!assetRows.length && project.leadId) {
    assetRows = await db.conceptAsset.findMany({ where: { workspaceId, kind: { in: ["logo", "photo", "brand", "video", "generated"] }, leadId: String(project.leadId) }, orderBy: { createdAt: "asc" }, take: 12 });
  }
  const assetRank = (asset: (typeof assetRows)[number]) => {
    const meta = assetMeta(asset as unknown as Record<string, unknown>);
    if (asset.kind === "logo") return 0;
    if (asset.kind === "brand") return 1;
    if (meta.role === "hero") return 2;
    if (asset.kind === "video") return 3;
    return 4;
  };
  const orderedAssets = [...assetRows].sort((a, b) => assetRank(a) - assetRank(b) || a.createdAt.getTime() - b.createdAt.getTime());
  const previewAssets = orderedAssets.slice(0, 8).map((asset) => {
    const meta = assetMeta(asset as unknown as Record<string, unknown>);
    return {
      id: asset.id,
      ...meta,
      width: asset.width,
      height: asset.height,
      dataUrl: `data:${asset.mimeType || "image/webp"};base64,${Buffer.from(asset.data).toString("base64")}`,
    };
  });
  const assetPromptMeta = previewAssets.map((asset) => ({
    kind: asset.kind,
    filename: asset.filename,
    description: asset.description,
    caption: asset.caption,
    role: asset.role,
  }));

  const profile = await loadProfile(db, workspaceId).catch(() => null);
  const generated = await generateConceptCopy({
    business, category, city, summary, findings, evidence,
    tone: profile?.tone ?? [], bannedClaims: profile?.bannedClaims ?? [],
    directionLabel: direction.label, directionMood: direction.mood,
    briefNotes,
    mood: briefMood,
    audience: briefAudience,
    services: briefServices,
    tags: briefTags,
    highlights: briefHighlights,
    assets: assetPromptMeta,
    conversationContext: priorConversation,
    route: route as ModelSelection,
    previousCopy,
    revisionInstruction: params.instruction,
  });
  const copy = generated.copy;
  const routeUsed: ModelSelection = {
    ...generated.routeUsed,
    notes: `${generated.routeUsed.notes} Revised with owner instruction (${generated.status}).`,
  };

  const snapshot = await snapshotConceptProject(db, project, {
    reason: params.chatMode ? "before_chat_revision" : "before_revision",
    instruction: params.instruction,
    createdBy: userId,
  });

  const html = buildConceptPreviewHtml({
    business, category, city, email, phone, website, direction, momentKey, copy,
    conceptLabel: params.chatMode ? "Concept preview · revised in chat" : "Concept preview · revised",
    tier,
    assets: previewAssets,
    highlights: briefHighlights.length ? briefHighlights : null,
    mood: briefMood,
    defaultTheme: themeDefault,
  });
  const qa = inspectConceptPreview(html, copy, momentKey, { tier, assetCount: previewAssets.length });
  const storyboard = {
    order: [
      "hero",
      ...(briefHighlights.length && momentKey !== "cinematic_reveal" ? ["highlights_band"] : []),
      "quick_actions", "facts_strip", "statement", "services", "experience", "approach", "gallery", "faq", "editorial_band",
      ...(email || phone ? ["enquiry_builder"] : []),
      "contact", "footer",
    ],
    sectionLibrary: SECTION_LIBRARY.map((s) => s.key),
    signatureMoment: momentKey,
    signatureMomentLabel: SIGNATURE_MOMENTS[momentKey]!.label,
    generativeArt: true,
    ambientSound: tier === "flagship",
    defaultTheme: themeDefault,
    highlights: briefHighlights,
    mood: briefMood,
    assets: previewAssets.map((a) => ({ id: a.id, kind: a.kind, filename: a.filename, role: a.role, description: a.description, caption: a.caption })),
    hero: { headline: copy.headline, headlineAccent: copy.headlineAccent, subheadline: copy.subheadline, cta: copy.primaryCta },
    services: copy.services,
    approach: copy.approach,
    direction: directionKey,
    layout: { heroAlign: direction.hero.align, reveal: direction.motion.reveal, pace: direction.motion.pace, cards: copy.services.length, steps: copy.approach.length },
  };
  const tokens = {
    direction: directionKey,
    defaultTheme: themeDefault,
    themes: { paper: direction.palette, dark: direction.darkPalette },
    fonts: { display: direction.fonts.display, body: direction.fonts.body, mono: direction.fonts.mono ?? null },
    palette: direction.palette, shape: direction.shape, motion: direction.motion, motifs: direction.motifs,
    qualityBenchmarks: QUALITY_BENCHMARKS.map((benchmark) => ({ label: benchmark.label, url: benchmark.url })),
  };
  const revisionCount = Number(prevFeedback.revisionCount ?? 0) + 1;
  const assistantReply = describeRevisionReply({
    status: generated.status,
    hints,
    directionLabel: direction.label,
    momentLabel: SIGNATURE_MOMENTS[momentKey]!.label,
    snapshotVersion: snapshot.version,
    revisionCount,
  });
  const nowIso = new Date().toISOString();
  const userMessage: ConceptChatMessage = { role: "user", content: params.instruction.slice(0, 1200), at: nowIso };
  const assistantMessage: ConceptChatMessage = {
    role: "assistant",
    content: assistantReply,
    at: nowIso,
    meta: { direction: directionKey, moment: momentKey, tier, themeDefault, snapshotVersion: snapshot.version, copyGenerationStatus: generated.status },
  };
  const conversation = appendConversation(prevFeedback, [userMessage, assistantMessage]);
  const nextFeedback = {
    ...prevFeedback,
    lastRevisionInstruction: params.instruction,
    lastRevisedAt: nowIso,
    revisionCount,
    lastChatReply: assistantReply,
    conversation,
  };
  const nextBrief = { ...brief, themeDefault };
  const updated = await db.conceptProject.update({
    where: { id },
    data: {
      business, category, city,
      title: `${business} - ${copy.headline} ${copy.headlineAccent}`.replace(/\s+/g, " ").trim(),
      artDirection: directionKey, signatureMoment: momentKey, tier,
      status: "draft", shareStatus: "not_shared", approvedAt: null, approvedBy: null,
      shareTokenHash: null, shareTokenIssuedAt: null, shareTokenExpiresAt: null,
      briefJson: nextBrief as never,
      copyJson: copy as never,
      storyboardJson: storyboard as never,
      tokensJson: tokens as never,
      modelRoutingJson: {
        ...routing,
        tasks: { ...tasks, "concept.copy": routeUsed },
        revision: {
          instruction: params.instruction,
          directionKey, momentKey, tier, themeDefault,
          mode: params.chatMode ? "chat" : "form",
          generatedAt: nowIso,
          snapshotVersion: snapshot.version,
        },
      } as never,
      qaJson: qa as never,
      feedbackJson: nextFeedback as never,
      previewHtml: html,
    },
  });
  if (previewAssets.length) {
    await db.conceptAsset.updateMany({
      where: { workspaceId, id: { in: previewAssets.map((a) => a.id) } },
      data: { projectId: id },
    }).catch(() => null);
  }
  return { updated, snapshot, generated, routeUsed, directionKey, momentKey, tier, themeDefault, conversation, assistantReply, hints };
}

export function conceptRoutes(app: FastifyInstance, db: PrismaClient): void {
  /** Upload + validate a client image asset (logo/photo/brand) for previews. */
  app.post("/v1/concepts/assets", { bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    // Social Studio media is stored in the same table with kind "social" and
    // filtered out of Concept Studio listings below.
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const kindRaw = str(body.kind, 20).toLowerCase() || "photo";
    const kind = ["logo", "photo", "brand", "video"].includes(kindRaw) ? kindRaw : "photo";
    const description = str(body.description, 300);
    const caption = str(body.caption, 160);
    const roleRaw = str(body.role, 30).toLowerCase();
    const role = ["hero", "gallery", "logo", "brand", "video", "photo", "team", "product", "space", "before_after", "other"].includes(roleRaw)
      ? roleRaw
      : kind;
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
      const validation = {
        ok: true, kind: "video", format: prepared.format, width: null, height: null, sizeBytes: prepared.bytes, warnings: prepared.warnings,
        role, ...(description ? { description } : {}), ...(caption ? { caption } : {}),
      };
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
    const validation = {
      ok: true, kind, width: prepared.width, height: prepared.height, originalWidth: prepared.originalWidth, originalHeight: prepared.originalHeight, format: prepared.format, warnings,
      role, ...(description ? { description } : {}), ...(caption ? { caption } : {}),
    };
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
      where: { workspaceId, kind: { in: ["logo", "photo", "brand", "video", "generated"] }, ...(leadId ? { leadId } : {}), ...(projectId ? { projectId } : {}) },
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

  /** Update an asset's creative metadata (role, description/caption) without re-uploading. */
  app.patch("/v1/concepts/assets/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptAsset.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "asset_not_found" });
    const existing = typeof row.validationJson === "object" && row.validationJson !== null && !Array.isArray(row.validationJson)
      ? (row.validationJson as Record<string, unknown>)
      : {};
    const next: Record<string, unknown> = { ...existing };
    if (body.description !== undefined) {
      const value = str(body.description, 300);
      if (value) next.description = value; else delete next.description;
    }
    if (body.caption !== undefined) {
      const value = str(body.caption, 160);
      if (value) next.caption = value; else delete next.caption;
    }
    if (body.role !== undefined) {
      const roleRaw = str(body.role, 30).toLowerCase();
      const role = ["hero", "gallery", "logo", "brand", "video", "photo", "team", "product", "space", "before_after", "other"].includes(roleRaw) ? roleRaw : row.kind;
      next.role = role;
    }
    const updated = await db.conceptAsset.update({
      where: { id },
      data: { validationJson: next as never },
      select: { id: true, leadId: true, projectId: true, kind: true, filename: true, mimeType: true, sizeBytes: true, width: true, height: true, validationJson: true, createdAt: true },
    });
    return reply.send({ asset: updated });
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
        approvedAt: true, approvedBy: true, briefJson: true, copyJson: true, storyboardJson: true, tokensJson: true,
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
    const cardRef = str(body.cardId, 100) || str(body.reconCardId, 100);
    let business = str(body.business, 160);
    let category = str(body.category, 100) || null;
    let city = str(body.city, 100) || null;
    let email = str(body.email, 160) || null;
    let phone = str(body.phone, 60) || null;
    let website = str(body.website, 300) || null;
    let summary = "";
    let sourceType: "lead" | "candidate" | "custom" = leadId ? "lead" : cardRef ? "candidate" : "custom";
    let sourceCardId: string | null = null;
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
    } else if (cardRef) {
      const cardRow = await db.reconCard.findFirst({
        where: { workspaceId, OR: [{ id: cardRef }, { cardId: cardRef }] },
      });
      if (!cardRow) return reply.status(404).send({ error: "card_not_found" });
      const card = asRecord(cardRow.cardJson);
      const identity = asRecord(card.identity);
      const contacts = asArray(card.contacts).map(asRecord);
      business = business || str(identity.name, 160) || cardRow.name;
      category = category || cardRow.categoryGroup || str(identity.category, 100) || null;
      city = city || cardRow.area || str(identity.area, 100) || null;
      const emailCandidate = asArray(identity.emails).map((v) => str(v, 160)).find(Boolean)
        ?? str(contacts.find((contact) => str(contact.type) === "email")?.value, 160);
      const phoneValue = asRecord(identity.phone);
      const phoneCandidate = str(phoneValue.e164, 60) || str(phoneValue.raw, 60)
        || str(contacts.find((contact) => str(contact.type) === "phone")?.value, 60);
      const websiteCandidate = str(identity.website, 300) || asArray(identity.websites).map((v) => str(v, 300)).find(Boolean) || "";
      email = email || emailCandidate || null;
      phone = phone || phoneCandidate || null;
      website = website || websiteCandidate || null;
      summary = summary || str(card.summary, 400) || cardRow.summary || "";
      sourceCardId = cardRow.cardId;
      sourceType = "candidate";
      for (const f of asArray(card.findings).map(asRecord)) {
        const t = str(f.plainImpact, 240) || str(f.title, 160) || str(f.claim, 240);
        if (t) findings.push(t);
      }
      for (const e of asArray(card.evidence).map(asRecord)) {
        const t = str(e.claim, 280);
        if (t) evidence.push(t);
      }
    }
    if (!business) return reply.status(400).send({ error: "leadId, cardId or business required", hint: "Choose a lead/candidate or enter a business name to build a custom concept." });
    if (!summary) summary = str(briefInput.summary, 400) || str(body.summary, 400) || str(body.description, 400) || str(briefInput.notes, 400);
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
    const briefTags = briefList(briefInput.tags ?? body.tags);
    const briefKeywords = briefList(briefInput.keywords);
    const briefNotes = str(briefInput.notes, 1000) || str(body.notes, 1000) || null;
    const briefMood = str(briefInput.mood, 120) || str(body.mood, 120) || null;
    const briefHighlights = briefList(briefInput.highlights ?? body.highlights, 6, 120) ?? [];
    const requestedDefaultTheme = str(body.defaultTheme ?? body.themeDefault, 10).toLowerCase();
    const selectedAssetIds = asArray(body.assetIds).map((v) => str(v, 80)).filter(Boolean).slice(0, 12);
    const assetRows = selectedAssetIds.length
      ? await db.conceptAsset.findMany({ where: { workspaceId, kind: { in: ["logo", "photo", "brand", "video", "generated"] }, id: { in: selectedAssetIds } }, orderBy: { createdAt: "asc" }, take: 12 })
      : leadId
        ? await db.conceptAsset.findMany({ where: { workspaceId, kind: { in: ["logo", "photo", "brand", "video", "generated"] }, leadId }, orderBy: { createdAt: "asc" }, take: 12 })
        : [];
    const assetMetaOf = (asset: (typeof assetRows)[number]) => {
      const validation = asRecord(asset.validationJson);
      return {
        kind: asset.kind,
        filename: asset.filename,
        description: typeof validation.description === "string" ? validation.description : null,
        caption: typeof validation.caption === "string" ? validation.caption : null,
        role: typeof validation.role === "string" ? validation.role : asset.kind === "logo" ? "logo" : asset.kind === "video" ? "video" : "gallery",
      };
    };
    const assetRank = (asset: (typeof assetRows)[number]) => {
      const meta = assetMetaOf(asset);
      if (asset.kind === "logo") return 0;
      if (asset.kind === "brand") return 1;
      if (meta.role === "hero") return 2;
      if (asset.kind === "video") return 3;
      return 4;
    };
    const orderedAssets = [...assetRows].sort((a, b) => assetRank(a) - assetRank(b) || a.createdAt.getTime() - b.createdAt.getTime());
    const previewAssets = orderedAssets.slice(0, 8).map((a) => ({
      id: a.id,
      ...assetMetaOf(a),
      width: a.width,
      height: a.height,
      dataUrl: `data:${a.mimeType || "image/webp"};base64,${Buffer.from(a.data).toString("base64")}`,
    }));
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

    const themeDefault: "paper" | "dark" = requestedDefaultTheme === "dark" || requestedDefaultTheme === "paper"
      ? requestedDefaultTheme
      : direction.defaultTheme === "dark" ? "dark" : "paper";
    const profile = await loadProfile(db, workspaceId).catch(() => null);
    const assetPromptMeta = previewAssets.map((asset) => ({
      kind: asset.kind,
      filename: asset.filename,
      description: asset.description,
      caption: asset.caption,
      role: asset.role,
    }));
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
      briefNotes,
      mood: briefMood,
      ...(briefAudience ? { audience: briefAudience } : {}),
      ...(briefServices ? { services: briefServices } : {}),
      ...(briefTags ? { tags: briefTags } : {}),
      ...(briefHighlights.length ? { highlights: briefHighlights } : {}),
      assets: assetPromptMeta,
      route: routing["concept.copy"]!,
    });
    routing["concept.copy"] = generated.routeUsed;
    routing["concept.copy"] = {
      ...generated.routeUsed,
      notes: `${generated.routeUsed.notes} Copy generation status: ${generated.status}.`,
    };
    const copy = generated.copy;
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
      highlights: briefHighlights.length ? briefHighlights : null,
      mood: briefMood,
      defaultTheme: themeDefault,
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
      order: [
        "hero",
        ...(briefHighlights.length && choice.moment !== "cinematic_reveal" ? ["highlights_band"] : []),
        "quick_actions", "facts_strip", "statement", "services", "experience", "approach", "gallery", "faq", "editorial_band",
        ...(email || phone ? ["enquiry_builder"] : []),
        "contact", "footer",
      ],
      sectionLibrary: SECTION_LIBRARY.map((s) => s.key),
      signatureMoment: choice.moment,
      signatureMomentLabel: SIGNATURE_MOMENTS[choice.moment]!.label,
      generativeArt: true,
      ambientSound: requestedTier === "flagship",
      defaultTheme: themeDefault,
      highlights: briefHighlights,
      mood: briefMood,
      assets: previewAssets.map((a) => ({ id: a.id, kind: a.kind, filename: a.filename, role: a.role, description: a.description, caption: a.caption })),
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
      defaultTheme: themeDefault,
      themes: { paper: direction.palette, dark: direction.darkPalette },
      fonts: { display: direction.fonts.display, body: direction.fonts.body, mono: direction.fonts.mono ?? null },
      palette: direction.palette,
      shape: direction.shape,
      motion: direction.motion,
      motifs: direction.motifs,
      qualityBenchmarks: QUALITY_BENCHMARKS.map((benchmark) => ({ label: benchmark.label, url: benchmark.url })),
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
          sourceType,
          cardId: sourceCardId,
          business, category, city, email, phone, website, summary,
          findings: findings.slice(0, 6), evidence: evidence.slice(0, 5),
          audience: briefAudience,
          services: briefServices,
          tags: briefTags,
          notes: briefNotes,
          mood: briefMood,
          highlights: briefHighlights,
          themeDefault,
          assets: previewAssets.map((a) => ({ id: a.id, kind: a.kind, filename: a.filename, width: a.width, height: a.height, role: a.role, description: a.description, caption: a.caption })),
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
    await recordGrowthEvent(db, workspaceId, {
      type: "concept_shared",
      source: "concept_share_link",
      medium: "client_preview",
      path: `/client/concept/${token.slice(0, 8)}…`,
      metadata: { conceptId: id, business: row.business },
    }).catch(() => null);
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

  /** Revise via the structured form (kept for compatibility). Creates a new unapproved draft. */
  app.post("/v1/concepts/projects/:id/revise", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const project = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!project) return reply.status(404).send({ error: "concept_not_found" });
    const instruction = str(body.instruction, 1200);
    if (!instruction) return reply.status(400).send({ error: "instruction_required", hint: "Describe what to change, e.g. shorter hero, warmer tone, different section order." });
    try {
      const result = await reviseProjectInternal(db, project as unknown as Record<string, unknown>, {
        instruction,
        artDirection: str(body.artDirection, 60) || null,
        signatureMoment: str(body.signatureMoment, 60) || null,
        tier: str(body.tier, 30) || null,
        defaultTheme: str(body.defaultTheme ?? body.themeDefault, 10) || null,
        assetIds: asArray(body.assetIds).map((v) => str(v, 80)).filter(Boolean),
      }, (req as unknown as { user?: { userId?: string } }).user?.userId ?? "owner");
      return reply.send({
        project: compactProject(result.updated as unknown as Record<string, unknown>),
        revision: compactRevision(result.snapshot as unknown as Record<string, unknown>),
        copyGenerationStatus: result.generated.status,
        reply: result.assistantReply,
        conversation: result.conversation,
        note: "Revised concept saved as a new draft. Owner approval is required again before sharing; nothing was auto-sent.",
      });
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      if (message === "invalid_direction") return reply.status(400).send({ error: "invalid_direction" });
      return reply.status(500).send({ error: "revision_failed", detail: message.slice(0, 200) });
    }
  });

  /** Conversation-driven revision: talk to the studio to refine copy, direction, moment, tier and theme. */
  app.post("/v1/concepts/projects/:id/chat", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const project = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!project) return reply.status(404).send({ error: "concept_not_found" });
    const message = str(body.message ?? body.instruction, 1200);
    if (!message) return reply.status(400).send({ error: "message_required", hint: "Tell the studio what to change, e.g. 'Make it more cinematic and warmer'." });
    try {
      const result = await reviseProjectInternal(db, project as unknown as Record<string, unknown>, {
        instruction: message,
        artDirection: str(body.artDirection, 60) || null,
        signatureMoment: str(body.signatureMoment, 60) || null,
        tier: str(body.tier, 30) || null,
        defaultTheme: str(body.defaultTheme ?? body.themeDefault, 10) || null,
        assetIds: asArray(body.assetIds).map((v) => str(v, 80)).filter(Boolean),
        chatMode: true,
      }, (req as unknown as { user?: { userId?: string } }).user?.userId ?? "owner");
      return reply.send({
        project: compactProject(result.updated as unknown as Record<string, unknown>),
        revision: compactRevision(result.snapshot as unknown as Record<string, unknown>),
        reply: result.assistantReply,
        conversation: result.conversation,
        copyGenerationStatus: result.generated.status,
        hints: result.hints,
        suggestions: REVISION_CHAT_SUGGESTIONS,
        note: "Chat revision saved as a new unapproved draft. Preview it and approve again before sharing.",
      });
    } catch (error) {
      const detail = String((error as Error)?.message ?? error);
      if (detail === "invalid_direction") return reply.status(400).send({ error: "invalid_direction" });
      return reply.status(500).send({ error: "revision_failed", detail: detail.slice(0, 200) });
    }
  });

  /** Export the entire project package (.zip), standalone HTML, or a JSON file manifest. */
  app.get("/v1/concepts/projects/:id/export", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const project = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!project) return reply.status(404).send({ error: "concept_not_found" });
    const format = str(queryOf(req).format, 12).toLowerCase() || "zip";
    const baseName = (str(project.business, 80) || "concept").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "concept";
    if (format === "html") {
      return reply
        .header("content-type", "text/html; charset=utf-8")
        .header("content-disposition", `attachment; filename="${baseName}-concept.html"`)
        .header("cache-control", "no-store")
        .send(String(project.previewHtml ?? ""));
    }
    const assets = await db.conceptAsset.findMany({ where: { workspaceId, projectId: id }, orderBy: { createdAt: "asc" }, take: 40 });
    const revisions = await db.conceptRevision.findMany({ where: { workspaceId, projectId: id }, orderBy: { version: "asc" }, take: 20 });
    const exportInput = {
      project: project as unknown as Record<string, unknown>,
      assets: assets.map((asset) => ({ ...asset, data: Buffer.from(asset.data) })),
      revisions: revisions.map((revision) => ({ ...revision })),
    };
    if (format === "files") {
      const built = buildProjectExportFiles(exportInput);
      return reply.send({
        filename: built.filename,
        files: built.files.map((file) => ({
          name: file.name,
          size: Buffer.isBuffer(file.data) ? file.data.length : Buffer.byteLength(file.data),
        })),
      });
    }
    const built = buildProjectExportZip(exportInput);
    return reply
      .header("content-type", "application/zip")
      .header("content-disposition", `attachment; filename="${baseName}-concept.zip"`)
      .header("cache-control", "no-store")
      .send(built.zip);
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

  /** Owner quick-edit of approved copy and contact facts. Rebuilds preview deterministically. */
  app.patch("/v1/concepts/projects/:id/copy", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "concept_not_found" });
    const currentCopy = parseConceptCopy(row.copyJson);
    if (!currentCopy) return reply.status(500).send({ error: "copy_unavailable" });
    const patch = asRecord(body.copy);
    const merged: ConceptCopy = { ...currentCopy };
    const stringFields = [
      "eyebrow", "headline", "headlineAccent", "subheadline", "primaryCta", "secondaryCta",
      "statementTitle", "statementBody", "servicesTitle", "servicesIntro",
      "approachTitle", "approachIntro", "closingTitle", "closingBody",
    ] as const;
    for (const field of stringFields) {
      if (typeof patch[field] === "string") {
        (merged as unknown as Record<string, string>)[field] = str(patch[field], field === "statementBody" ? 700 : 400);
      }
    }
    const listPatch = (raw: unknown, max: number): Array<{ title: string; body: string }> | null => {
      if (!Array.isArray(raw)) return null;
      return raw.slice(0, max).map((item) => {
        const entry = asRecord(item);
        return { title: str(entry.title, 120), body: str(entry.body, 400) };
      });
    };
    const servicesPatch = listPatch(patch.services, 4);
    if (servicesPatch) merged.services = servicesPatch;
    const approachPatch = listPatch(patch.approach, 4);
    if (approachPatch) merged.approach = approachPatch;
    const valid = validateConceptCopy(merged);
    if (!valid.ok) {
      return reply.status(422).send({ error: "copy_invalid", reason: valid.reason, hint: "Keep the headline, subheadline, at least three services and three approach steps; no prices, guarantees or placeholder brackets." });
    }
    const briefPatch = asRecord(body.brief);
    const brief = { ...asRecord(row.briefJson) };
    for (const field of ["business", "category", "city", "email", "phone", "website"] as const) {
      if (typeof briefPatch[field] === "string") brief[field] = str(briefPatch[field], field === "website" ? 300 : field === "business" ? 160 : 160);
    }
    const rendered = await renderProjectHtml({ db, project: { ...(row as unknown as Record<string, unknown>), briefJson: brief }, copy: merged });
    const feedback = asRecord(row.feedbackJson);
    const now = new Date().toISOString();
    const site = readSiteState(feedback);
    const nextFeedback = {
      ...feedback,
      ...(site ? { site: { ...site, updatedAt: now } } : {}),
      copyEditedAt: now,
    };
    const updated = await db.conceptProject.update({
      where: { id: row.id },
      data: {
        business: str(brief.business, 160) || row.business,
        category: str(brief.category, 120) || null,
        city: str(brief.city, 120) || null,
        title: `${str(brief.business, 160) || row.business} - ${merged.headline} ${merged.headlineAccent}`.replace(/\s+/g, " ").trim(),
        briefJson: brief as never,
        copyJson: merged as never,
        previewHtml: rendered.html,
        qaJson: rendered.qa as never,
        status: "draft",
        shareStatus: "not_shared",
        approvedAt: null,
        approvedBy: null,
        shareTokenHash: null,
        shareTokenIssuedAt: null,
        shareTokenExpiresAt: null,
        feedbackJson: nextFeedback as never,
      },
    });
    const nextSite = readSiteState(nextFeedback);
    return reply.send({
      project: compactProject(updated as unknown as Record<string, unknown>),
      qa: rendered.qa,
      site: nextSite && nextSite.status === "live" ? { ...nextSite, url: sitePublicUrl(nextSite.slug, env.publicUrl) } : nextSite,
      note: "Copy updated and preview rebuilt. The concept needs approval again before client sharing; a live published site reflects the new copy.",
    });
  });

  /** Publish an approved concept as a live page with a real enquiry form. */
  app.post("/v1/concepts/projects/:id/publish", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "concept_not_found" });
    if (row.status !== "approved" || row.shareStatus !== "approved_to_share") {
      return reply.status(409).send({ error: "not_approved", hint: "Approve the concept before publishing the live site." });
    }
    const existing = readSiteState(row.feedbackJson);
    const slug = existing && body.regenerate !== true ? existing.slug : newSiteSlug();
    const rendered = await renderProjectHtml({
      db,
      project: row as unknown as Record<string, unknown>,
      formEndpoint: `/sites/${slug}/enquiry`,
    });
    if (!rendered.qa.passed) {
      return reply.status(422).send({ error: "qa_failed", qa: rendered.qa, hint: "Fix the failing QA checks before publishing." });
    }
    const now = new Date().toISOString();
    const feedback = asRecord(row.feedbackJson);
    const site = {
      slug,
      status: "live" as const,
      publishedAt: existing?.slug === slug && existing.publishedAt ? existing.publishedAt : now,
      updatedAt: now,
    };
    const updated = await db.conceptProject.update({
      where: { id: row.id },
      data: { feedbackJson: { ...feedback, site } as never },
    });
    void pushWorkspaceNotification(db, workspaceId, {
      kind: "site_published",
      title: "Concept published live",
      detail: `${row.business} · ${sitePublicUrl(slug, env.publicUrl)}`,
      href: "concepts",
    });
    return reply.send({
      project: compactProject(updated as unknown as Record<string, unknown>),
      site: { ...site, url: sitePublicUrl(slug, env.publicUrl) },
      qa: rendered.qa,
      note: "Live page published. Enquiries from its form create leads in this workspace.",
    });
  });

  app.post("/v1/concepts/projects/:id/unpublish", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.conceptProject.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "concept_not_found" });
    const existing = readSiteState(row.feedbackJson);
    if (!existing) return reply.status(409).send({ error: "not_published" });
    const now = new Date().toISOString();
    const feedback = asRecord(row.feedbackJson);
    const site = { slug: existing.slug, status: "unpublished" as const, publishedAt: existing.publishedAt, updatedAt: now, unpublishedAt: now };
    const updated = await db.conceptProject.update({
      where: { id: row.id },
      data: { feedbackJson: { ...feedback, site } as never },
    });
    return reply.send({ project: compactProject(updated as unknown as Record<string, unknown>), site, note: "The live page is now unpublished." });
  });

  // -------------------------------------------------------------------------
  // Public live site + real enquiry form (outside /v1 so no auth cookie needed)
  // -------------------------------------------------------------------------

  app.get("/sites/:slug", async (req, reply) => {
    const slug = String((req.params as { slug?: string })?.slug ?? "").trim();
    if (!/^[A-Za-z0-9_-]{4,60}$/.test(slug)) return reply.status(404).type("text/html").send("<h1>Page not found</h1>");
    const row = await db.conceptProject.findFirst({
      where: { feedbackJson: { path: ["site", "slug"], equals: slug } } as never,
    }).catch(() => null);
    if (!row) return reply.status(404).type("text/html").send("<h1>Page not found</h1>");
    const site = readSiteState(row.feedbackJson);
    if (!site || site.status !== "live") return reply.status(404).type("text/html").send("<h1>This site is not published</h1>");
    const viewAttribution = attributionFromRequest({
      body: (req.query ?? {}) as Record<string, unknown>,
      referrer: typeof req.headers.referer === "string" ? req.headers.referer : null,
      path: `/sites/${slug}`,
      fallbackSource: "website",
    });
    await recordGrowthEvent(db, row.workspaceId, {
      type: "site_view",
      source: viewAttribution.source,
      medium: viewAttribution.medium,
      campaign: viewAttribution.campaign,
      content: viewAttribution.content,
      path: `/sites/${slug}`,
      metadata: { conceptId: row.id, referrer: viewAttribution.referrer },
    }).catch(() => null);
    try {
      const rendered = await renderProjectHtml({
        db,
        project: row as unknown as Record<string, unknown>,
        formEndpoint: `/sites/${slug}/enquiry`,
      });
      return reply.headers(liveSiteHeaders()).send(rendered.html);
    } catch {
      return reply.status(500).type("text/html").send("<h1>This site could not be rendered</h1>");
    }
  });

  app.get("/sites/:slug/sitemap.xml", async (req, reply) => {
    const slug = String((req.params as { slug?: string })?.slug ?? "").trim();
    if (!/^[A-Za-z0-9_-]{4,60}$/.test(slug)) return reply.status(404).type("text/plain").send("Not found");
    const row = await db.conceptProject.findFirst({
      where: { feedbackJson: { path: ["site", "slug"], equals: slug } } as never,
      select: { feedbackJson: true, updatedAt: true },
    }).catch(() => null);
    const site = row ? readSiteState(row.feedbackJson) : null;
    if (!row || !site || site.status !== "live") return reply.status(404).type("text/plain").send("Not found");
    const base = env.publicUrl.replace(/\/$/, "");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${base}/sites/${slug}</loc>\n    <lastmod>${(row.updatedAt instanceof Date ? row.updatedAt : new Date()).toISOString().slice(0, 10)}</lastmod>\n  </url>\n</urlset>\n`;
    return reply.header("content-type", "application/xml; charset=utf-8").header("cache-control", "no-store").send(xml);
  });

  app.get("/sites/:slug/robots.txt", async (req, reply) => {
    const slug = String((req.params as { slug?: string })?.slug ?? "").trim();
    if (!/^[A-Za-z0-9_-]{4,60}$/.test(slug)) return reply.status(404).type("text/plain").send("Not found");
    const row = await db.conceptProject.findFirst({
      where: { feedbackJson: { path: ["site", "slug"], equals: slug } } as never,
      select: { feedbackJson: true },
    }).catch(() => null);
    const site = row ? readSiteState(row.feedbackJson) : null;
    if (!row || !site || site.status !== "live") return reply.status(404).type("text/plain").send("Not found");
    const base = env.publicUrl.replace(/\/$/, "");
    return reply
      .header("content-type", "text/plain; charset=utf-8")
      .header("cache-control", "no-store")
      .send(`User-agent: *\nAllow: /\nSitemap: ${base}/sites/${slug}/sitemap.xml\n`);
  });

  app.post("/sites/:slug/enquiry", { bodyLimit: 64 * 1024 }, async (req, reply) => {
    const slug = String((req.params as { slug?: string })?.slug ?? "").trim();
    if (!/^[A-Za-z0-9_-]{4,60}$/.test(slug)) return reply.status(404).send({ ok: false, error: "site_not_found" });
    const body = bodyOf(req);
    if (str(body._hp, 200)) return reply.send({ ok: true, reference: enquiryReference() });
    const ip = String(req.ip ?? "unknown");
    const key = `site:${slug}:${ip}`;
    const now = Date.now();
    const seen = siteEnquiryHits.get(key);
    if (!seen || seen.resetAt < now) siteEnquiryHits.set(key, { count: 1, resetAt: now + 10 * 60 * 1000 });
    else {
      seen.count += 1;
      if (seen.count > 12) return reply.status(429).send({ ok: false, error: "rate_limited", message: "Too many enquiries. Please try again later." });
    }
    const name = str(body.name, 140);
    const contact = str(body.contact, 180);
    const service = str(body.service, 120);
    const message = str(body.message, 1500);
    if (name.length < 2 || !contact) {
      return reply.status(400).send({ ok: false, error: "invalid_enquiry", message: "Add your name and an email or phone number so the team can reply." });
    }
    const row = await db.conceptProject.findFirst({
      where: { feedbackJson: { path: ["site", "slug"], equals: slug } } as never,
    }).catch(() => null);
    if (!row) return reply.status(404).send({ ok: false, error: "site_not_found" });
    const site = readSiteState(row.feedbackJson);
    if (!site || site.status !== "live") return reply.status(404).send({ ok: false, error: "site_not_published" });
    const parsed = parseEnquiryContact(contact);
    const reference = enquiryReference();
    const brief = asRecord(row.briefJson);
    const attribution = attributionFromRequest({
      body,
      referrer: typeof req.headers.referer === "string" ? req.headers.referer : null,
      path: `/sites/${slug}`,
      fallbackSource: "website",
    });
    const noteParts = [
      `Website enquiry via ${row.business} (${reference})`,
      service ? `Interested in: ${service}` : "",
      message ? `Message: ${message}` : "",
      `Contact: ${contact}`,
    ].filter(Boolean);
    let enquiryLeadId: string | null = null;
    try {
      const createdLead = await db.deskLead.create({
        data: {
          workspaceId: row.workspaceId,
          business: name,
          category: service || row.category || null,
          area: row.city || null,
          source: "Website form",
          stage: "New",
          contactName: name,
          email: parsed.email || null,
          phone: parsed.phone || null,
          website: str(brief.website, 300) || null,
          notes: noteParts.join("\n"),
          qualificationJson: {
            websiteEnquiry: {
              reference, projectId: row.id, siteSlug: slug, siteBusiness: row.business,
              service: service || null, message: message || null, contact,
            },
            attribution,
          } as never,
        },
        select: { id: true },
      });
      enquiryLeadId = createdLead.id;
    } catch {
      return reply.status(503).send({ ok: false, error: "lead_save_failed", message: "Could not deliver the enquiry right now. Please try again or use email / WhatsApp." });
    }
    await recordGrowthEvent(db, row.workspaceId, {
      type: "enquiry",
      source: attribution.source,
      medium: attribution.medium,
      campaign: attribution.campaign,
      content: attribution.content,
      path: `/sites/${slug}`,
      leadId: enquiryLeadId,
      metadata: { reference, siteSlug: slug, service: service || null, referrer: attribution.referrer },
    }).catch(() => null);
    void pushWorkspaceNotification(db, row.workspaceId, {
      kind: "enquiry",
      title: `New website enquiry from ${name}`,
      detail: `${row.business}${service ? ` · ${service}` : ""} · ${contact}`,
      href: "pipeline",
    });
    return reply.status(201).send({ ok: true, reference });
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
