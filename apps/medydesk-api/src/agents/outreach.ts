/**
 * Grounded outreach + copilot drafting — workspace-generic.
 *
 * Every message is written in the active workspace's voice using its business
 * profile, company facts and verified findings/evidence. Nothing here mentions
 * a platform brand: MEDYSPACE works only when it is the workspace's profile.
 * The AI focuses on discovery and sales outcomes; validator rejects invented,
 * hype or jargon claims for non-technical readers. Nothing sends.
 */
import { completeWithChain } from "./composer.js";
import type { Persona, PersonaType } from "./persona.js";

export interface OutreachFact {
  kind: string;
  title: string;
  body: string;
}

export interface OutreachCompany {
  name: string;
  description?: string | null;
  offers?: string[];
  website?: string | null;
  signature?: string | null;
}

export interface OutreachFinding {
  code?: string;
  title?: string;
  category?: string;
  severity?: string;
  plainImpact?: string;
  claim?: string;
}

export interface OutreachInput {
  business: string;
  contactName?: string | null;
  category?: string | null;
  area?: string | null;
  website?: string | null;
  evidence: string[];
  findings?: OutreachFinding[];
  offer?: string | null;
  channel?: string | null;
  rationale?: string | null;
  summary?: string | null;
  persona?: Persona | null;
  company?: OutreachCompany | null;
  facts: OutreachFact[];
  opportunityScore?: number | null;
  websiteScore?: number | null;
  accountTier?: string | null;
}

export interface OutreachDraft {
  subject: string;
  body: string;
  provider: string;
  model: string;
  fallbackReason?: string;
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

const RISKY_CLAIM_PATTERNS: RegExp[] = [
  /\bguarantee[ds]?\b/i,
  /\baward[- ]winning\b/i,
  /\bnumber one\b/i,
  /\bbest in (kenya|nairobi)\b/i,
  /\btrusted by \d/i,
  /\b(thousands|hundreds) of (clients|customers|businesses)\b/i,
  /\b\d+(\.\d+)?\s?%/,
  /\b(revolutionary|game[- ]changing|unlock|supercharge|elevate your|10x)\b/i,
  /\b(high[- ]performance|cutting[- ]edge|industry[- ]leading|world[- ]class|best[- ]in[- ]class)\b/i,
];

const CURRENCY_MENTION = /\b(kes|ksh|usd)\s?(\d[\d,]*(?:\.\d+)?)\s?(k)?\b|\$\s?(\d[\d,]*(?:\.\d+)?)\s?(k)?\b/gi;

function currencyAmounts(text: string): Set<string> {
  const amounts = new Set<string>();
  for (const match of String(text ?? "").matchAll(CURRENCY_MENTION)) {
    const currency = /^\$|usd/i.test(match[0]) ? "USD" : "KES";
    const raw = (match[2] ?? match[4] ?? "").replace(/,/g, "");
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    const multiplier = (match[3] ?? match[5] ?? "").toLowerCase() === "k" ? 1000 : 1;
    amounts.add(`${currency}:${Math.round(value * multiplier)}`);
  }
  return amounts;
}

/**
 * Allow published guide rates from the workspace facts/offers, but reject
 * invented prices. The model may quote only amounts actually published.
 */
function hasUnverifiedPrice(text: string, input: OutreachInput): boolean {
  const mentioned = currencyAmounts(text);
  if (!mentioned.size) return false;
  const grounding = [
    input.company?.description ?? "",
    ...(input.company?.offers ?? []),
    ...input.facts.map((fact) => `${fact.title} ${fact.body}`),
  ].join("\n");
  const allowed = currencyAmounts(grounding);
  for (const amount of mentioned) if (!allowed.has(amount)) return true;
  return false;
}

const BANNED_PHRASES: RegExp[] = [
  /i hope this (e-mail|email|message)? ?finds you well/i,
  /\bas an ai\b/i,
  /\[[^\]]+\]/,
  /\bdigital clone\b/i,
];

