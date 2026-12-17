/**
 * Grounded outreach drafting.
 *
 * Composes a first-touch email for a Desk lead using only (a) workspace memory
 * facts and (b) verified Recon Card evidence claims. The message adapts to the
 * reader: owners get plain-language consequences, technical contacts can get
 * specifics. A small validator rejects invented/risky claims and jargon sent to
 * non-technical readers; when the model fails we fall back to a deterministic
 * grounded template. Nothing here sends; drafts always wait for approval.
 */
import { completeWithChain } from "./composer.js";
import type { Persona, PersonaType } from "./persona.js";

export interface OutreachFact {
  kind: string;
  title: string;
  body: string;
}

export interface OutreachInput {
  business: string;
  contactName?: string | null;
  category?: string | null;
  area?: string | null;
  website?: string | null;
  evidence: string[];
  offer?: string | null;
  channel?: string | null;
  rationale?: string | null;
  summary?: string | null;
  persona?: Persona | null;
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
  /\b(revolutionary|game[- ]changing|unlock|supercharge|elevate your|10x)\b/i,
  /\b(high[- ]performance|cutting[- ]edge|industry[- ]leading|world[- ]class|best[- ]in[- ]class)\b/i,
];

const BANNED_PHRASES: RegExp[] = [
  /i hope this (e-mail|email|message)? ?finds you well/i,
  /\bas an ai\b/i,
  /\[[^\]]+\]/,
  /as a digital clone/i,
  /\bdigital clone\b/i,
  /\bMEDYSPACE,? a studio\b/i,
  /\bfrom (the )?(medyspace )?studio\b/i,
];

const PLAIN_JARGON = /\b(http|https|ssl|tls|h1|html|css|viewport|meta tag|robots\.txt|rdap|dns|spf|dmarc|dkim|status code|redirect)\b/i;

function greetingName(input: OutreachInput): string {
  const contact = String(input.contactName ?? "").trim();
  if (contact) {
    const first = contact.split(/\s+/)[0] ?? "";
    if (first.length >= 2) return first;
  }
  return `${input.business.trim() || "there"} team`;
}

function offerWord(offer: string | null | undefined): string {
  return String(offer ?? "").toLowerCase();
}

function pickServiceLine(input: OutreachInput, technical: boolean): string {
  const offer = offerWord(input.offer);
  const hay = `${input.facts.map((f) => `${f.title} ${f.body}`).join(" ")} ${input.summary ?? ""}`.toLowerCase();
  const hasFreeConcept = /free homepage concept/.test(hay);
  if (technical) {
    if (offer === "website" && hasFreeConcept) {
      return "MEDYSPACE is a technology company in Nairobi. We can put together a free homepage concept (desktop and phone) before any commitment so you can judge the work first.";
    }
    if (offer === "booking") return "At MEDYSPACE we build websites and booking flows for Nairobi businesses.";
    if (offer === "care") return "At MEDYSPACE we handle websites, hosting and ongoing care for Nairobi businesses.";
    if (offer === "seo") return "At MEDYSPACE we help Nairobi businesses with websites and search visibility.";
    return "MEDYSPACE is a technology company in Nairobi; we build websites, business systems and online presence for Kenyan businesses.";
  }
  if (offer === "website" && hasFreeConcept) {
    return "I'm Medy from MEDYSPACE, a technology company in Nairobi. We can put together a free homepage idea (desktop and phone) before any commitment, so you can see it first and decide.";
  }
  if (offer === "booking") {
    return "I'm Medy from MEDYSPACE, a technology company in Nairobi. We help businesses make it easy for customers to book or message them online.";
  }
  if (offer === "care") {
    return "I'm Medy from MEDYSPACE, a technology company in Nairobi. We look after websites and hosting so businesses stay online and stress-free.";
  }
  if (offer === "seo") {
    return "I'm Medy from MEDYSPACE, a technology company in Nairobi. We help businesses show up more clearly when customers search for them.";
  }
  return "I'm Medy from MEDYSPACE, a technology company in Nairobi. We help businesses with websites, booking and their online presence.";
}

