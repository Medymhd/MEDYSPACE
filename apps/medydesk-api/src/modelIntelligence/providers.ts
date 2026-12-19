/**
 * Automated AI provider discovery catalogue + adapters.
 *
 * Normalises provider catalogues into provider-specific model endpoints with
 * pricing, context/capability metadata and explicit free-access classification.
 * Discovery is evidence-based: catalogue presence ≠ free access, and a missing
 * credential marks the provider needs_credentials rather than pretending it is
 * available. OpenRouter and Hugging Face expose public catalogues; native
 * providers use their live /models APIs when credentials exist.
 */
import type { PrismaClient } from "@prisma/client";
import { applyModelWeightSpecs } from "./modelSpecs.js";

export type FreeAccessType = "permanent_free_quota" | "limited_free_tier" | "trial_credits" | "paid_only" | "self_hosted" | "unknown";

export interface DiscoveredEndpoint {
  modelId: string;
  canonicalId?: string;
  name?: string;
  family?: string;
  openWeight?: boolean | null;
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
  inputModalities?: string[];
  outputModalities?: string[];
  capabilities?: string[];
  pricing?: Record<string, unknown>;
  freeAccessType?: FreeAccessType;
  rateLimits?: Record<string, unknown>;
  verification?: Record<string, unknown>;
}

export interface ProviderDefinition {
  key: string;
  name: string;
  category: "aggregator" | "native" | "candidate";
  baseUrl?: string;
  docsUrl?: string;
  discoveryMethod: "openrouter_models" | "huggingface_models" | "openai_models" | "gemini_models" | "cloudflare_models";
  requiresApiKey: boolean;
  /** Env vars required for live discovery/calls (never exposed). */
  envKeys?: string[];
  freeAccessSummary: string;
  genericBaseFromEnv?: string;
  genericKeyFromEnv?: string;
  genericModelsFromEnv?: string;
  /** Free access classification documented by the provider (unless per-model discovery overrides it). */
  declaredFreeAccess?: FreeAccessType;
  /** Start as unknown and only classify as limited_free_tier after a live authenticated probe succeeds. */
  requiresFreeProbe?: boolean;
}

const OPEN_WEIGHT_HINTS = ["gpt-oss", "llama", "qwen", "deepseek", "gemma", "mistral", "mixtral", "kimi", "moonshot", "glm", "minimax", "nemotron", "granite", "phi", "yi-", "command-r"];

