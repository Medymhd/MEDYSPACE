import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogueFitScore, rankFreeCandidates, type SelectableEndpoint } from "./selector.js";

function ep(overrides: Partial<SelectableEndpoint>): SelectableEndpoint {
  return {
    providerKey: "openrouter",
    modelId: "vendor/model:free",
    name: "Model",
    freeAccessType: "limited_free_tier",
    contextWindow: 262144,
    maxOutputTokens: 32768,
    capabilities: ["chat", "tools", "reasoning", "structured_output"],
    openWeight: true,
    ...overrides,
  };
}

test("free selector excludes paid/unknown endpoints and unconfigured providers", () => {
  const ranked = rankFreeCandidates([
    ep({ modelId: "openrouter/free-good:free", capabilities: ["chat", "tools", "reasoning", "structured_output", "vision", "long_context"], contextWindow: 1_000_000 }),
    ep({ modelId: "openrouter/paid:paid", freeAccessType: "paid_only" }),
    ep({ modelId: "openrouter/unknown", freeAccessType: "unknown" }),
    ep({ modelId: "gemini/not-configured-free:free", providerKey: "gemini" }),
  ], "concept.copy", { supportedProviders: ["openrouter", "groq"] });
  assert.deepEqual(ranked.map((r) => r.modelId), ["openrouter/free-good:free"]);
  assert.equal(ranked[0]?.evidence, "catalogue_fit_unbenchmarked");
  assert.equal(ranked[0]?.provisional, true);
});

test("task-aware catalogue fit ranks vision/tool endpoints differently for vision vs coding", () => {
  const multimodal = ep({ modelId: "vl", capabilities: ["chat", "vision", "tools", "reasoning", "structured_output", "long_context"], contextWindow: 1_000_000, maxOutputTokens: 131072 });
  const coder = ep({ modelId: "coder", capabilities: ["chat", "tools", "reasoning", "structured_output", "long_context"], contextWindow: 1_000_000, maxOutputTokens: 943718 });
  const toolOnly = ep({ modelId: "toolcall", capabilities: ["chat", "tools", "long_context"], openWeight: false });
  assert.ok(catalogueFitScore(multimodal, "vision").score > catalogueFitScore(coder, "vision").score);
  assert.ok(catalogueFitScore(coder, "coding").score > catalogueFitScore(toolOnly, "coding").score);
  const visionRank = rankFreeCandidates([coder, multimodal, toolOnly], "vision", { supportedProviders: ["openrouter"] });
  assert.equal(visionRank[0]?.modelId, "vl");
  assert.equal(visionRank[visionRank.length - 1]?.modelId, "toolcall");
});

test("measured free ranking wins over unbenchmarked catalogue fit", () => {
  const measured = [{
    providerKey: "openrouter", modelId: "measured-free", overallScore: 91, confidenceLow: 85, confidenceHigh: 97,
    provisional: false, eligible: true, sampleCount: 4,
  }];
  const ranked = rankFreeCandidates([
    ep({ modelId: "measured-free", capabilities: ["chat", "tools"] }),
    ep({ modelId: "flashy-unbenchmarked", capabilities: ["chat", "vision", "tools", "reasoning", "structured_output", "long_context"], contextWindow: 1_000_000 }),
  ], "concept.copy", { measured, supportedProviders: ["openrouter"] });
  assert.equal(ranked[0]?.modelId, "measured-free");
  assert.equal(ranked[0]?.evidence, "measured_ranking");
  assert.equal(ranked[0]?.provisional, false);
});

test("trial-credit models are penalised and marked in reasons", () => {
  const trial = ep({ modelId: "trial", freeAccessType: "trial_credits" });
  const limited = ep({ modelId: "limited", freeAccessType: "limited_free_tier" });
  const fitTrial = catalogueFitScore(trial, "concept.copy");
  const fitLimited = catalogueFitScore(limited, "concept.copy");
  assert.ok(fitLimited.score > fitTrial.score);
  assert.ok(fitTrial.reasons.some((r) => /trial credits/i.test(r)));
});
