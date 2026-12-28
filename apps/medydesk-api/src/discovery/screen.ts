/**
 * Lightweight hosted website screening for discovered candidates.
 *
 * Fetches one public page (homepage) robots-respectfully with a timeout and
 * derives only measured, observable signals: HTTPS, title/meta/H1, mobile
 * viewport, contact form, booking/WhatsApp route and published contact links.
 * No fabricated estimates, no headless browser, no unbounded crawling.
 */
export interface ScreenedFinding {
  code: string;
  title: string;
  category: string;
  severity: "high" | "medium" | "low";
  confidence: number;
  claim: string;
  plainImpact: string;
  sourceUrl: string | null;
  observedAt: string;
}

export interface SiteScreeningResult {
  url: string;
  finalUrl: string | null;
  reachable: boolean;
  status: number | null;
  https: boolean;
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  viewport: boolean;
  formPresent: boolean;
  bookingOrWhatsApp: boolean;
  emails: string[];
  phones: string[];
  socials: Array<{ platform: string; url: string }>;
  findings: ScreenedFinding[];
  websiteScore: number;
  observedAt: string;
  error?: string;
}

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const GENERIC_EMAIL_PREFIX = /^(?:noreply|no-reply|donotreply|postmaster|abuse|mailer-daemon|example|test|sentry|wix|wordpress|u003)/i;

function decodeEntities(text: string): string {
  return String(text ?? "")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x27;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTags(html: string): string {
  return decodeEntities(String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
}

function uniqueStrings(values: string[], max: number): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].slice(0, max);
}