const OPT_OUT_RE = /\b(reply\s+["']?no|not relevant|unsubscribe|opt[- ]?out|won['’]?t follow up|leave it with you|no reply is needed|do not follow up)\b/i;
const PRICE_PHRASE = /(?:\bfrom\s+)?(?:\bkes\b|\bksh\b|\busd\b|\$)\s?\d[\d,]*(?:\.\d+)?(?:\s?k)?(?:\s*(?:\/|per)\s*(?:month|mo|year|yr))?/gi;

function withOptOutFooter(body: string): string {
  const text = String(body ?? "").trimEnd();
  if (!text) return text;
  if (OPT_OUT_RE.test(text)) return text;
  return `${text}\n\nIf this isn't relevant, reply "no" and I won't follow up.`;
}

function withoutPricePhrases(text: string): string {
  return String(text ?? "")
    .replace(PRICE_PHRASE, " ")
    .replace(/\bfrom\s*$/i, "")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, "")
    .trim();
}

const PLAIN_JARGON = /\b(http|https|ssl|tls|h1|html|css|viewport|meta tag|robots\.txt|rdap|dns|spf|dmarc|dkim|status code|redirect)\b/i;

function companyOf(input: OutreachInput): OutreachCompany {
  const name = String(input.company?.name ?? "").trim() || "Our team";
  return {
    name,
    description: input.company?.description ?? null,
    offers: input.company?.offers ?? [],
    website: input.company?.website ?? null,
    signature: input.company?.signature ?? null,
  };
}

function signatureLines(company: OutreachCompany): string[] {
  const raw = String(company.signature ?? "").trim();
  if (raw) return raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 6);
  const lines = ["The team", company.name];
  if (company.website) {
    try {
      lines.push(new URL(company.website).hostname.replace(/^www\./, ""));
    } catch {
      /* keep company name only */
    }
  }
  return lines;
}

function signatureText(company: OutreachCompany): string {
  return signatureLines(company).join(" / ");
}

function greetingBusinessName(raw: string): string {
  const first = String(raw ?? "").split(/\s+[|–—-]\s+/)[0]?.trim() || String(raw ?? "").trim();
  const words = first.split(/\s+/).filter(Boolean).slice(0, 4).join(" ");
  return words.length > 30 ? "" : words;
}

function greetingName(input: OutreachInput): string {
  const contact = String(input.contactName ?? "").trim();
  if (contact) {
    const first = contact.split(/\s+/)[0] ?? "";
    if (first.length >= 2 && !/^(dr|mr|mrs|ms|prof|eng)\.?$/i.test(first)) return first;
    const next = contact.split(/\s+/)[1] ?? "";
    if (next && next.length >= 2) return next;
  }
  const business = greetingBusinessName(input.business);
  if (business && business.length <= 28 && !/[|/\\]/.test(business)) return `${business} team`;
  return "there";
}

function offerWord(offer: string | null | undefined): string {
  return String(offer ?? "").toLowerCase();
}

function asSentence(text: string): string {
  const cleaned = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const capitalised = cleaned[0]!.toUpperCase() + cleaned.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}

function findingImpacts(input: OutreachInput): string[] {
  const list = Array.isArray(input.findings) ? input.findings : [];
  return list
    .map((finding) => String(finding?.plainImpact ?? finding?.title ?? "").trim())
    .filter((text) => text.length > 8)
    .slice(0, 4);
}

/**
 * Free homepage concept gating: only high-opportunity, suitable-tier leads
 * with a missing or weak website. Enterprise/corporate and low-fit leads get a
 * free check, short call or paid audit; micro leads get a starter guide.
 */
