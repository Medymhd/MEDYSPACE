/**
 * Social drafting.
 *
 * Grounded in workspace memory: the model may only use the facts it is given.
 * Provider ranking lives in the shared composer chain. With no provider
 * configured the route says so instead of inventing a post.
 */
import { completeWithChain } from "../agents/composer.js";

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

export async function draftSocialPost(input: {
  facts: Fact[];
  brief: string;
  platform: string;
}): Promise<{ text: string; provider: string; model: string }> {
  const completion = await completeWithChain({
    system: systemPrompt(),
    user: userPrompt(input.facts, input.brief, input.platform),
    temperature: 0.6,
    maxTokens: 400,
  });
  return { text: clean(completion.text), provider: completion.provider, model: completion.model };
}

function clean(text: string): string {
  return text
    .replace(/^```[a-z]*\s*/i, "")
    .replace(/```$/i, "")
    .replace(/^"(.*)"$/s, "$1")
    .trim();
}
