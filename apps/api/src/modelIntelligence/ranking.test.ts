import { test } from "node:test";
import assert from "node:assert/strict";
import { PROVIDER_DEFINITIONS, isOpenRouterFreeEntry, providerKeys } from "./providers.js";
import { TASK_WEIGHTS, rankEvidence, weightedRankScore } from "./ranking.js";

test("provider catalogue covers aggregators, native providers and candidates without assuming free access", () => {
  const keys = providerKeys();
  for (const expected of ["openrouter", "huggingface", "groq", "cerebras", "cloudflare", "sambanova", "together", "fireworks", "deepinfra", "novita", "nvidia", "bai", "gemini"]) {
    assert.ok(keys.includes(expected), `missing provider ${expected}`);
  }
  assert.ok(PROVIDER_DEFINITIONS.find((p) => p.key === "openrouter")?.freeAccessSummary.includes("usage limits"));
  assert.ok(PROVIDER_DEFINITIONS.find((p) => p.key === "cerebras")?.freeAccessSummary.includes("30 days"));
  assert.ok(PROVIDER_DEFINITIONS.find((p) => p.key === "huggingface")?.freeAccessSummary.includes("no Inference Provider credits"));
});

test("OpenRouter free classification does not mistake per-request-priced models for free", () => {
  assert.equal(isOpenRouterFreeEntry("z-ai/glm-5.3:free", { prompt: "0", completion: "0" }), true);
  assert.equal(isOpenRouterFreeEntry("openrouter/free", { prompt: "0", completion: "0", request: "0" }), true);
  assert.equal(isOpenRouterFreeEntry("google/lyria-4", { prompt: "0", completion: "0", request: "0.1" }), false);
  assert.equal(isOpenRouterFreeEntry("google/lyria-3-clip-preview", { prompt: "0", completion: "0", request: "0.04" }), false);
  assert.equal(isOpenRouterFreeEntry("paid/model", { prompt: "0.000001", completion: "0.000002" }), false);
  assert.equal(isOpenRouterFreeEntry("image/model", { prompt: "0", completion: "0", image: "0.01" }), false);
});

test("task-aware weighted scoring uses different profiles for UI/UX vs coding vs reasoning", () => {
  assert.notDeepEqual(TASK_WEIGHTS.ui_ux, TASK_WEIGHTS.coding);
  assert.notDeepEqual(TASK_WEIGHTS.coding, TASK_WEIGHTS.reasoning);

  const ui = weightedRankScore("ui_ux", { visualDesign: 92, codeQuality: 80, functionality: 84, usability: 90, responsiveness: 88, accessibility: 86, reliability: 90, speed: 70 });
  assert.ok(ui.score > 80 && ui.score <= 100);
  assert.deepEqual(ui.missing, []);

  const code = weightedRankScore("coding", { correctness: 95, codeQuality: 88, tests: 90, reliability: 86, speed: 75 });
  assert.ok(code.score > ui.score);

  const sparse = weightedRankScore("ui_ux", { visualDesign: 90 });
  assert.equal(sparse.score, 0);
  assert.ok(sparse.missing.includes("reliability"));
});

test("ranking gates critical failures, penalises repeated failures and marks sparse samples provisional", () => {
  const ranked = rankEvidence("ui_ux", [
    { task: "ui_ux", providerKey: "groq", modelId: "strong", scores: { visualDesign: 92, codeQuality: 85, functionality: 90, usability: 90, responsiveness: 88, accessibility: 90, reliability: 92, speed: 80 }, sampleCount: 4 },
    { task: "ui_ux", providerKey: "bai", modelId: "flaky", scores: { visualDesign: 96, codeQuality: 94, functionality: 92, usability: 94, responsiveness: 90, accessibility: 92, reliability: 90, speed: 80 }, sampleCount: 2, failures: 2 },
    { task: "ui_ux", providerKey: "groq", modelId: "broken", scores: { visualDesign: 99, codeQuality: 99, functionality: 99, usability: 99, responsiveness: 99, accessibility: 99, reliability: 99, speed: 99 }, sampleCount: 3, criticalFailure: true },
    { task: "ui_ux", providerKey: "openrouter", modelId: "promising", scores: { visualDesign: 90, codeQuality: 82, functionality: 86, usability: 88, responsiveness: 86, accessibility: 84, reliability: 88, speed: 75 }, sampleCount: 1 },
  ]);
  assert.equal(ranked.find((r) => r.modelId === "strong")?.rank, 1);
  const strong = ranked.find((r) => r.modelId === "strong")!;
  assert.equal(strong.provisional, false);
  assert.ok(strong.confidenceLow <= strong.overallScore && strong.confidenceHigh >= strong.overallScore);
  assert.ok(strong.explanationJson && Array.isArray((strong.explanationJson as { missingMetrics?: unknown[] }).missingMetrics) === true);

  const broken = ranked.find((r) => r.modelId === "broken")!;
  assert.equal(broken.eligible, false);
  const flaky = ranked.find((r) => r.modelId === "flaky")!;
  assert.ok(flaky.overallScore < 80);
  assert.equal(flaky.provisional, true);
  const promising = ranked.find((r) => r.modelId === "promising")!;
  assert.equal(promising.provisional, true);
  assert.ok(promising.confidenceHigh - promising.confidenceLow > strong.confidenceHigh - strong.confidenceLow);
});