export function shouldOfferFreeConcept(input: OutreachInput): boolean {
  const tier = String(input.accountTier ?? "").toLowerCase();
  const score = Number(input.opportunityScore);
  const hasScore = input.opportunityScore != null && Number.isFinite(score);
  if (tier) {
    if (!["core", "high_ticket_local"].includes(tier)) return false;
  } else if (!hasScore) {
    return false;
  }
  if (hasScore && score < 85) return false;
  const findings = Array.isArray(input.findings) ? input.findings : [];
  const missingOrBrokenSite = findings.some((f) =>
    ["no_website", "website_unreachable", "not_verified_business_site"].includes(String(f.code ?? "")),
  );
  const weakSite = input.websiteScore != null && Number.isFinite(Number(input.websiteScore)) && Number(input.websiteScore) < 75;
  return missingOrBrokenSite || weakSite;
}

function pickServiceLine(input: OutreachInput, technical: boolean): string {
  const company = companyOf(input);
  const offer = offerWord(input.offer);
  const factsHay = input.facts.map((f) => `${f.title} ${f.body}`).join(" ").toLowerCase();
  const offers = (company.offers ?? []).filter(Boolean);
  const offerKeyword = offer && offer !== "other" ? offer : "";
  const relevantOffer = offerKeyword
    ? offers.find((line) => line.toLowerCase().includes(offerKeyword))
    : null;
  const description = asSentence(withoutPricePhrases(company.description ?? ""));

  if (offer === "website" && /free homepage concept/.test(factsHay)) {
    if (shouldOfferFreeConcept(input)) {
      return `${company.name} can put together a free homepage concept (desktop and phone) before any commitment, so you can see it first and decide.`;
    }
    return `${company.name} can build a focused website around what customers need to see first, with a clear path to enquire or book.`;
  }
  if (relevantOffer) {
    const cleaned = withoutPricePhrases(relevantOffer);
    if (cleaned) return `${company.name} offers ${cleaned.replace(/[.]$/, "")}.`;
  }
  if (offers.length) {
    const picked = offers
      .map((line) => withoutPricePhrases(line))
      .filter(Boolean)
      .slice(0, technical ? 2 : 1)
      .join("; ");
    if (picked) return `${company.name} offers ${picked.replace(/[.]$/, "")}.`;
  }
  if (description) return description;
  const factDescription = withoutPricePhrases(input.facts.find((f) => /what the company does/i.test(f.title))?.body ?? input.facts.find((f) => f.kind === "fact")?.body ?? "");
  if (factDescription) return asSentence(factDescription);
  if (offerKeyword) return `${company.name} helps clients with ${offerKeyword}.`;
  return `${company.name} helps businesses with this.`;
}

/** Translate technical website evidence into a plain-language observation. */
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
  if (/did not verify|no response|unreachable|http 404|http 410|non-html|did not load/.test(c)) {
    return `I tried the website address listed for ${name}, but it did not load when I checked. Customers searching for you today may hit the same dead end.`;
  }
  if (/expired on|expires on|registration.*expired|expired/.test(c)) {
    return `Your website address looks like it may have lapsed or is close to expiring, which can put your site and email at risk.`;
  }
  if (/no html <title>|no page title|page title/.test(c)) {
    return `Your website doesn't clearly tell people what you offer when it appears in search results.`;
  }
  if (/no meta description|missing meta description|thin search snippet/.test(c)) {
    return `Your website doesn't clearly tell people what you offer when it appears in search results.`;
  }
  if (/no h1|h1 heading/.test(c)) {
    return `The top of your homepage doesn't immediately show visitors what you do, so some may leave before reading on.`;
  }
  if (/robots\.txt|disallowed|bot protection|http 401|http 403|http 429/.test(c)) return "";
  if (/live website|responded with http 200/.test(c)) {
    return `${name} has a website that's live and running, which is a good foundation.`;
  }
  return "";
}

