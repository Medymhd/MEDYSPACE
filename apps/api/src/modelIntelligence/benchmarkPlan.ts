/**
 * Quota-aware benchmark scheduler plan.
 *
 * Decides which free endpoints are due for a task benchmark: runs are stale
 * after `staleDays`, and recent attempts (including rate-limited or failed
 * attempts) put a model in cooldown so schedulers do not hammer upstream
 * free pools.
 */
import { specForModel } from "./modelSpecs.js";
import { FREE_ACCESS_TYPES } from "./selector.js";

export const BENCHMARK_TASKS = ["coding", "reasoning", "general_chat", "long_context", "vision"] as const;

export interface BenchmarkPlanEndpoint {
  providerKey: string;
  modelId: string;
  canonicalId: string;
  name: string;
  freeAccessType: string;
  capabilities: string[];
  contextWindow?: number | null;
  openWeight?: boolean | null;
  status?: string;
}

export interface BenchmarkPlanRun {
  task: string;
  providerKey: string;
  modelId: string;
  status: string;
  startedAt: Date | string;
  completedAt?: Date | string | null;
}

export interface BenchmarkPlanItem {
  providerKey: string;
  modelId: string;
  canonicalId: string;
  name: string;
  freeAccessType: string;
  missingTasks: string[];
  dueTasks: string[];
  cooldownTasks: string[];
  freshTasks: string[];
  lastCompletedAt: string | null;
  lastAttemptAt: string | null;
  cooldownUntil: string | null;
  weightNote: string | null;
}

export interface BenchmarkPlan {
  generatedAt: string;
  staleDays: number;
  cooldownMinutes: number;
  tasks: string[];
  taskSummary: Record<string, { due: number; cooldown: number; fresh: number }>;
  due: BenchmarkPlanItem[];
  items: BenchmarkPlanItem[];
  candidates: number;
}

function toTime(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

export function buildBenchmarkPlan(
  endpoints: BenchmarkPlanEndpoint[],
  runs: BenchmarkPlanRun[],
  opts: { now?: Date; staleDays?: number; cooldownMinutes?: number; supportedProviders?: string[]; tasks?: string[] } = {},
): BenchmarkPlan {
  const nowMs = (opts.now ?? new Date()).getTime();
  const staleDays = Math.max(1, opts.staleDays ?? 7);
  const cooldownMinutes = Math.max(0, opts.cooldownMinutes ?? 360);
  const supported = opts.supportedProviders ? new Set(opts.supportedProviders.map((p) => p.toLowerCase())) : null;
  const tasks = (opts.tasks?.length ? opts.tasks : [...BENCHMARK_TASKS]);
  const taskSummary: Record<string, { due: number; cooldown: number; fresh: number }> = {};
  for (const task of tasks) taskSummary[task] = { due: 0, cooldown: 0, fresh: 0 };

  const runsByModel = new Map<string, BenchmarkPlanRun[]>();
  for (const run of runs) {
    const key = `${run.providerKey.toLowerCase()}::${run.modelId}`;
    const list = runsByModel.get(key) ?? [];
    list.push(run);
    runsByModel.set(key, list);
  }

  const seen = new Set<string>();
  const items: BenchmarkPlanItem[] = [];
  for (const ep of endpoints) {
    if ((ep.status ?? "available") !== "available") continue;
    if (!(FREE_ACCESS_TYPES as readonly string[]).includes(ep.freeAccessType)) continue;
    if (supported && !supported.has(ep.providerKey.toLowerCase())) continue;
    if (ep.modelId.startsWith("~") || ep.modelId === "openrouter/free") continue;
    const spec = specForModel(ep.canonicalId, ep.modelId);
    if (spec?.utilityOnly) continue;
    const key = `${ep.providerKey.toLowerCase()}::${ep.modelId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const modelRuns = runsByModel.get(key) ?? [];
    const missingTasks: string[] = [];
    const dueTasks: string[] = [];
    const cooldownTasks: string[] = [];
    const freshTasks: string[] = [];
    let lastCompleted: number | null = null;
    let lastAttempt: number | null = null;
    let cooldownUntil: number | null = null;
    const caps = new Set((ep.capabilities ?? []).map((c) => c.toLowerCase()));
    for (const task of tasks) {
      if (task === "vision" && !caps.has("vision")) continue;
      const taskRuns = modelRuns.filter((r) => r.task === task);
      const completedTimes = taskRuns.filter((r) => r.status === "completed").map((r) => toTime(r.completedAt ?? r.startedAt)).filter((t): t is number => t != null);
      const attemptTimes = taskRuns.map((r) => toTime(r.completedAt ?? r.startedAt)).filter((t): t is number => t != null);
      const completedAt = completedTimes.length ? Math.max(...completedTimes) : null;
      const attemptedAt = attemptTimes.length ? Math.max(...attemptTimes) : null;
      if (completedAt != null) lastCompleted = lastCompleted == null ? completedAt : Math.max(lastCompleted, completedAt);
      if (attemptedAt != null) lastAttempt = lastAttempt == null ? attemptedAt : Math.max(lastAttempt, attemptedAt);
      if (completedAt == null) missingTasks.push(task);
      const fresh = completedAt != null && nowMs - completedAt <= staleDays * 86_400_000;
      if (fresh) {
        freshTasks.push(task);
        taskSummary[task]!.fresh += 1;
        continue;
      }
      const cooling = attemptedAt != null && cooldownMinutes > 0 && nowMs - attemptedAt < cooldownMinutes * 60_000;
      if (cooling) {
        cooldownTasks.push(task);
        taskSummary[task]!.cooldown += 1;
        const until = (attemptedAt ?? nowMs) + cooldownMinutes * 60_000;
        cooldownUntil = cooldownUntil == null ? until : Math.max(cooldownUntil, until);
        continue;
      }
      dueTasks.push(task);
      taskSummary[task]!.due += 1;
    }
    const weightNote = spec ? `${spec.parametersTotal ?? "?"}B total${spec.parametersActive ? ` / ${spec.parametersActive}B active` : ""}` : null;
    items.push({
      providerKey: ep.providerKey,
      modelId: ep.modelId,
      canonicalId: ep.canonicalId,
      name: ep.name,
      freeAccessType: ep.freeAccessType,
      missingTasks,
      dueTasks,
      cooldownTasks,
      freshTasks,
      lastCompletedAt: lastCompleted != null ? new Date(lastCompleted).toISOString() : null,
      lastAttemptAt: lastAttempt != null ? new Date(lastAttempt).toISOString() : null,
      cooldownUntil: cooldownUntil != null ? new Date(cooldownUntil).toISOString() : null,
      weightNote,
    });
  }
  // Prioritise endpoints never attempted yet, then the most due tasks; this
  // cycles through the whole free shortlist instead of retrying one upstream pool.
  items.sort((a, b) =>
    Number(Boolean(a.lastAttemptAt)) - Number(Boolean(b.lastAttemptAt)) ||
    b.missingTasks.length - a.missingTasks.length ||
    b.dueTasks.length - a.dueTasks.length ||
    a.providerKey.localeCompare(b.providerKey) ||
    a.modelId.localeCompare(b.modelId),
  );
  return {
    generatedAt: new Date(nowMs).toISOString(),
    staleDays,
    cooldownMinutes,
    tasks,
    taskSummary,
    due: items.filter((item) => item.dueTasks.length > 0),
    items,
    candidates: items.length,
  };
}
