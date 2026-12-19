/**
 * Public onboarding analysis for new MedyDesk workspaces.
 *
 * A new user supplies their business website, description and/or uploaded
 * posters/PDFs. We extract grounded text from those sources, ask the configured
 * model chain to draft a business profile, ideal-customer profile and sample
 * tailored outreach, and fall back deterministically when no model is
 * available. Nothing here sends email or invents facts.
 */
import { lookup } from "node:dns/promises";
import net from "node:net";
import { PDFParse } from "pdf-parse";
import { ocrImage, prepareUploadImage } from "@app/ai-runtime";
import { completeWithChain } from "../agents/composer.js";
import { normaliseProfile, type BusinessProfile, type PlaybookConfig } from "../agents/profile.js";

export interface OnboardingFileInput {
  filename: string;
  mimeType?: string;
  base64: string;
}

export interface OnboardingInput {
  website?: string;
  description?: string;
  files?: OnboardingFileInput[];
}

export interface OnboardingSegment {
  name: string;
  description: string;
  criteria: string[];
  searchTerms: string[];
}

export interface OnboardingIcp {
  summary: string;
  segments: OnboardingSegment[];
  roles: string[];
  geographies: string[];
  signals: string[];
}

export interface OnboardingEmail {
  subject: string;
  body: string;
  why: string;
}

export interface OnboardingSource {
  kind: "website" | "pdf" | "image" | "description";
  label: string;
  chars: number;
  warning?: string;
}

export interface OnboardingAnalysis {
  profile: BusinessProfile;
  icp: OnboardingIcp;
  sampleEmails: OnboardingEmail[];
  sources: OnboardingSource[];
  warnings: string[];
  provider: string;
  model: string;
  generatedAt: string;
}

interface ExtractedText {
  kind: OnboardingSource["kind"];
  label: string;
  text: string;
  warning?: string;
}

const MAX_FILES = 3;
const MAX_FILE_BYTES = 6 * 1024 * 1024;
const MAX_TOTAL_TEXT = 16_000;
const MAX_WEBSITE_BYTES = 400_000;

function cleanString(value: unknown, max = 4000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function stringList(value: unknown, max = 12, itemMax = 280): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => cleanString(v, itemMax)).filter(Boolean).slice(0, max);
  }
  if (typeof value === "string") {
    return value.split(/\r?\n|,/).map((v) => v.trim()).filter(Boolean).slice(0, max);
  }
  return [];
}

function stripDataUrl(input: string): string {
  return String(input ?? "").trim().replace(/^data:(?:image|application)\/[a-z0-9.+-]+;base64,/i, "").replace(/\s+/g, "");
}

export function htmlToPlainText(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isFinite(p))) return true;
  const [a = 0, b = 0] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) return isPrivateIpv4(address);
  if (!net.isIPv6(address)) return true;
  const lower = address.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
  if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) return true;
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return isPrivateIpv4(mapped[1]);
  return false;
}

function parseHttpUrl(raw: string): URL {
  let value = raw.trim();
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("invalid_url");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("invalid_url");
  if (url.port && !["80", "443"].includes(url.port)) throw new Error("invalid_url");
  return url;
}

async function assertPublicUrl(url: URL): Promise<void> {
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("invalid_url");
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error("invalid_url");
    return;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error("website_unreachable");
  }
  if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new Error("invalid_url");
  }
}

export function inferBusinessNameFromUrl(raw: string): string {
  try {
    const url = parseHttpUrl(raw);
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();
    const label = host.split(".")[0] ?? "";
    if (!label || label === "localhost" || /^\d+$/.test(label)) return "";
    return label.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  } catch {
    return "";
  }
}