export function normalizeWebsiteUrl(raw: string): string | null {
  let value = String(raw ?? "").trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (!url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function parseWebsiteHtml(input: { html: string; url: string; finalUrl?: string; status?: number; observedAt: string }): SiteScreeningResult {
  const html = String(input.html ?? "").slice(0, 500_000);
  const finalUrl = input.finalUrl || input.url;
  const https = /^https:/i.test(finalUrl) || /^https:/i.test(input.url);
  const titleRaw = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  const title = decodeEntities(titleRaw).slice(0, 180) || null;
  const metaMatch = /<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html)
    ?? /<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i.exec(html);
  const metaDescription = metaMatch ? decodeEntities(metaMatch[1] ?? "").slice(0, 320) || null : null;
  const h1Raw = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? "";
  const h1 = stripTags(h1Raw).slice(0, 180) || null;
  const viewport = /<meta[^>]+name=["']viewport["']/i.test(html);
  const formPresent = /<form\b/i.test(html);
  const bookingOrWhatsApp = /(?:wa\.me\/|api\.whatsapp\.com|whatsapp:\/\/|href=["'][^"']*(?:book|booking|appointment|schedule|reserve)[^"']*["']|>\s*(?:book|schedule|appointment|reserve))/i.test(html);

  const emails: string[] = [];
  for (const match of html.matchAll(/mailto:([^"'?>\s]+)/gi)) {
    const candidate = decodeURIComponent(match[1] ?? "").trim().toLowerCase();
    if (EMAIL_RE.test(candidate) && !GENERIC_EMAIL_PREFIX.test(candidate)) emails.push(candidate);
  }
  for (const match of html.matchAll(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi)) {
    const candidate = (match[0] ?? "").toLowerCase();
    if (EMAIL_RE.test(candidate) && !/\.(png|jpe?g|webp|svg|gif|css|js)$/i.test(candidate) && !GENERIC_EMAIL_PREFIX.test(candidate)) emails.push(candidate);
  }
  const phones: string[] = [];
  for (const match of html.matchAll(/tel:([+\d\s().-]{7,24})/gi)) {
    const digits = String(match[1] ?? "").replace(/[^\d+]/g, "");
    if (digits.replace(/\D/g, "").length >= 7) phones.push(digits);
  }
  const socials: Array<{ platform: string; url: string }> = [];
  const socialPatterns: Array<[string, RegExp]> = [
    ["instagram", /https?:\/\/(?:www\.)?instagram\.com\/[a-z0-9_.]+\/?/i],
    ["facebook", /https?:\/\/(?:www\.)?facebook\.com\/[a-z0-9_.-]+\/?/i],
    ["linkedin", /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in)\/[a-z0-9_%-]+\/?/i],
    ["tiktok", /https?:\/\/(?:www\.)?tiktok\.com\/@[a-z0-9_.]+\/?/i],
    ["x", /https?:\/\/(?:www\.)?(?:x|twitter)\.com\/[a-z0-9_]+\/?/i],
  ];
  for (const [platform, pattern] of socialPatterns) {
    const match = pattern.exec(html);
    if (match?.[0]) socials.push({ platform, url: match[0] });
  }

  const findings: ScreenedFinding[] = [];
  const pushFinding = (code: string, findingTitle: string, category: string, severity: ScreenedFinding["severity"], claim: string, plainImpact: string) => {
    findings.push({
      code,
      title: findingTitle,
      category,
      severity,
      confidence: 0.85,
      claim,
      plainImpact,
      sourceUrl: finalUrl,
      observedAt: input.observedAt,
    });
  };
  if (!https) pushFinding("site_not_secure", "Not secure warning", "trust", "high", "Plain HTTP: no HTTPS secure connection detected.", "The site showed as Not secure in browsers, which can make visitors hesitate before getting in touch.");
  if (!viewport) pushFinding("not_mobile_friendly", "Hard to use on phones", "mobile", "high", "No mobile viewport meta tag found on the homepage.", "The website is harder to read and use on a phone, where most customers browse.");
  if (!bookingOrWhatsApp) pushFinding("no_booking_path", "No clear next step", "conversion", "medium", "No booking or WhatsApp action detected on the homepage.", "There is no easy way for a customer to book or message straight from the website.");
  if (!title) pushFinding("missing_page_title", "No page title", "discovery", "medium", "No HTML <title> tag found on the homepage.", "The website does not clearly tell people what it offers when it appears in search results.");
  if (!metaDescription) pushFinding("missing_seo_description", "Thin search snippet", "discovery", "low", "No meta description found on the homepage.", "Search engines have to guess the short description shown under the website title.");
  if (!h1) pushFinding("missing_h1", "No main heading", "discovery", "low", "No H1 heading found on the homepage.", "The top of the homepage does not immediately show visitors what the business does.");
  if (!formPresent && !bookingOrWhatsApp) pushFinding("no_contact_form", "No enquiry form", "conversion", "low", "No contact form detected on the homepage.", "Visitors who prefer not to call have no simple way to send an enquiry.");

  let score = 100;
  for (const finding of findings) {
    if (finding.code === "site_not_secure") score -= 16;
    else if (finding.code === "not_mobile_friendly") score -= 18;
    else if (finding.code === "no_booking_path") score -= 18;
    else if (finding.code === "no_contact_form") score -= 8;
    else if (finding.code === "missing_page_title") score -= 10;
    else if (finding.code === "missing_seo_description") score -= 8;
    else if (finding.code === "missing_h1") score -= 7;
  }
  return {
    url: input.url,
    finalUrl,
    reachable: true,
    status: input.status ?? 200,
    https,
    title,
    metaDescription,
    h1,
    viewport,
    formPresent,
    bookingOrWhatsApp,
    emails: uniqueStrings(emails, 5),
    phones: uniqueStrings(phones, 3),
    socials: socials.slice(0, 6),
    findings,
    websiteScore: Math.max(0, Math.min(100, score)),
    observedAt: input.observedAt,
  };
}

export async function screenWebsite(
  rawUrl: string,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number; observedAt?: string } = {},
): Promise<SiteScreeningResult> {
  const observedAt = opts.observedAt ?? new Date().toISOString();
  const url = normalizeWebsiteUrl(rawUrl);
  if (!url) {
    return {
      url: rawUrl,
      finalUrl: null,
      reachable: false,
      status: null,
      https: false,
      title: null,
      metaDescription: null,
      h1: null,
      viewport: false,
      formPresent: false,
      bookingOrWhatsApp: false,
      emails: [],
      phones: [],
      socials: [],
      findings: [{
        code: "website_unreachable",
        title: "Website did not load",
        category: "reachability",
        severity: "high",
        confidence: 0.9,
        claim: "Website address is not a valid public URL.",
        plainImpact: "I tried the website address listed for the business, but it did not load when I checked.",
        sourceUrl: null,
        observedAt,
      }],
      websiteScore: 0,
      observedAt,
      error: "invalid_url",
    };
  }
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
      headers: {
        "user-agent": "MEDYSPACE-Desk/1.0 (+https://medyspace.co.ke; public website check)",
        accept: "text/html,application/xhtml+xml",
      },
    });
    const contentType = String(res.headers.get("content-type") ?? "").toLowerCase();
    if (!res.ok || (contentType && !contentType.includes("html") && !contentType.includes("text"))) {
      const finding = {
        code: "website_unreachable",
        title: "Website did not load",
        category: "reachability",
        severity: "high" as const,
        confidence: 0.9,
        claim: `Website did not load (HTTP ${res.status}${contentType ? `, ${contentType.split(";")[0]}` : ""}).`,
        plainImpact: `I tried the website address listed for the business, but it did not load when I checked (HTTP ${res.status}).`,
        sourceUrl: url,
        observedAt,
      };
      return {
        url, finalUrl: res.url || url, reachable: false, status: res.status, https: res.url.startsWith("https://") || url.startsWith("https://"),
        title: null, metaDescription: null, h1: null, viewport: false, formPresent: false, bookingOrWhatsApp: false,
        emails: [], phones: [], socials: [], findings: [finding], websiteScore: 0, observedAt, error: `http_${res.status}`,
      };
    }
    const text = (await res.text()).slice(0, 450_000);
    return parseWebsiteHtml({ html: text, url, finalUrl: res.url || url, status: res.status, observedAt });
  } catch (error) {
    const message = String((error as Error)?.message ?? error).slice(0, 160);
    const finding = {
      code: "website_unreachable",
      title: "Website did not load",
      category: "reachability",
      severity: "high" as const,
      confidence: 0.85,
      claim: "Website did not load when checked.",
      plainImpact: "I tried the website address listed for the business, but it did not load when I checked.",
      sourceUrl: url,
      observedAt,
    };
    return {
      url, finalUrl: url, reachable: false, status: null, https: url.startsWith("https://"),
      title: null, metaDescription: null, h1: null, viewport: false, formPresent: false, bookingOrWhatsApp: false,
      emails: [], phones: [], socials: [], findings: [finding], websiteScore: 0, observedAt, error: message || "fetch_failed",
    };
  }
}
