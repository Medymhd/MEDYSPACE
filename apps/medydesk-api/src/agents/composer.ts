/**
 * Shared free-model completion chain used by social drafting and grounded
 * outreach. Ranked providers: Groq Qwen -> Groq 120B -> Groq 20B -> Gemini
 * Flash -> OpenRouter pinned free -> OpenRouter auto router. First configured
 * provider that answers wins; no key configured throws `no_llm_configured`.
 */
import { env } from "../env.js";
import { PROVIDER_DEFINITIONS, configuredProviderKeys } from "../modelIntelligence/providers.js";
import { currentWorkspaceContext } from "../ai/workspaceContext.js";
import { secretBox } from "../secrets.js";

export interface Completion {
  text: string;
  provider: string;
  model: string;
}

export interface CompletionInput {
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
}

async function callGroq(system: string, user: string, model: string, temperature: number, maxTokens: number, apiKey = env.groqApiKey): Promise<string> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  const body = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  } | null;
  if (!res.ok) throw new Error(body?.error?.message ?? `groq_${res.status}`);
  const text = body?.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) throw new Error("groq_empty");
  return text.trim();
}

async function callGemini(system: string, user: string, temperature: number, maxTokens: number, model = env.geminiModel, apiKey = env.geminiApiKey): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature, maxOutputTokens: maxTokens },
    }),
  });
  const body = (await res.json().catch(() => null)) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string };
  } | null;
  if (!res.ok) throw new Error(body?.error?.message ?? `gemini_${res.status}`);
  const text = body?.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  if (!text.trim()) throw new Error("gemini_empty");
  return text.trim();
}

async function callOpenRouter(system: string, user: string, model: string, temperature: number, maxTokens: number, apiKey = env.openrouterApiKey): Promise<string> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      "x-title": "MEDYSPACE Desk",
    },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  const body = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  } | null;
  if (!res.ok) throw new Error(body?.error?.message ?? `openrouter_${res.status}`);
  const text = body?.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) throw new Error("openrouter_empty");
  return text.trim();
}

interface WorkspaceByok {
  key: string;
  baseUrl?: string;
  modelId?: string;
}

/** Resolve the current workspace's encrypted BYOK keys at call time only. */
async function loadWorkspaceByok(): Promise<Map<string, WorkspaceByok>> {
  const map = new Map<string, WorkspaceByok>();
  const ctx = currentWorkspaceContext();
  if (!ctx) return map;
  try {
    const rows = await ctx.db.providerConnection.findMany({
      where: { workspaceId: ctx.workspaceId, status: "active" },
      orderBy: { createdAt: "desc" },
    });
    for (const row of rows) {
      if (!row.secretRef || map.has(row.provider)) continue;
      try {
        const key = secretBox.open(row.secretRef).trim();
        if (!key) continue;
        const meta = (row.metadataJson ?? {}) as { baseUrl?: string; modelId?: string };
        map.set(row.provider, {
          key,
          ...(typeof meta.baseUrl === "string" && meta.baseUrl.trim() ? { baseUrl: meta.baseUrl.trim() } : {}),
          ...(typeof meta.modelId === "string" && meta.modelId.trim() ? { modelId: meta.modelId.trim() } : {}),
        });
      } catch {
        // Unreadable secret: ignore this connection and keep managed fallbacks.
      }
    }
  } catch {
    // DB unavailable: managed env keys still work.
  }
  return map;
}

async function callOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  system: string,
  user: string,
  temperature: number,
  maxTokens: number,
): Promise<string> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: maxTokens,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
    signal: AbortSignal.timeout(45_000),
  });
  const body = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string } | string> } }>;
    error?: { message?: string } | string;
  } | null;
  if (!res.ok) {
    const err = typeof body?.error === "string" ? body.error : body?.error?.message;
    throw new Error(err ?? `openai_compat_${res.status}`);
  }
  const raw = body?.choices?.[0]?.message?.content ?? "";
  const text = Array.isArray(raw) ? raw.map((p) => (typeof p === "string" ? p : String(p?.text ?? ""))).join("") : String(raw);
  if (!text.trim()) throw new Error("openai_compat_empty");
  return text.trim();
}

