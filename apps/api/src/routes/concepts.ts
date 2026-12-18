/**
 * Concept Studio routes: UI/UX model scoreboard, project-memory concepts,
 * grounded copy generation, real interactive previews, QA and owner approval.
 *
 * Nothing here sends anything to a lead. Approval only marks a concept as
 * approved-to-share; sharing remains a separate explicit action.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { completeWithChain, completeWithModel, configuredProviders, type ConfiguredProvider } from "../agents/composer.js";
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
  validateConceptCopy,
  type ConceptCopy,
} from "../concepts/previewBuilder.js";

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
  };
}

function parseCopyJson(raw: string): Partial<ConceptCopy> | null {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    return parsed as Partial<ConceptCopy>;
  } catch {
    return null;
  }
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

function cleanCopy(parsed: Partial<ConceptCopy>, fallback: ConceptCopy): ConceptCopy {
  const list = (input: unknown, fallbackList: Array<{ title: string; body: string }>) => {
    if (!Array.isArray(input) || input.length < 3) return fallbackList;
    return input.slice(0, 4).map((item, index) => {
      const obj = asRecord(item);
      return {
        title: str(obj.title, 90) || fallbackList[index]?.title || `0${index + 1}`,
        body: str(obj.body, 280) || fallbackList[index]?.body || "",
      };
    });
  };
  return {
    eyebrow: str(parsed.eyebrow, 90) || fallback.eyebrow,
    headline: str(parsed.headline, 90) || fallback.headline,
    headlineAccent: str(parsed.headlineAccent, 90) || fallback.headlineAccent,
    subheadline: str(parsed.subheadline, 320) || fallback.subheadline,
    primaryCta: str(parsed.primaryCta, 40) || fallback.primaryCta,
    secondaryCta: str(parsed.secondaryCta, 40) || fallback.secondaryCta,
    statementTitle: str(parsed.statementTitle, 220) || fallback.statementTitle,
    statementBody: str(parsed.statementBody, 420) || fallback.statementBody,
    servicesTitle: str(parsed.servicesTitle, 100) || fallback.servicesTitle,
    servicesIntro: str(parsed.servicesIntro, 240) || fallback.servicesIntro,
    services: list(parsed.services, fallback.services),
    approachTitle: str(parsed.approachTitle, 100) || fallback.approachTitle,
    approachIntro: str(parsed.approachIntro, 240) || fallback.approachIntro,
    approach: list(parsed.approach, fallback.approach),
    closingTitle: str(parsed.closingTitle, 90) || fallback.closingTitle,
    closingBody: str(parsed.closingBody, 280) || fallback.closingBody,
  };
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
}): Promise<{ copy: ConceptCopy; routeUsed: ModelSelection; status: "model" | "fallback_chain" | "fallback_deterministic"; error?: string }> {
  const fallback = buildFallbackCopy({ business: input.business, category: input.category, city: input.city });
  const system = [
    "You are a senior editorial web designer and copy director writing a homepage concept for a specific local business.",
    "Write about the CLIENT BUSINESS named in the user brief — never about the agency/tool writing the copy.",
    "Return strict JSON only matching this shape: eyebrow, headline, headlineAccent, subheadline, primaryCta, secondaryCta, statementTitle, statementBody, servicesTitle, servicesIntro, services [{title, body}] (3 items), approachTitle, approachIntro, approach [{title, body}] (3 items), closingTitle, closingBody.",
    "Ground every factual claim in the supplied business facts. Do not invent awards, years in business, review scores, client counts, guarantees, prices, percentages, certifications or named clients. Concept positioning can be aspirational and warm, but must stay honest and specific.",
    "No hype words (revolutionary, world-class, game-changing), no placeholders, no emoji, no markdown. Keep copy concise and human; short headline (3-8 words), accented second line (2-5 words), 1-2 sentence paragraphs.",
    input.tone.length ? `Workspace tone guidance: ${input.tone.join(" ")}.` : "Tone: natural, confident, warm, editorial, never salesy.",
    input.bannedClaims.length ? `Never make these claims: ${input.bannedClaims.join("; ")}.` : "",
    `Art direction: ${input.directionLabel} — ${input.directionMood}.`,
  ].filter(Boolean).join("\n");
  const user = [
    "CLIENT BUSINESS BRIEF",
    `Business: ${input.business}`,
    input.category ? `Category: ${input.category}` : "",
    input.city ? `City/area: ${input.city}` : "",
    input.summary ? `Summary: ${input.summary}` : "",
    input.findings.length ? `Observed needs/gaps (do not quote directly as claims):\n${input.findings.map((f) => `- ${f}`).join("\n")}` : "",
    input.evidence.length ? `Listing evidence:\n${input.evidence.map((e) => `- ${e}`).join("\n")}` : "",
    "Write the homepage concept copy as strict JSON.",
  ].filter(Boolean).join("\n");

  const tryParse = (text: string): ConceptCopy | null => {
    const parsed = parseCopyJson(text);
    if (!parsed) return null;
    const cleaned = cleanCopy(parsed, fallback);
    return validateConceptCopy(cleaned).ok ? cleaned : null;
  };

  if (input.route.provider && input.route.model) {
    try {
      const completion = await completeWithModel({
        provider: input.route.provider as ConfiguredProvider,
        model: input.route.model,
        system,
        user,
        temperature: 0.72,
        maxTokens: 1100,
      });
      const copy = tryParse(completion.text);
      if (copy) return { copy, routeUsed: input.route, status: "model" };
    } catch (error) {
      // Fall through to the configured chain / deterministic copy; keep the reason.
      input = { ...input };
      (input as { lastError?: string }).lastError = String((error as Error)?.message ?? error).slice(0, 160);
    }
  }
  try {
    const completion = await completeWithChain({ system, user, temperature: 0.72, maxTokens: 1100 });
    const chosen = input.route;
    const copy = tryParse(completion.text);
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
    return { copy: fallback, routeUsed: input.route, status: "fallback_deterministic", error: String((error as Error)?.message ?? error).slice(0, 160) };
  }
  return { copy: fallback, routeUsed: input.route, status: "fallback_deterministic" };
}

export function conceptRoutes(app: FastifyInstance, db: PrismaClient): void {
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
    const allowedProviders = new Set(["groq", "gemini", "openrouter"]);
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
    });
    const qa = inspectConceptPreview(html, copy, choice.moment);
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
      order: ["hero", "statement", "services", "approach", "editorial_band", "contact", "footer"],
      sectionLibrary: SECTION_LIBRARY.map((s) => s.key),
      signatureMoment: choice.moment,
      signatureMomentLabel: SIGNATURE_MOMENTS[choice.moment]!.label,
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
        } as never,
        storyboardJson: storyboard as never,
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
      .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
      .send(row.previewHtml);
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
