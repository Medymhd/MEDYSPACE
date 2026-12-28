/**
 * Concept revision chat helpers.
 *
 * Turns natural owner instructions into deterministic design-direction edits
 * (e.g. "more cinematic", "warmer", "bolder") while the copy changes are
 * handled by the grounded model chain. Conversation history is stored inside
 * project.feedbackJson.conversation (no schema change).
 */
import { DIRECTION_KEYS, MOMENT_KEYS, isArtDirectionKey, isSignatureMomentKey } from "./designSystem.js";

export interface ConceptChatMessage {
  role: "user" | "assistant";
  content: string;
  at: string;
  meta?: Record<string, unknown>;
}

export interface RevisionHints {
  artDirection?: string;
  signatureMoment?: string;
  tier?: "signature" | "flagship";
  defaultTheme?: "paper" | "dark";
  applied: string[];
}

const DIRECTION_HINTS: Array<{ pattern: RegExp; direction: string; note: string }> = [
  { pattern: /\b(cinematic|noir|film|filmic|moody|apple[- ]style|premium dark|black and white)\b/i, direction: "cinematic_noir", note: "cinematic dark direction" },
  { pattern: /\b(warm\w*|organic|natural|earthy|calm\w*|tactile|soft|wellness)\b/i, direction: "organic_modern", note: "warm organic direction" },
  { pattern: /\b(editorial|luxury|magazine|lifestyle|gallery)\b/i, direction: "editorial_luxury", note: "editorial luxury direction" },
  { pattern: /\b(bold|energetic|playful|vibrant|colourful|colorful)\b/i, direction: "bold_pioneer", note: "bold pioneer direction" },
  { pattern: /\b(minimal|clean|swiss|precise|clinical|monochrome)\b/i, direction: "monochrome_precision", note: "monochrome precision direction" },
];

const MOMENT_HINTS: Array<{ pattern: RegExp; moment: string; note: string }> = [
  { pattern: /\b(full[- ]bleed|hero film|hero video|cinema hero|cinematic hero|letterbox|movie)\b/i, moment: "cinematic_reveal", note: "cinematic reveal hero" },
  { pattern: /\b(bento|product stage|dashboard|mockup|ui stage|cards grid)\b/i, moment: "bento_stage", note: "bento stage" },
  { pattern: /\b(kinetic|marquee|typographic|type band)\b/i, moment: "kinetic_type", note: "kinetic typography" },
  { pattern: /\b(collage|layered|editorial frames|scrapbook)\b/i, moment: "editorial_collage", note: "editorial collage" },
  { pattern: /\b(orbit|3d|orbital|rings|sphere)\b/i, moment: "spatial_orbit", note: "spatial orbit" },
];

export function inferRevisionHints(message: string, context: { artDirection?: string | null; signatureMoment?: string | null; tier?: string | null; defaultTheme?: string | null } = {}): RevisionHints {
  const text = String(message ?? "");
  const hints: RevisionHints = { applied: [] };
  if (/\b(light (?:mode|theme|palette)|paper|start light|default light|bright(?:er)?)\b/i.test(text) && context.defaultTheme !== "paper") {
    hints.defaultTheme = "paper";
    hints.applied.push("light default theme");
  } else if (/\b(dark (?:mode|theme|palette)|start dark|default dark|black background)\b/i.test(text) && context.defaultTheme !== "dark") {
    hints.defaultTheme = "dark";
    hints.applied.push("dark default theme");
  }
  for (const hint of DIRECTION_HINTS) {
    if (hint.pattern.test(text) && isArtDirectionKey(hint.direction)) {
      if (hint.direction !== context.artDirection) {
        hints.artDirection = hint.direction;
        hints.applied.push(hint.note);
      }
      break;
    }
  }
  for (const hint of MOMENT_HINTS) {
    if (hint.pattern.test(text) && isSignatureMomentKey(hint.moment)) {
      if (hint.moment !== context.signatureMoment) {
        hints.signatureMoment = hint.moment;
        hints.applied.push(hint.note);
      }
      break;
    }
  }
  if (/\b(flagship|ultra|max(?:imum)? quality|most premium|full experience|showpiece)\b/i.test(text) && context.tier !== "flagship") {
    hints.tier = "flagship";
    hints.applied.push("flagship layer");
  }
  return hints;
}

export function readConversation(feedbackJson: unknown, limit = 24): ConceptChatMessage[] {
  const feedback = typeof feedbackJson === "object" && feedbackJson !== null && !Array.isArray(feedbackJson)
    ? (feedbackJson as Record<string, unknown>)
    : {};
  const raw = Array.isArray(feedback.conversation) ? feedback.conversation : [];
  return raw
    .map((item): ConceptChatMessage | null => {
      if (typeof item !== "object" || item === null) return null;
      const row = item as Record<string, unknown>;
      const role = row.role === "assistant" ? "assistant" : row.role === "user" ? "user" : null;
      const content = typeof row.content === "string" ? row.content.trim().slice(0, 1600) : "";
      if (!role || !content) return null;
      return {
        role,
        content,
        at: typeof row.at === "string" && row.at ? row.at : new Date().toISOString(),
        ...(typeof row.meta === "object" && row.meta !== null ? { meta: row.meta as Record<string, unknown> } : {}),
      };
    })
    .filter((item): item is ConceptChatMessage => Boolean(item))
    .slice(-limit);
}

export function appendConversation(feedbackJson: unknown, messages: ConceptChatMessage[]): ConceptChatMessage[] {
  const existing = readConversation(feedbackJson, 40);
  return [...existing, ...messages].slice(-30);
}

export function describeRevisionReply(input: {
  status: string;
  hints: RevisionHints;
  directionLabel?: string | null;
  momentLabel?: string | null;
  snapshotVersion?: number | null;
  revisionCount?: number | null;
}): string {
  const changed: string[] = [];
  if (input.hints.applied.length) changed.push(...input.hints.applied);
  if (input.status === "model" || input.status === "fallback_chain") changed.push("copy rewritten");
  else if (input.status === "fallback_previous") changed.push("copy kept from the previous version (model unavailable)");
  else changed.push("deterministic copy refreshed");
  const bits = [
    `Updated ${changed.join(", ")}.`,
    input.directionLabel || input.momentLabel ? `Now showing ${[input.directionLabel, input.momentLabel].filter(Boolean).join(" + ")}.` : "",
    input.snapshotVersion ? `Previous version saved as v${input.snapshotVersion}.` : "",
    "This is a fresh unapproved draft; preview it and approve again before sharing.",
  ];
  return bits.filter(Boolean).join(" ").slice(0, 600);
}

export const REVISION_CHAT_SUGGESTIONS = [
  "Make it feel more cinematic and premium, like a film",
  "Warmer, calmer and more human — use the organic direction",
  "Sharpen the hero: shorter headline, stronger call to action",
  "Show more detail in the services and make the tone more confident",
  "Switch to a bold energetic direction with product-stage energy",
  "Use the uploaded photos more prominently in the story and gallery",
  "Make it flagship: full-bleed hero, richer motion and stronger proof band",
];

export function revisionChatMeta() {
  return { directions: DIRECTION_KEYS, moments: MOMENT_KEYS, suggestions: REVISION_CHAT_SUGGESTIONS };
}
