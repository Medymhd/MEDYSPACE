/**
 * Pre-task free model selector.
 *
 * Before a difficult task (or daily via the discovery cron), Desk can refresh
 * provider catalogues when data is stale, then rank explicitly-free endpoints
 * for the task. Measured rankings win when present; otherwise the candidate is
 * clearly labelled catalogue-fit/unbenchmarked.
 */
import type { PrismaClient } from "@prisma/client";
import { configuredProviders } from "../agents/composer.js";
import { runProviderDiscovery } from "./providers.js";
import { recomputeRankings } from "./ranking.js";

export const FREE_ACCESS_TYPES = ["permanent_free_quota", "limited_free_tier", "trial_credits"] as const;

export interface SelectableEndpoint {
  providerKey: string;
  modelId: string;
  name: string;
  freeAccessType: string;
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
  capabilities: string[];
  openWeight?: boolean | null;
  lastVerifiedAt?: Date | string | null;
}

export interface MeasuredRanking {
  providerKey: string;
  modelId: string;
  overallScore: number;
  confidenceLow: number;
  confidenceHigh: number;
  provisional: boolean;
  eligible: boolean;
  sampleCount: number;
}

export interface SelectedModelCandidate {
  providerKey: string;
  modelId: string;
  name: string;
  score: number;
  confidenceLow: number | null;
  confidenceHigh: number | null;
  provisional: boolean;
  evidence: "measured_ranking" | "catalogue_fit_unbenchmarked";
  freeAccessType: string;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  capabilities: string[];
  openWeight: boolean | null;
  reasons: string[];
}

const TASK_CAPABILITY_WEIGHTS: Record<string, Record<string, number>> = {
  "concept.copy": { reasoning: 14, tools: 8, structured_output: 8, vision: 14, long_context: 10 },
  ui_ux: { reasoning: 14, tools: 8, structured_output: 8, vision: 14, long_context: 10 },
  frontend: { reasoning: 14, tools: 8, structured_output: 8, vision: 14, long_context: 10 },
  vision: { vision: 30, reasoning: 12, structured_output: 8, long_context: 6 },
  coding: { reasoning: 18, tools: 10, structured_output: 10, long_context: 8 },
  agentic_coding: { reasoning: 20, tools: 14, structured_output: 10, long_context: 8 },
  reasoning: { reasoning: 25, tools: 8, structured_output: 8, long_context: 10 },
  general_chat: { reasoning: 10, tools: 8, structured_output: 5, long_context: 6 },
  long_context: { long_context: 28, reasoning: 10, structured_output: 6 },
};

/** Heuristic fit from verified catalogue metadata only (never claims measured quality). */
export function catalogueFitScore(endpoint: SelectableEndpoint, task: string): { score: number; reasons: string[] } {
  const weights = TASK_CAPABILITY_WEIGHTS[task] ?? TASK_CAPABILITY_WEIGHTS["concept.copy"]!;
  const caps = new Set((endpoint.capabilities ?? []).map((c) => c.toLowerCase()));
  let score = 34;
  const reasons: string[] = [];
  for (const [cap, weight] of Object.entries(weights)) {
    if (caps.has(cap)) {
      score += weight;
      reasons.push(`has ${cap}`);
    }
  }
  const ctx = Number(endpoint.contextWindow ?? 0);
  if (ctx >= 1_000_000) { score += 12; reasons.push("1M context"); }
  else if (ctx >= 250_000) { score += 8; reasons.push("256K+ context"); }
  else if (ctx >= 100_000) { score += 4; reasons.push("100K+ context"); }
  if (Number(endpoint.maxOutputTokens ?? 0) >= 100_000) { score += 4; reasons.push("large output budget"); }
  if (endpoint.openWeight === true) { score += 4; reasons.push("open weights"); }
  if (endpoint.freeAccessType === "permanent_free_quota") { score += 3; reasons.push("permanent free quota"); }
  else if (endpoint.freeAccessType === "trial_credits") { score -= 5; reasons.push("trial credits — expires/requires billing"); }
  else reasons.push("limited free tier — rate limited");
  if (endpoint.modelId.startsWith("~") || endpoint.modelId === "openrouter/free") {
    score -= 4;
    reasons.push("alias/router — non-pinned target");
  }
  // Tool-only constrained models are poor general/content generators.
  if (caps.has("tools") && !caps.has("reasoning") && !caps.has("vision") && !caps.has("structured_output")) {
    score -= 18;
    reasons.push("tool-oriented model; weak general generation fit");
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons };
}