export function isBotChallengeHtml(html: string): boolean {
  const head = html.slice(0, 40_000);
  if (/vercel security checkpoint/i.test(head)) return true;
  if (/<title[^>]*>\s*(?:Just a moment|Attention Required!?\s*\|\s*Cloudflare|Access denied|Security Checkpoint|Vercel Security Checkpoint)/i.test(head)) return true;
  if (/cf-chl-|challenge-platform|cf-turnstile|px-captcha|perimeterx|datadome|captcha-delivery/i.test(head)) return true;
  return false;
}

const BROWSER_HEADERS: Record<string, string> = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "accept-language": "en-KE,en-US;q=0.9,en;q=0.8",
  "cache-control": "no-cache",
  pragma: "no-cache",
  "upgrade-insecure-requests": "1",
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
  "sec-fetch-user": "?1",
};

async function fetchPublicWebsite(rawUrl: string): Promise<ExtractedText> {
  let current = parseHttpUrl(rawUrl);
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    await assertPublicUrl(current);
    let res: Response;
    try {
      res = await fetch(current.href, {
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
        headers: BROWSER_HEADERS,
      });
    } catch (error) {
      const name = String((error as Error)?.name ?? "");
      if (name === "TimeoutError" || name === "AbortError") throw new Error("website_timeout");
      throw new Error("website_unreachable");
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location || redirects === 3) throw new Error("website_unreachable");
      current = new URL(location, current);
      continue;
    }
    const raw = (await res.text().catch(() => "")).slice(0, MAX_WEBSITE_BYTES);
    if (!res.ok) {
      if ([401, 403, 429].includes(res.status) || isBotChallengeHtml(raw)) throw new Error("website_blocked");
      if (res.status === 404) throw new Error("website_not_found");
      throw new Error(`website_http_${res.status}`);
    }
    if (isBotChallengeHtml(raw)) throw new Error("website_blocked");
    const titleHtml = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] ?? "";
    const title = htmlToPlainText(titleHtml).slice(0, 180);
    const metaDesc = htmlToPlainText(
      /<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']*)["']/i.exec(raw)?.[1]
      ?? /<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["'](?:description|og:description)["']/i.exec(raw)?.[1]
      ?? "",
    ).slice(0, 400);
    const body = htmlToPlainText(raw).slice(0, 12_000);
    const text = [
      title ? `TITLE: ${title}` : "",
      metaDesc ? `DESCRIPTION: ${metaDesc}` : "",
      `PAGE TEXT: ${body}`,
    ].filter(Boolean).join("\n");
    if (!text.trim()) throw new Error("website_empty");
    return { kind: "website", label: current.href, text };
  }
  throw new Error("website_unreachable");
}

function looksLikePdf(filename: string, mime: string, bytes: Buffer): boolean {
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") return true;
  return /pdf/i.test(mime) || /\.pdf$/i.test(filename);
}

