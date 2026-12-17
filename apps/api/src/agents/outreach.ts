/**
 * Grounded outreach drafting.
 *
 * Composes a first-touch email for a Desk lead using only (a) workspace memory
 * facts and (b) verified Recon Card evidence claims. The model output is
 * parsed and checked by a small claim validator; if no model is configured,
 * fails, or invents risky claims, a deterministic evidence-grounded template
 * is returned instead. Nothing here sends; drafts always wait for approval.
 */
import { completeWithChain } from "./composer.js";

export interface OutreachFact {
  kind: string;
  title: string;
  body: string;
}

export interface OutreachInput {
  business: string;
  category?: string | null;
  area?: string | null;
  website?: string | null;
  evidence: string[];
  offer?: string | null;
  channel?: string | null;
  rationale?: string | null;
  summary?: string | null;
  facts: OutreachFact[];
}

export interface OutreachDraft {
  subject: string;
  body: string;
  provider: string;
  model: string;
  fallbackReason?: string;
}

const RISKY_CLAIM_PATTERNS: RegExp[] = [
  /\bguarantee[ds]?\b/i,
  /\baward[- ]winning\b/i,
  /\bnumber one\b/i,
  /\bbest in (kenya|nairobi)\b/i,
  /\btrusted by \d/i,
  /\b(thousands|hundreds) of (clients|customers|businesses)\b/i,
  /\b\d+(\.\d+)?\s?%/,
  /\b(ksh|kes|usd|\$)\s?\d/i,
];

const BANNED_PHRASES: RegExp[] = [
  /i hope this (e-mail|email|message)? ?finds you well/i,
  /\bas an ai\b/i,
  /\[[^\]]+\]/,
  /as a digital clone/i,
];

function pickServiceLine(input: OutreachInput): string {
  const offer = String(input.offer ?? "").toLowerCase();
  const hay = `${input.facts.map((f) => `${f.title} ${f.body}`).join(" ")} ${input.summary ?? ""}`.toLowerCase();
  if (offer === "website" && /free homepage concept/.test(hay)) {
    return "MEDYSPACE is a technology company in Nairobi, and we offer a free homepage concept (desktop and phone) before any commitment so you can judge the work first.";
  }
  if (offer === "booking") {
    return "At MEDYSPACE we build websites and booking flows for businesses in Nairobi.";
  }
  if (offer === "care") {
    return "At MEDYSPACE we look after websites, hosting and ongoing care for businesses in Nairobi.";
  }
  if (offer === "seo") {
    return "At MEDYSPACE we help Nairobi businesses with websites and being easier to find in search.";
  }
  return "MEDYSPACE is a technology company in Nairobi; we build websites, business systems and online presence for Kenyan businesses.";
}