function fallbackObservation(input: OutreachInput, technical: boolean): string {
  if (technical) {
    const evidence = input.evidence.map((e) => String(e)).filter(Boolean);
    const first = evidence.find((claim) => !/robots\.txt|http 401|http 403|http 429/i.test(claim)) ?? evidence[0] ?? "";
    return first ? `I had a quick look at ${input.business}'s public web presence. ${asSentence(first)}` : "";
  }
  const impacts = findingImpacts(input);
  if (impacts.length) return asSentence(impacts[0]!);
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

function subjectFor(input: OutreachInput, technical: boolean): string {
  const name = greetingBusinessName(input.business) || "your business";
  const offer = offerWord(input.offer);
  if (technical) {
    if (offer === "website") return `${name} - website idea`;
    if (offer === "booking") return `${name} - booking flow idea`;
    if (offer === "care") return `${name} - website care note`;
    if (offer === "seo") return `${name} - search visibility note`;
    return `A quick note for ${name}`;
  }
  if (offer === "website") return `A website idea for ${name}`;
  if (offer === "booking") return `A simpler way for customers to book ${name}`;
  if (offer === "care") return `A note about ${name}'s website`;
  if (offer === "seo") return `Helping more customers find ${name}`;
  if (offer === "samples") return `Samples for ${name}`;
  if (offer === "concept") return `A concept idea for ${name}`;
  if (offer === "project_quote") return `Furniture plan for ${name}`;
  return `A quick idea for ${name}`;
}

function fallbackDraft(input: OutreachInput): { subject: string; body: string } {
  const company = companyOf(input);
  const persona = input.persona?.type ?? "non_technical";
  const technical = persona === "technical";
  const observation = fallbackObservation(input, technical);
  const intro = observation || `${input.business.trim() || "Your business"} came up while I was looking at businesses${input.area ? ` in ${input.area}` : ""}.`;
  const signature = signatureLines(company);
  const body = [
    `Hi ${greetingName(input)},`,
    "",
    intro,
    "",
    pickServiceLine(input, technical),
    "",
    "Would it be useful if I sent a short, no-obligation outline of what I would change first?",
    "",
    "If this isn't relevant, reply \"no\" and I won't follow up.",
    "",
    ...signature,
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
  const candidate = start !== -1 && end > start ? text.slice(start + 1, end) : text;
  try {
    const parsed = JSON.parse(`{${candidate}}`.slice(start !== -1 && end > start ? 0 : 0)) as { subject?: unknown; body?: unknown };
    void parsed;
  } catch {
    /* fall through to manual parse below */
  }
  try {
    const parsed = JSON.parse(start !== -1 && end > start ? `{${candidate}}` : text) as { subject?: unknown; body?: unknown };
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
  if (currencyAmounts(all).size > 0) return "price_in_first_touch";
  if (hasUnverifiedPrice(all, input)) return "risky_claim:unverified_price";
  if (!OPT_OUT_RE.test(body)) return "missing_opt_out";
  const persona = input.persona?.type ?? "non_technical";
  if (persona !== "technical" && PLAIN_JARGON.test(all)) return "jargon_for_non_technical_reader";
  const lower = all.toLowerCase();
  const nameToken = input.business.toLowerCase().split(/[^a-z0-9]+/).find((t) => t.length >= 4) ?? "";
  const evidenceWords = `${input.evidence.join(" ")} ${findingImpacts(input).join(" ")}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 6);
  const grounded = (nameToken && lower.includes(nameToken)) || evidenceWords.some((t) => lower.includes(t));
  if (!grounded) return "not_grounded_in_business_or_evidence";
  return null;
}

/**
 * Validation for an in-thread reply. Same truth/price/tone rules as cold
 * outreach, but a reply does not need to re-introduce the business name.
 */
export function validateReply(subject: string, body: string, input: OutreachInput): string | null {
  if (subject.length < 2 || subject.length > 180 || /[\r\n]/.test(subject)) return "bad_subject";
  if (body.length < 20 || body.length > 1800) return "bad_body_length";
  const all = `${subject}\n${body}`;
  for (const pattern of BANNED_PHRASES) if (pattern.test(all)) return `banned_phrase:${pattern.source}`;
  for (const pattern of RISKY_CLAIM_PATTERNS) if (pattern.test(all)) return `risky_claim:${pattern.source}`;
  if (hasUnverifiedPrice(all, input)) return "risky_claim:unverified_price";
  const persona = input.persona?.type ?? "non_technical";
  if (persona !== "technical" && PLAIN_JARGON.test(all)) return "jargon_for_non_technical_reader";
  return null;
}

function personaInstruction(type: PersonaType): string {
  if (type === "technical") {
    return "READER: a technical contact. Be direct and specific; you may name concrete technical issues from the evidence, but still explain impact briefly and avoid jargon soup.";
  }
  if (type === "mixed") {
    return "READER: understands some technology. Lead with the business outcome in plain words; you may mention at most one concrete detail if it helps, but never jargon like HTTP, SSL, viewport, H1, DNS or robots.txt.";
  }
  return "READER: a business owner or manager, not a technical person. Use plain everyday language. Describe what a customer would experience and why it matters for enquiries, bookings or sales. NEVER use technical terms such as HTTP, HTTPS, SSL, TLS, viewport, meta tags, H1, HTML, DNS, robots.txt, status codes, redirect, or words like evidence/priority/recon.";
}

function offerRuleFor(input: OutreachInput): string {
  if (shouldOfferFreeConcept(input)) {
    return "OFFER RULE: this lead qualifies for a free homepage concept (high opportunity, suitable tier, missing or weak website). You may offer one free homepage concept (desktop and mobile, one revision), delivered only after the lead replies or opts in. It is not free development.";
  }
  const tier = String(input.accountTier ?? "").toLowerCase();
  if (tier === "enterprise") {
    return "OFFER RULE: do NOT offer a free homepage concept or any free design work to this enterprise/corporate lead. Offer a short call or a paid discovery/audit credited toward the build.";
  }
  if (["small", "micro"].includes(tier)) {
    return "OFFER RULE: do NOT offer a free homepage concept. Offer a free conversion or visibility check, or a starter guide, and keep the message low-pressure.";
  }
  return "OFFER RULE: do NOT offer a free homepage concept for this lead. Offer a free conversion or visibility check, a short call, or a starter guide; never promise free custom design work.";
}

function promptCommon(input: OutreachInput, systemHeader: string[]): { system: string; user: string } {
  const company = companyOf(input);
  const persona = input.persona?.type ?? "non_technical";
  const offers = (company.offers ?? []).filter(Boolean);
  const system = [
    ...systemHeader,
    `Company: ${company.name}. ${company.description ?? ""}`.trim(),
    offers.length ? `What the company offers: ${offers.join("; ")}.` : "",
    "Use only the company facts, verified findings and evidence supplied. Never invent clients, metrics, prices, guarantees, awards, rankings, deadlines or capabilities.",
    "Never mention prices, fees, packages, currency amounts or guide rates in a first-touch or follow-up email. Pricing is discussed only after the prospect replies. Do not include any KES/KSh/USD/$ amount at all.",
    offerRuleFor(input),
    "Voice: warm, direct, human, specific, like a sharp account manager - not an engineer and not a brochure.",
    "Focus the message on discovery and sales: how the prospect gets found and turns visitors/enquiries into customers. If their website cannot convert visits into leads or sales, say respectfully that it needs some work - never insult them.",
    "Open with ONE specific observation from the verified evidence. If no observation is available, keep it a short honest introduction without inventing a problem.",
    "Do not paste a long legal name or SEO title into the greeting. Use the greeting supplied below.",
    "Keep it short (60-100 words in the body), one observation, one relevant offer, one easy ask. No emoji, no markdown headings, no 'I hope this finds you well', no placeholders like [Name].",
    "End with the opt-out sentence exactly once: If this isn't relevant, reply \"no\" and I won't follow up.",
    personaInstruction(persona),
    "Translate technical findings into customer experience (e.g. 'shows as Not secure in browsers', 'hard to use on a phone', 'no easy way to book'). Only technical readers get specifics.",
    "Subject: short, natural, specific, 4-8 words, no clickbait and no ALL CAPS.",
    `Sign off exactly with these lines: ${signatureText(company)}`,
    "Return strict JSON only: {\"subject\":\"...\",\"body\":\"...\"} with body using \\n for line breaks.",
  ]
    .filter(Boolean)
    .join("\n");

  const factLines = input.facts.length
    ? input.facts.map((fact) => `[${fact.kind}] ${fact.title}: ${fact.body}`).join("\n")
    : "(no extra company facts supplied — use the company description and offers only)";
  const findingLines = findingImpacts(input).length
    ? findingImpacts(input).map((text, index) => `${index + 1}. ${text}`).join("\n")
    : "(no pre-written business findings — translate the evidence yourself, or make no finding at all)";
  const evidenceLines = input.evidence.length
    ? input.evidence.map((claim, index) => `${index + 1}. ${claim}`).join("\n")
    : "(no measured evidence — keep the message a brief introduction and make no factual claims about their website or business)";

  const user = [
    "COMPANY FACTS",
    factLines,
    "",
    "BUSINESS",
    `Name: ${input.business}`,
    input.contactName ? `Contact name: ${input.contactName}` : "",
    input.category ? `Category: ${input.category}` : "",
    input.area ? `Area: ${input.area}` : "",
    input.website ? `Website: ${input.website}` : "",
    `Greeting to use: Hi ${greetingName(input)},`,
    "",
    "VERIFIED BUSINESS FINDINGS (prefer these; they are already in owner language)",
    findingLines,
    "",
    "RAW VERIFIED EVIDENCE (your only factual source)",
    evidenceLines,
    "",
    input.offer ? `RECOMMENDED ANGLE: ${input.offer}${input.rationale ? ` — ${input.rationale}` : ""}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user };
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
  const hasGrounding = input.facts.length > 0 || input.evidence.length > 0 || findingImpacts(input).length > 0 || Boolean(input.company?.description);
  if (!hasGrounding) return fallback("no_grounding");

  const { system, user } = promptCommon(input, [
    "You write first-touch outreach emails for the company described below.",
  ]);
  const taskUser = [
    user,
    "",
    "Task: write the email. Pick the single strongest finding/evidence point for this reader, translate it into plain language, connect it to one relevant offer from the company facts, and ask one simple question. Do not mention scores, Recon Cards, priority, data, or that you are an AI.",
  ].join("\n");

  try {
    const completion = await completeWithChain({ system, user: taskUser, temperature: 0.6, maxTokens: 520 });
    const parsed = parseJsonDraft(completion.text);
    if (!parsed) return fallback("unparseable_model_output");
    const bodyWithFooter = withOptOutFooter(parsed.body);
    const problem = validateOutreach(parsed.subject, bodyWithFooter, input);
    if (problem) return fallback(problem);
    return { subject: parsed.subject.slice(0, 140), body: bodyWithFooter, provider: completion.provider, model: completion.model };
  } catch (error) {
    return fallback(String((error as Error)?.message ?? error).slice(0, 120));
  }
}

export interface FollowUpInput extends OutreachInput {
  previousSubject?: string | null;
  previousBody?: string | null;
  step?: number;
}

function followUpSubject(input: FollowUpInput): string {
  const previous = String(input.previousSubject ?? "").trim().replace(/^re:\s*/i, "").slice(0, 130);
  if (previous) return `Re: ${previous}`.slice(0, 140);
  return subjectFor(input, input.persona?.type === "technical").slice(0, 140);
}

/**
 * Deterministic, grounded follow-up copy. Used when no model answers and by
 * the scheduled pipeline so follow-ups always read as follow-ups: they refer
 * to the earlier note, add no invented facts and stop after closing the loop.
 */
export function followUpTemplate(input: FollowUpInput): { subject: string; body: string } {
  const step = Math.max(0, Math.min(2, Math.floor(Number(input.step) || 0)));
  const company = companyOf(input);
  const technical = (input.persona?.type ?? "non_technical") === "technical";
  const observation = fallbackObservation(input, technical);
  const impacts = findingImpacts(input);
  const point = observation || (impacts[0] ? asSentence(impacts[0]) : "");
  const service = pickServiceLine(input, technical);
  const signature = signatureLines(company);
  const name = input.business.trim() || "your business";

  if (step === 0) {
    return {
      subject: followUpSubject(input),
      body: [
        `Hi ${greetingName(input)},`,
        "",
        `Just following up on my earlier note about ${name}.${point ? ` ${point}` : ""}`,
        "",
        `If it is useful, ${service} No obligation — I can send a short outline first so you can judge the work before deciding.`,
        "",
        "Would that help?",
        "",
        "If this isn't relevant, just reply \"no\" and I won't follow up again.",
        "",
        ...signature,
      ].join("\n"),
    };
  }
  if (step === 1) {
    return {
      subject: followUpSubject(input),
      body: [
        `Hi ${greetingName(input)},`,
        "",
        `One more follow-up on my earlier note about ${name}.${point ? ` ${point}` : ""}`,
        "",
        `${service} If you want, I can send a short example of what I would fix first for ${name}.`,
        "",
        "Worth a look, or should I leave it with you?",
        "",
        "If this isn't relevant, reply \"no\" and I won't follow up.",
        "",
        ...signature,
      ].join("\n"),
    };
  }
  return {
    subject: followUpSubject(input),
    body: [
      `Hi ${greetingName(input)},`,
      "",
      `I am closing the loop on my earlier note about ${name} so I do not keep nudging.`,
      "",
      `${service} If this is something you want to look at later, just reply "later" and I will check back then. If not, no reply is needed and I will leave it there.`,
      "",
      "If this isn't relevant, reply \"no\" and I won't follow up.",
      "",
      ...signature,
    ].join("\n"),
  };
}

export async function draftFollowUp(input: FollowUpInput): Promise<OutreachDraft> {
  const fallback = (reason?: string) => ({
    ...followUpTemplate(input),
    provider: "template",
    model: "grounded-followup-template",
    ...(reason ? { fallbackReason: reason } : {}),
  });
  const hasGrounding = input.facts.length > 0 || input.evidence.length > 0 || findingImpacts(input).length > 0 || Boolean(input.company?.description);
  if (!hasGrounding) return fallback("no_grounding");

  const step = Math.max(0, Math.min(2, Math.floor(Number(input.step) || 0)));
  const { system, user } = promptCommon(input, [
    "You write short, polite follow-up emails for the company described below.",
    "This is a follow-up to an earlier email that has not been answered. Reference the earlier note naturally; do not repeat the first pitch word for word and do not pretend the prospect replied.",
  ]);
  const taskUser = [
    user,
    "",
    "EARLIER EMAIL SUBJECT",
    input.previousSubject || "(none)",
    "",
    "EARLIER EMAIL BODY",
    input.previousBody || "(not available)",
    "",
    "FOLLOW-UP STEP",
    step === 0
      ? "First follow-up: short, friendly check that the earlier note reached them, with one easy next step."
      : step === 1
        ? "Second follow-up: add one useful, truthful point or offer a short example; keep it brief and low pressure."
        : "Final follow-up: close the loop politely, leave the door open and do not ask again.",
    "",
    "Task: write the follow-up email. Do not mention scores, Recon Cards, priority, data, automation, or that you are an AI.",
  ].join("\n");

  try {
    const completion = await completeWithChain({ system, user: taskUser, temperature: 0.55, maxTokens: 420 });
    const parsed = parseJsonDraft(completion.text);
    if (!parsed) return fallback("unparseable_model_output");
    const bodyWithFooter = withOptOutFooter(parsed.body);
    const problem = validateOutreach(parsed.subject, bodyWithFooter, input);
    if (problem) return fallback(problem);
    return { subject: parsed.subject.slice(0, 140), body: bodyWithFooter, provider: completion.provider, model: completion.model };
  } catch (error) {
    return fallback(String((error as Error)?.message ?? error).slice(0, 120));
  }
}

/**
 * Compact deterministic copy for manual-assist channels (WhatsApp, LinkedIn).
 * Same truth rules as email: grounded, one observation, one ask, opt-out,
 * no invented prices or claims. Nothing here sends; the owner copies/opens the
 * channel and marks the draft sent after sending it themselves.
 */
export function channelMessageTemplate(
  input: OutreachInput,
  channel: string,
  opts: { followUp?: boolean } = {},
): { subject: string; body: string } {
  const technical = (input.persona?.type ?? "non_technical") === "technical";
  const observation = fallbackObservation(input, technical);
  const service = pickServiceLine(input, technical);
  const signature = signatureLines(companyOf(input)).slice(0, 2);
  const name = input.business.trim() || "your business";
  const subject = (opts.followUp ? followUpSubject(input) : subjectFor(input, technical)).slice(0, 140);
  const opening = observation || `${name} came up while I was looking at businesses${input.area ? ` in ${input.area}` : ""}.`;
  const lines = opts.followUp
    ? [
        `Hi ${greetingName(input)},`,
        "",
        `Just following up on my earlier note about ${name}.`,
        "",
        `${service} Would it be useful if I sent a short outline of what I would change first?`,
        "",
        "If this isn't relevant, reply \"no\" and I won't follow up.",
        "",
        ...signature,
      ]
    : [
        `Hi ${greetingName(input)},`,
        "",
        opening,
        "",
        `${service} Would it be useful if I sent a short outline of what I would change first?`,
        "",
        "If this isn't relevant, reply \"no\" and I won't follow up.",
        "",
        ...signature,
      ];
  const text = String(channel ?? "").toLowerCase() === "linkedin"
    ? lines.filter((line, index, arr) => !(line === "" && arr[index - 1] === "")).join("\n").slice(0, 1600)
    : lines.join("\n").slice(0, 1200);
  return { subject, body: withOptOutFooter(text) };
}

export async function reviseOutreach(input: RevisionInput): Promise<RevisionResult> {
  const { system: baseSystem, user } = promptCommon(input, [
    "You are the outreach copilot editing an existing first-touch email for the company described below.",
    "Follow the owner's edit instruction while keeping the message truthful, specific and human.",
    "If the instruction asks to mention an audit/check or service that is NOT supported by the findings/evidence, do not pretend it was found. Instead offer it as an optional next step or mention the relevant service from the company facts.",
  ]);
  const revisionUser = [
    user,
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
    "Return the complete revised email as strict JSON only. Keep the sign-off from the company profile. Do not mention scores, Recon Cards, priority, data, or that you are an AI.",
  ].join("\n");

  let lastProblem = "revision_failed";
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const system = attempt === 0
      ? baseSystem
      : `${baseSystem}\nPrevious attempt was rejected (${lastProblem}). Fix that: stay in plain language for non-technical readers and avoid unsupported or hype claims.`;
    try {
      const completion = await completeWithChain({ system, user: revisionUser, temperature: attempt === 0 ? 0.55 : 0.25, maxTokens: 620 });
      const parsed = parseJsonDraft(completion.text);
      if (!parsed) {
        lastProblem = "unparseable_model_output";
        continue;
      }
      const bodyWithFooter = withOptOutFooter(parsed.body);
      const problem = validateOutreach(parsed.subject, bodyWithFooter, input);
      if (problem) {
        lastProblem = problem;
        continue;
      }
      return { subject: parsed.subject.slice(0, 140), body: bodyWithFooter, provider: completion.provider, model: completion.model };
    } catch (error) {
      lastError = error as Error;
      if (String(lastError.message ?? "").includes("no_llm_configured")) break;
    }
  }
  if (lastError && String(lastError.message ?? "").includes("no_llm_configured")) throw lastError;
  throw new Error(`revision_rejected:${lastProblem}`);
}