/** Translate technical evidence into a plain-language observation about the business. */
export function plainObservation(claim: string, business: string): string {
  const c = String(claim ?? "").toLowerCase();
  const name = business.trim() || "the business";
  if (/no live website found|no website found|no website/.test(c)) {
    return `When I looked for ${name} online, I couldn't find a website that belongs to the business. Customers searching for you may land on directories or competitors instead.`;
  }
  if (/plain http|no https|not secure/.test(c)) {
    return `Your website currently shows as "Not secure" in many browsers. That warning can make people hesitate right when they are about to get in touch.`;
  }
  if (/no mobile viewport|viewport meta tag|not mobile/.test(c)) {
    return `Your website is harder to read and use on a phone, where most of your customers are probably browsing. A few small layout fixes can make a big difference.`;
  }
  if (/no booking or whatsapp|booking or whatsapp action|no detected booking/.test(c)) {
    return `There's no easy way for a customer to book or message you straight from your website, so interested visitors may leave without reaching you.`;
  }
  if (/did not verify|no response|unreachable|http 404|http 410|non-html|\berror\b.*site|did not load/.test(c)) {
    return `I checked your website and it didn't load properly for visitors. If someone searches for you today, they may hit a dead end.`;
  }
  if (/expired on|expires on|registration.*expired|expired/.test(c)) {
    return `Your website address looks like it may have lapsed or is close to expiring, which can put your site and email at risk.`;
  }
  if (/no html <title>|no page title|page title/.test(c)) {
    return `Your website doesn't clearly tell people what you offer when it appears in search results.`;
  }
  if (/no h1|h1 heading/.test(c)) {
    return `The top of your homepage doesn't immediately show visitors what you do, so some may leave before reading on.`;
  }
  if (/robots\.txt|disallowed|bot protection|http 401|http 403|http 429/.test(c)) {
    return "";
  }
  if (/live website|responded with http 200/.test(c)) {
    return `${name} has a website that's live and running, which is a good foundation.`;
  }
  return "";
}

function plainSafeFallbackObservation(input: OutreachInput): string {
  const evidence = input.evidence.map((e) => String(e)).filter(Boolean);
  const priority = [/no live website found/i, /did not verify|unreachable|no response/i, /plain http|no https/i, /expired/i, /no mobile viewport|viewport/i, /no booking or whatsapp/i, /no html <title>|no page title/i, /no h1/i];
  for (const pattern of priority) {
    const match = evidence.find((claim) => pattern.test(claim));
    if (match) {
      const obs = plainObservation(match, input.business);
      if (obs) return obs;
    }
  }
  for (const claim of evidence) {
    const obs = plainObservation(claim, input.business);
    if (obs) return obs;
  }
  return "";
}