export const PROVIDER_DEFINITIONS: ProviderDefinition[] = [
  {
    key: "openrouter", name: "OpenRouter", category: "aggregator",
    baseUrl: "https://openrouter.ai/api/v1", docsUrl: "https://openrouter.ai/docs",
    discoveryMethod: "openrouter_models", requiresApiKey: false, envKeys: ["OPENROUTER_API_KEY"],
    freeAccessSummary: "Aggregated catalogue; :free variants have usage limits, not unlimited free inference.",
  },
  {
    key: "groq", name: "Groq", category: "native",
    baseUrl: "https://api.groq.com/openai/v1", docsUrl: "https://console.groq.com/docs/models",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["GROQ_API_KEY"],
    freeAccessSummary: "Free tier with provider rate limits; live probe verifies the configured key can call the listed models. Not unlimited free inference.",
    declaredFreeAccess: "limited_free_tier",
  },
  {
    key: "gemini", name: "Google Gemini API", category: "native",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta", docsUrl: "https://ai.google.dev/gemini-api/docs",
    discoveryMethod: "gemini_models", requiresApiKey: true, envKeys: ["GEMINI_API_KEY"],
    freeAccessSummary: "Free tier depends on Google project/billing eligibility. Starts unknown and becomes limited_free_tier only after a live authenticated probe succeeds.",
    requiresFreeProbe: true,
  },
  {
    key: "cerebras", name: "Cerebras", category: "native",
    baseUrl: "https://api.cerebras.ai/v1", docsUrl: "https://inference-docs.cerebras.ai/",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["CEREBRAS_API_KEY"],
    freeAccessSummary: "Documented trial ($5) requires a verified payment method and expires after 30 days — not permanent free.",
    declaredFreeAccess: "trial_credits",
  },
  {
    key: "cloudflare", name: "Cloudflare Workers AI", category: "native",
    baseUrl: "https://api.cloudflare.com/client/v4", docsUrl: "https://developers.cloudflare.com/workers-ai/",
    discoveryMethod: "cloudflare_models", requiresApiKey: true, envKeys: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"],
    freeAccessSummary: "10,000 Neurons/day free allocation; some newer models require paid billing.",
    declaredFreeAccess: "limited_free_tier",
  },
  {
    key: "mistral", name: "Mistral AI", category: "native",
    baseUrl: "https://api.mistral.ai/v1", docsUrl: "https://docs.mistral.ai/",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["MISTRAL_API_KEY"],
    freeAccessSummary: "Free experiment tier depends on account verification and rate limits; classified only after a live authenticated probe succeeds.",
    requiresFreeProbe: true,
  },
  {
    key: "sambanova", name: "SambaNova Cloud", category: "native",
    baseUrl: "https://api.sambanova.ai/v1", docsUrl: "https://docs.sambanova.ai/",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["SAMBANOVA_API_KEY"],
    freeAccessSummary: "Free tier availability depends on account/plan; classified only after a live authenticated probe succeeds.",
    requiresFreeProbe: true,
  },
  {
    key: "github", name: "GitHub Models", category: "native",
    baseUrl: "https://models.github.ai/inference", docsUrl: "https://docs.github.com/en/github-models",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["GITHUB_MODELS_TOKEN", "GITHUB_TOKEN"],
    freeAccessSummary: "Free with GitHub account rate limits and model-specific quotas; never unlimited inference.",
    declaredFreeAccess: "limited_free_tier",
  },
  {
    key: "nebius", name: "Nebius AI Studio", category: "candidate",
    baseUrl: "https://api.studio.nebius.ai/v1", docsUrl: "https://docs.nebius.com/studio/inference",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["NEBIUS_API_KEY"],
    freeAccessSummary: "Promotional trial credits — expires/limited, never treated as permanent free.",
    declaredFreeAccess: "trial_credits",
  },
  {
    key: "together", name: "Together AI", category: "candidate",
    baseUrl: "https://api.together.xyz/v1", docsUrl: "https://docs.together.ai/",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["TOGETHER_API_KEY"],
    freeAccessSummary: "Candidate provider — paid/credits; free status unverified.",
  },
  {
    key: "fireworks", name: "Fireworks AI", category: "candidate",
    baseUrl: "https://api.fireworks.ai/inference/v1", docsUrl: "https://docs.fireworks.ai/",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["FIREWORKS_API_KEY"],
    freeAccessSummary: "Candidate provider — credits/paid; free status unverified.",
  },
  {
    key: "deepinfra", name: "DeepInfra", category: "candidate",
    baseUrl: "https://api.deepinfra.com/v1/openai", docsUrl: "https://deepinfra.com/docs",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["DEEPINFRA_API_KEY"],
    freeAccessSummary: "Candidate provider — paid/credits; free status unverified.",
  },
  {
    key: "novita", name: "Novita AI", category: "candidate",
    baseUrl: "https://api.novita.ai/v3/openai", docsUrl: "https://novita.ai/docs",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["NOVITA_API_KEY"],
    freeAccessSummary: "Candidate provider — credits/paid; free status unverified.",
  },
  {
    key: "nvidia", name: "NVIDIA NIM", category: "candidate",
    baseUrl: "https://integrate.api.nvidia.com/v1", docsUrl: "https://build.nvidia.com/",
    discoveryMethod: "openai_models", requiresApiKey: true, envKeys: ["NVIDIA_API_KEY", "NGC_API_KEY"],
    freeAccessSummary: "Candidate provider — developer credits/paid; free status unverified.",
  },
];

function envOf(key: string): string {
  return String(process.env[key] ?? "").trim();
}

function envReady(def: ProviderDefinition): boolean {
  // Public-catalogue providers are discoverable without an inference key; presence
  // of a key is not assumed to mean free inference credits.
  if (!def.requiresApiKey) return true;
  if (!def.envKeys || !def.envKeys.length) return true;
  // Some providers have alternative env keys (e.g. NVIDIA_API_KEY OR NGC_API_KEY).
  if (def.key === "nvidia") return Boolean(envOf("NVIDIA_API_KEY") || envOf("NGC_API_KEY"));
  return def.envKeys.every((k) => Boolean(envOf(k)));
}

