/**
 * Verified model weight + coding-evidence specs.
 *
 * Weight sizes and active-parameter counts are curated from official model
 * cards / technical reports (source URLs on every entry). The crawler enriches
 * these entries with live Hugging Face metadata (safetensors parameter count,
 * license, downloads) so the catalogue can be re-verified without trusting a
 * single stale number. Never infer weights from a model name.
 */
import type { PrismaClient } from "@prisma/client";

export interface CodingEvidence {
  benchmark: string;
  score?: number;
  unit?: string;
  status: "vendor_reported" | "independent" | "unverified" | "not_published";
  harness?: string;
  note?: string;
  sourceUrl: string;
}

export interface KnownModelSpec {
  key: string;
  canonicalId: string;
  displayName: string;
  aliases: string[];
  hfRepo?: string;
  parametersTotal?: number;
  parametersActive?: number;
  parametersUnit?: "B";
  architecture?: string;
  contextWindow?: number;
  license?: string;
  weightSourceUrl?: string;
  codingEvidence: CodingEvidence[];
  notes?: string;
  utilityOnly?: boolean;
}

export const KNOWN_MODEL_SPECS: KnownModelSpec[] = [
  {
    key: "z-ai/glm-5.3",
    canonicalId: "z-ai/glm-5.3",
    displayName: "Z.ai GLM-5.3",
    aliases: ["z-ai/glm-5.3", "zai-org/glm-5.3", "glm-5.3", "z-ai/glm-latest"],
    hfRepo: "zai-org/GLM-5.3",
    parametersTotal: 744,
    parametersActive: 40,
    architecture: "Sparse-attention MoE (744B main stack, ~40B active; 1M context)",
    contextWindow: 1_048_576,
    license: "Custom open weights (HF licence: other)",
    weightSourceUrl: "https://huggingface.co/zai-org/GLM-5.3",
    codingEvidence: [
      { benchmark: "SWE-bench Verified", score: 95.4, unit: "%", status: "independent", harness: "Vals AI · Mini-SWE-agent · max effort", sourceUrl: "https://vals.ai/models/zai_glm-5.3" },
      { benchmark: "Terminal-Bench 2.1", score: 88.2, unit: "%", status: "vendor_reported", harness: "Z.ai launch table", sourceUrl: "https://z.ai/blog/glm-5.3" },
      { benchmark: "Terminal-Bench 2.1", score: 83.9, unit: "%", status: "independent", harness: "Artificial Analysis", sourceUrl: "https://themodelgap.com/models/glm-5-3" },
      { benchmark: "LiveCodeBench", score: 80.53, unit: "%", status: "independent", harness: "Vals AI", sourceUrl: "https://vals.ai/models/zai_glm-5.3" },
      { benchmark: "DeepSWE v1.1", score: 66.9, unit: "%", status: "vendor_reported", sourceUrl: "https://z.ai/blog/glm-5.3" },
      { benchmark: "Terminal-Bench 3.0", score: 28.3, unit: "%", status: "vendor_reported", sourceUrl: "https://z.ai/blog/glm-5.3" },
    ],
    notes: "Largest and strongest coding model in the free OpenRouter shortlist. HF safetensors total is ~753B; Z.ai quotes 744B for the main stack (~40B active). Max reasoning effort recommended for coding.",
  },
  {
    key: "google/gemma-4-31b-it",
    canonicalId: "google/gemma-4-31b-it",
    displayName: "Google Gemma 4 31B",
    aliases: ["google/gemma-4-31b-it", "google/gemma-4-31b", "gemma-4-31b-it"],
    hfRepo: "google/gemma-4-31B-it",
    parametersTotal: 30.7,
    parametersActive: 30.7,
    architecture: "Dense transformer, 60 layers (30.7B; ~550M vision encoder)",
    contextWindow: 262_144,
    license: "Apache-2.0",
    weightSourceUrl: "https://ai.google.dev/gemma/docs/core/model_card_4",
    codingEvidence: [
      { benchmark: "LiveCodeBench v6", score: 80.0, unit: "%", status: "vendor_reported", sourceUrl: "https://ai.google.dev/gemma/docs/core/model_card_4" },
      { benchmark: "Codeforces", score: 2150, unit: "ELO", status: "vendor_reported", sourceUrl: "https://ai.google.dev/gemma/docs/core/model_card_4" },
      { benchmark: "SWE-bench Verified", score: 52.0, unit: "%", status: "independent", harness: "third-party scaffold; Google publishes no SWE-bench score", sourceUrl: "https://sugra.systems/blog/llm-bench/models/gemma-4-31b" },
    ],
    notes: "Dense 31B; competitive programming strong for its size, but much smaller than GLM-5.3 and weaker on agentic software-engineering tasks.",
  },
  {
    key: "google/gemma-4-26b-a4b-it",
    canonicalId: "google/gemma-4-26b-a4b-it",
    displayName: "Google Gemma 4 26B A4B",
    aliases: ["google/gemma-4-26b-a4b-it", "google/gemma-4-26b-a4b", "gemma-4-26b-a4b-it"],
    hfRepo: "google/gemma-4-26B-A4B-it",
    parametersTotal: 25.2,
    parametersActive: 3.8,
    architecture: "MoE transformer, 30 layers, 8 active / 128 total experts",
    contextWindow: 262_144,
    license: "Apache-2.0",
    weightSourceUrl: "https://ai.google.dev/gemma/docs/core/model_card_4",
    codingEvidence: [
      { benchmark: "LiveCodeBench v6", score: 77.1, unit: "%", status: "vendor_reported", sourceUrl: "https://ai.google.dev/gemma/docs/core/model_card_4" },
      { benchmark: "Codeforces", score: 1718, unit: "ELO", status: "vendor_reported", sourceUrl: "https://ai.google.dev/gemma/docs/core/model_card_4" },
      { benchmark: "SWE-bench Verified", score: 35.8, unit: "%", status: "independent", harness: "common Claude Code harness (Kwaipilot)", sourceUrl: "https://llmcheck.net/blog/qwen-36-vs-gemma-4-deep-technical-comparison" },
    ],
    notes: "Fast MoE with only 3.8B active params; weaker coding/agentic performance than Gemma 4 31B and GLM-5.3.",
  },
  {
    key: "nvidia/nemotron-3.5-super-vl",
    canonicalId: "nvidia/nemotron-3.5-super-vl",
    displayName: "NVIDIA Nemotron 3.5 Super VL",
    aliases: ["nvidia/nemotron-3.5-super-vl", "nvidia/nvidia-nemotron-3.5-super-vl-120b-a12b", "nemotron-3.5-super-vl-120b-a12b"],
    hfRepo: "nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-BF16",
    parametersTotal: 120,
    parametersActive: 12,
    architecture: "Hybrid Mamba-2–Transformer MoE, 512 routed experts, C-RADIO vision encoder",
    contextWindow: 1_000_000,
    license: "OpenMDW-1.1",
    weightSourceUrl: "https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-BF16",
    codingEvidence: [
      { benchmark: "LiveCodeBench v6", score: 88.22, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/" },
      { benchmark: "SWE-bench Verified", score: 71.10, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/" },
      { benchmark: "SWE-bench Pro", score: 51.78, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/" },
      { benchmark: "Terminal-Bench 2.1", score: 60.67, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/" },
    ],
    notes: "Strong multimodal/long-context free option (1M context, vision+video), but 120B total / 12B active is smaller than GLM-5.3 and lags on agentic coding.",
  },
  {
    key: "nvidia/nemotron-3.5-lightning",
    canonicalId: "nvidia/nemotron-3.5-lightning",
    displayName: "NVIDIA Nemotron 3.5 Lightning",
    aliases: ["nvidia/nemotron-3.5-lightning", "nvidia/nvidia-nemotron-3.5-lightning-30b-a3b"],
    hfRepo: "nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-BF16",
    parametersTotal: 30,
    parametersActive: 3,
    architecture: "Hybrid Mamba-Transformer MoE (text-only)",
    contextWindow: 1_000_000,
    license: "Open weights (HF licence: other)",
    weightSourceUrl: "https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-BF16",
    codingEvidence: [
      { benchmark: "LiveCodeBench", score: 29.77, unit: "%", status: "vendor_reported", note: "base-model CodeGen pass@1", sourceUrl: "https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/" },
    ],
    notes: "Fast 30B-A3B text model for cheap drafting; not a top coding model.",
  },
  {
    key: "nvidia/nemotron-3-nano-omni",
    canonicalId: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    displayName: "NVIDIA Nemotron 3 Nano Omni",
    aliases: ["nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "nvidia/nemotron-3-nano-omni-30b-a3b", "nvidia/nemotron-3-nano-omni"],
    hfRepo: "nvidia/Nemotron-3-Nano-Omni-30B-A3B-Reasoning-BF16",
    parametersTotal: 30,
    parametersActive: 3,
    architecture: "Hybrid Mamba2-Transformer MoE omni (text/image/audio/video in)",
    contextWindow: 262_144,
    license: "NVIDIA Open Model License",
    weightSourceUrl: "https://huggingface.co/nvidia/Nemotron-3-Nano-Omni-30B-A3B-Reasoning-BF16",
    codingEvidence: [
      { benchmark: "LiveCodeBench", score: 63.2, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/files/NVIDIA-Nemotron-3-Omni-report.pdf" },
      { benchmark: "SciCode", score: 32.0, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/files/NVIDIA-Nemotron-3-Omni-report.pdf" },
    ],
    notes: "Best used for vision/OCR/video/document tasks (OCRBench, OSWorld 47.4) rather than hard coding.",
  },
  {
    key: "nvidia/nemotron-3-ultra",
    canonicalId: "nvidia/nemotron-3-ultra-550b-a55b",
    displayName: "NVIDIA Nemotron 3 Ultra",
    aliases: ["nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3-ultra-550b-a55b-bf16", "nvidia/nemotron-3-ultra"],
    hfRepo: "nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16",
    parametersTotal: 550,
    parametersActive: 55,
    architecture: "Latent-MoE hybrid Mamba-Transformer (text)",
    contextWindow: 1_000_000,
    license: "Open weights (HF licence: other)",
    weightSourceUrl: "https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16",
    codingEvidence: [
      { benchmark: "SWE-bench Verified", score: 73.93, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/" },
      { benchmark: "SWE-bench Pro", score: 49.66, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/" },
      { benchmark: "Terminal-Bench 2.1", score: 54.78, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/" },
      { benchmark: "LiveCodeBench v6", score: 89.21, unit: "%", status: "vendor_reported", sourceUrl: "https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/" },
    ],
    notes: "Large 550B/55B-active model with strong LiveCodeBench, but weaker than GLM-5.3 and even Nemotron 3.5 Super on agentic software-engineering benchmarks.",
  },
  {
    key: "recursive/flint-v1.1",
    canonicalId: "recursive/flint-v1.1",
    displayName: "Recursive Flint 1.1",
    aliases: ["recursive/flint-v1.1", "recursivesi/flint-v1.1", "recursive/flint-latest"],
    hfRepo: "RecursiveSI/flint-v1.1",
    parametersTotal: 39.8,
    parametersActive: 2.5,
    architecture: "Decoder-only MoE, 49 layers, 256 routed experts (6 selected + 1 shared)",
    contextWindow: 262_144,
    license: "Apache-2.0",
    weightSourceUrl: "https://huggingface.co/RecursiveSI/flint-v1.1",
    codingEvidence: [
      { benchmark: "SWE-bench Verified", score: 76.6, unit: "%", status: "vendor_reported", harness: "mini-swe-agent, pass@1 mean over 5", sourceUrl: "https://huggingface.co/RecursiveSI/flint-v1.1" },
      { benchmark: "SWE-bench Pro v2", score: 91.5, unit: "%", status: "vendor_reported", harness: "mini-swe-agent, pass@1 mean over 5", sourceUrl: "https://docs.recursive.com/models/benchmarks" },
      { benchmark: "Terminal-Bench 2.1", score: 64.5, unit: "%", status: "vendor_reported", harness: "Terminus 2, mean pass@1 over 5", sourceUrl: "https://docs.recursive.com/models/benchmarks" },
      { benchmark: "LiveCodeBench v6", score: 80.3, unit: "%", status: "vendor_reported", note: "Flint 1.0 reported; 1.1 not given; independent Flint run 82.2% on 45 tasks", sourceUrl: "https://github.com/DataCraftsmanAU/flint-independent-eval" },
    ],
    notes: "Very efficient coding-agent specialist (39.8B total / ~2.5B active). Strong for its size; SWE-bench Verified trails GLM-5.3 by ~19 points, though SWE-bench Pro v2 numbers are not comparable across harnesses.",
  },
  {
    key: "prime-intellect/intellect-4",
    canonicalId: "prime-intellect/intellect-4",
    displayName: "Prime Intellect INTELLECT-4",
    aliases: ["prime-intellect/intellect-4", "primeintellect/intellect-4"],
    hfRepo: "PrimeIntellect/INTELLECT-4",
    parametersTotal: 284,
    parametersActive: 13,
    architecture: "DeepSeek-V4-architecture MoE with hybrid compressed sparse attention (released Dec 2026)",
    contextWindow: 1_048_576,
    license: "MIT",
    weightSourceUrl: "https://huggingface.co/PrimeIntellect/INTELLECT-4",
    codingEvidence: [
      { benchmark: "Published coding benchmarks", status: "not_published", sourceUrl: "https://huggingface.co/PrimeIntellect/INTELLECT-4", note: "Released 2026-12-19 with no official benchmark table yet; benchmark before ranking" },
    ],
    notes: "Newly released 284B/13B-active MIT model derived from the DeepSeek V4 Flash architecture. No published coding evidence yet — run our own benchmark before trusting it.",
  },
  {
    key: "liquid/lfm-3-1.7b",
    canonicalId: "liquid/lfm-3-1.7b",
    displayName: "LiquidAI LFM3-1.7B",
    aliases: ["liquid/lfm-3-1.7b", "liquidai/lfm3-1.7b", "lfm3-1.7b"],
    hfRepo: "LiquidAI/LFM3-1.7B",
    parametersTotal: 1.7,
    architecture: "Compact dense edge model",
    contextWindow: 262_144,
    license: "LFM Open License (HF licence: other)",
    weightSourceUrl: "https://huggingface.co/LiquidAI/LFM3-1.7B",
    codingEvidence: [],
    notes: "Tiny edge model for lightweight tasks; not competitive for coding or design.",
  },
  {
    key: "openai/gpt-oss-120b",
    canonicalId: "openai/gpt-oss-120b",
    displayName: "OpenAI gpt-oss-120b",
    aliases: ["openai/gpt-oss-120b", "gpt-oss-120b"],
    hfRepo: "openai/gpt-oss-120b",
    parametersTotal: 117,
    parametersActive: 5.1,
    architecture: "MoE transformer, 36 layers, 128 experts (4 active)",
    contextWindow: 131_072,
    license: "Apache-2.0",
    weightSourceUrl: "https://huggingface.co/openai/gpt-oss-120b",
    codingEvidence: [],
    notes: "Measured Concept Studio copy/UI score 91 (3 samples) on Groq before free-model benchmarking; top measured reasoning/general free model on Groq.",
  },
  {
    key: "openai/gpt-oss-20b",
    canonicalId: "openai/gpt-oss-20b",
    displayName: "OpenAI gpt-oss-20b",
    aliases: ["openai/gpt-oss-20b", "gpt-oss-20b"],
    hfRepo: "openai/gpt-oss-20b",
    parametersTotal: 20.9,
    parametersActive: 3.6,
    architecture: "MoE transformer, 24 layers, 32 experts (top-4 active)",
    contextWindow: 131_072,
    license: "Apache-2.0",
    weightSourceUrl: "https://huggingface.co/openai/gpt-oss-20b",
    codingEvidence: [],
    notes: "Small Apache-2.0 MoE; measured 100% on our coding and reasoning task suites on Groq (see measured rankings).",
  },
  {
    key: "qwen/qwen3.8-27b",
    canonicalId: "qwen/qwen3.8-27b",
    displayName: "Qwen3.8 27B",
    aliases: ["qwen/qwen3.8-27b", "qwen3.8-27b"],
    hfRepo: "Qwen/Qwen3.8-27B",
    parametersTotal: 27,
    parametersActive: 27,
    architecture: "Dense hybrid Gated DeltaNet + Gated Attention, 64 layers, vision encoder",
    contextWindow: 262_144,
    license: "Apache-2.0",
    weightSourceUrl: "https://huggingface.co/Qwen/Qwen3.8-27B",
    codingEvidence: [
      { benchmark: "LiveCodeBench v6", score: 90.3, unit: "%", status: "vendor_reported", sourceUrl: "https://huggingface.co/Qwen/Qwen3.8-27B" },
      { benchmark: "Terminal-Bench 2.1", score: 73.0, unit: "%", status: "vendor_reported", harness: "Terminus", sourceUrl: "https://huggingface.co/Qwen/Qwen3.8-27B" },
      { benchmark: "SWE-bench Pro", score: 61.7, unit: "%", status: "vendor_reported", sourceUrl: "https://huggingface.co/Qwen/Qwen3.8-27B" },
      { benchmark: "DeepSWE v1.1", score: 42.2, unit: "%", status: "vendor_reported", sourceUrl: "https://huggingface.co/Qwen/Qwen3.8-27B" },
    ],
    notes: "Dense 27B with strong vendor coding benchmarks and native 262K context (extensible to 1M); measured 100% coding and long-context on our suites via Groq.",
  },
  {
    key: "scaledown/toolcall",
    canonicalId: "scaledown/toolcall",
    displayName: "ScaleDown Toolcall",
    aliases: ["scaledown/toolcall", "scaledown/toolcall-fast"],
    utilityOnly: true,
    architecture: "Tool-call utility router",
    license: "Proprietary utility endpoint",
    codingEvidence: [],
    notes: "Constrained tool-call utility — not a general content or coding generator.",
  },
  {
    key: "openrouter/free-router",
    canonicalId: "openrouter/free",
    displayName: "OpenRouter Free Router",
    aliases: ["openrouter/free"],
    utilityOnly: true,
    architecture: "Random free-model router (not a fixed model)",
    codingEvidence: [],
    notes: "Routes each request to a random free model; not deterministic and not a fixed-weight model.",
  },
];

export function normalizeModelId(id: string): string {
  return String(id ?? "").trim().toLowerCase().replace(/:free$/i, "").replace(/^~+/, "").trim();
}

/** Match an endpoint to a verified spec using canonical id, model id or alias. */
export function specForModel(canonicalId: string, modelId = ""): KnownModelSpec | null {
  const keys = new Set([normalizeModelId(canonicalId), normalizeModelId(modelId)]);
  for (const spec of KNOWN_MODEL_SPECS) {
    for (const alias of [spec.canonicalId, ...spec.aliases]) {
      if (keys.has(normalizeModelId(alias))) return spec;
    }
  }
  return null;
}

export function specWeightData(spec: KnownModelSpec) {
  return {
    canonicalId: spec.canonicalId,
    parametersTotal: spec.parametersTotal ?? null,
    parametersActive: spec.parametersActive ?? null,
    architecture: spec.architecture ?? null,
    license: spec.license ?? null,
    weightSourceUrl: spec.weightSourceUrl ?? (spec.hfRepo ? `https://huggingface.co/${spec.hfRepo}` : null),
    weightSpecJson: {
      specKey: spec.key,
      displayName: spec.displayName,
      utilityOnly: spec.utilityOnly === true,
      parametersUnit: "B",
      parametersTotal: spec.parametersTotal ?? null,
      parametersActive: spec.parametersActive ?? null,
      architecture: spec.architecture ?? null,
      contextWindow: spec.contextWindow ?? null,
      license: spec.license ?? null,
      officialSourceUrl: spec.weightSourceUrl ?? null,
      hfRepo: spec.hfRepo ?? null,
      codingEvidence: spec.codingEvidence,
      notes: spec.notes ?? null,
    },
  };
}

/** Apply curated model specs to every matching endpoint (no network). */
export async function applyModelWeightSpecs(db: PrismaClient): Promise<{ matched: number; endpointsUpdated: number }> {
  const endpoints = await db.aiModelEndpoint.findMany({
    where: { active: true },
    select: { id: true, canonicalId: true, modelId: true, weightSpecJson: true },
  });
  let matched = 0;
  let endpointsUpdated = 0;
  for (const ep of endpoints) {
    const spec = specForModel(ep.canonicalId, ep.modelId);
    if (!spec) continue;
    matched += 1;
    const prev = (ep.weightSpecJson ?? {}) as Record<string, unknown>;
    const data = specWeightData(spec);
    await db.aiModelEndpoint.update({
      where: { id: ep.id },
      data: {
        parametersTotal: data.parametersTotal,
        parametersActive: data.parametersActive,
        architecture: data.architecture,
        license: data.license,
        weightSourceUrl: data.weightSourceUrl,
        weightSpecJson: {
          ...data.weightSpecJson,
          ...(prev.hfCrawl ? { hfCrawl: prev.hfCrawl } : {}),
        } as never,
      },
    });
    endpointsUpdated += 1;
  }
  return { matched, endpointsUpdated };
}

interface HuggingFaceModelInfo {
  id?: string;
  safetensors?: { total?: number; parameters?: Record<string, number> };
  cardData?: { license?: string; pipeline_tag?: string; library_name?: string };
  pipeline_tag?: string;
  downloads?: number;
  likes?: number;
  createdAt?: string;
  tags?: string[];
}

export interface WeightCrawlResult {
  crawledAt: string;
  specs: number;
  endpointsUpdated: number;
  hfChecked: number;
  results: Array<{
    spec: string;
    hfRepo?: string;
    ok: boolean;
    hfParametersTotal?: number;
    officialTotal?: number;
    officialActive?: number;
    license?: string;
    pipelineTag?: string;
    downloads?: number;
    sourceUrl?: string;
    error?: string;
  }>;
}

/**
 * Crawl Hugging Face public model metadata for every known open-weight model,
 * compare it against official figures and persist the evidence on matching
 * endpoints. Failures are recorded, never silently treated as verified.
 */
export async function crawlModelWeightSpecs(db: PrismaClient, opts: { timeoutMs?: number } = {}): Promise<WeightCrawlResult> {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const crawledAt = new Date();
  const specs = KNOWN_MODEL_SPECS.filter((spec) => spec.hfRepo);
  const crawlRows = await Promise.all(specs.map(async (spec) => {
    try {
      const res = await fetch(`https://huggingface.co/api/models/${spec.hfRepo}`, {
        headers: { "user-agent": "medyspace-model-intelligence" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`huggingface_http_${res.status}`);
      const info = (await res.json()) as HuggingFaceModelInfo;
      const hfTotal = typeof info.safetensors?.total === "number" ? Math.round((info.safetensors.total / 1e9) * 100) / 100 : undefined;
      const license = info.cardData?.license ?? (info.tags ?? []).find((t) => t.startsWith("license:"))?.slice(8);
      const pipelineTag = info.cardData?.pipeline_tag ?? info.pipeline_tag;
      const result = {
        spec: spec.key,
        hfRepo: spec.hfRepo,
        ok: true,
        hfParametersTotal: hfTotal,
        officialTotal: spec.parametersTotal,
        officialActive: spec.parametersActive,
        license: license ?? spec.license,
        pipelineTag,
        downloads: info.downloads,
        sourceUrl: `https://huggingface.co/${spec.hfRepo}`,
      };
      const hfCrawl = {
        crawledAt: crawledAt.toISOString(),
        hfRepo: spec.hfRepo,
        hfParametersTotal: hfTotal ?? null,
        hfParametersBreakdown: info.safetensors?.parameters ?? null,
        license: license ?? null,
        pipelineTag: pipelineTag ?? null,
        downloads: info.downloads ?? null,
        likes: info.likes ?? null,
        createdAt: info.createdAt ?? null,
      };
      const matching = await db.aiModelEndpoint.findMany({
        where: { active: true },
        select: { id: true, canonicalId: true, modelId: true, weightSpecJson: true },
      });
      let updated = 0;
      for (const ep of matching) {
        const matched = specForModel(ep.canonicalId, ep.modelId);
        if (!matched || matched.key !== spec.key) continue;
        const prev = (ep.weightSpecJson ?? {}) as Record<string, unknown>;
        const data = specWeightData(spec);
        await db.aiModelEndpoint.update({
          where: { id: ep.id },
          data: {
            parametersTotal: data.parametersTotal,
            parametersActive: data.parametersActive,
            architecture: data.architecture,
            license: info.cardData?.license ?? data.license,
            weightSourceUrl: data.weightSourceUrl,
            weightSpecJson: { ...data.weightSpecJson, ...prev, hfCrawl } as never,
          },
        });
        updated += 1;
      }
      return { result, updated };
    } catch (error) {
      const message = String((error as Error)?.message ?? error).slice(0, 200);
      const matching = await db.aiModelEndpoint.findMany({
        where: { active: true },
        select: { id: true, canonicalId: true, modelId: true, weightSpecJson: true },
      });
      const failedCrawl = { crawledAt: crawledAt.toISOString(), hfRepo: spec.hfRepo, error: message };
      let updated = 0;
      for (const ep of matching) {
        const matched = specForModel(ep.canonicalId, ep.modelId);
        if (!matched || matched.key !== spec.key) continue;
        const prev = (ep.weightSpecJson ?? {}) as Record<string, unknown>;
        const data = specWeightData(spec);
        await db.aiModelEndpoint.update({
          where: { id: ep.id },
          data: {
            parametersTotal: data.parametersTotal,
            parametersActive: data.parametersActive,
            architecture: data.architecture,
            license: data.license,
            weightSourceUrl: data.weightSourceUrl,
            weightSpecJson: { ...prev, ...data.weightSpecJson, hfCrawl: failedCrawl } as never,
          },
        });
        updated += 1;
      }
      return { result: { spec: spec.key, hfRepo: spec.hfRepo, ok: false, officialTotal: spec.parametersTotal, officialActive: spec.parametersActive, sourceUrl: `https://huggingface.co/${spec.hfRepo}`, error: message }, updated };
    }
  }));
  return {
    crawledAt: crawledAt.toISOString(),
    specs: KNOWN_MODEL_SPECS.length,
    endpointsUpdated: crawlRows.reduce((sum, row) => sum + row.updated, 0),
    hfChecked: crawlRows.filter((row) => row.result.ok).length,
    results: crawlRows.map((row) => row.result),
  };
}
