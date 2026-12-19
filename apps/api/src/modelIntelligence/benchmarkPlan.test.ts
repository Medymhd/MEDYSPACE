import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBenchmarkPlan, type BenchmarkPlanEndpoint, type BenchmarkPlanRun } from "./benchmarkPlan.js";

const NOW = new Date("2026-12-19T12:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const endpoints: BenchmarkPlanEndpoint[] = [
  { providerKey: "openrouter", modelId: "z-ai/glm-5.3:free", canonicalId: "z-ai/glm-5.3", name: "GLM 5.3", freeAccessType: "limited_free_tier", capabilities: ["chat", "tools", "reasoning", "vision", "long_context"] },
  { providerKey: "openrouter", modelId: "nvidia/nemotron-3.5-super-vl:free", canonicalId: "nvidia/nemotron-3.5-super-vl", name: "Nemotron Super", freeAccessType: "limited_free_tier", capabilities: ["chat", "tools", "reasoning", "vision", "long_context"] },
  { providerKey: "openrouter", modelId: "scaledown/toolcall:free", canonicalId: "scaledown/toolcall", name: "Toolcall", freeAccessType: "limited_free_tier", capabilities: ["chat", "tools", "long_context"] },
  { providerKey: "openrouter", modelId: "~z-ai/glm-latest:free", canonicalId: "~z-ai/glm-latest", name: "Alias", freeAccessType: "limited_free_tier", capabilities: ["chat", "vision"] },
  { providerKey: "openrouter", modelId: "paid/model", canonicalId: "paid/model", name: "Paid", freeAccessType: "paid_only", capabilities: ["chat"] },
];

test("benchmark plan schedules missing or stale free endpoints and skips utility/alias/paid models", () => {
  const plan = buildBenchmarkPlan(endpoints, [], { now: NOW });
  assert.equal(plan.candidates, 2);
  const glm = plan.items.find((i) => i.modelId === "z-ai/glm-5.3:free")!;
  assert.deepEqual(glm.dueTasks, ["coding", "reasoning", "general_chat", "long_context", "vision"]);
  assert.equal(glm.weightNote, "744B total / 40B active");
});

test("fresh runs suppress due tasks; old runs are stale; recent rate-limit puts model in cooldown", () => {
  const runs: BenchmarkPlanRun[] = [
    { task: "coding", providerKey: "openrouter", modelId: "z-ai/glm-5.3:free", status: "completed", startedAt: daysAgo(2), completedAt: daysAgo(2) },
    { task: "reasoning", providerKey: "openrouter", modelId: "z-ai/glm-5.3:free", status: "completed", startedAt: daysAgo(9), completedAt: daysAgo(9) },
    { task: "long_context", providerKey: "openrouter", modelId: "z-ai/glm-5.3:free", status: "rate_limited", startedAt: minutesAgo(30), completedAt: minutesAgo(30) },
    { task: "vision", providerKey: "openrouter", modelId: "nvidia/nemotron-3.5-super-vl:free", status: "failed", startedAt: minutesAgo(10), completedAt: minutesAgo(10) },
  ];
  const plan = buildBenchmarkPlan(endpoints, runs, { now: NOW, staleDays: 7, cooldownMinutes: 360 });
  const glm = plan.items.find((i) => i.modelId === "z-ai/glm-5.3:free")!;
  assert.deepEqual(glm.freshTasks, ["coding"]);
  assert.deepEqual(glm.cooldownTasks, ["long_context"]);
  assert.ok(glm.dueTasks.includes("reasoning"));
  assert.ok(glm.dueTasks.includes("general_chat"));
  assert.ok(!glm.dueTasks.includes("coding"));
  const nem = plan.items.find((i) => i.modelId.includes("nemotron"))!;
  assert.deepEqual(nem.cooldownTasks, ["vision"]);
  assert.ok(nem.cooldownUntil);
});