function canonicalFor(modelId: string): string {
  return modelId.toLowerCase().replace(/:free$/i, "").replace(/^models\//, "").trim();
}

function familyFor(canonical: string): string {
  const c = canonical;
  if (c.includes("/")) return c.split("/")[0]!.slice(0, 40);
  return c.split("-")[0]!.slice(0, 40) || "unknown";
}

function looksOpenWeight(modelId: string): boolean | null {
  const low = modelId.toLowerCase();
  if (OPEN_WEIGHT_HINTS.some((hint) => low.includes(hint))) return true;
  return null;
}

function capabilitiesFor(opts: { inputModalities?: string[]; params?: string[]; contextWindow?: number | null }): string[] {
  const caps = new Set<string>(["chat"]);
  const inputs = (opts.inputModalities ?? []).map((m) => m.toLowerCase());
  const params = (opts.params ?? []).map((p) => p.toLowerCase());
  if (inputs.includes("image") || inputs.includes("vision")) caps.add("vision");
  if (inputs.includes("audio")) caps.add("audio");
  if (inputs.includes("video")) caps.add("video");
  if (params.includes("tools") || params.includes("function_calling")) caps.add("tools");
  if (params.includes("reasoning") || params.includes("include_reasoning")) caps.add("reasoning");
  if (params.includes("structured_outputs") || params.includes("response_format") || params.includes("json_mode")) caps.add("structured_output");
  if (params.includes("stream") || params.includes("streaming") || params.length === 0) caps.add("streaming");
  if ((opts.contextWindow ?? 0) >= 100_000) caps.add("long_context");
  return [...caps];
}

function pricingPerMillion(input?: unknown, output?: unknown, extra?: Record<string, unknown>): Record<string, unknown> {
  const inNum = Number(input);
  const outNum = Number(output);
  return {
    ...(Number.isFinite(inNum) ? { inputPerMillion: Math.round(inNum * 1_000_000 * 1e6) / 1e6 } : {}),
    ...(Number.isFinite(outNum) ? { outputPerMillion: Math.round(outNum * 1_000_000 * 1e6) / 1e6 } : {}),
    ...(extra ?? {}),
    currency: "USD",
  };
}

async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (body as { error?: { message?: string } | string; message?: string } | null)?.error;
    const detail = typeof msg === "string" ? msg : msg?.message ?? (body as { message?: string } | null)?.message ?? `HTTP ${res.status}`;
    const error = new Error(String(detail).slice(0, 240)) as Error & { httpStatus?: number };
    error.httpStatus = res.status;
    throw error;
  }
  return { status: res.status, body };
}

/** True only when token pricing is zero and no per-request/image/search fee applies. */
export function isOpenRouterFreeEntry(id: string, pricing: Record<string, unknown>): boolean {
  if (/:free$/i.test(id)) return true;
  const prompt = Number(pricing.prompt);
  const completion = Number(pricing.completion);
  if (!(Number.isFinite(prompt) && Number.isFinite(completion) && prompt === 0 && completion === 0)) return false;
  for (const key of ["request", "image", "web_search", "internal_reasoning"]) {
    const fee = Number(pricing[key] ?? 0);
    if (Number.isFinite(fee) && fee > 0) return false;
  }
  return true;
}

async function discoverOpenRouter(): Promise<DiscoveredEndpoint[]> {
  const { body } = await fetchJson("https://openrouter.ai/api/v1/models");
  const rows = Array.isArray((body as { data?: unknown[] })?.data) ? (body as { data: Record<string, unknown>[] }).data : [];
  return rows.map((row) => {
    const id = String(row.id ?? "").trim();
    const pricing = (row.pricing ?? {}) as Record<string, unknown>;
    const freeVariant = isOpenRouterFreeEntry(id, pricing);
    const architecture = (row.architecture ?? {}) as { input_modalities?: string[]; output_modalities?: string[] };
    const context = Number(row.context_length);
    const topProvider = (row.top_provider ?? {}) as { max_completion_tokens?: number };
    return {
      modelId: id,
      canonicalId: canonicalFor(String(row.canonical_slug ?? id)),
      name: String(row.name ?? id),
      family: familyFor(canonicalFor(String(row.canonical_slug ?? id))),
      openWeight: looksOpenWeight(id),
      contextWindow: Number.isFinite(context) ? context : null,
      maxOutputTokens: Number.isFinite(Number(topProvider.max_completion_tokens)) ? Number(topProvider.max_completion_tokens) : null,
      inputModalities: architecture.input_modalities ?? [],
      outputModalities: architecture.output_modalities ?? ["text"],
      capabilities: capabilitiesFor({ inputModalities: architecture.input_modalities, params: (row.supported_parameters as string[]) ?? [], contextWindow: Number.isFinite(context) ? context : null }),
      pricing: pricingPerMillion(pricing.prompt, pricing.completion, { source: "openrouter_catalogue" }),
      freeAccessType: freeVariant ? "limited_free_tier" : "paid_only",
      verification: { catalogue: "openrouter.ai/api/v1/models", note: freeVariant ? "Free variant carries provider usage limits; not unlimited free inference." : "Paid catalogue pricing listed." },
    } satisfies DiscoveredEndpoint;
  }).filter((x) => x.modelId);
}