export async function completeWithChain(input: CompletionInput): Promise<Completion> {
  const system = input.system;
  const user = input.user;
  const temperature = input.temperature ?? 0.6;
  const maxTokens = input.maxTokens ?? 400;
  const byok = await loadWorkspaceByok();

  const attempts: Array<() => Promise<string>> = [];
  const meta: Array<{ provider: string; model: string }> = [];
  const add = (provider: string, model: string, run: () => Promise<string>) => {
    attempts.push(run);
    meta.push({ provider, model });
  };

  // Workspace-owned BYOK keys always run before managed environment keys.
  const groqByok = byok.get("groq");
  if (groqByok?.key) {
    const groqModels = [...new Set([groqByok.modelId || env.groqModel, "openai/gpt-oss-120b", "openai/gpt-oss-20b"])];
    for (const model of groqModels) add("groq", model, () => callGroq(system, user, model, temperature, maxTokens, groqByok.key));
  }
  const geminiByok = byok.get("gemini");
  if (geminiByok?.key) {
    const model = geminiByok.modelId || env.geminiModel;
    add("gemini", model, () => callGemini(system, user, temperature, maxTokens, model, geminiByok.key));
  }
  const openrouterByok = byok.get("openrouter");
  if (openrouterByok?.key) {
    const orModels = [...new Set([openrouterByok.modelId || env.openrouterModel, "openrouter/free"])];
    for (const model of orModels) add("openrouter", model, () => callOpenRouter(system, user, model, temperature, maxTokens, openrouterByok.key));
  }
  const compat = byok.get("openai-compat");
  if (compat?.key && compat.baseUrl && compat.modelId) {
    add("openai-compat", compat.modelId, () =>
      callOpenAICompatible(compat.baseUrl!, compat.key, compat.modelId!, system, user, temperature, maxTokens),
    );
  }
  // Managed platform fallbacks (also available if a workspace key fails).
  if (env.groqApiKey) {
    const groqModels = [...new Set([env.groqModel, "openai/gpt-oss-120b", "openai/gpt-oss-20b"])];
    for (const model of groqModels) add("groq", model, () => callGroq(system, user, model, temperature, maxTokens, env.groqApiKey));
  }
  if (env.geminiApiKey) {
    add("gemini", env.geminiModel, () => callGemini(system, user, temperature, maxTokens, env.geminiModel, env.geminiApiKey));
  }
  if (env.openrouterApiKey) {
    const orModels = [...new Set([env.openrouterModel, "openrouter/free"])];
    for (const model of orModels) add("openrouter", model, () => callOpenRouter(system, user, model, temperature, maxTokens, env.openrouterApiKey));
  }
  if (attempts.length === 0) throw new Error("no_llm_configured");

  let lastError: Error | null = null;
  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    const info = meta[i];
    if (!attempt || !info) continue;
    try {
      const text = await attempt();
      return { text, provider: info.provider, model: info.model };
    } catch (error) {
      lastError = error as Error;
    }
  }
  throw lastError ?? new Error("draft_failed");
}

export type ConfiguredProvider = string;

/** Chat providers supported by the shared fallback chain. */
export function configuredProviders(): Array<{ provider: ConfiguredProvider; defaultModel: string }> {
  const rows: Array<{ provider: ConfiguredProvider; defaultModel: string }> = [];
  if (env.groqApiKey) rows.push({ provider: "groq", defaultModel: env.groqModel });
  if (env.geminiApiKey) rows.push({ provider: "gemini", defaultModel: env.geminiModel });
  if (env.openrouterApiKey) rows.push({ provider: "openrouter", defaultModel: env.openrouterModel });
  return rows;
}

