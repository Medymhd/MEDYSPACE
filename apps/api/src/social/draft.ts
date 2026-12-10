/**
 * Social drafting.
 *
 * Grounded in workspace memory: the model may only use the facts it is given.
 * Groq is tried first, Gemini second; with neither configured the route says so
 * instead of inventing a post.
 */
import { env } from "../env.js";

export interface Fact {
  kind: string;
  title: string;
  body: string;
}

const LIMITS: Record<string, string> = {
  instagram: "Instagram caption. Under 180 words. No hashtags unless the brief asks.",
  facebook: "Facebook post. Under 220 words. Plain paragraphs.",
  threads: "Threads post. Under 90 words, conversational, no hashtags.",
};

function systemPrompt(): string {
  return [
    "You write social posts for MEDYSPACE, a technology company in Nairobi.",
    "Use only the facts provided. Never invent clients, numbers, guarantees, rankings or urgency.",
    "Voice: direct, warm, specific, like a competent person. One idea per post.",
    "No emoji, no hashtags, no 'excited to announce', no 'I hope this finds you well'.",
    "Do not claim to be human if asked; write as the company.",
    "Return only the post text, nothing else.",
  ].join("\n");
}

function userPrompt(facts: Fact[], brief: string, platform: string): string {
  const knowledge = facts
    .map((fact) => `[${fact.kind}] ${fact.title}: ${fact.body}`)
    .join("\n");
  return [
    "COMPANY FACTS",
    knowledge,
    "",
    `BRIEF: ${brief}`,
    `FORMAT: ${LIMITS[platform] ?? "Short social post."}`,
  ].join("\n");
}

async function callGroq(system: string, user: string): Promise<string> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.groqApiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: env.groqModel,
      temperature: 0.6,
      max_tokens: 400,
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

async function callGemini(system: string, user: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent?key=${env.geminiApiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.6, maxOutputTokens: 400 },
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

export async function draftSocialPost(input: {
  facts: Fact[];
  brief: string;
  platform: string;
}): Promise<{ text: string; provider: string; model: string }> {
  const system = systemPrompt();
  const user = userPrompt(input.facts, input.brief, input.platform);

  if (env.groqApiKey) {
    return { text: clean(await callGroq(system, user)), provider: "groq", model: env.groqModel };
  }
  if (env.geminiApiKey) {
    return { text: clean(await callGemini(system, user)), provider: "gemini", model: env.geminiModel };
  }
  throw new Error("no_llm_configured");
}

function clean(text: string): string {
  return text
    .replace(/^```[a-z]*\s*/i, "")
    .replace(/```$/i, "")
    .replace(/^"(.*)"$/s, "$1")
    .trim();
}