async function discoverHuggingFace(): Promise<DiscoveredEndpoint[]> {
  const { body } = await fetchJson("https://huggingface.co/api/models?inference_provider=all&sort=downloads&direction=-1&limit=60");
  const rows = Array.isArray(body) ? (body as Record<string, unknown>[]) : [];
  return rows.map((row) => {
    const id = String(row.id ?? row.modelId ?? "").trim();
    const tags = Array.isArray(row.tags) ? (row.tags as string[]) : [];
    const pipeline = String(row.pipeline_tag ?? "text-generation");
    const capabilities = ["chat", ...(pipeline.includes("image") ? ["vision"] : []), ...(tags.includes("text-generation") ? [] : [])];
    return {
      modelId: id,
      canonicalId: canonicalFor(id),
      name: String(row.modelId ?? id),
      family: familyFor(canonicalFor(id)),
      openWeight: row.gated === true ? null : true,
      contextWindow: null,
      maxOutputTokens: null,
      inputModalities: pipeline.includes("image") ? ["text", "image"] : ["text"],
      outputModalities: pipeline.includes("image") ? ["text", "image"] : ["text"],
      capabilities: [...new Set(capabilities)],
      pricing: {},
      freeAccessType: "unknown",
      verification: { catalogue: "huggingface.co/api/models", note: "Model/provider mapping discovered. Free Hub account includes no Inference Provider credits; live access not assumed." },
    } satisfies DiscoveredEndpoint;
  }).filter((x) => x.modelId);
}

async function discoverOpenAICompatible(def: ProviderDefinition): Promise<DiscoveredEndpoint[]> {
  const base = (def.genericBaseFromEnv ? envOf(def.genericBaseFromEnv) : "") || def.baseUrl || "";
  const key = (def.genericKeyFromEnv ? envOf(def.genericKeyFromEnv) : "") || (def.envKeys ?? []).map((k) => envOf(k)).find(Boolean) || "";
  if (!base) throw new Error("base_url_missing");
  let rows: Record<string, unknown>[] = [];
  try {
    const { body } = await fetchJson(`${base.replace(/\/+$/, "")}/models`, key ? { headers: { authorization: `Bearer ${key}` } } : {});
    rows = Array.isArray(body) ? (body as Record<string, unknown>[]) : Array.isArray((body as { data?: unknown[] })?.data) ? ((body as { data: Record<string, unknown>[] }).data) : [];
  } catch (error) {
    // Some gateways (e.g. b.ai) do not expose a public /models endpoint; use configured catalogue list as endpoint evidence.
    if (def.genericModelsFromEnv) {
      const configured = envOf(def.genericModelsFromEnv).split(",").map((v) => v.trim()).filter(Boolean);
      if (configured.length) rows = configured.map((id) => ({ id }));
      else throw error;
    } else throw error;
  }
  const CHAT_EXCLUDE = /(whisper|tts|orpheus|speech|audio|guard|safeguard|embed|rerank|transcribe|realtime|moderation|video|image|dall-?e|imagen|veo)/i;
  return rows.filter((row) => {
    const id = String(row.id ?? "").trim();
    return Boolean(id) && !CHAT_EXCLUDE.test(id);
  }).map((row) => {
    const id = String(row.id ?? "").trim();
    const context = Number(row.context_window ?? row.context_length ?? row.max_context_length);
    const ownedBy = String(row.owned_by ?? row.owned ?? "").trim();
    const canonical = canonicalFor(id);
    let freeAccessType: FreeAccessType = "unknown";
    if (def.key === "cerebras") freeAccessType = "trial_credits";
    else if (def.key === "cloudflare") freeAccessType = "limited_free_tier";
    else if (def.requiresFreeProbe) freeAccessType = "unknown";
    else if (def.declaredFreeAccess) freeAccessType = def.declaredFreeAccess;
    return {
      modelId: id,
      canonicalId: canonical,
      name: String(row.name ?? id),
      family: familyFor(canonical),
      openWeight: looksOpenWeight(id),
      contextWindow: Number.isFinite(context) ? context : null,
      maxOutputTokens: Number.isFinite(Number(row.max_completion_tokens)) ? Number(row.max_completion_tokens) : null,
      inputModalities: ["text"],
      outputModalities: ["text"],
      capabilities: capabilitiesFor({ contextWindow: Number.isFinite(context) ? context : null, params: ["tools", "streaming"] }),
      pricing: {},
      freeAccessType,
      verification: { liveEndpoint: `${base.replace(/\/+$/, "")}/models`, ownedBy: ownedBy || null, note: def.freeAccessSummary },
    } satisfies DiscoveredEndpoint;
  }).filter((x) => x.modelId);
}

