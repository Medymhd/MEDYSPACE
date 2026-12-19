/**
 * Concept task model router.
 *
 * Chooses the highest UI/UX score on the workspace scoreboard for a task,
 * subject to minimum reliability/accessibility thresholds and configured
 * provider availability. Never trusts a provider just because it is listed;
 * unmeasured or unconfigured models are skipped.
 */
import { configuredProviders, type ConfiguredProvider } from "../agents/composer.js";

export const CONCEPT_TASKS = [
  "concept.direction",
  "concept.layout",
  "concept.code",
  "concept.copy",
  "concept.motion",
  "concept.critic",
  "concept.image",
] as const;

export type ConceptTask = (typeof CONCEPT_TASKS)[number];

export function isConceptTask(value: unknown): value is ConceptTask {
  return typeof value === "string" && (CONCEPT_TASKS as readonly string[]).includes(value);
}

export interface ConceptModelScoreRow {
  task: string;
  provider: string;
  model: string;
  uiUxScore: number;
  reliabilityScore: number;
  accessibilityScore: number;
  performanceScore: number;
  responsivenessScore: number;
  costPerConcept?: number | null;
  latencyMs?: number | null;
  sampleCount: number;
  evaluatorVersion?: string | null;
  notes?: string | null;
  active: boolean;
}

export interface ModelSelection {
  task: ConceptTask;
  provider: ConfiguredProvider | null;
  model: string | null;
  uiUxScore: number | null;
  reliabilityScore: number | null;
  accessibilityScore: number | null;
  reason: "scoreboard" | "fallback_unranked" | "no_provider_configured" | "free_task_scan";
  candidatesConsidered: number;
  notes: string;
}

function configuredSet(): Set<ConfiguredProvider> {
  return new Set(configuredProviders().map((p) => p.provider));
}

/** Providers/models that are actually usable in this API process. */
export function availableConceptProviders() {
  return configuredProviders().map((p) => ({
    provider: p.provider,
    defaultModel: p.defaultModel,
    tasks: [...CONCEPT_TASKS],
  }));
}

/**
 * Select the best model for a task. The scoreboard is authoritative once a
 * model has at least one measured sample and clears the quality floors.
 */
export function selectBestModel(
  task: ConceptTask,
  scores: ConceptModelScoreRow[],
  opts: { minReliability?: number; minAccessibility?: number; minSamples?: number; available?: Array<{ provider: string; defaultModel: string }> } = {},
): ModelSelection {
  const available = opts.available ?? configuredProviders();
  const availableMap = new Map(available.map((p) => [p.provider.toLowerCase(), p]));
  const minReliability = opts.minReliability ?? 60;
  const minAccessibility = opts.minAccessibility ?? 65;
  const minSamples = opts.minSamples ?? 1;

  const ranked = scores
    .filter((s) => s.active && s.task === task)
    .filter((s) => s.sampleCount >= minSamples && s.uiUxScore > 0)
    .filter((s) => s.reliabilityScore >= minReliability && s.accessibilityScore >= minAccessibility)
    .filter((s) => availableMap.has(s.provider.toLowerCase()))
    .sort((a, b) =>
      b.uiUxScore - a.uiUxScore ||
      b.reliabilityScore - a.reliabilityScore ||
      b.sampleCount - a.sampleCount ||
      (a.costPerConcept ?? Number.MAX_SAFE_INTEGER) - (b.costPerConcept ?? Number.MAX_SAFE_INTEGER) ||
      a.provider.localeCompare(b.provider) ||
      a.model.localeCompare(b.model),
    );

  const winner = ranked[0];
  if (winner) {
    return {
      task,
      provider: winner.provider.toLowerCase() as ConfiguredProvider,
      model: winner.model,
      uiUxScore: winner.uiUxScore,
      reliabilityScore: winner.reliabilityScore,
      accessibilityScore: winner.accessibilityScore,
      reason: "scoreboard",
      candidatesConsidered: scores.filter((s) => s.task === task).length,
      notes: `Highest UI/UX score (${winner.uiUxScore}) above reliability ${minReliability}+ and accessibility ${minAccessibility}+ floors from ${winner.sampleCount} sample(s).`,
    };
  }

  const fallbackRaw = available[0];
  const fallback = fallbackRaw
    ? { provider: fallbackRaw.provider.toLowerCase() as ConfiguredProvider, model: fallbackRaw.defaultModel }
    : null;
  if (!fallback) {
    return {
      task,
      provider: null,
      model: null,
      uiUxScore: null,
      reliabilityScore: null,
      accessibilityScore: null,
      reason: "no_provider_configured",
      candidatesConsidered: 0,
      notes: "No concept model score cleared the floors and no LLM provider is configured; deterministic fallback will be used.",
    };
  }
  return {
    task,
    provider: fallback.provider,
    model: fallback.model,
    uiUxScore: null,
    reliabilityScore: null,
    accessibilityScore: null,
    reason: "fallback_unranked",
    candidatesConsidered: scores.filter((s) => s.task === task).length,
    notes: "No scored model cleared the floors; using first configured provider unranked. Record benchmark scores in Concept Studio to route by measured UI/UX.",
  };
}

export function scoreBoardHealth(scores: ConceptModelScoreRow[]) {
  const registered = configuredSet();
  const measured = scores.filter((s) => s.active && s.sampleCount > 0 && s.uiUxScore > 0);
  return {
    totalScores: scores.length,
    measuredScores: measured.length,
    configuredProviders: [...registered],
    tasksWithMeasuredScores: CONCEPT_TASKS.filter((task) => measured.some((s) => s.task === task)),
    tasksWithoutMeasuredScores: CONCEPT_TASKS.filter((task) => !measured.some((s) => s.task === task)),
  };
}
