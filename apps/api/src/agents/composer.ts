/**
 * Shared free-model completion chain used by social drafting and grounded
 * outreach. Ranked providers: Groq Qwen -> Groq 120B -> Groq 20B -> Gemini
 * Flash -> OpenRouter pinned free -> OpenRouter auto router. First configured
 * provider that answers wins; no key configured throws `no_llm_configured`.
 */
import { env } from "../env.js";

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

async function callGroq(system: string, user: string, model: string, temperature: number, maxTokens: number): Promise<string> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.groqApiKey}`,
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

async function callGemini(system: string, user: string, temperature: number, maxTokens: number): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent?key=${env.geminiApiKey}`;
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

async function callOpenAICompat(system: string, user: string, model: string, temperature: number, maxTokens: number): Promise<string> {
  if (!env.openaiCompatBaseUrl || !env.openaiCompatApiKey) throw new Error("provider_not_configured:bai");
  const res = await fetch(`${env.openaiCompatBaseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.openaiCompatApiKey}`,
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
  if (!res.ok) throw new Error(body?.error?.message ?? `bai_${res.status}`);
  const content = body?.choices?.[0]?.message?.content ?? "";
  const text = Array.isArray(content) ? content.map((p) => (typeof p === "string" ? p : String((p as { text?: string })?.text ?? ""))).join("") : String(content);
  if (!text.trim()) throw new Error("bai_empty");
  return text.trim();
}

async function callOpenRouter(system: string, user: string, model: string, temperature: number, maxTokens: number): Promise<string> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.openrouterApiKey}`,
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

export async function completeWithChain(input: CompletionInput): Promise<Completion> {
  const system = input.system;
  const user = input.user;
  const temperature = input.temperature ?? 0.6;
  const maxTokens = input.maxTokens ?? 400;

  const attempts: Array<() => Promise<string>> = [];
  const meta: Array<{ provider: string; model: string }> = [];
  const add = (provider: string, model: string, run: () => Promise<string>) => {
    attempts.push(run);
    meta.push({ provider, model });
  };

  if (env.groqApiKey) {
    const groqModels = [...new Set([env.groqModel, "openai/gpt-oss-120b", "openai/gpt-oss-20b"])];
    for (const model of groqModels) {
      add("groq", model, () => callGroq(system, user, model, temperature, maxTokens));
    }
  }
  if (env.geminiApiKey) {
    add("gemini", env.geminiModel, () => callGemini(system, user, temperature, maxTokens));
  }
  if (env.openrouterApiKey) {
    const orModels = [...new Set([env.openrouterModel, "openrouter/free"])];
    for (const model of orModels) {
      add("openrouter", model, () => callOpenRouter(system, user, model, temperature, maxTokens));
    }
  }
  if (env.openaiCompatApiKey && env.openaiCompatBaseUrl) {
    const baiModels = [...new Set([env.openaiCompatModel, ...env.openaiCompatModels])].filter(Boolean);
    for (const model of baiModels) {
      add("bai", model, () => callOpenAICompat(system, user, model, temperature, maxTokens));
    }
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

export type ConfiguredProvider = "groq" | "gemini" | "openrouter" | "bai";

/** Provider availability from environment keys (never exposes the keys). */
export function configuredProviders(): Array<{ provider: ConfiguredProvider; defaultModel: string }> {
  const rows: Array<{ provider: ConfiguredProvider; defaultModel: string }> = [];
  if (env.groqApiKey) rows.push({ provider: "groq", defaultModel: env.groqModel });
  if (env.geminiApiKey) rows.push({ provider: "gemini", defaultModel: env.geminiModel });
  if (env.openrouterApiKey) rows.push({ provider: "openrouter", defaultModel: env.openrouterModel });
  if (env.openaiCompatApiKey && env.openaiCompatBaseUrl) rows.push({ provider: "bai", defaultModel: env.openaiCompatModel });
  return rows;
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
  if (input.provider === "groq") {
    if (!env.groqApiKey) throw new Error("provider_not_configured:groq");
    return { text: await callGroq(input.system, input.user, input.model, temperature, maxTokens), provider: "groq", model: input.model };
  }
  if (input.provider === "gemini") {
    if (!env.geminiApiKey) throw new Error("provider_not_configured:gemini");
    return { text: await callGemini(input.system, input.user, temperature, maxTokens), provider: "gemini", model: input.model };
  }
  if (input.provider === "openrouter") {
    if (!env.openrouterApiKey) throw new Error("provider_not_configured:openrouter");
    return { text: await callOpenRouter(input.system, input.user, input.model, temperature, maxTokens), provider: "openrouter", model: input.model };
  }
  if (input.provider === "bai") {
    return { text: await callOpenAICompat(input.system, input.user, input.model, temperature, maxTokens), provider: "bai", model: input.model };
  }
  throw new Error(`unknown_provider:${String((input as { provider?: unknown }).provider)}`);
}
