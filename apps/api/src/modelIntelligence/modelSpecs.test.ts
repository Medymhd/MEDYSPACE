import { test } from "node:test";
import assert from "node:assert/strict";
import { KNOWN_MODEL_SPECS, normalizeModelId, specForModel, specWeightData } from "./modelSpecs.js";

test("spec matching normalises free suffix, aliases and leading tilde", () => {
  assert.equal(normalizeModelId("z-ai/GLM-5.3:free"), "z-ai/glm-5.3");
  assert.equal(specForModel("z-ai/glm-5.3", "z-ai/glm-5.3:free")?.key, "z-ai/glm-5.3");
  assert.equal(specForModel("~z-ai/glm-latest", "~z-ai/glm-latest:free")?.key, "z-ai/glm-5.3");
  assert.equal(specForModel("recursive/flint-latest", "recursive/flint-latest:free")?.key, "recursive/flint-v1.1");
  assert.equal(specForModel("unknown/model", "unknown/model:free"), null);
});

test("GLM-5.3 is the largest free-shortlist open-weight spec with verified coding evidence", () => {
  const glm = KNOWN_MODEL_SPECS.find((s) => s.key === "z-ai/glm-5.3");
  assert.ok(glm);
  assert.equal(glm.parametersTotal, 744);
  assert.equal(glm.parametersActive, 40);
  assert.ok(glm.codingEvidence.some((c) => c.benchmark === "SWE-bench Verified" && c.status === "independent"));
  const others = KNOWN_MODEL_SPECS.filter((s) => !s.utilityOnly && s.key !== glm.key && s.parametersTotal);
  for (const spec of others) assert.ok((spec.parametersTotal ?? 0) < glm.parametersTotal!, `${spec.key} should be smaller than GLM-5.3`);
});

test("specWeightData carries source and coding evidence into the JSON payload", () => {
  const spec = specForModel("google/gemma-4-31b-it");
  assert.ok(spec);
  const data = specWeightData(spec);
  assert.ok(data.parametersTotal && data.weightSourceUrl);
  const json = data.weightSpecJson as { codingEvidence: unknown[]; parametersUnit: string };
  assert.equal(json.parametersUnit, "B");
  assert.ok(json.codingEvidence.length >= 2);
});