async function discoverGemini(def: ProviderDefinition): Promise<DiscoveredEndpoint[]> {
  const key = envOf("GEMINI_API_KEY");
  const { body } = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=100`);
  const rows = Array.isArray((body as { models?: unknown[] })?.models) ? (body as { models: Record<string, unknown>[] }).models : [];
  return rows.filter((row) => {
    const rawName = String(row.name ?? "").replace(/^models\//, "");
    const methods = Array.isArray(row.supportedGenerationMethods) ? (row.supportedGenerationMethods as string[]) : [];
    return Boolean(rawName) && methods.includes("generateContent") && !/(tts|embedding|aqa|imagen|veo|learnlm)/i.test(rawName);
  }).map((row) => {
    const rawName = String(row.name ?? "").replace(/^models\//, "");
    const methods = Array.isArray(row.supportedGenerationMethods) ? (row.supportedGenerationMethods as string[]) : [];
    const inputTokens = Number(row.inputTokenLimit);
    return {
      modelId: rawName,
      canonicalId: canonicalFor(rawName),
      name: String(row.displayName ?? rawName),
      family: "google",
      openWeight: null,
      contextWindow: Number.isFinite(inputTokens) ? inputTokens : null,
      maxOutputTokens: Number.isFinite(Number(row.outputTokenLimit)) ? Number(row.outputTokenLimit) : null,
      inputModalities: ["text", ...(Array.isArray(row.inputModalities) ? row.inputModalities : [])],
      outputModalities: ["text"],
      capabilities: capabilitiesFor({ inputModalities: Array.isArray(row.inputModalities) ? (row.inputModalities as string[]) : [], contextWindow: Number.isFinite(inputTokens) ? inputTokens : null }),
      pricing: {},
      freeAccessType: def.requiresFreeProbe ? "unknown" : def.declaredFreeAccess ?? "unknown",
      verification: { liveEndpoint: "generativelanguage.googleapis.com/v1beta/models", methods, note: def.freeAccessSummary },
    } satisfies DiscoveredEndpoint;
  }).filter((x) => x.modelId && (x.capabilities.includes("chat")));
}

async function discoverCloudflare(def: ProviderDefinition): Promise<DiscoveredEndpoint[]> {
  const account = envOf("CLOUDFLARE_ACCOUNT_ID");
  const token = envOf("CLOUDFLARE_API_TOKEN");
  const { body } = await fetchJson(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/models/search?per_page=100`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const rows = Array.isArray((body as { result?: unknown[] })?.result) ? (body as { result: Record<string, unknown>[] }).result : [];
  const CHAT_EXCLUDE = /(whisper|tts|orpheus|speech|audio|guard|safeguard|embed|rerank|transcribe|realtime|moderation|video|image|dall-?e|imagen|veo)/i;
  return rows.filter((row) => Boolean(String(row.id ?? row.name ?? "").trim()) && !CHAT_EXCLUDE.test(String(row.id ?? row.name ?? ""))).map((row) => {
    const id = String(row.id ?? row.name ?? "").trim();
    return {
      modelId: id,
      canonicalId: canonicalFor(id),
      name: String(row.name ?? row.id ?? id),
      family: familyFor(canonicalFor(id)),
      openWeight: looksOpenWeight(id),
      contextWindow: null,
      maxOutputTokens: null,
      inputModalities: ["text"],
      outputModalities: ["text"],
      capabilities: ["chat", "streaming"],
      pricing: {},
      freeAccessType: def.declaredFreeAccess ?? "limited_free_tier",
      verification: { liveEndpoint: "cloudflare workers-ai models/search", note: def.freeAccessSummary },
    } satisfies DiscoveredEndpoint;
  }).filter((x) => x.modelId);
}

