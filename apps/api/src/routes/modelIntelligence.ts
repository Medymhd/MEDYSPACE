/**
 * Model Intelligence routes: provider discovery, catalogue search, rankings and
 * evidence. Workspace users can inspect/trigger discovery; scheduled cron uses
 * the shared CRON_SECRET. Provider credentials are never returned or logged.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { env } from "../env.js";
import { constantTimeEqual } from "@app/security";
import { PROVIDER_DEFINITIONS, providerKeys, runProviderDiscovery } from "../modelIntelligence/providers.js";
import { recomputeRankings } from "../modelIntelligence/ranking.js";
import { selectBestFreeModel } from "../modelIntelligence/selector.js";
import { crawlModelWeightSpecs, KNOWN_MODEL_SPECS } from "../modelIntelligence/modelSpecs.js";
import { buildBenchmarkPlan, BENCHMARK_TASKS } from "../modelIntelligence/benchmarkPlan.js";
import { configuredProviderKeys } from "../modelIntelligence/providers.js";

type Json = Record<string, unknown>;
const FREE_TYPES = ["permanent_free_quota", "limited_free_tier", "trial_credits"];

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
function str(value: unknown, max = 200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function buildSearchWhere(query: Json, workspaceId: string) {
  void workspaceId;
  const where: Record<string, unknown> = { active: true };
  const provider = str(query.provider, 60);
  if (provider) where.providerKey = provider;
  if (query.freeOnly === "1" || query.freeOnly === "true") where.freeAccessType = { in: FREE_TYPES };
  if (query.openWeight === "1" || query.openWeight === "true") where.openWeight = true;
  const caps = str(query.capability, 40).toLowerCase();
  if (caps) where.capabilities = { has: caps };
  const q = str(query.q, 100);
  if (q) where.OR = [{ name: { contains: q, mode: "insensitive" } }, { modelId: { contains: q, mode: "insensitive" } }, { canonicalId: { contains: q, mode: "insensitive" } }, { family: { contains: q, mode: "insensitive" } }];
  return where;
}

async function buildOverview(db: PrismaClient, workspaceId: string, query: Json) {
  await recomputeRankings(db, workspaceId);
  const [providerRows, allActive, rankingRows, benchmarkRuns] = await Promise.all([
    db.aiProvider.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    db.aiModelEndpoint.findMany({ where: { active: true }, select: { providerKey: true, freeAccessType: true, openWeight: true, capabilities: true, status: true } }),
    db.modelRanking.findMany({ where: { workspaceId }, orderBy: [{ task: "asc" }, { rank: "asc" }], take: 500 }),
    db.modelBenchmarkRun.findMany({ where: { workspaceId }, orderBy: { startedAt: "desc" }, take: 50, select: { id: true, task: true, providerKey: true, modelId: true, suiteVersion: true, status: true, overallScore: true, latencyMs: true, criticalFailure: true, startedAt: true } }),
  ]);

  const counts = new Map<string, { models: number; free: number; permanentFree: number; limitedFree: number; trial: number; unknown: number; available: number }>();
  for (const ep of allActive) {
    const c = counts.get(ep.providerKey) ?? { models: 0, free: 0, permanentFree: 0, limitedFree: 0, trial: 0, unknown: 0, available: 0 };
    c.models += 1;
    if (FREE_TYPES.includes(ep.freeAccessType)) c.free += 1;
    if (ep.freeAccessType === "permanent_free_quota") c.permanentFree += 1;
    if (ep.freeAccessType === "limited_free_tier") c.limitedFree += 1;
    if (ep.freeAccessType === "trial_credits") c.trial += 1;
    if (ep.freeAccessType === "unknown") c.unknown += 1;
    if (ep.status === "available") c.available += 1;
    counts.set(ep.providerKey, c);
  }
  const providers = providerRows.map((p) => ({
    ...p,
    summary: counts.get(p.key) ?? { models: 0, free: 0, permanentFree: 0, limitedFree: 0, trial: 0, unknown: 0, available: 0 },
  }));

  const freeAccessModels = allActive.filter((m) => FREE_TYPES.includes(m.freeAccessType)).length;
  const qualifiedKeys = new Set(rankingRows.filter((r) => r.eligible && !r.provisional).map((r) => `${r.providerKey}::${r.modelId}`));
  const latestDiscovery = providerRows.reduce<Date | null>((latest, p) => {
    const d = p.lastDiscoveredAt ?? null;
    return d && (!latest || d > latest) ? d : latest;
  }, null);

  const where = buildSearchWhere(query, workspaceId);
  const rawLimit = Number(query.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 500) : 150;
  const rawOffset = Number(query.offset);
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0;
  const [models, modelTotal, weightedRows] = await Promise.all([
    db.aiModelEndpoint.findMany({ where: where as never, orderBy: [{ providerKey: "asc" }, { canonicalId: "asc" }, { modelId: "asc" }], take: limit, skip: offset }),
    db.aiModelEndpoint.count({ where: where as never }),
    db.aiModelEndpoint.findMany({
      where: { active: true, OR: [{ parametersTotal: { not: null } }, { weightSpecJson: { not: {} } }] },
      orderBy: [{ parametersTotal: "desc" }, { canonicalId: "asc" }, { providerKey: "asc" }],
      take: 300,
    }),
  ]);

  return {
    workspaceId,
    summary: {
      providers: providerRows.length,
      readyProviders: providerRows.filter((p) => p.status === "ready").length,
      needsCredentialsProviders: providerRows.filter((p) => p.status === "needs_credentials").length,
      configuredProviders: providerRows.filter((p) => p.configured).length,
      discoveredModels: allActive.length,
      activeEndpoints: allActive.filter((m) => m.status === "available").length,
      freeAccessModels,
      permanentFreeModels: allActive.filter((m) => m.freeAccessType === "permanent_free_quota").length,
      limitedFreeModels: allActive.filter((m) => m.freeAccessType === "limited_free_tier").length,
      trialCreditModels: allActive.filter((m) => m.freeAccessType === "trial_credits").length,
      unknownFreeAccessModels: allActive.filter((m) => m.freeAccessType === "unknown").length,
      paidOnlyModels: allActive.filter((m) => m.freeAccessType === "paid_only").length,
      openWeightModels: allActive.filter((m) => m.openWeight === true).length,
      weightedModels: new Set(weightedRows.map((r) => r.canonicalId)).size,
      benchmarkQualifiedModels: qualifiedKeys.size,
      rankings: rankingRows.length,
      lastDiscoveryAt: latestDiscovery ? latestDiscovery.toISOString() : null,
      freeAccessTypes: ["permanent_free_quota", "limited_free_tier", "trial_credits", "paid_only", "self_hosted", "unknown"],
      taskWeights: "Task-aware weights live in apps/api/src/modelIntelligence/ranking.ts",
    },
    providers,
    rankings: rankingRows,
    benchmarkRuns,
    weightedModels: weightedRows.map((row) => ({
      id: row.id,
      providerKey: row.providerKey,
      modelId: row.modelId,
      canonicalId: row.canonicalId,
      name: row.name,
      freeAccessType: row.freeAccessType,
      contextWindow: row.contextWindow,
      openWeight: row.openWeight,
      parametersTotal: row.parametersTotal,
      parametersActive: row.parametersActive,
      architecture: row.architecture,
      license: row.license,
      weightSourceUrl: row.weightSourceUrl,
      weightSpecJson: row.weightSpecJson,
      active: row.active,
    })),
    models: { total: modelTotal, limit, offset, items: models },
  };
}

export function modelIntelligenceRoutes(app: FastifyInstance, db: PrismaClient): void {
  app.get("/v1/model-intelligence/overview", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    return reply.send(await buildOverview(db, workspaceId, queryOf(req)));
  });

  /** Run automated discovery now (workspace user, scoped). */
  app.post("/v1/model-intelligence/discover", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const requested = Array.isArray(body.providers) ? body.providers.map((p) => str(p, 40)).filter(Boolean) : [];
    const result = await runProviderDiscovery(db, { providerKeys: requested.length ? requested : undefined });
    const rank = await recomputeRankings(db, workspaceId);
    return reply.send({ discovery: result, ranking: rank, ...(await buildOverview(db, workspaceId, {})) });
  });

  /** Crawl public model weight metadata (Hugging Face) and compare against official specs. */
  app.post("/v1/model-intelligence/weights/crawl", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const weights = await crawlModelWeightSpecs(db);
    const rank = await recomputeRankings(db, workspaceId);
    return reply.send({ weights, ranking: rank, ...(await buildOverview(db, workspaceId, {})) });
  });

  /** Curated weight + coding-evidence specs used by the crawler and comparison table. */
  app.get("/v1/model-intelligence/weights", async (_req, reply) => {
    return reply.send({ specs: KNOWN_MODEL_SPECS });
  });

  /** Quota-aware benchmark plan: which free endpoints are due/stale for each task. */
  app.get("/v1/model-intelligence/benchmark-plan", async (req, reply) => {
    const q = queryOf(req);
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const staleDays = Number.isFinite(Number(q.staleDays)) && Number(q.staleDays) > 0 ? Number(q.staleDays) : 7;
    const cooldownMinutes = Number.isFinite(Number(q.cooldownMinutes)) && Number(q.cooldownMinutes) >= 0 ? Number(q.cooldownMinutes) : 360;
    const requestedTasks = str(q.tasks, 200).split(",").map((t) => t.trim()).filter(Boolean);
    const tasks = requestedTasks.length ? requestedTasks : [...BENCHMARK_TASKS];
    const [endpoints, runs] = await Promise.all([
      db.aiModelEndpoint.findMany({
        where: { active: true },
        select: { providerKey: true, modelId: true, canonicalId: true, name: true, freeAccessType: true, capabilities: true, contextWindow: true, openWeight: true, status: true },
      }),
      db.modelBenchmarkRun.findMany({
        where: { workspaceId },
        orderBy: { startedAt: "desc" },
        take: 2000,
        select: { task: true, providerKey: true, modelId: true, status: true, startedAt: true, completedAt: true },
      }),
    ]);
    const supportedProviders = configuredProviderKeys();
    const plan = buildBenchmarkPlan(endpoints, runs, { staleDays, cooldownMinutes, supportedProviders, tasks });
    return reply.send({ workspaceId, supportedProviders, ...plan });
  });

  /** Pre-task scan: refresh stale catalogues if needed, then choose the best free model for the task. */
  app.post("/v1/model-intelligence/select", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const task = str(body.task, 80) || "concept.copy";
    const autoScan = body.autoScan !== false;
    const maxAgeMinutes = Number.isFinite(Number(body.maxAgeMinutes)) ? Math.max(1, Number(body.maxAgeMinutes)) : 60;
    const scanProviders = Array.isArray(body.providers) ? body.providers.map((p) => str(p, 40)).filter(Boolean) : undefined;
    const result = await selectBestFreeModel(db, workspaceId, { task, autoScan, maxAgeMinutes, scanProviders });
    return reply.send({
      ...result,
      note: result.selected
        ? `Best free ${result.task} candidate: ${result.selected.providerKey}/${result.selected.modelId} (${result.selected.evidence === "measured_ranking" ? "measured" : "catalogue-fit provisional"}, score ${result.selected.score}${result.selected.evidence === "catalogue_fit_unbenchmarked" ? "; not yet benchmarked" : ""}).`
        : "No explicitly free endpoint is available for the configured providers right now.",
    });
  });

  app.post("/v1/model-intelligence/rank", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const task = str(body.task, 80) || undefined;
    const result = await recomputeRankings(db, workspaceId, { task });
    return reply.send({ ranking: result, ...(await buildOverview(db, workspaceId, {})) });
  });

  /** Ingest benchmark evidence (used by the screenshot/benchmark laboratory). */
  app.post("/v1/model-intelligence/benchmark-runs", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const incoming = Array.isArray(body.runs) ? body.runs : [];
    if (!incoming.length || incoming.length > 200) return reply.status(400).send({ error: "runs array required (max 200)" });
    let saved = 0;
    for (const raw of incoming) {
      const run = typeof raw === "object" && raw !== null ? (raw as Json) : {};
      const task = str(run.task, 80) || "ui_ux";
      const providerKey = str(run.providerKey ?? run.provider, 60).toLowerCase();
      const modelId = str(run.modelId ?? run.model, 200);
      if (!providerKey || !modelId) continue;
      const scores = typeof run.scores === "object" && run.scores !== null ? (run.scores as Json) : {};
      const overall = Number(run.overallScore);
      await db.modelBenchmarkRun.create({
        data: {
          workspaceId, task, providerKey, modelId,
          suiteVersion: str(run.suiteVersion, 80) || "medyspace-ui-v1",
          status: str(run.status, 30) || "completed",
          scoresJson: scores as never,
          overallScore: Number.isFinite(overall) ? overall : null,
          latencyMs: Number.isFinite(Number(run.latencyMs)) ? Math.round(Number(run.latencyMs)) : null,
          criticalFailure: run.criticalFailure === true,
          error: str(run.error, 300) || null,
          metadataJson: (typeof run.metadata === "object" && run.metadata !== null ? run.metadata : {}) as never,
          completedAt: run.completedAt ? new Date(String(run.completedAt)) : new Date(),
        },
      });
      saved += 1;
    }
    if (!saved) return reply.status(400).send({ error: "no valid runs" });
    const rank = await recomputeRankings(db, workspaceId);
    return reply.status(201).send({ saved, ranking: rank });
  });

  /** Scheduled cron: discover global providers, recompute workspace rankings. */
  app.post("/v1/model-intelligence/cron", async (req, reply) => {
    if (!env.cronSecret) return reply.status(404).send({ error: "not_found" });
    const provided = req.headers["x-cron-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.cronSecret)) return reply.status(401).send({ error: "unauthorized" });
    const discovery = await runProviderDiscovery(db);
    let weights: Awaited<ReturnType<typeof crawlModelWeightSpecs>> | { error: string } | null = null;
    try {
      weights = await crawlModelWeightSpecs(db);
    } catch (error) {
      weights = { error: String((error as Error)?.message ?? error).slice(0, 200) };
    }
    const workspaces = new Set<string>();
    const [scoreWs, projectWs, runWs] = await Promise.all([
      db.conceptModelScore.findMany({ select: { workspaceId: true }, distinct: ["workspaceId"] }),
      db.conceptProject.findMany({ select: { workspaceId: true }, distinct: ["workspaceId"] }),
      db.modelBenchmarkRun.findMany({ select: { workspaceId: true }, distinct: ["workspaceId"] }),
    ]);
    for (const row of [...scoreWs, ...projectWs, ...runWs]) workspaces.add(row.workspaceId);
    if (env.intakeWorkspace) workspaces.add(env.intakeWorkspace);
    const rankings = [];
    for (const workspaceId of workspaces) rankings.push(await recomputeRankings(db, workspaceId));
    return reply.send({ ok: true, discovery, weights, rankings, scheduledProviders: providerKeys().length });
  });
}

export { PROVIDER_DEFINITIONS };
