/**
 * Evidence-based ranking engine for Model Intelligence.
 *
 * Turns benchmark runs (and measured ConceptModelScore rows when no explicit
 * run exists) into task-specific rankings with eligibility gates, provisional
 * confidence bounds and an explanation of every score. Task weights differ:
 * UI/UX values design/UX/responsiveness/accessibility; coding values
 * correctness/tests; etc. A critical failure or repeated failures penalises or
 * disqualifies a model; sparse samples are marked provisional.
 */
import type { PrismaClient } from "@prisma/client";

export const TASK_WEIGHTS: Record<string, Record<string, number>> = {
  ui_ux: { visualDesign: 0.20, codeQuality: 0.15, functionality: 0.15, usability: 0.15, responsiveness: 0.10, accessibility: 0.10, reliability: 0.10, speed: 0.05 },
  frontend: { visualDesign: 0.20, codeQuality: 0.15, functionality: 0.15, usability: 0.15, responsiveness: 0.10, accessibility: 0.10, reliability: 0.10, speed: 0.05 },
  coding: { correctness: 0.35, codeQuality: 0.20, tests: 0.20, reliability: 0.15, speed: 0.10 },
  agentic_coding: { taskCompletion: 0.30, toolUse: 0.20, codeQuality: 0.15, recovery: 0.15, reliability: 0.15, speed: 0.05 },
  reasoning: { accuracy: 0.35, problemSolving: 0.25, consistency: 0.20, reliability: 0.15, speed: 0.05 },
  general_chat: { instructionFollowing: 0.30, accuracy: 0.25, helpfulness: 0.20, reliability: 0.15, speed: 0.10 },
  vision: { imageUnderstanding: 0.35, visualReasoning: 0.25, accuracy: 0.20, reliability: 0.15, speed: 0.05 },
  long_context: { retrievalAccuracy: 0.35, contextRetention: 0.25, accuracy: 0.20, reliability: 0.15, speed: 0.05 },
  "concept.copy": { visualDesign: 0.45, reliability: 0.20, accessibility: 0.15, speed: 0.10, responsiveness: 0.10 },
};