async function discoverFor(def: ProviderDefinition): Promise<DiscoveredEndpoint[]> {
  if (def.discoveryMethod === "openrouter_models") return discoverOpenRouter();
  if (def.discoveryMethod === "huggingface_models") return discoverHuggingFace();
  if (def.discoveryMethod === "gemini_models") return discoverGemini(def);
  if (def.discoveryMethod === "cloudflare_models") return discoverCloudflare(def);
  return discoverOpenAICompatible(def);
}

export interface FreeAccessProbe {
  ok: boolean;
  model: string | null;
  latencyMs: number;
  httpStatus: number | null;
  checkedAt: string;
  rateLimited: boolean;
  error: string | null;
  note: string;
}

function slugKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}

function pickProbeModels(def: ProviderDefinition, endpoints: DiscoveredEndpoint[]): string[] {
  const configured = envOf(`${slugKey(def.key)}_MODEL`);
  const chat = endpoints.filter((ep) => {
    const id = ep.modelId.toLowerCase();
    if (ep.capabilities && !ep.capabilities.includes("chat")) return false;
    if (/(embed|whisper|tts|speech|audio|rerank|moderation|guard|image|video|realtime|transcribe|dall-?e|imagen|veo)/i.test(id)) return false;
    return !/:free$/i.test(id) || def.key === "openrouter";
  });
  const scored = chat.map((ep) => {
    const id = ep.modelId.toLowerCase();
    let score = 0;
    if (/(mini|flash|instant|small|8b|7b|3b|lite|haiku|turbo)/i.test(id)) score += 6;
    if (/(instruct|chat|reasoning|70b|120b|27b|31b|32b|medium|large)/i.test(id)) score += 2;
    if (/(preview|experimental|alpha|beta|thinking|reasoner)/i.test(id)) score -= 1;
    if (ep.freeAccessType === "limited_free_tier" || ep.freeAccessType === "permanent_free_quota") score += 1;
    return { id: ep.modelId, score };
  }).sort((a, b) => b.score - a.score);
  const preferred = [configured, ...scored.map((s) => s.id)].filter((v): v is string => Boolean(v));
  return [...new Set(preferred)].slice(0, 2);
}

/**
 * One tiny authenticated generation call proves whether the configured key can
 * access the provider. For requiresFreeProbe providers this is the only basis
 * on which we classify endpoints as limited_free_tier; a failed probe leaves
 * them unknown and records the exact error.
 */
export async function probeProviderFreeAccess(def: ProviderDefinition, endpoints: DiscoveredEndpoint[], now = new Date()): Promise<FreeAccessProbe> {
  const started = Date.now();
  const models = pickProbeModels(def, endpoints);
  if (!models.length) {
    return { ok: false, model: null, latencyMs: 0, httpStatus: null, checkedAt: now.toISOString(), rateLimited: false, error: "no_chat_model_to_probe", note: "Probe skipped: no eligible chat model discovered." };
  }
  let lastError: string | null = null;
  let lastStatus: number | null = null;
  let lastRateLimited = false;
  let lastModel: string | null = null;
  for (const model of models) {
    lastModel = model;
    try {
      if (def.key === "gemini") {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(envOf("GEMINI_API_KEY"))}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply with OK" }] }], generationConfig: { maxOutputTokens: 8, temperature: 0 } }),
          signal: AbortSignal.timeout(15_000),
        });
        const body = await res.json().catch(() => null) as { error?: { message?: string; status?: string } } | null;
        if (res.ok) {
          return { ok: true, model, latencyMs: Date.now() - started, httpStatus: res.status, checkedAt: now.toISOString(), rateLimited: false, error: null, note: "Live authenticated generateContent succeeded." };
        }
        lastStatus = res.status;
        lastRateLimited = res.status === 429;
        lastError = String(body?.error?.message ?? `gemini_http_${res.status}`).slice(0, 200);
        continue;
      }
      let base = (def.genericBaseFromEnv ? envOf(def.genericBaseFromEnv) : "") || def.baseUrl || "";
      let key = (def.genericKeyFromEnv ? envOf(def.genericKeyFromEnv) : "") || (def.envKeys ?? []).map((k) => envOf(k)).find(Boolean) || "";
      if (def.key === "cloudflare") {
        base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(envOf("CLOUDFLARE_ACCOUNT_ID"))}/ai/v1`;
        key = envOf("CLOUDFLARE_API_TOKEN");
      }
      if (!base || !key) throw new Error("probe_credentials_missing");
      const res = await fetch(`${base.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ model, max_tokens: 16, temperature: 0, messages: [{ role: "user", content: "Reply with OK" }] }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = await res.json().catch(() => null) as { error?: { message?: string } | string; choices?: unknown[] } | null;
      if (res.ok) {
        return { ok: true, model, latencyMs: Date.now() - started, httpStatus: res.status, checkedAt: now.toISOString(), rateLimited: false, error: null, note: "Live authenticated chat completion succeeded." };
      }
      lastStatus = res.status;
      const msg = typeof body?.error === "string" ? body.error : body?.error?.message ?? `http_${res.status}`;
      lastRateLimited = res.status === 429 || /rate.?limit|quota|too many requests/i.test(String(msg));
      lastError = String(msg).slice(0, 200);
      // Auth/billing failures will not be fixed by trying another model.
      if ([401, 402, 403].includes(res.status)) break;
    } catch (error) {
      lastStatus = 0;
      lastRateLimited = false;
      lastError = String((error as Error)?.message ?? error).slice(0, 200);
      break;
    }
  }
  return {
    ok: false, model: lastModel, latencyMs: Date.now() - started, httpStatus: lastStatus,
    checkedAt: now.toISOString(), rateLimited: lastRateLimited, error: lastError ?? "probe_failed",
    note: lastRateLimited ? "Probe hit a rate/quota limit; free access not confirmed." : "Probe failed; free access not confirmed.",
  };
}