export function rankFreeCandidates(
  endpoints: SelectableEndpoint[],
  task: string,
  opts: { measured?: MeasuredRanking[]; supportedProviders?: string[] } = {},
): SelectedModelCandidate[] {
  const supported = opts.supportedProviders ? new Set(opts.supportedProviders.map((p) => p.toLowerCase())) : null;
  const measured = new Map((opts.measured ?? []).filter((m) => m.eligible).map((m) => [`${m.providerKey}::${m.modelId}`, m]));
  const out: SelectedModelCandidate[] = [];
  for (const ep of endpoints) {
    if (!(FREE_ACCESS_TYPES as readonly string[]).includes(ep.freeAccessType)) continue;
    if (supported && !supported.has(ep.providerKey.toLowerCase())) continue;
    const fit = catalogueFitScore(ep, task);
    const rank = measured.get(`${ep.providerKey}::${ep.modelId}`);
    if (rank) {
      out.push({
        providerKey: ep.providerKey, modelId: ep.modelId, name: ep.name,
        score: Math.round(rank.overallScore * 10) / 10,
        confidenceLow: rank.confidenceLow, confidenceHigh: rank.confidenceHigh,
        provisional: rank.provisional, evidence: "measured_ranking",
        freeAccessType: ep.freeAccessType, contextWindow: ep.contextWindow ?? null, maxOutputTokens: ep.maxOutputTokens ?? null,
        capabilities: ep.capabilities ?? [], openWeight: ep.openWeight ?? null,
        reasons: [`measured ${task} score ${rank.overallScore} from ${rank.sampleCount} sample(s)`, ...fit.reasons.slice(0, 3)],
      });
    } else {
      out.push({
        providerKey: ep.providerKey, modelId: ep.modelId, name: ep.name,
        score: fit.score, confidenceLow: null, confidenceHigh: null, provisional: true,
        evidence: "catalogue_fit_unbenchmarked",
        freeAccessType: ep.freeAccessType, contextWindow: ep.contextWindow ?? null, maxOutputTokens: ep.maxOutputTokens ?? null,
        capabilities: ep.capabilities ?? [], openWeight: ep.openWeight ?? null,
        reasons: [`catalogue fit ${fit.score} — not yet benchmarked for ${task}`, ...fit.reasons.slice(0, 4)],
      });
    }
  }
  return out.sort((a, b) =>
    Number(b.evidence === "measured_ranking") - Number(a.evidence === "measured_ranking") ||
    b.score - a.score ||
    Number(b.openWeight === true) - Number(a.openWeight === true) ||
    (b.contextWindow ?? 0) - (a.contextWindow ?? 0) ||
    a.providerKey.localeCompare(b.providerKey) ||
    a.modelId.localeCompare(b.modelId),
  );
}

/** Refresh stale catalogues when needed, then select the best free endpoint for a task. */
export async function selectBestFreeModel(
  db: PrismaClient,
  workspaceId: string,
  opts: { task: string; autoScan?: boolean; maxAgeMinutes?: number; scanProviders?: string[] },
) {
  const task = opts.task || "concept.copy";
  const autoScan = opts.autoScan !== false;
  const maxAgeMinutes = Math.max(1, opts.maxAgeMinutes ?? 60);
  const providers = await db.aiProvider.findMany({ orderBy: { key: "asc" } });
  const latest = providers.reduce<Date | null>((acc, p) => (p.lastDiscoveredAt && (!acc || p.lastDiscoveredAt > acc) ? p.lastDiscoveredAt : acc), null);
  const ageMs = latest ? Date.now() - latest.getTime() : Infinity;
  const stale = !latest || ageMs > maxAgeMinutes * 60_000;

  let discoveryResult: Awaited<ReturnType<typeof runProviderDiscovery>> | null = null;
  let scanReason: "fresh" | "stale_catalogue" | "no_candidates" | "disabled" = "fresh";
  if (autoScan && stale) {
    scanReason = "stale_catalogue";
    discoveryResult = await runProviderDiscovery(db, { providerKeys: opts.scanProviders });
  }
  await recomputeRankings(db, workspaceId, { task });
  const supportedProviders = configuredProviders().map((p) => p.provider);
  const measured = (await db.modelRanking.findMany({ where: { workspaceId, task }, select: { providerKey: true, modelId: true, overallScore: true, confidenceLow: true, confidenceHigh: true, provisional: true, eligible: true, sampleCount: true } })) as MeasuredRanking[];
  const baseWhere = { active: true, status: "available", freeAccessType: { in: [...FREE_ACCESS_TYPES] }, providerKey: { in: supportedProviders } };
  let endpoints = await db.aiModelEndpoint.findMany({ where: baseWhere as never, orderBy: [{ providerKey: "asc" }, { modelId: "asc" }] });
  let ranked = rankFreeCandidates(endpoints as unknown as SelectableEndpoint[], task, { measured, supportedProviders });
  if (!ranked.length && autoScan) {
    scanReason = "no_candidates";
    discoveryResult = await runProviderDiscovery(db, { providerKeys: opts.scanProviders });
    await recomputeRankings(db, workspaceId, { task });
    endpoints = await db.aiModelEndpoint.findMany({ where: baseWhere as never, orderBy: [{ providerKey: "asc" }, { modelId: "asc" }] });
    ranked = rankFreeCandidates(endpoints as unknown as SelectableEndpoint[], task, { measured, supportedProviders });
  }
  if (!autoScan && stale) scanReason = "disabled";
  const refreshedLatest = discoveryResult ? discoveryResult.discoveredAt : latest ? latest.toISOString() : null;
  return {
    task,
    scanned: Boolean(discoveryResult),
    scanReason,
    lastDiscoveredAt: refreshedLatest,
    supportedProviders,
    freePolicy: "Explicitly classified free endpoints only: permanent free quota, limited free tier or trial credits. Paid-only and unknown-access endpoints are excluded.",
    selected: ranked[0] ?? null,
    alternatives: ranked.slice(1, 6),
    candidatesConsidered: ranked.length,
  };
}