function clampScore(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function defaultWeights(task: string): Record<string, number> {
  return TASK_WEIGHTS[task] ?? TASK_WEIGHTS.ui_ux!;
}

function scoreFromAlias(scores: Record<string, unknown>, key: string, task: string): number | null {
  if (scores[key] != null) return clampScore(scores[key]);
  // Aliases let both laptop benchmark suites and ConceptModelScore rows rank cleanly.
  const aliases: Record<string, string[]> = {
    visualDesign: ["uiUxScore", "uiUx", "visualQuality"],
    usability: ["uiUxScore", "ux", "usabilityScore"],
    reliability: ["reliabilityScore", "reliability"],
    accessibility: ["accessibilityScore", "accessibility"],
    responsiveness: ["responsivenessScore", "mobile"],
    speed: ["performanceScore", "speed", "latencyScore"],
    functionality: ["performanceScore", "structureScore", "functionality"],
    codeQuality: ["structureScore", "codeQualityScore"],
  };
  for (const alias of aliases[key] ?? []) {
    if (scores[alias] != null) return clampScore(scores[alias]);
  }
  return null;
}

export function weightedRankScore(task: string, scores: Record<string, unknown>): { score: number; components: Record<string, number>; missing: string[] } {
  const weights = defaultWeights(task);
  let total = 0;
  let weightUsed = 0;
  const components: Record<string, number> = {};
  const missing: string[] = [];
  for (const [metric, weight] of Object.entries(weights)) {
    const raw = scoreFromAlias(scores, metric, task);
    if (raw == null) {
      missing.push(metric);
      continue;
    }
    components[metric] = Math.round(raw * 10) / 10;
    total += raw * weight;
    weightUsed += weight;
  }
  // Missing metrics are not silently awarded full credit; normalise only across measured weights if enough coverage.
  const coverage = Object.values(weights).reduce((a, b) => a + b, 0) > 0 ? weightUsed / Object.values(weights).reduce((a, b) => a + b, 0) : 0;
  const score = weightUsed > 0 && coverage >= 0.5 ? total / weightUsed : 0;
  return { score: Math.round(Math.max(0, Math.min(100, score)) * 10) / 10, components, missing };
}

export interface RankingEvidence {
  task: string;
  providerKey: string;
  modelId: string;
  scores: Record<string, unknown>;
  sampleCount: number;
  failures?: number;
  criticalFailure?: boolean;
  completedAt?: Date | string | null;
}

const STALE_AFTER_DAYS = 7;
const FULL_DECAY_DAYS = 60;

/** Stale benchmark evidence decays linearly after 7 days, floored at 25% at 60 days. */
export function evidenceFreshness(completedAt: Date | string | null | undefined, nowMs = Date.now()): { freshness: number; ageDays: number | null } {
  if (!completedAt) return { freshness: 1, ageDays: null };
  const t = new Date(completedAt).getTime();
  if (!Number.isFinite(t)) return { freshness: 1, ageDays: null };
  const ageDays = Math.max(0, (nowMs - t) / 86_400_000);
  if (ageDays <= STALE_AFTER_DAYS) return { freshness: 1, ageDays };
  const freshness = Math.max(0.25, 1 - ((ageDays - STALE_AFTER_DAYS) / (FULL_DECAY_DAYS - STALE_AFTER_DAYS)) * 0.75);
  return { freshness, ageDays };
}

export interface RankingResult {
  task: string;
  providerKey: string;
  modelId: string;
  rank: number;
  overallScore: number;
  confidenceLow: number;
  confidenceHigh: number;
  provisional: boolean;
  eligible: boolean;
  sampleCount: number;
  failures: number;
  explanationJson: Record<string, unknown>;
}

export function rankEvidence(task: string, rows: RankingEvidence[], opts: { now?: number } = {}): RankingResult[] {
  const nowMs = opts.now ?? Date.now();
  const byModel = new Map<string, { providerKey: string; modelId: string; runs: Array<{ score: number; critical: boolean; failed: boolean; scores: Record<string, unknown>; freshness: number; ageDays: number | null }> }>();
  for (const row of rows) {
    if (row.task !== task) continue;
    const key = `${row.providerKey}::${row.modelId}`;
    const entry = byModel.get(key) ?? { providerKey: row.providerKey, modelId: row.modelId, runs: [] };
    const failed = row.criticalFailure === true || row.scores.failed === true || row.scores.status === "failed";
    const computed = weightedRankScore(task, row.scores);
    const fresh = evidenceFreshness(row.completedAt ?? null, nowMs);
    const runCount = Math.max(1, row.sampleCount || 1);
    for (let i = 0; i < runCount; i += 1) {
      entry.runs.push({ score: computed.score, critical: row.criticalFailure === true, failed, scores: row.scores, freshness: fresh.freshness, ageDays: fresh.ageDays });
    }
    if (row.failures) {
      for (let i = 0; i < row.failures; i += 1) entry.runs.push({ score: 0, critical: false, failed: true, scores: {}, freshness: fresh.freshness, ageDays: fresh.ageDays });
    }
    byModel.set(key, entry);
  }

  const prelim = [...byModel.values()].map((entry) => {
    const total = Math.max(1, entry.runs.length);
    const successes = entry.runs.filter((r) => !r.failed);
    const failures = total - successes.length;
    const criticalFailure = entry.runs.some((r) => r.critical);
    const successRate = successes.length / total;
    const weightSum = successes.reduce((sum, r) => sum + r.freshness, 0);
    const mean = weightSum > 0 ? successes.reduce((sum, r) => sum + r.score * r.freshness, 0) / weightSum : 0;
    const avgFreshness = successes.length ? weightSum / successes.length : 1;
    // Reliability penalty: failures reduce the delivered outcome; repeated failures can disqualify.
    // Stale evidence is also decayed (down to 15% at the 25% freshness floor) so old scores cannot dominate fresh results.
    const penalised = mean * (0.5 + 0.5 * successRate) * (0.8 + 0.2 * avgFreshness);
    const scores = successes.map((r) => r.score);
    const variance = scores.length > 1 ? scores.reduce((a, s) => a + (s - mean) ** 2, 0) / (scores.length - 1) : 0;
    const stdev = Math.sqrt(Math.max(0, variance));
    const sampleCount = successes.length;
    const provisional = sampleCount < 3;
    const ageDays = successes.map((r) => r.ageDays).filter((d): d is number => d != null);
    const latestAgeDays = ageDays.length ? Math.min(...ageDays) : null;
    const stale = latestAgeDays != null && latestAgeDays > STALE_AFTER_DAYS;
    const baseMargin = sampleCount <= 1 ? 15 : Math.max(2.5, (1.96 * stdev) / Math.sqrt(sampleCount) + 10 / Math.sqrt(sampleCount));
    const margin = baseMargin * (1 + (1 - avgFreshness) * 1.5);
    const eligible = !criticalFailure && successRate >= 0.5;
    const weights = defaultWeights(task);
    const firstScores = successes[0]?.scores ?? entry.runs[0]?.scores ?? {};
    const components = weightedRankScore(task, firstScores);
    const latestCompletedAt = latestAgeDays != null ? new Date(nowMs - latestAgeDays * 86_400_000).toISOString() : null;
    return {
      task,
      providerKey: entry.providerKey,
      modelId: entry.modelId,
      overallScore: Math.round(Math.max(0, Math.min(100, penalised)) * 10) / 10,
      confidenceLow: Math.round(Math.max(0, penalised - margin) * 10) / 10,
      confidenceHigh: Math.round(Math.min(100, penalised + margin) * 10) / 10,
      provisional,
      eligible,
      sampleCount,
      failures,
      explanationJson: {
        weights,
        components: components.components,
        missingMetrics: components.missing,
        successRate: Math.round(successRate * 100) / 100,
        criticalFailure,
        freshness: Math.round(avgFreshness * 100) / 100,
        stale,
        latestRunAt: latestCompletedAt,
        confidenceMethod: "freshness-weighted mean; margin = max(2.5, 1.96*stdev/sqrt(n) + 10/sqrt(n)) * (1 + 1.5*(1-freshness)); provisional under 3 samples; evidence decays after 7 days to 25% at 60 days",
        decayPolicy: { staleAfterDays: STALE_AFTER_DAYS, fullDecayDays: FULL_DECAY_DAYS, floor: 0.25 },
        evidence: successes.slice(0, 3).map((r) => r.scores),
      },
    };
  });
  prelim.sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.overallScore - a.overallScore || b.sampleCount - a.sampleCount || a.providerKey.localeCompare(b.providerKey) || a.modelId.localeCompare(b.modelId));
  return prelim.map((row, i) => ({ ...row, rank: i + 1 }));
}

