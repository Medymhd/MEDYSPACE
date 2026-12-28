/**
 * Social drafting.
 *
 * Grounded in the workspace's own profile + memory facts. Nothing here is
 * hard-coded to MEDYSPACE: a salon, laundromat, clinic or agency gets posts
 * about its own services, voice and proof points. The model never sees the
 * internet and may only use the context it is given.
 */
import { completeWithChain } from "../agents/composer.js";

export interface Fact {
  kind: string;
  title: string;
  body: string;
}

export interface SocialProfileContext {
  companyName?: string;
  description?: string;
  whatWeSell?: string[];
  valueProps?: string[];
  offers?: string[];
  proof?: string[];
  bannedClaims?: string[];
  tone?: string[];
  targetCustomers?: string[];
  bookingLink?: string;
}

export type SocialPlatform = "instagram" | "facebook" | "threads" | "tiktok";

export const SOCIAL_PLATFORMS: SocialPlatform[] = ["instagram", "facebook", "threads", "tiktok"];

const LIMITS: Record<string, { label: string; format: string }> = {
  instagram: {
    label: "Instagram",
    format: "Instagram caption. Under 180 words. Strong first line, short paragraphs, one clear call to action. No hashtags unless the brief asks. No emoji unless the brand voice uses them.",
  },
  facebook: {
    label: "Facebook",
    format: "Facebook post. Under 220 words. Plain paragraphs, local and human, one clear call to action. No hashtags unless the brief asks.",
  },
  threads: {
    label: "Threads",
    format: "Threads post. Under 90 words, conversational, no hashtags, no emoji unless the brand voice uses them.",
  },
  tiktok: {
    label: "TikTok",
    format: [
      "TikTok video post. Return three short labelled lines:",
      "HOOK: on-screen opening line (under 12 words).",
      "CAPTION: caption under 150 words with one call to action, no hashtags unless the brief asks.",
      "SHOTS: 3 to 5 concise shot ideas separated by ' | ' that a phone camera can film at this business.",
    ].join("\n"),
  },
};

export function socialPlatformSupported(platform: string): platform is SocialPlatform {
  return (SOCIAL_PLATFORMS as string[]).includes(platform);
}

export function socialPlatformLabel(platform: string): string {
  return LIMITS[platform]?.label ?? platform;
}

function systemPrompt(profile?: SocialProfileContext): string {
  const company = profile?.companyName?.trim() || "this business";
  const tone = (profile?.tone ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 6);
  const banned = (profile?.bannedClaims ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 12);
  return [
    `You write social posts for ${company}.`,
    profile?.description ? `What the business does: ${profile.description.slice(0, 500)}` : "",
    tone.length ? `Brand voice: ${tone.join(", ")}.` : "Voice: direct, warm, specific, like a competent person. One idea per post.",
    banned.length ? `Never make these claims: ${banned.join("; ")}.` : "",
    "Use only the facts and brand context provided. Never invent clients, numbers, guarantees, rankings, awards, prices or urgency.",
    "No 'excited to announce', no 'I hope this finds you well', no corporate filler, no fake scarcity.",
    "Write as the business, not as an AI. Return only the post content, nothing else.",
  ]
    .filter(Boolean)
    .join("\n");
}

function profileLines(profile?: SocialProfileContext): string[] {
  if (!profile) return [];
  const lines: string[] = [];
  if (profile.companyName) lines.push(`Business: ${profile.companyName}`);
  if (profile.description) lines.push(`About: ${profile.description}`);
  if (profile.whatWeSell?.length) lines.push(`Services/products: ${profile.whatWeSell.join(", ")}`);
  if (profile.valueProps?.length) lines.push(`Value: ${profile.valueProps.join("; ")}`);
  if (profile.offers?.length) lines.push(`Offers: ${profile.offers.join("; ")}`);
  if (profile.proof?.length) lines.push(`Verified proof: ${profile.proof.join("; ")}`);
  if (profile.targetCustomers?.length) lines.push(`Customers: ${profile.targetCustomers.join(", ")}`);
  if (profile.bookingLink) lines.push(`Booking link: ${profile.bookingLink}`);
  return lines;
}

function userPrompt(input: {
  facts: Fact[];
  brief: string;
  platform: string;
  profile?: SocialProfileContext;
  mediaDescription?: string;
  cta?: string;
}): string {
  const knowledge = input.facts
    .map((fact) => `[${fact.kind}] ${fact.title}: ${fact.body}`)
    .join("\n");
  const profile = profileLines(input.profile);
  const format = LIMITS[input.platform]?.format ?? "Short social post.";
  return [
    ...(profile.length ? ["BRAND PROFILE", ...profile, ""] : []),
    ...(knowledge ? ["COMPANY FACTS", knowledge, ""] : []),
    ...(input.mediaDescription?.trim() ? [`VISUAL TO DESCRIBE: ${input.mediaDescription.trim()}`, ""] : []),
    `BRIEF: ${input.brief}`,
    ...(input.cta?.trim() ? [`CALL TO ACTION: ${input.cta.trim()}`] : []),
    `FORMAT (${socialPlatformLabel(input.platform)}): ${format}`,
    "Only use names, numbers, offers and proof that appear above or in the brief. If the brief asks for something you do not know, leave it out rather than inventing it.",
  ].join("\n");
}

export interface DraftSocialInput {
  facts: Fact[];
  brief: string;
  platform: string;
  profile?: SocialProfileContext;
  mediaDescription?: string;
  cta?: string;
  temperature?: number;
}

export async function draftSocialPost(
  input: DraftSocialInput,
): Promise<{ text: string; provider: string; model: string }> {
  const completion = await completeWithChain({
    system: systemPrompt(input.profile),
    user: userPrompt(input),
    temperature: input.temperature ?? 0.6,
    maxTokens: input.platform === "tiktok" ? 520 : 400,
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