/** Generic OpenAI-compatible (or Cloudflare) completion for any configured Model Intelligence provider. */
async function callConfiguredProvider(provider: string, model: string, system: string, user: string, temperature: number, maxTokens: number): Promise<string> {
  if (provider === "gemini") return callGemini(system, user, temperature, maxTokens, model);
  const def = PROVIDER_DEFINITIONS.find((d) => d.key === provider);
  if (!def) throw new Error(`unknown_provider:${provider}`);
  let base = def.baseUrl ?? "";
  let key = "";
  if (def.genericBaseFromEnv) base = process.env[def.genericBaseFromEnv] ?? base;
  if (def.genericKeyFromEnv) key = process.env[def.genericKeyFromEnv] ?? "";
  if (!key) key = (def.envKeys ?? []).map((k) => process.env[k] ?? "").find(Boolean) ?? "";
  if (provider === "cloudflare") {
    base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(process.env.CLOUDFLARE_ACCOUNT_ID ?? "")}/ai/v1`;
    key = process.env.CLOUDFLARE_API_TOKEN ?? "";
  }
  if (!base || !key) throw new Error(`provider_not_configured:${provider}`);
  const res = await fetch(`${base.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model, temperature, max_tokens: maxTokens, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  const body = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: string | Array<{ text?: string } | string> } }>; error?: { message?: string } | string } | null;
  if (!res.ok) {
    const err = typeof body?.error === "string" ? body.error : body?.error?.message;
    throw new Error(err ?? `${provider}_${res.status}`);
  }
  const raw = body?.choices?.[0]?.message?.content ?? "";
  const text = Array.isArray(raw) ? raw.map((p) => (typeof p === "string" ? p : String(p?.text ?? ""))).join("") : String(raw);
  if (!text.trim()) throw new Error(`${provider}_empty`);
  return text.trim();
}

/**
 * Call one explicit provider/model chosen by a workspace scoreboard or router.
 * Throws when the provider key is not configured or the call fails.
 */
export async function completeWithModel(input: {
  provider: ConfiguredProvider;
  model: string;
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
}): Promise<Completion> {
  const temperature = input.temperature ?? 0.6;
  const maxTokens = input.maxTokens ?? 600;
  const byok = await loadWorkspaceByok();
  if (input.provider === "groq") {
    const key = byok.get("groq")?.key || env.groqApiKey;
    if (!key) throw new Error("provider_not_configured:groq");
    return { text: await callGroq(input.system, input.user, input.model, temperature, maxTokens, key), provider: "groq", model: input.model };
  }
  if (input.provider === "gemini") {
    const conn = byok.get("gemini");
    const key = conn?.key || env.geminiApiKey;
    if (!key) throw new Error("provider_not_configured:gemini");
    const model = input.model || conn?.modelId || env.geminiModel;
    return { text: await callGemini(input.system, input.user, temperature, maxTokens, model, key), provider: "gemini", model };
  }
  if (input.provider === "openrouter") {
    const key = byok.get("openrouter")?.key || env.openrouterApiKey;
    if (!key) throw new Error("provider_not_configured:openrouter");
    return { text: await callOpenRouter(input.system, input.user, input.model, temperature, maxTokens, key), provider: "openrouter", model: input.model };
  }
  if (input.provider === "openai-compat") {
    const conn = byok.get("openai-compat");
    if (!conn?.key || !conn.baseUrl) throw new Error("provider_not_configured:openai-compat");
    const model = input.model || conn.modelId;
    if (!model) throw new Error("model_required:openai-compat");
    return { text: await callOpenAICompatible(conn.baseUrl, conn.key, model, input.system, input.user, temperature, maxTokens), provider: "openai-compat", model };
  }
  if (!configuredProviderKeys().includes(input.provider)) throw new Error(`provider_not_configured:${input.provider}`);
  return { text: await callConfiguredProvider(input.provider, input.model, input.system, input.user, temperature, maxTokens), provider: input.provider, model: input.model };
}