function evidenceObservation(claim: string): string {
  const cleaned = String(claim ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const sentence = cleaned[0]!.toUpperCase() + cleaned.slice(1);
  return sentence.endsWith(".") || sentence.endsWith("?") || sentence.endsWith("!") ? sentence : sentence + ".";
}

function subjectFor(input: OutreachInput, technical: boolean): string {
  const name = input.business.trim() || "your business";
  const offer = offerWord(input.offer);
  if (technical) {
    if (offer === "website") return `${name} - website idea`;
    if (offer === "booking") return `${name} - booking flow idea`;
    if (offer === "care") return `${name} - website care note`;
    if (offer === "seo") return `${name} - search visibility note`;
    return `A quick note for ${name}`;
  }
  if (offer === "website") return `A quick idea for ${name}'s website`;
  if (offer === "booking") return `Making it easier for customers to book with ${name}`;
  if (offer === "care") return `A quick note about ${name}'s website`;
  if (offer === "seo") return `Helping more customers find ${name}`;
  return `A quick idea for ${name}`;
}

function fallbackDraft(input: OutreachInput): { subject: string; body: string } {
  const name = input.business.trim() || "there";
  const persona = input.persona?.type ?? "non_technical";
  const technical = persona === "technical";
  const evidence = input.evidence.map((e) => String(e)).filter(Boolean);
  const observation = technical
    ? (() => {
        const first = evidence.find((claim) => !/robots\.txt|http 401|http 403|http 429/i.test(claim)) ?? evidence[0] ?? "";
        return first ? `I had a quick look at ${name}'s public web presence. ${evidenceObservation(first)}` : "";
      })()
    : plainSafeFallbackObservation(input);
  const intro = observation || `${name} caught my eye${input.area ? ` in ${input.area}` : ""}, and I wanted to reach out properly.`;

  const body = [
    `Hi ${greetingName(input)},`,
    "",
    intro,
    "",
    pickServiceLine(input, technical),
    "",
    "Would it be useful if I sent a short, no-obligation outline of what I would change first?",
    "",
    "If this isn't relevant, just reply \"no\" and I won't follow up.",
    "",
    "Medy",
    "MEDYSPACE",
    "medyspace.co.ke",
  ].join("\n");
  return { subject: subjectFor(input, technical).slice(0, 140), body };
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
  const persona = input.persona?.type ?? "non_technical";
  if (persona !== "technical" && PLAIN_JARGON.test(all)) return "jargon_for_non_technical_reader";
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

export interface RevisionInput extends OutreachInput {
  currentSubject: string;
  currentBody: string;
  instruction: string;
}

export interface RevisionResult {
  subject: string;
  body: string;
  provider: string;
  model: string;
}

/**
 * Copilot revision: rewrite an existing draft following the owner's natural
 * language instruction, staying within the same facts/evidence and persona.
 * The result is returned to the editor; it is not saved or sent automatically.
 */
export async function reviseOutreach(input: RevisionInput): Promise<RevisionResult> {
  const persona = input.persona?.type ?? "non_technical";
  const factLines = input.facts.length
    ? input.facts.map((fact) => `[${fact.kind}] ${fact.title}: ${fact.body}`).join("\n")
    : "(no company facts available — keep the service description generic and truthful)";
  const evidenceLines = input.evidence.length
    ? input.evidence.map((claim, index) => `${index + 1}. ${claim}`).join("\n")
    : "(no measured recon evidence — do not claim any finding about their website or search presence)";

  const baseSystem = [
    "You are the MEDYSPACE outreach copilot, editing an existing first-touch email for a business in Nairobi.",
    "Follow the owner's edit instruction while keeping the message truthful, specific and human. MEDYSPACE is a technology company in Nairobi — never a studio.",
    "Use only the company facts and verified evidence supplied. Never invent findings, clients, metrics, prices, guarantees, awards or urgency.",
    "If the instruction asks to mention an audit/check or service that is NOT supported by the evidence, do not pretend it was found. Instead offer it as an optional next step (e.g. 'I can also check how customers find you on Google') or mention the relevant service from the company facts.",
    "Keep it short (70-130 words in the body), warm and enticing, one clear ask, no emoji, no markdown headings, no placeholders like [Name].",
    personaInstruction(persona),
    "Subject: short, specific, benefit-led, 4-8 words.",
    "Sign off exactly as: Medy / MEDYSPACE / medyspace.co.ke (on separate lines).",
    "Return strict JSON only: {\"subject\":\"...\",\"body\":\"...\"} with body using \\n for line breaks.",
  ].join("\n");

  const user = [
    "COMPANY FACTS",
    factLines,
    "",
    "BUSINESS",
    `Name: ${input.business}`,
    input.contactName ? `Contact name: ${input.contactName}` : "",
    input.category ? `Category: ${input.category}` : "",
    input.area ? `Area: ${input.area}` : "",
    input.website ? `Listed website: ${input.website}` : "",
    `Greeting to use: Hi ${greetingName(input)},`,
    "",
    "VERIFIED EVIDENCE (the only findings you may state about the business)",
    evidenceLines,
    "",
    input.offer ? `RECOMMENDED ANGLE: ${input.offer}${input.rationale ? ` — ${input.rationale}` : ""}` : "",
    "",
    "CURRENT SUBJECT",
    input.currentSubject || "(none)",
    "",
    "CURRENT BODY",
    input.currentBody || "(empty)",
    "",
    "EDIT INSTRUCTION FROM THE OWNER",
    input.instruction,
    "",
    "Return the complete revised email as strict JSON only. Do not mention scores, Recon Cards, priority, data, or that you are an AI.",
  ]
    .filter((line) => line !== null && line !== undefined && line !== "")
    .join("\n");

  let lastProblem = "revision_failed";
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const system = attempt === 0
      ? baseSystem
      : `${baseSystem}\nPrevious attempt was rejected (${lastProblem}). Fix that: stay in plain language for non-technical readers and avoid unsupported or hype claims.`;
    try {
      const completion = await completeWithChain({ system, user, temperature: attempt === 0 ? 0.55 : 0.25, maxTokens: 620 });
      const parsed = parseJsonDraft(completion.text);
      if (!parsed) {
        lastProblem = "unparseable_model_output";
        continue;
      }
      const problem = validateOutreach(parsed.subject, parsed.body, input);
      if (problem) {
        lastProblem = problem;
        continue;
      }
      return {
        subject: parsed.subject.slice(0, 140),
        body: parsed.body,
        provider: completion.provider,
        model: completion.model,
      };
    } catch (error) {
      lastError = error as Error;
      if (String(lastError.message ?? "").includes("no_llm_configured")) break;
    }
  }
  if (lastError && String(lastError.message ?? "").includes("no_llm_configured")) {
    throw lastError;
  }
  throw new Error(`revision_rejected:${lastProblem}`);
}

function personaInstruction(type: PersonaType): string {
  if (type === "technical") {
    return "READER: a technical contact. Be direct and specific; you may name concrete technical issues from the evidence, but still explain impact briefly and avoid jargon soup.";
  }
  if (type === "mixed") {
    return "READER: understands some technology. Lead with the business outcome in plain words; you may mention at most one concrete detail if it helps, but never jargon like HTTP, SSL, viewport, H1, DNS or robots.txt.";
  }
  return "READER: a business owner or manager, not a technical person. Use plain everyday language. Describe what a customer would experience and why it matters for enquiries or trust. NEVER use technical terms such as HTTP, HTTPS, SSL, TLS, viewport, meta tags, H1, HTML, DNS, robots.txt, status codes, redirect, or words like evidence/priority/recon.";
}

export async function draftOutreach(input: OutreachInput): Promise<OutreachDraft> {
  const persona = input.persona?.type ?? "non_technical";
  const fallback = (reason?: string) => {
    const template = fallbackDraft(input);
    return {
      ...template,
      provider: "template",
      model: "grounded-template",
      ...(reason ? { fallbackReason: reason } : {}),
    };
  };
  if (input.facts.length === 0 && input.evidence.length === 0) return fallback("no_grounding");

  const system = [
    "You write first-touch outreach emails for MEDYSPACE, a technology company in Nairobi. Never call it a studio.",
    "Use only the verified evidence and company facts supplied. Never invent clients, metrics, prices, guarantees, awards, rankings, deadlines or capabilities.",
    "Voice: warm, direct, human, specific, like a sharp account manager — not an engineer and not a brochure.",
    "Goal: make the owner curious enough to reply. One specific observation about their business, one plain benefit from the company facts, one easy ask.",
    "Write 70-115 words in the body, short paragraphs, no emoji, no markdown headings, no 'I hope this finds you well', no placeholders like [Name].",
    personaInstruction(persona),
    "Translate technical findings into what a customer would experience (e.g. 'shows as Not secure in browsers', 'hard to use on a phone', 'no easy way to book'). Only the technical reader gets specific technical wording.",
    "Subject: short, specific, benefit-led, 4-8 words, no clickbait and no ALL CAPS.",
    "Sign off exactly as: Medy / MEDYSPACE / medyspace.co.ke",
    "Return strict JSON only: {\"subject\":\"...\",\"body\":\"...\"} with body using \\n for line breaks.",
  ].join("\n");

  const factLines = input.facts.length
    ? input.facts.map((fact) => `[${fact.kind}] ${fact.title}: ${fact.body}`).join("\n")
    : "(no company facts available — keep the service description generic and truthful)";
  const evidenceLines = input.evidence.length
    ? input.evidence.map((claim, index) => `${index + 1}. ${claim}`).join("\n")
    : "(no measured recon evidence — keep the email a brief introduction and make no factual claims about their website)";

  const user = [
    "COMPANY FACTS",
    factLines,
    "",
    "BUSINESS",
    `Name: ${input.business}`,
    input.contactName ? `Contact name: ${input.contactName}` : "",
    input.category ? `Category: ${input.category}` : "",
    input.area ? `Area: ${input.area}` : "",
    input.website ? `Listed website: ${input.website}` : "",
    `Greeting to use: Hi ${greetingName(input)},`,
    "",
    "VERIFIED EVIDENCE (the only observations you may make about the business)",
    evidenceLines,
    "",
    input.offer ? `RECOMMENDED ANGLE: ${input.offer}${input.rationale ? ` — ${input.rationale}` : ""}` : "",
    "",
    "Task: write the email. Pick the single strongest evidence point for this reader, translate it into plain language for them, connect it to one relevant MEDYSPACE service from the company facts, and ask one simple question. Do not mention scores, Recon Cards, priority, data, or that you are an AI.",
  ]
    .filter((line) => line !== null && line !== undefined && line !== "")
    .join("\n");

  try {
    const completion = await completeWithChain({ system, user, temperature: 0.6, maxTokens: 520 });
    const parsed = parseJsonDraft(completion.text);
    if (!parsed) return fallback("unparseable_model_output");
    const problem = validateOutreach(parsed.subject, parsed.body, input);
    if (problem) return fallback(problem);
    return {
      subject: parsed.subject.slice(0, 140),
      body: parsed.body,
      provider: completion.provider,
      model: completion.model,
    };
  } catch (error) {
    return fallback(String((error as Error)?.message ?? error).slice(0, 120));
  }
}