export interface DiscoveryOptions {
  providerKeys?: string[];
  now?: Date;
}

export async function runProviderDiscovery(db: PrismaClient, opts: DiscoveryOptions = {}) {
  const now = opts.now ?? new Date();
  const wanted = opts.providerKeys?.length ? new Set(opts.providerKeys.map((k) => k.toLowerCase())) : null;
  const definitions = PROVIDER_DEFINITIONS.filter((d) => !wanted || wanted.has(d.key));
  const summary: Array<{ key: string; status: string; models: number; freeAccessModels: number; latencyMs: number | null; error?: string }> = [];
  let discoveredModels = 0;
  for (const def of definitions) {
    const baseUrl = def.genericBaseFromEnv ? envOf(def.genericBaseFromEnv) || def.baseUrl : def.baseUrl;
    const configured = envReady(def);
    const providerData = {
      key: def.key, name: def.name, category: def.category, baseUrl: baseUrl || null, docsUrl: def.docsUrl ?? null,
      discoveryMethod: def.discoveryMethod, requiresApiKey: def.requiresApiKey, freeAccessSummary: def.freeAccessSummary,
    };
    await db.aiProvider.upsert({
      where: { key: def.key },
      create: { ...providerData, configured, status: configured ? "candidate" : "needs_credentials" },
      update: { ...providerData, configured },
    });
    if (!configured) {
      const error = `Missing credentials: ${(def.envKeys ?? []).join(", ")}`;
      await db.aiProvider.update({ where: { key: def.key }, data: { status: "needs_credentials", lastError: error, metadataJson: { missingEnv: def.envKeys ?? [] } as never } });
      await db.aiProviderHealthCheck.create({ data: { providerKey: def.key, status: "needs_credentials", latencyMs: null, httpStatus: null, modelCount: 0, error, checkedAt: now, detailsJson: { configured: false } as never } });
      summary.push({ key: def.key, status: "needs_credentials", models: 0, freeAccessModels: 0, latencyMs: null, error });
      continue;
    }
    const started = Date.now();
    try {
      const endpoints = await discoverFor(def);
      const latencyMs = Date.now() - started;
      // Providers with uncertain free access are only classified after a live
      // authenticated probe succeeds; declared free tiers record probe evidence.
      let probe: FreeAccessProbe | null = null;
      if (endpoints.length && def.discoveryMethod !== "openrouter_models") {
        probe = await probeProviderFreeAccess(def, endpoints, now);
        for (const ep of endpoints) {
          if (def.requiresFreeProbe) ep.freeAccessType = probe.ok ? "limited_free_tier" : "unknown";
          else if (def.declaredFreeAccess) ep.freeAccessType = def.declaredFreeAccess;
          ep.verification = { ...(ep.verification ?? {}), liveProbe: probe, freeAccessPolicy: def.freeAccessSummary };
        }
      }
      let freeAccessModels = 0;
      const seenIds = new Set<string>();
      for (const ep of endpoints.slice(0, 1000)) {
        seenIds.add(ep.modelId);
        const freeAccessType = ep.freeAccessType ?? "unknown";
        if (["permanent_free_quota", "limited_free_tier", "trial_credits"].includes(freeAccessType)) freeAccessModels += 1;
        const canonical = ep.canonicalId || canonicalFor(ep.modelId);
        const data = {
          canonicalId: canonical,
          name: ep.name ?? ep.modelId,
          family: ep.family ?? familyFor(canonical),
          openWeight: ep.openWeight ?? null,
          contextWindow: ep.contextWindow ?? null,
          maxOutputTokens: ep.maxOutputTokens ?? null,
          inputModalities: ep.inputModalities ?? ["text"],
          outputModalities: ep.outputModalities ?? ["text"],
          capabilities: ep.capabilities ?? ["chat"],
          pricingJson: (ep.pricing ?? {}) as never,
          freeAccessType,
          rateLimitsJson: (ep.rateLimits ?? {}) as never,
          status: "available",
          active: true,
          verificationJson: { ...(ep.verification ?? {}), verifiedAt: now.toISOString(), verification: "live_provider_catalogue" } as never,
          lastSeenAt: now,
          lastVerifiedAt: now,
        };
        await db.aiModelEndpoint.upsert({
          where: { providerKey_modelId: { providerKey: def.key, modelId: ep.modelId } },
          create: { providerKey: def.key, modelId: ep.modelId, ...data },
          update: data,
        });
      }
      if (seenIds.size) {
        await db.aiModelEndpoint.updateMany({
          where: { providerKey: def.key, modelId: { notIn: [...seenIds] }, active: true },
          data: { active: false, status: "unavailable" },
        });
      }
      await db.aiProvider.update({
        where: { key: def.key },
        data: {
          status: "ready", configured: true, lastDiscoveredAt: now, lastHealthAt: now, lastError: null,
          metadataJson: { endpointCount: seenIds.size, freeAccessModels, latencyMs, lastDiscoverySource: def.discoveryMethod, liveProbe: probe } as never,
        },
      });
      await db.aiProviderHealthCheck.create({
        data: { providerKey: def.key, status: "ready", latencyMs, httpStatus: 200, modelCount: seenIds.size, error: null, checkedAt: now, detailsJson: { freeAccessModels, discoveryMethod: def.discoveryMethod, liveProbe: probe } as never },
      });
      discoveredModels += seenIds.size;
      summary.push({ key: def.key, status: "ready", models: seenIds.size, freeAccessModels, latencyMs });
    } catch (error) {
      const latencyMs = Date.now() - started;
      const message = String((error as Error)?.message ?? error).slice(0, 240);
      const httpStatus = Number((error as { httpStatus?: number })?.httpStatus) || null;
      await db.aiProvider.update({
        where: { key: def.key },
        data: { status: "error", configured: true, lastError: message, lastHealthAt: now, metadataJson: { failedDiscoverySource: def.discoveryMethod, latencyMs } as never },
      });
      await db.aiProviderHealthCheck.create({
        data: { providerKey: def.key, status: "error", latencyMs, httpStatus, modelCount: 0, error: message, checkedAt: now, detailsJson: { discoveryMethod: def.discoveryMethod } as never },
      });
      summary.push({ key: def.key, status: "error", models: 0, freeAccessModels: 0, latencyMs, error: message });
    }
  }
  if (!wanted) {
    // Prune providers removed from the registry (e.g. unreliable gateways) and
    // deactivate their endpoints so they can never be selected.
    const activeKeys = PROVIDER_DEFINITIONS.map((d) => d.key);
    await db.aiModelEndpoint.updateMany({ where: { providerKey: { notIn: activeKeys } }, data: { active: false, status: "unavailable" } });
    await db.aiProvider.deleteMany({ where: { key: { notIn: activeKeys } } });
    await db.aiProviderHealthCheck.deleteMany({ where: { providerKey: { notIn: activeKeys } } });
  }
  await applyModelWeightSpecs(db);
  return { discoveredAt: now.toISOString(), providersScanned: definitions.length, modelsDiscovered: discoveredModels, summary };
}

export function providerKeys(): string[] {
  return PROVIDER_DEFINITIONS.map((d) => d.key);
}

/** Providers whose credentials are present right now (never exposes keys). */
export function configuredProviderKeys(): string[] {
  return PROVIDER_DEFINITIONS.filter(envReady).map((d) => d.key);
}