async function extractFileText(file: OnboardingFileInput): Promise<ExtractedText> {
  const filename = cleanString(file.filename, 180) || "upload";
  const mime = cleanString(file.mimeType, 120).toLowerCase();
  const base64 = stripDataUrl(file.base64);
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error("invalid_file");
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length) throw new Error("invalid_file");
  if (bytes.length > MAX_FILE_BYTES) throw new Error("file_too_large");

  if (looksLikePdf(filename, mime, bytes)) {
    if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("invalid_pdf");
    const parser = new PDFParse({ data: bytes });
    try {
      const result = await parser.getText();
      const text = cleanString(result.text, 14_000);
      return {
        kind: "pdf",
        label: filename,
        text,
        ...(text.length < 80 ? { warning: "Little readable text found in PDF — try a clearer copy or add a description." } : {}),
      };
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  if (/^image\/(?:png|jpe?g|webp|avif)$/i.test(mime) || /\.(?:png|jpe?g|webp|avif)$/i.test(filename)) {
    let prepared;
    try {
      prepared = await prepareUploadImage(base64, { maxLongEdge: 1600, quality: 82 });
    } catch {
      throw new Error("invalid_image");
    }
    const ocr = await ocrImage(prepared.base64);
    const text = cleanString(ocr.text, 12_000);
    return {
      kind: "image",
      label: filename,
      text,
      ...(text.length < 40 ? { warning: "Could not read much text from this image — try a clearer poster or add a description." } : {}),
    };
  }

  throw new Error("unsupported_file");
}

function fallbackProfile(sources: ExtractedText[], description: string): BusinessProfile {
  const websiteSource = sources.find((s) => s.kind === "website");
  const firstFile = sources.find((s) => s.kind === "pdf" || s.kind === "image");
  const firstText = sources.find((s) => s.text.length > 30)?.text ?? "";
  let companyName = "";
  let website = "";
  if (websiteSource) {
    try {
      const url = parseHttpUrl(websiteSource.label);
      website = url.href.replace(/\/$/, "");
      companyName = url.hostname.replace(/^www\./, "").split(".")[0] ?? "";
      companyName = companyName.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    } catch {
      website = websiteSource.label;
    }
  }
  const titleLine = sources.map((s) => /^TITLE:\s*(.+)$/im.exec(s.text)?.[1]?.trim()).find(Boolean);
  if (titleLine) {
    companyName = titleLine.split(/[|\-–—:]/)[0]?.trim() || companyName;
  }
  if (firstFile && !companyName) {
    companyName = firstFile.label.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim();
  }
  if (!companyName) companyName = "Your business";
  const summaryLine = sources.map((s) => /^(?:DESCRIPTION|META DESCRIPTION):\s*(.+)$/im.exec(s.text)?.[1]?.trim()).find(Boolean);
  const descriptionText = description || summaryLine || firstText.slice(0, 360) || "";
  const fallback = normaliseProfile({
    companyName,
    website,
    description: descriptionText,
    signature: `The team\n${companyName}${website ? `\n${website.replace(/^https?:\/\//, "")}` : ""}`,
  });
  return fallback;
}

export function buildFallbackAnalysis(input: {
  sources: ExtractedText[];
  description?: string;
  profile?: BusinessProfile;
}): OnboardingAnalysis {
  const profile = input.profile ?? fallbackProfile(input.sources, cleanString(input.description, 5000));
  const offer = profile.offers[0] ?? profile.whatWeSell[0] ?? profile.description.split(/[.!?]/)[0] ?? profile.description;
  const target = profile.targetCustomers[0] ?? "businesses that need what you offer";
  const segments: OnboardingSegment[] = (profile.targetCustomers.length
    ? profile.targetCustomers.slice(0, 3).map((name) => ({
        name,
        description: `Businesses or customers matching: ${name}.`,
        criteria: ["Clear need for your offer", "Reachable decision-maker", "Active local or online presence"],
        searchTerms: [name, ...profile.whatWeSell.slice(0, 3)].filter(Boolean),
      }))
    : [{
        name: "Best-fit local customers",
        description: profile.description || `Organisations that need ${profile.companyName}'s offer.`,
        criteria: ["Clear need for the offer", "Reachable decision-maker", "Active local or online presence"],
        searchTerms: profile.whatWeSell.length ? profile.whatWeSell.slice(0, 4) : ["local businesses"],
      }]).slice(0, 3);
  const where = /kenya|nairobi|mombasa|kisumu|nakuru|eldoret|thika/i.test(`${profile.description} ${profile.website}`)
    ? ["Kenya — countrywide priority", "Remote / English-speaking markets where suitable"]
    : ["Primary service area", "Remote / English-speaking markets where suitable"];
  const icp: OnboardingIcp = {
    summary: profile.description
      ? `${profile.companyName} is best placed to help ${profile.targetCustomers.length ? profile.targetCustomers.join(", ") : "businesses and customers"} with ${profile.whatWeSell.length ? profile.whatWeSell.join(", ") : "its core offer"}.`
      : `Clarify ${profile.companyName}'s core offer and ideal customer before outreach.`,
    segments,
    roles: ["Owner / founder", "Manager", "Decision-maker"],
    geographies: where,
    signals: ["No clear online presence", "Unclear or outdated offer online", "New opening, expansion or active demand"],
  };
  const what = offer || "what you do";
  const sampleEmails: OnboardingEmail[] = [
    {
      subject: "A quick idea for [prospect business]",
      body: [
        "Hi [Name],",
        "",
        `I noticed [one specific, verifiable detail about the prospect or their local market].`,
        "",
        `${profile.companyName} helps ${target} with ${what}. I had a short idea that could be relevant for [prospect business].`,
        "",
        "Would it be useful if I sent a short outline?",
        "",
        profile.signature || `The team\n${profile.companyName}`,
      ].join("\n"),
      why: "Opens with a specific observation and one low-pressure ask; replace placeholders only with verified details.",
    },
    {
      subject: "Re: A quick idea for [prospect business]",
      body: [
        "Hi [Name],",
        "",
        `Following up on my note about ${what}.`,
        "",
        "If it is not a priority right now, no problem — I will close the loop. If it is worth a quick look, I can share one concrete next step.",
        "",
        profile.signature || `The team\n${profile.companyName}`,
      ].join("\n"),
      why: "A short, polite follow-up with a new reason to reply and an easy exit.",
    },
  ];
  return {
    profile,
    icp,
    sampleEmails,
    sources: input.sources.map((s) => ({
      kind: s.kind,
      label: s.label,
      chars: s.text.length,
      ...(s.warning ? { warning: s.warning } : {}),
    })),
    warnings: input.sources.map((s) => s.warning).filter((w): w is string => Boolean(w)),
    provider: "template",
    model: "grounded-fallback",
    generatedAt: new Date().toISOString(),
  };
}

function parseJsonObject(text: string): Record<string, unknown> {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("invalid_json");
  return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
}

function normaliseIcp(raw: unknown, fallback: OnboardingIcp): OnboardingIcp {
  const input = (typeof raw === "object" && raw ? raw : {}) as Record<string, unknown>;
  const segmentsRaw = Array.isArray(input.segments) ? input.segments : [];
  const segments: OnboardingSegment[] = segmentsRaw
    .map((item): OnboardingSegment | null => {
      if (typeof item === "string") {
        const name = cleanString(item, 120);
        return name ? { name, description: "", criteria: [], searchTerms: [] } : null;
      }
      const row = (typeof item === "object" && item ? item : {}) as Record<string, unknown>;
      const name = cleanString(row.name, 120);
      if (!name) return null;
      return {
        name,
        description: cleanString(row.description, 400),
        criteria: stringList(row.criteria, 6, 160),
        searchTerms: stringList(row.searchTerms, 8, 80),
      };
    })
    .filter((item): item is OnboardingSegment => Boolean(item))
    .slice(0, 4);
  return {
    summary: cleanString(input.summary, 700) || fallback.summary,
    segments: segments.length ? segments : fallback.segments,
    roles: stringList(input.roles, 8, 100).length ? stringList(input.roles, 8, 100) : fallback.roles,
    geographies: stringList(input.geographies, 8, 100).length ? stringList(input.geographies, 8, 100) : fallback.geographies,
    signals: stringList(input.signals, 8, 160).length ? stringList(input.signals, 8, 160) : fallback.signals,
  };
}

function normaliseEmails(raw: unknown, fallback: OnboardingEmail[]): OnboardingEmail[] {
  if (!Array.isArray(raw)) return fallback;
  const emails = raw
    .map((item): OnboardingEmail | null => {
      const row = (typeof item === "object" && item ? item : {}) as Record<string, unknown>;
      const subject = cleanString(row.subject, 180);
      const body = cleanString(row.body, 2400);
      if (!subject || !body) return null;
      return { subject, body, why: cleanString(row.why, 300) };
    })
    .filter((item): item is OnboardingEmail => Boolean(item))
    .slice(0, 3);
  return emails.length ? emails : fallback;
}

export async function analyzeBusiness(input: OnboardingInput): Promise<OnboardingAnalysis> {
  const website = cleanString(input.website, 400);
  const description = cleanString(input.description, 5000);
  const files = (Array.isArray(input.files) ? input.files : []).slice(0, MAX_FILES);
  if (!website && !description && !files.length) throw new Error("source_required");

  const warnings: string[] = [];
  const sources: ExtractedText[] = [];
  if (description) {
    sources.push({ kind: "description", label: "Business description", text: description });
  }
  if (website) {
    try {
      sources.push(await fetchPublicWebsite(website));
    } catch (error) {
      const code = String((error as Error)?.message ?? error);
      warnings.push(
        code === "invalid_url"
          ? "That website address could not be read. Check the URL or use a poster/PDF instead."
          : code === "website_blocked"
            ? "The website has a security check that blocked automatic reading. We continued from your other material."
            : code === "website_timeout"
              ? "The website took too long to respond. We continued from your other material."
              : "We could not read the website automatically. We continued from your other material.",
      );
      if (!description && files.length === 0) throw error;
    }
  }
  for (const file of files) {
    try {
      const extracted = await extractFileText(file);
      sources.push(extracted);
    } catch (error) {
      const code = String((error as Error)?.message ?? error);
      warnings.push(`${file.filename || "Upload"}: ${code === "file_too_large" ? "larger than 6MB" : code === "unsupported_file" ? "use an image poster/flyer or PDF" : "could not be read"}.`);
    }
  }
  if (!sources.some((s) => s.text.trim() || s.kind === "description")) {
    throw new Error(warnings.length ? "no_readable_sources" : "source_required");
  }

  let combined = "";
  for (const source of sources) {
    if (!source.text.trim()) continue;
    const chunk = `SOURCE (${source.kind.toUpperCase()}): ${source.label}\n${source.text.slice(0, 6000)}\n\n`;
    if (combined.length + chunk.length > MAX_TOTAL_TEXT) {
      combined += chunk.slice(0, Math.max(0, MAX_TOTAL_TEXT - combined.length));
      break;
    }
    combined += chunk;
  }

  const fallback = buildFallbackAnalysis({ sources, description });
  const system = [
    "You are a B2B outbound strategist. Read the supplied business material and produce a strictly grounded onboarding analysis for the business owner.",
    "Use ONLY facts present in the material. Never invent clients, awards, prices, guarantees, metrics, locations or credentials.",
    "If something is unknown, leave it empty rather than guessing.",
    "Return strict JSON only with keys:",
    "companyName (string), description (string), whatWeSell (string[]), valueProps (string[]), offers (string[]), proof (string[]), targetCustomers (string[]), tone (string[]), bannedClaims (string[]),",
    "icp: { summary, segments: [{ name, description, criteria: string[], searchTerms: string[] }], roles: string[], geographies: string[], signals: string[] },",
    "sampleEmails: [{ subject, body, why }] (2 tailored outreach examples this business could send to a realistic prospective client; use [placeholders] only for unknown specifics; one clear observation and one ask; no fake claims).",
    "Keep it concise and practical.",
  ].join("\n");
  const user = [
    `BUSINESS MATERIAL:\n${combined || "(description only)"}`,
  ].join("\n");

  try {
    const completion = await completeWithChain({ system, user, temperature: 0.25, maxTokens: 1400 });
    const json = parseJsonObject(completion.text);
    const profile = normaliseProfile(
      {
        ...json,
        companyName: cleanString(json.companyName, 160) || fallback.profile.companyName,
        website: cleanString(json.website, 300) || fallback.profile.website,
        description: cleanString(json.description, 900) || fallback.profile.description,
        signature: cleanString(json.signature, 400) || fallback.profile.signature,
      },
      fallback.profile,
    );
    return {
      profile,
      icp: normaliseIcp(json.icp, fallback.icp),
      sampleEmails: normaliseEmails(json.sampleEmails, fallback.sampleEmails),
      sources: fallback.sources,
      warnings,
      provider: completion.provider,
      model: completion.model,
      generatedAt: new Date().toISOString(),
    };
  } catch {
    return { ...fallback, warnings: [...warnings, ...fallback.warnings] };
  }
}

/** Build a workspace playbook from the onboarding analysis for the new tenant. */
export function playbookConfigFromAnalysis(profile: BusinessProfile, icp: OnboardingIcp): PlaybookConfig {
  const segments = icp.segments.length
    ? icp.segments
    : (profile.targetCustomers.length ? profile.targetCustomers : ["Best-fit local customers"]).map((name) => ({
        name,
        description: `Prospects matching ${name}.`,
        criteria: ["Clear need for the offer", "Reachable decision-maker"],
        searchTerms: [name],
      }));
  const offerPitch = profile.offers[0] ?? profile.whatWeSell[0] ?? profile.description ?? profile.companyName;
  return {
    template: "onboarding",
    summary: icp.summary || profile.description || `Find and contact fitting prospects for ${profile.companyName}.`,
    segments: segments.map((segment) => ({
      name: segment.name,
      description: segment.description || `Prospects matching ${segment.name}.`,
      criteria: (segment.criteria.length ? segment.criteria : segment.searchTerms).slice(0, 6),
    })),
    sources: [
      { id: "overture", label: "Overture Places inventory", note: "Open licensed business listings in target categories and towns." },
      { id: "website", label: "Business website", note: "Robots-respecting public pages." },
      { id: "search", label: "Public web search", note: "Directory and public footprint verification." },
      { id: "csv", label: "Uploaded prospect CSV", note: "Owner-provided lists remain first-class." },
    ],
    probes: [
      { id: "account_fit", label: "Account fit tier from public proxies" },
      { id: "website", label: "Website reachability, mobile and conversion path" },
      { id: "contact_route", label: "Public email, phone or social contact route" },
      { id: "need_signal", label: "Signals relevant to the workspace offer" },
    ],
    findings: [
      { code: "no_website", label: "No website found", category: "presence", pitch: "Customers cannot easily find or contact the business online." },
      { code: "website_unreachable", label: "Website not loading", category: "presence", pitch: "Visitors hit a dead end." },
      { code: "not_mobile_friendly", label: "Hard to use on phones", category: "experience", pitch: "Most local customers browse on a phone." },
      { code: "no_clear_next_step", label: "No clear next step", category: "conversion", pitch: "Interested visitors do not know how to take action." },
      { code: "no_contact_form", label: "No enquiry form", category: "conversion", pitch: "Visitors who will not call have no easy way to ask." },
      { code: "search_visibility_weak", label: "Hard to find in search", category: "discovery", pitch: "Competitors are easier to find in search." },
    ],
    offerRules: [
      {
        offer: profile.offers[0] ?? profile.whatWeSell[0] ?? profile.companyName,
        when: ["no_website", "website_unreachable", "not_mobile_friendly", "no_clear_next_step", "no_contact_form", "search_visibility_weak"],
        pitch: offerPitch,
      },
    ],
    qualification: [
      { key: "need", label: "what they need", question: "What are you trying to fix or launch first?" },
      { key: "timeline", label: "timeline", question: "When do you need this live or resolved by?" },
      { key: "budgetBand", label: "budget", question: "Do you have a budget range in mind?" },
      { key: "decisionMaker", label: "who decides", question: "Who else will weigh in on the decision?" },
      { key: "location", label: "location", question: "Which town or area is the business in?" },
    ],
    scoring: { valueWeight: 0.7, winFit: 0.45, winGap: 0.35, winConfidence: 0.2 },
  };
}