function evidenceObservation(claim: string): string {
  const cleaned = String(claim ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const sentence = cleaned[0]!.toUpperCase() + cleaned.slice(1);
  return sentence.endsWith(".") || sentence.endsWith("?") || sentence.endsWith("!") ? sentence : sentence + ".";
}

function fallbackDraft(input: OutreachInput): { subject: string; body: string } {
  const name = input.business.trim() || "there";
  const offer = String(input.offer ?? "").toLowerCase();
  const evidence = input.evidence.map((e) => String(e)).filter(Boolean);
  const earlierListing = evidence.find((claim) => /no live website found|did not verify|plain http|no mobile viewport|no booking|no h1|no html <title>|expired|robots\.txt/i.test(claim));
  const observationClaim = earlierListing ?? evidence[0] ?? "";
  const observation = observationClaim
    ? `I had a quick look at ${name}'s public web presence. ${evidenceObservation(observationClaim)}`
    : `I came across ${name}${input.area ? ` in ${input.area}` : ""} and wanted to introduce MEDYSPACE.`;

  let subject: string;
  if (offer === "website") subject = `${name} - a quick note on your website`;
  else if (offer === "booking") subject = `${name} - making booking easier`;
  else if (offer === "seo") subject = `${name} - being easier to find online`;
  else if (offer === "care") subject = `${name} - a small website improvement`;
  else subject = `${name} - quick note from MEDYSPACE`;

  const body = [
    `Hi ${name} team,`,
    "",
    observation,
    "",
    pickServiceLine(input),
    "",
    "If it would help, I can send a short, no-obligation outline of what I would look at first. Worth a look?",
    "",
    "Medy",
    "MEDYSPACE",
    "medyspace.co.ke",
  ].join("\n");
  return { subject: subject.slice(0, 140), body };
}

function parseJsonDraft(raw: string): { subject: string; body: string } | null {
  const text = String(raw ?? "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  const candidate = start !== -1 && end > start ? text.slice(start, end + 1) : text;
  try {
    const parsed = JSON.parse(candidate) as { subject?: unknown; body?: unknown };
    const subject = typeof parsed.subject === "string" ? parsed.subject.replace(/\s+/g, " ").trim() : "";
    const body = typeof parsed.body === "string" ? parsed.body.replace(/\\n/g, "\n").trim() : "";
    if (!subject || !body) return null;
    return { subject, body };
  } catch {
    return null;
  }
}

/** Returns why a draft was rejected, or null when it is acceptable. */
export function validateOutreach(subject: string, body: string, input: OutreachInput): string | null {
  if (subject.length < 4 || subject.length > 140 || /[\r\n]/.test(subject)) return "bad_subject";
  if (body.length < 40 || body.length > 2400) return "bad_body_length";
  const all = `${subject}\n${body}`;
  for (const pattern of BANNED_PHRASES) if (pattern.test(all)) return `banned_phrase:${pattern.source}`;
  for (const pattern of RISKY_CLAIM_PATTERNS) if (pattern.test(all)) return `risky_claim:${pattern.source}`;
  const lower = all.toLowerCase();
  const nameToken = input.business.toLowerCase().split(/[^a-z0-9]+/).find((t) => t.length >= 4) ?? "";
  const evidenceWords = input.evidence
    .join(" ")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 6);
  const grounded = (nameToken && lower.includes(nameToken)) || evidenceWords.some((t) => lower.includes(t));
  if (!grounded) return "not_grounded_in_business_or_evidence";
  return null;
}

export async function draftOutreach(input: OutreachInput): Promise<OutreachDraft> {
  const fallback = () => {
    const template = fallbackDraft(input);
    return { ...template, provider: "template", model: "grounded-template" };
  };
  if (input.facts.length === 0 && input.evidence.length === 0) return fallback();

  const system = [
    "You write first-touch outreach emails for MEDYSPACE, a technology company in Nairobi.",
    "Use only the verified evidence and company facts supplied. Never invent clients, metrics, prices, guarantees, awards, rankings, deadlines or capabilities.",
    "Voice: direct, warm, specific, like a competent person. Company voice, not a clone of Medy.",
    "Short: 70-120 words in the body. One specific observation from the evidence, one relevant service from the company facts, one simple ask.",
    "No emoji, no markdown headings, no 'I hope this finds you well', no placeholders like [Name].",
    "Sign off exactly as: Medy / MEDYSPACE / medyspace.co.ke",
    "Return strict JSON only: {\"subject\":\"...\",\"body\":\"...\"} with body using \\n for line breaks.",
  ].join("\n");

  const factLines = input.facts.length
    ? input.facts.map((fact) => `[${fact.kind}] ${fact.title}: ${fact.body}`).join("\n")
    : "(no company facts available — use only the evidence and keep the service description generic)";
  const evidenceLines = input.evidence.length
    ? input.evidence.map((claim, index) => `${index + 1}. ${claim}`).join("\n")
    : "(no measured recon evidence — keep the email a brief introduction and make no factual claims about their website)";

  const user = [
    "COMPANY FACTS",
    factLines,
    "",
    "BUSINESS",
    `Name: ${input.business}`,
    input.category ? `Category: ${input.category}` : "",
    input.area ? `Area: ${input.area}` : "",
    input.website ? `Listed website: ${input.website}` : "",
    "",
    "VERIFIED EVIDENCE (the only observations you may make about the business)",
    evidenceLines,
    "",
    input.offer ? `RECOMMENDED ANGLE: ${input.offer}${input.rationale ? ` — ${input.rationale}` : ""}` : "",
    "",
    "Task: write the email. Mention at most one or two evidence observations, propose the relevant MEDYSPACE service from the company facts, and ask one simple question. Do not mention scores, Recon Cards, priority, or that you are an AI.",
  ]
    .filter((line) => line !== null && line !== undefined)
    .join("\n");

  try {
    const completion = await completeWithChain({ system, user, temperature: 0.5, maxTokens: 500 });
    const parsed = parseJsonDraft(completion.text);
    if (!parsed) {
      return { ...fallback(), fallbackReason: "unparseable_model_output" };
    }
    const problem = validateOutreach(parsed.subject, parsed.body, input);
    if (problem) {
      return { ...fallback(), fallbackReason: problem };
    }
    return {
      subject: parsed.subject.slice(0, 140),
      body: parsed.body,
      provider: completion.provider,
      model: completion.model,
    };
  } catch (error) {
    return { ...fallback(), fallbackReason: String((error as Error)?.message ?? error).slice(0, 120) };
  }
}