/** Recompute workspace rankings from explicit benchmark runs plus measured concept scores. */
export async function recomputeRankings(db: PrismaClient, workspaceId: string, opts: { task?: string } = {}) {
  const runs = await db.modelBenchmarkRun.findMany({
    where: { workspaceId, ...(opts.task ? { task: opts.task } : {}) },
    take: 5000,
  });
  const rows: RankingEvidence[] = [];
  const tasksWithRuns = new Set<string>();
  for (const run of runs) {
    // Rate-limit/quota skips are scheduling signals, never model-quality failures.
    if (run.status === "rate_limited" || run.status === "skipped") continue;
    tasksWithRuns.add(run.task);
    const completedAt = run.completedAt ?? run.startedAt;
    if (run.status === "failed") {
      rows.push({
        task: run.task,
        providerKey: run.providerKey,
        modelId: run.modelId,
        scores: { failed: true, status: "failed" },
        sampleCount: 1,
        criticalFailure: run.criticalFailure,
        completedAt,
      });
      continue;
    }
    rows.push({
      task: run.task,
      providerKey: run.providerKey,
      modelId: run.modelId,
      scores: (run.scoresJson ?? {}) as Record<string, unknown>,
      sampleCount: 1,
      criticalFailure: run.criticalFailure,
      completedAt,
    });
  }
  // Fold measured ConceptModelScore rows in for concept tasks unless explicit benchmark runs exist for that task.
  const scores = await db.conceptModelScore.findMany({ where: { workspaceId, active: true, ...(opts.task ? { task: opts.task } : {}) } });
  for (const s of scores) {
    if (tasksWithRuns.has(s.task) && runs.some((r) => r.task === s.task && r.providerKey === s.provider && r.modelId === s.model)) continue;
    rows.push({
      task: s.task,
      providerKey: s.provider,
      modelId: s.model,
      scores: {
        uiUxScore: s.uiUxScore,
        reliabilityScore: s.reliabilityScore,
        accessibilityScore: s.accessibilityScore,
        performanceScore: s.performanceScore,
        responsivenessScore: s.responsivenessScore,
      },
      sampleCount: Math.max(1, s.sampleCount),
      failures: 0,
      completedAt: s.updatedAt,
    });
  }
  const tasks = [...new Set(rows.map((r) => r.task))];
  const computed: RankingResult[] = [];
  for (const task of tasks) computed.push(...rankEvidence(task, rows));
  await db.modelRanking.deleteMany({ where: { workspaceId, ...(opts.task ? { task: opts.task } : {}) } });
  if (computed.length) {
    await db.modelRanking.createMany({
      data: computed.map((r) => ({
        workspaceId, task: r.task, providerKey: r.providerKey, modelId: r.modelId,
        rank: r.rank, overallScore: r.overallScore, confidenceLow: r.confidenceLow, confidenceHigh: r.confidenceHigh,
        provisional: r.provisional, eligible: r.eligible, sampleCount: r.sampleCount, failures: r.failures,
        explanationJson: r.explanationJson as never,
      })),
    });
  }
  return { workspaceId, tasks, modelsRanked: computed.length, computedAt: new Date().toISOString() };
}
