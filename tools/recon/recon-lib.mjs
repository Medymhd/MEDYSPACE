/**
 * Pure helpers for the MEDYSPACE recon worker: normalization, robots.txt,
 * HTML analysis, profile parsing, scoring and recommendation copy.
 * No network or filesystem access in this module, so it is cheap to test.
 */
import { createHash } from "node:crypto";

export const UA = "MEDYSPACE-Recon/1.0 (+https://medyspace.co.ke; polite business recon; contact medyspaces@gmail.com)";
export const BOT_TOKEN = "medyspace-recon";
export const DAY_MS = 86_400_000;
export const OVERTURE_SOURCE_URL = "https://overturemaps.org";

export const CATEGORY_FIT = {
  salon: 70, dental: 80, hardware: 75, pharmacy: 65, restaurant: 60, other: 35,
  professional: 88, property: 84, healthcare: 86, education: 84, industrial: 84,
  hospitality: 80, automotive: 80, creative: 78,
};
export const GAP_LABELS = {
  noWebsiteFound: "no live website found",
  websiteUnreachable: "listed website not verified live",
  noHttps: "no HTTPS",
  noMobileViewport: "no mobile viewport",
  noBookingOrWhatsApp: "no booking or WhatsApp action detected",
  noTitle: "no page title",
  noH1: "no H1 heading",
  noEmailRoute: "no published email",
  noSocialProfile: "no social profile found",
};

export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "ymail.com", "outlook.com", "hotmail.com",
  "hotmail.co.uk", "live.com", "msn.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com",
  "mail.com", "zoho.com",
]);
export const NON_OWNED_HOSTS = new Set([
  "linktr.ee", "bit.ly", "tinyurl.com", "beacons.ai", "bio.link", "msha.ke", "solo.to", "cutt.ly", "rb.gy",
  "shorturl.at", "wa.me", "api.whatsapp.com",
]);
export const SOCIAL_HOSTS = [
  ["instagram.com", "instagram"], ["facebook.com", "facebook"], ["fb.com", "facebook"], ["tiktok.com", "tiktok"],
  ["youtube.com", "youtube"], ["youtu.be", "youtube"], ["linkedin.com", "linkedin"], ["x.com", "x"],
  ["twitter.com", "x"], ["threads.net", "threads"], ["threads.com", "threads"], ["wa.me", "whatsapp"],
  ["whatsapp.com", "whatsapp"], ["g.page", "google"], ["google.com", "google"], ["goo.gl", "google"],
];
export const SOCIAL_PLATFORMS = new Set(["instagram", "facebook", "tiktok", "youtube", "linkedin", "x", "threads", "whatsapp", "google", "other"]);
export const DIRECTORY_SUFFIXES = [
  "yellow.co.ke", "goafricaonline.com", "businesslist.co.ke", "tripadvisor.com", "tripadvisor.co.ke",
  "yelp.com", "foursquare.com", "maps.apple.com", "restaurantguru.com", "cybo.com", "top-rated.online",
];
const GENERIC_NAME_WORDS = new Set([
  "the", "and", "for", "ltd", "limited", "kenya", "nairobi", "salon", "spa", "hair", "beauty", "nails", "nail",
  "barber", "shop", "store", "centre", "center", "studio", "clinic", "dental", "dentist", "hardware", "home",
  "garden", "pharmacy", "chemist", "restaurant", "cafe", "coffee", "bar", "grill", "hotel", "lounge", "services",
  "solutions", "group", "company", "enterprises", "investments", "care", "health", "medical", "boutique", "mart",
  "supermarket", "kitchen", "foods", "bakers", "bakery", "lounge", "suites", "apartments", "resort", "eatery",
]);
const ASSET_SUFFIXES = [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".css", ".js", ".woff", ".woff2", ".ico", ".avif"];
const VENDOR_EMAIL_DOMAINS = new Set(["example.com", "example.org", "example.net", "domain.com", "yourdomain.com", "email.com", "sentry.io", "wixpress.com", "wix.com", "squarespace.com", "shopify.com"]);

export function iso(date = new Date()) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function shortHash(...parts) {
  return createHash("sha256").update(parts.join("\x1f")).digest("hex");
}

export function slug(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function hostMatches(host, suffix) {
  return host === suffix || host.endsWith("." + suffix);
}

export function normalizePhone(raw) {
  let text = String(raw ?? "").trim();
  if (!text) return null;
  text = text.split(/[/,;|]|\bor\b/i)[0].trim();
  const digits = text.replace(/\D/g, "");
  if (!digits) return null;
  let candidate;
  if (text.startsWith("+")) candidate = "+" + digits;
  else if (digits.startsWith("00")) candidate = "+" + digits.slice(2);
  else if (digits.startsWith("254")) candidate = "+" + digits;
  else if (digits.startsWith("0") && digits.length === 10) candidate = "+254" + digits.slice(1);
  else if (digits.length === 9 && (digits[0] === "7" || digits[0] === "1")) candidate = "+254" + digits;
  else return null;
  return /^\+[1-9][0-9]{6,14}$/.test(candidate) ? candidate : null;
}

export function normalizeEmail(raw) {
  let text = String(raw ?? "").trim();
  if (text.toLowerCase().startsWith("mailto:")) text = text.slice(7).trim();
  text = text.toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(text)) return null;
  const [local, domain] = text.split("@");
  if (VENDOR_EMAIL_DOMAINS.has(domain)) return null;
  if (ASSET_SUFFIXES.some((suffix) => local.endsWith(suffix.slice(1)) || domain.endsWith(suffix))) return null;
  if (local.length > 64) return null;
  return text;
}

export function nameTokens(name) {
  return [...new Set(
    String(name ?? "").toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9]+/).filter((word) => word.length >= 3 && !GENERIC_NAME_WORDS.has(word)),
  )];
}

export function socialPlatformForHost(host) {
  const h = host.toLowerCase().replace(/^www\./, "");
  for (const [suffix, platform] of SOCIAL_HOSTS) if (hostMatches(h, suffix)) return platform;
  return "other";
}

export function isDirectoryHost(host) {
  const h = host.toLowerCase().replace(/^www\./, "");
  return DIRECTORY_SUFFIXES.some((suffix) => hostMatches(h, suffix)) || (hostMatches(h, "google.com") && h.startsWith("maps."));
}

function transformSocialUrl(raw, baseUrl) {
  try {
    const parsed = new URL(raw, baseUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const platform = socialPlatformForHost(host);
    if (platform === "other") return null;
    return { platform, host, parsed };
  } catch {
    return null;
  }
}

export function socialProfileFromUrl(raw, baseUrl, observedAt) {
  const info = transformSocialUrl(raw, baseUrl);
  if (!info) return null;
  const { platform, host, parsed } = info;
  if (platform === "other" || platform === "google") return null;
  const segments = parsed.pathname.split("/").map((s) => decodeURIComponent(s).trim()).filter(Boolean);
  const first = (segments[0] ?? "").toLowerCase();
  let handle = null;
  if (platform === "instagram") {
    if (!segments.length || ["p", "reel", "reels", "explore", "stories", "accounts", "tv"].includes(first)) return null;
    handle = segments[0].replace(/^@/, "");
  } else if (platform === "facebook") {
    if (!segments.length || ["sharer", "share", "sharer.php", "dialog", "plugins", "tr", "groups", "events", "watch", "photo", "photos", "permalink.php", "story.php", "login.php", "policies"].includes(first)) return null;
    handle = first === "profile.php" ? parsed.searchParams.get("id") : segments[0].replace(/^@/, "");
  } else if (platform === "tiktok") {
    if (!segments.length || ["video", "tag", "discover", "foryou", "login", "embed"].includes(first)) return null;
    handle = segments[0].replace(/^@/, "");
  } else if (platform === "youtube") {
    if (!segments.length || ["watch", "shorts", "embed", "playlist", "results"].includes(first)) return null;
    handle = first.startsWith("@") ? first.slice(1) : (["channel", "c", "user"].includes(first) && segments[1]) ? segments[1] : segments[0];
  } else if (platform === "linkedin") {
    if (!segments.length || ["sharearticle", "sharing", "share", "feed", "login", "jobs"].includes(first)) return null;
    handle = segments.length > 1 && ["company", "in", "school", "showcase"].includes(first) ? segments[1] : segments[0];
  } else if (platform === "x") {
    if (!segments.length || ["i", "intent", "share", "home", "search", "hashtag", "explore", "login"].includes(first)) return null;
    handle = segments[0].replace(/^@/, "");
  } else if (platform === "threads") {
    if (!segments.length || ["t", "post", "login", "intent"].includes(first)) return null;
    handle = segments[0].replace(/^@/, "");
  } else if (platform === "whatsapp") {
    if (host === "wa.me" || host.endsWith(".wa.me")) {
      handle = segments[0] || null;
    } else if (host === "api.whatsapp.com" || host.endsWith(".whatsapp.com")) {
      handle = parsed.searchParams.get("phone") || segments[1] || segments[0] || null;
    } else {
      return null;
    }
    if (handle) handle = handle.replace(/^\+/, "").replace(/\D/g, "") || null;
  } else return null;
  if (!handle) return null;

  const query = platform === "whatsapp" && host === "api.whatsapp.com" ? parsed.search : "";
  let path = parsed.pathname.replace(/\/+$/, "");
  if (!path) path = "";
  const url = `${parsed.protocol}//${host}${path}${query}`;
  return { platform, url, handle, followers: null, observedAt: observedAt ?? null };
}

// ── robots.txt ──────────────────────────────────────────────────────────────
export function parseRobotsTxt(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let inRules = false;
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === "user-agent") {
      if (!current || inRules) {
        current = { agents: [], rules: [], crawlDelayMs: 0 };
        groups.push(current);
        inRules = false;
      }
      current.agents.push(value.toLowerCase());
    } else if (current) {
      if (key === "allow" || key === "disallow") {
        inRules = true;
        if (value) current.rules.push({ allow: key === "allow", path: value, length: value.replace(/\*/g, "").length });
      } else if (key === "crawl-delay") {
        inRules = true;
        const n = Number(value);
        if (Number.isFinite(n) && n > 0) current.crawlDelayMs = Math.round(n * 1000);
      }
    }
  }
  return { groups, sitemaps };
}

function ruleMatches(pattern, target) {
  let candidate = pattern;
  let endAnchored = false;
  if (candidate.endsWith("$")) {
    endAnchored = true;
    candidate = candidate.slice(0, -1);
  }
  const escaped = candidate.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  try {
    return new RegExp("^" + escaped + (endAnchored ? "$" : "")).test(target);
  } catch {
    return false;
  }
}

export function robotsPolicyFor(robots, token = BOT_TOKEN) {
  const t = token.toLowerCase();
  const specific = robots.groups.filter((g) => g.agents.some((a) => a !== "*" && (a === t || t.startsWith(a))));
  const selected = specific.length ? specific : robots.groups.filter((g) => g.agents.includes("*"));
  const rules = selected.flatMap((g) => g.rules);
  const crawlDelayMs = Math.max(0, ...selected.map((g) => g.crawlDelayMs || 0));
  return { rules, crawlDelayMs, sitemaps: robots.sitemaps };
}

export function isPathAllowed(policy, pathWithQuery) {
  const target = pathWithQuery || "/";
  let best = null;
  for (const rule of policy.rules) {
    if (!ruleMatches(rule.path, target)) continue;
    if (!best || rule.length > best.length || (rule.length === best.length && rule.allow && !best.allow)) best = rule;
  }
  return best ? best.allow : true;
}

// ── HTML analysis ───────────────────────────────────────────────────────────
const NAMED_ENTITIES = { amp: "&", nbsp: " ", quot: "\"", apos: "'", lt: "<", gt: ">", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", hellip: "…" };

export function decodeEntities(value) {
  return String(value ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&([a-z]+);/gi, (all, name) => NAMED_ENTITIES[name.toLowerCase()] ?? all);
}

function cleanText(value, max = 240) {
  return decodeEntities(String(value ?? "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, max);
}

function stripTags(html) {
  return String(html ?? "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ");
}

function extractHrefs(html) {
  const hrefs = [];
  const re = /<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = re.exec(html)) && hrefs.length < 500) {
    hrefs.push({ href: decodeEntities(match[1]).trim(), text: cleanText(match[2], 80) });
  }
  return hrefs;
}

function resolveUrl(raw, baseUrl) {
  try {
    const u = new URL(raw, baseUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u;
  } catch {
    return null;
  }
}

function detectTechnologies(html, headers = {}) {
  const found = [];
  const add = (name) => { if (!found.includes(name)) found.push(name); };
  const hay = `${headers.server ?? ""} ${headers.xPoweredBy ?? ""} ${html.slice(0, 200_000)}`;
  if (/wp-content|wp-includes|\/wp-json\//i.test(hay)) add("WordPress");
  if (/wixstatic|wix\.com\/|parastorage/i.test(hay)) add("Wix");
  if (/cdn\.shopify|shopify\.com|myshopify\.com/i.test(hay)) add("Shopify");
  if (/squarespace\.com|static1\.squarespace/i.test(hay)) add("Squarespace");
  if (/webflow\.com|assets\.website-files\.com/i.test(hay)) add("Webflow");
  if (/__NEXT_DATA__|\/_next\/static/i.test(hay)) add("Next.js");
  if (/wixsite\.com/i.test(hay)) add("Wix");
  if (/godaddy|secureserver\.net/i.test(hay)) add("GoDaddy");
  const generator = /<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1];
  if (generator) add(cleanText(generator, 48));
  return found.slice(0, 8);
}

export function analyzeHtml(html, baseUrl, headers = {}) {
  const raw = String(html ?? "");
  const visible = cleanText(stripTags(raw), 2_000_000);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
  const title = cleanText(titleMatch?.[1] ?? "", 240);
  const metaTags = raw.match(/<meta\b[^>]*>/gi) ?? [];
  const viewport = metaTags.some((tag) => /\bname\s*=\s*["']?viewport["']?/i.test(tag) && /\bcontent\s*=/i.test(tag));
  const h1 = (raw.match(/<h1\b/gi) ?? []).length;
  const anchors = extractHrefs(raw);
  const resolved = anchors.map((a) => ({ ...a, url: resolveUrl(a.href, baseUrl) })).filter((a) => a.url);

  const hrefText = anchors.map((a) => a.href).join("\n");
  const whatsappLink = anchors.some((a) => /wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|whatsapp\.com\/send/i.test(a.href));
  const phoneLink = anchors.some((a) => /^tel:/i.test(a.href));
  const bookingPlatform = anchors.some((a) => /calendly\.com|booksy\.com|fresha\.com|setmore\.com|acuityscheduling\.com|simplybook\.me|booking\.com|opentable/i.test(a.href));
  const booking = bookingPlatform || /\b(book(?:ing|ings|ed)?|appointments?|reserve|reservations?|schedule)\b/i.test(visible);
  const menu = /\b(menu|price list|prices|services)\b/i.test(visible);
  const htmlSitemap = /<link[^>]+rel=["']sitemap["']/i.test(raw) || /href=["'][^"']*sitemap\.xml/i.test(raw);
  const metaDescription = (() => {
    const tag = metaTags.find((t) => /\bname\s*=\s*["']?description\b/i.test(t));
    return tag ? cleanText(/\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? "", 320) : "";
  })();
  const canonical = (() => {
    const link = (raw.match(/<link\b[^>]*>/gi) ?? []).find((t) => /\brel\s*=\s*["']?canonical\b/i.test(t));
    return link ? cleanText(/\bhref\s*=\s*["']([^"']+)["']/i.exec(link)?.[1] ?? "", 300) : "";
  })();
  const lang = cleanText(/<html\b[^>]*\blang\s*=\s*["']([^"']+)["']/i.exec(raw)?.[1] ?? "", 20);
  const structuredData = (() => {
    const types = new Set();
    const blocks = raw.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) ?? [];
    for (const block of blocks.slice(0, 6)) {
      for (const m of block.matchAll(/"@type"\s*:\s*"([^"]+)"/g)) {
        if (m[1]) types.add(m[1].slice(0, 40));
      }
    }
    return [...types].slice(0, 8);
  })();
  const imageTags = raw.match(/<img\b[^>]*>/gi) ?? [];
  const imagesMissingAlt = imageTags.filter((tag) => !/\balt\s*=/i.test(tag)).length;
  const mailtoLink = anchors.some((a) => /^mailto:/i.test(a.href));
  const ctaText = /\b(book (now|online|an? appointment)|make an appointment|contact us|get in touch|get a quote|request a quote|call (us|now)|whatsapp us|order (now|online)|shop now|reserve (now|a table|your)|send (an )?enquir|enquire now|start your order)\b/i.test(visible);

  // Forms are inspected statically (never submitted): presence of a contact or
  // booking form and whether fields carry basic validation hints.
  const formBlocks = (raw.match(/<form\b[\s\S]*?<\/form>/gi) ?? []).slice(0, 20);
  let contactForms = 0;
  let bookingForms = 0;
  let newsletterForms = 0;
  let searchForms = 0;
  let contactFormValidated = false;
  let contactFormRequiredCount = 0;
  let captcha = false;
  for (const block of formBlocks) {
    const open = /^<form\b[^>]*>/i.exec(block)?.[0] ?? "";
    const attrs = `${open} ${block}`.toLowerCase();
    const fields = block.match(/<(input|select|textarea)\b[^>]*>/gi) ?? [];
    const fieldMeta = fields.map((f) => ({
      type: (/type\s*=\s*["']?([a-z0-9-]+)/i.exec(f)?.[1] ?? (f.toLowerCase().startsWith("<textarea") ? "textarea" : "text")).toLowerCase(),
      name: (`${/name\s*=\s*["']([^"']+)/i.exec(f)?.[1] ?? ""} ${/id\s*=\s*["']([^"']+)/i.exec(f)?.[1] ?? ""}`).toLowerCase(),
      required: /\brequired\b/i.test(f) || /aria-required\s*=\s*["']?true/i.test(f),
      validated: /\brequired\b/i.test(f) || /aria-required\s*=\s*["']?true/i.test(f) || /\b(pattern|minlength|maxlength)\s*=/i.test(f) || /type\s*=\s*["']?(email|tel|number|date|datetime-local|time)/i.test(f),
    }));
    const allNames = fieldMeta.map((f) => `${f.type} ${f.name}`).join(" ");
    const isSearch = fieldMeta.some((f) => f.type === "search") && !fieldMeta.some((f) => f.type === "email" || f.type === "textarea" || f.name.includes("message") || f.name.includes("email"));
    const isNewsletter = /newsletter|subscribe/.test(attrs) && !/contact|message|enquir/.test(attrs);
    const isBooking = !isSearch && !isNewsletter && (/date|datetime-local|time/.test(allNames) || /book|appointment|reserv|schedul|table/.test(attrs));
    const hasEmail = fieldMeta.some((f) => f.type === "email" || /email|e-mail/.test(f.name));
    const hasTel = fieldMeta.some((f) => f.type === "tel" || /phone|mobile|tel\b/.test(f.name));
    const hasMessage = fieldMeta.some((f) => f.type === "textarea" || /message|comment|details|enquir|notes/.test(f.name));
    const isContact = !isSearch && !isNewsletter && (hasEmail || hasMessage || (hasTel && fieldMeta.length >= 2) || /contact|enquir|inquir|get-in-touch|message/.test(attrs));
    if (isSearch) searchForms += 1;
    if (isNewsletter && !isContact) newsletterForms += 1;
    if (isBooking) bookingForms += 1;
    if (isContact) {
      contactForms += 1;
      const required = fieldMeta.filter((f) => f.required).length;
      contactFormRequiredCount = Math.max(contactFormRequiredCount, required);
      if (required >= 1 && fieldMeta.some((f) => f.validated) && (hasEmail || hasTel || hasMessage)) contactFormValidated = true;
    }
    if (/captcha|recaptcha|hcaptcha|turnstile/i.test(attrs)) captcha = true;
  }
  const formScriptCaptcha = /recaptcha|hcaptcha|turnstile|captcha/i.test(raw.slice(0, 250_000));
  const forms = {
    count: formBlocks.length,
    contactForms,
    bookingForms,
    newsletterForms,
    searchForms,
    contactFormValidated,
    contactFormRequiredCount,
    captcha: captcha || formScriptCaptcha,
  };

  const emails = new Set();
  const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  const mailScannable = raw.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<style\b[\s\S]*?<\/style>/gi, " ");
  for (const m of mailScannable.matchAll(emailRe)) {
    const email = normalizeEmail(m[0]);
    if (email) emails.add(email);
  }
  for (const m of raw.matchAll(/href\s*=\s*["']mailto:([^"'?]+)/gi)) {
    const email = normalizeEmail(decodeEntities(m[1]));
    if (email) emails.add(email);
  }

  const phones = new Set();
  for (const m of raw.matchAll(/href\s*=\s*["']tel:([^"']+)["']/gi)) {
    const phone = normalizePhone(decodeEntities(m[1]));
    if (phone) phones.add(phone);
  }
  const phoneTextRe = /(?:\+?254|0)\s?(?:7\d{2}|1\d{2})[\s.-]?\d{3}[\s.-]?\d{3}\b/g;
  for (const m of raw.matchAll(phoneTextRe)) {
    const phone = normalizePhone(m[0]);
    if (phone) phones.add(phone);
  }

  const socialLinks = [];
  for (const a of resolved) {
    const profile = socialProfileFromUrl(a.url.href, baseUrl, null);
    if (profile && !socialLinks.includes(profile.url)) socialLinks.push(profile.url);
  }

  const technologies = detectTechnologies(raw, headers);

  // Best same-host contact/about/book link to check as a second page.
  let contactUrl = null;
  let contactScore = 0;
  const baseHost = (() => { try { return new URL(baseUrl).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } })();
  for (const a of resolved) {
    const host = a.url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== baseHost) continue;
    const path = (a.url.pathname + a.url.search).toLowerCase();
    if (["#", "/", ""].includes(path) || /privacy|terms|policy|login|signin|cart|checkout|logout/i.test(path)) continue;
    const hay = `${a.text} ${path}`;
    let score = 0;
    if (/contact|contact-us|get-in-touch|reach-us/.test(hay)) score = 5;
    else if (/book|appointment|reserve|schedule/.test(hay)) score = 4;
    else if (/about|who-we-are|our-story/.test(hay)) score = 3;
    else if (/service|pricing|price-list|menu/.test(hay)) score = 2;
    if (score > contactScore) {
      contactScore = score;
      contactUrl = a.url.href;
    }
  }

  const linkMap = new Map();
  for (const a of resolved) {
    const host = a.url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== baseHost) continue;
    const path = (a.url.pathname + a.url.search).toLowerCase();
    if (["#", "/", ""].includes(path) || /privacy|terms|policy|login|signin|sign-in|cart|checkout|logout|wp-admin|\.(jpg|jpeg|png|webp|svg|pdf|zip)$/i.test(path)) continue;
    const hay = `${a.text} ${path}`;
    let score = 1;
    if (/contact|get-in-touch|reach-us|enquir/.test(hay)) score = 6;
    else if (/book|appointment|reserve|schedule/.test(hay)) score = 5;
    else if (/about|who-we-are|our-story|team/.test(hay)) score = 4;
    else if (/service|pricing|price-list|menu|shop|product|treatment|solution/.test(hay)) score = 3;
    const prev = linkMap.get(a.url.href) ?? 0;
    if (score > prev) linkMap.set(a.url.href, score);
  }
  const internalLinks = [...linkMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([href]) => href);

  return {
    title,
    viewport,
    h1,
    booking,
    whatsapp: whatsappLink,
    menu,
    phoneLink,
    emails: [...emails].slice(0, 20),
    phones: [...phones].slice(0, 10),
    socialLinks: socialLinks.slice(0, 20),
    technologies,
    contactUrl,
    htmlSitemap,
    hrefCount: anchors.length,
    hadHrefs: hrefText.length > 0,
    metaDescription,
    canonical,
    lang,
    structuredData,
    imagesMissingAlt,
    forms,
    contactForm: forms.contactForms > 0,
    contactFormValidated: forms.contactForms > 0 && contactFormValidated,
    bookingForm: forms.bookingForms > 0,
    ctaText,
    mailtoLink,
    internalLinks,
  };
}

export function siteMatchesBusiness(html, card, { strict = false } = {}) {
  const raw = String(html ?? "");
  const text = decodeEntities(stripTags(raw)).toLowerCase();
  const titleH1 = cleanText(
    (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] ?? "") + " " + [...raw.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => m[1]).join(" "),
    2_000,
  ).toLowerCase();
  const tokens = nameTokens(card.identity?.name);
  const emailHit = [...(card.identity?.emails ?? []), ...((card.contacts ?? []).filter((c) => c.type === "email").map((c) => c.value))]
    .some((email) => email && text.includes(String(email).toLowerCase()));
  const phoneKey = card.fingerprint?.phoneKey ? String(card.fingerprint.phoneKey).slice(-7) : "";
  const phoneHit = phoneKey.length === 7 && raw.replace(/\D/g, "").includes(phoneKey);
  const tokenInText = tokens.some((token) => token.length >= 3 && text.includes(token));
  const tokenInTitle = tokens.some((token) => token.length >= 3 && titleH1.includes(token));
  if (!tokens.length) return strict ? (emailHit || phoneHit) : true;
  if (emailHit || phoneHit) return true;
  if (strict) return tokenInTitle || tokenInText;
  return tokenInText;
}

// ── scoring ─────────────────────────────────────────────────────────────────
function scoreBlock(score, components, signals, notes) {
  const sum = Object.values(components).reduce((a, b) => a + (Number(b) || 0), 0);
  return { score: Math.max(0, Math.min(100, Math.round(score ?? sum))), components, signals, notes };
}

export function gapSignalsText(gapComponents, max = 3) {
  return Object.entries(gapComponents)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([key, value]) => `${GAP_LABELS[key] ?? key} (${value})`)
    .join(", ");
}

export function computeScores(facts) {
  const {
    group = "other", closed = false, site = null, hasSiteRecord = false, searchChecked = false,
    searchResultCount = 0, directoryHitCount = 0, archiveChecked = false, archiveFirstSnapshotAt = null,
    hasEmail = false, hasPhone = false, hasSocial = false, socialPlatformCount = 0,
    candidateAttempted = false, candidateBlockedRobots = false, domainChecked = false, rdapOk = false,
    emailObservedOnSite = false,
  } = facts;

  const liveWebsite = Boolean(site?.reachable) && site?.matchesBusiness !== false;
  const robotsDisallowed = site?.robots === "disallowed";
  const isBotBlocked = Boolean(site && !liveWebsite && [401, 403, 429, 451].includes(site.status));

  const presenceComponents = {
    liveWebsite: liveWebsite ? 35 : 0,
    websiteListedUnverified: hasSiteRecord && !liveWebsite ? 8 : 0,
    emailPublished: hasEmail ? 10 : 0,
    phonePublished: hasPhone ? 10 : 0,
    socialProfiles: Math.min(20, 10 * socialPlatformCount),
    mobileViewport: liveWebsite && site.viewport === true ? 5 : 0,
    secureHttps: liveWebsite && site.https === true ? 5 : 0,
    bookingOrWhatsApp: liveWebsite && (site.booking || site.whatsapp) ? 5 : 0,
  };

  const reachComponents = {
    overtureListing: 15,
    socialProfiles: Math.min(30, 15 * socialPlatformCount),
    searchPresence: searchChecked && searchResultCount > 0 ? 20 : 0,
    directoryListings: Math.min(10, 5 * directoryHitCount),
    archivedHistory: archiveChecked && archiveFirstSnapshotAt ? 10 : 0,
    publishedEmailRoute: hasEmail ? 10 : 0,
    publishedPhoneRoute: hasPhone ? 10 : 0,
  };

  let noWebsiteFound = 0;
  if (!hasSiteRecord) {
    noWebsiteFound = 25;
    if (candidateAttempted && !candidateBlockedRobots) noWebsiteFound += 5;
    if (searchChecked) noWebsiteFound += 10;
    if (candidateBlockedRobots) noWebsiteFound -= 10;
    noWebsiteFound = Math.max(15, noWebsiteFound);
  }
  let websiteUnreachable = 0;
  if (hasSiteRecord && !liveWebsite && !robotsDisallowed && site && !(site.reachable && site.matchesBusiness === false)) {
    if (site.status == null) websiteUnreachable = 10;
    else if ([401, 403, 429, 451].includes(site.status)) websiteUnreachable = 0;
    else if ([404, 410].includes(site.status)) websiteUnreachable = 15;
    else if (site.error === "non_html") websiteUnreachable = 10;
    else if (site.status >= 500) websiteUnreachable = 10;
    else websiteUnreachable = 5;
  }
  const gapComponents = {
    noWebsiteFound,
    websiteUnreachable,
    noHttps: liveWebsite && site.https === false ? 15 : 0,
    noMobileViewport: liveWebsite && site.viewport === false ? 25 : 0,
    noBookingOrWhatsApp: liveWebsite && !(site.booking || site.whatsapp) ? (["salon", "dental"].includes(group) ? 15 : 10) : 0,
    noTitle: liveWebsite && !site.title ? 5 : 0,
    noH1: liveWebsite && site.h1 === 0 ? 5 : 0,
    noEmailRoute: hasEmail || robotsDisallowed || isBotBlocked ? 0 : 10,
    noSocialProfile: hasSocial || robotsDisallowed || isBotBlocked ? 0 : 10,
  };

  const reachable = hasEmail || hasPhone || hasSocial || liveWebsite;
  const baseFit = CATEGORY_FIT[group] ?? 35;
  let fitComponents = {
    categoryFit: reachable ? baseFit : Math.max(10, Math.floor(baseFit / 2)),
    liveWebsite: liveWebsite ? 5 : 0,
    emailRoute: hasEmail ? 10 : 0,
    phoneRoute: hasPhone ? 10 : 0,
    socialRoute: hasSocial ? 5 : 0,
    bookingOrWhatsApp: liveWebsite && (site.booking || site.whatsapp) ? 5 : 0,
  };
  if (closed) fitComponents = Object.fromEntries(Object.keys(fitComponents).map((key) => [key, 0]));

  let confidence = 30;
  if (site) {
    if (robotsDisallowed) confidence += 5;
    else if (site.reachable || (site.status != null && ![401, 403, 429, 451].includes(site.status))) confidence += 25;
    else confidence += 15;
  }
  if (domainChecked) confidence += 10;
  if (rdapOk) confidence += 5;
  if (archiveChecked) confidence += 5;
  if (searchChecked) confidence += 10;
  if (emailObservedOnSite) confidence += 5;
  confidence = Math.min(95, confidence);

  const measuredNote = "Scored from the checks recorded in evidence. Fields that were not checked are called out.";
  const reachNote = "Follower and review counts are not measured; reach counts public profiles, listings, search presence and archive history." + (searchChecked ? "" : " Search presence was not checked this run.");
  const gapNotes = [measuredNote];
  if (robotsDisallowed) gapNotes.push("Site gaps were not scored because robots.txt disallows automated access.");
  if (isBotBlocked) gapNotes.push(`Site and contact gaps were not scored because the website could not be retrieved reliably (HTTP ${site.status}); verify in a browser.`);
  if (candidateBlockedRobots) gapNotes.push("A candidate site could not be checked because robots.txt disallows access.");

  const presenceSignals = [];
  if (liveWebsite) presenceSignals.push("live website");
  if (hasSiteRecord && !liveWebsite) presenceSignals.push("website listed but not verified live");
  if (hasEmail) presenceSignals.push("email route");
  if (hasPhone) presenceSignals.push("phone route");
  if (socialPlatformCount > 0) presenceSignals.push(`${socialPlatformCount} social platform(s)`);
  if (presenceComponents.mobileViewport) presenceSignals.push("mobile viewport");
  if (presenceComponents.secureHttps) presenceSignals.push("HTTPS");
  if (presenceComponents.bookingOrWhatsApp) presenceSignals.push("booking/WhatsApp action");

  const reachSignals = ["Overture listing"];
  if (socialPlatformCount > 0) reachSignals.push(`${socialPlatformCount} social platform(s)`);
  if (searchChecked) reachSignals.push(`${searchResultCount} search result(s)`);
  if (directoryHitCount > 0) reachSignals.push(`${directoryHitCount} directory hit(s)`);
  if (archiveChecked && archiveFirstSnapshotAt) reachSignals.push("archived history");
  if (hasEmail) reachSignals.push("email route");
  if (hasPhone) reachSignals.push("phone route");

  const gapSignals = Object.entries(gapComponents).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${GAP_LABELS[k] ?? k} (${v})`);
  const fitSignals = [closed ? "listed as permanently closed - do not contact" : `${group} segment`];
  if (!closed && reachable) fitSignals.push("contact route available");
  if (!closed && liveWebsite) fitSignals.push("live website");
  if (!closed && liveWebsite && (site.booking || site.whatsapp)) fitSignals.push("booking/WhatsApp action");

  return {
    liveWebsite,
    robotsDisallowed,
    gapComponents,
    scores: {
      presence: scoreBlock(null, presenceComponents, presenceSignals, [measuredNote]),
      reach: scoreBlock(null, reachComponents, reachSignals, [reachNote]),
      gap: scoreBlock(null, gapComponents, gapSignals, gapNotes),
      fit: scoreBlock(null, fitComponents, fitSignals, [measuredNote]),
      confidence,
    },
  };
}

// ── deal value + expected-value priority ────────────────────────────────────
const CATEGORY_VALUE = {
  professional: 25, property: 25, healthcare: 25, education: 25, industrial: 24,
  hospitality: 23, automotive: 22, creative: 21,
  dental: 25, hardware: 20, pharmacy: 20, salon: 18, restaurant: 12, other: 8,
};
const ACCOUNT_CATEGORY_TIER = {
  professional: 45, property: 42, healthcare: 42, education: 41, industrial: 41,
  hospitality: 38, automotive: 38, creative: 36, dental: 38, pharmacy: 32,
  hardware: 30, salon: 20, restaurant: 14, other: 18,
};
export const ACCOUNT_TIER_THRESHOLDS = { enterprise: 85, core: 70, high_ticket_local: 55, small: 35 };
const PREMIUM_AREAS = new Set([
  "westlands", "kilimani", "kileleshwa", "lavington", "gigiri", "riverside", "parklands",
  "upper hill", "nairobi cbd", "cbd", "karen", "runda", "muthaiga", "spring valley",
  "hurlingham", "loresho", "kitisuru", "rosslyn", "nyari", "woodley",
]);
const ACCOUNT_PREFERRED_AREAS = new Set([
  ...PREMIUM_AREAS,
  "mombasa", "nyali", "bamburi", "shanzu", "mtwapa", "diani", "ukunda", "malindi", "kilifi",
  "kisumu", "milimani", "nakuru", "eldoret", "thika", "nyeri", "machakos", "meru", "kisii",
  "kakamega", "kitale", "garissa", "naivasha", "kericho", "embu", "kitui", "voi", "lamu", "bungoma",
  "kajiado", "kiambu", "ruiru", "juja", "athi river", "kitengela", "syokimau", "mlolongo",
  "dubai", "abu dhabi", "doha", "riyadh", "london", "manchester", "toronto", "new york", "houston",
  "atlanta", "johannesburg", "cape town", "lagos", "abuja", "kampala", "dar es salaam", "kigali",
  "addis ababa", "juba", "lusaka", "harare", "gaborone", "windhoek", "sydney", "melbourne",
]);
const GENERIC_EMAIL_LOCALS = new Set([
  "info", "contact", "contacts", "hello", "hi", "admin", "administrator", "sales", "support",
  "bookings", "booking", "reception", "office", "enquiries", "enquiry", "inquiries", "inquiry",
  "mail", "email", "team", "care", "customercare", "orders", "order", "service", "services",
  "frontdesk", "appointments", "appointment", "help", "marketing", "accounts", "billing",
]);

function clampScore(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function yearsSince(isoValue) {
  const t = Date.parse(String(isoValue ?? ""));
  if (!Number.isFinite(t)) return null;
  return Math.max(0, (Date.now() - t) / (365.25 * DAY_MS));
}

function looksLikeNamedEmail(email) {
  const local = String(email ?? "").toLowerCase().split("@")[0] ?? "";
  if (local.length < 3) return false;
  if (GENERIC_EMAIL_LOCALS.has(local)) return false;
  if (/^\d+$/.test(local)) return false;
  return true;
}

/**
 * Deal value: public proxies for a business's likely ability and willingness to
 * invest. Explicitly a proxy — never a verified budget, and never used to
 * auto-contact anyone. Components sum to at most 100:
 *   category ceiling 25, digital investment 25, maturity 20,
 *   decision-maker access 15, location 15.
 */
export function computeValue(facts = {}) {
  const {
    group = "other", closed = false, area = null, liveWebsite = false,
    bookingOrWhatsApp = false, customDomainEmail = false, emails = [],
    observedEmailOnSite = false, hasPhone = false, socialPlatformCount = 0,
    rdapRegisteredAt = null, archiveFirstSnapshotAt = null,
  } = facts;

  if (closed) {
    const zero = { categoryPotential: 0, digitalInvestment: 0, businessMaturity: 0, decisionAccess: 0, locationPremium: 0 };
    return { score: 0, components: zero, signals: ["listed as permanently closed"], notes: ["Value is zero for permanently closed businesses; do not contact."] };
  }

  const categoryPotential = CATEGORY_VALUE[group] ?? 8;
  const digitalInvestment =
    (liveWebsite ? 10 : 0)
    + (bookingOrWhatsApp ? 6 : 0)
    + (customDomainEmail ? 5 : 0)
    + (socialPlatformCount >= 2 ? 4 : socialPlatformCount === 1 ? 2 : 0);

  const domainYears = yearsSince(rdapRegisteredAt);
  const domainAge = domainYears == null ? 0 : domainYears >= 5 ? 10 : domainYears >= 2 ? 6 : 3;
  const archiveYears = yearsSince(archiveFirstSnapshotAt);
  const archiveHistory = archiveYears == null ? 0 : archiveYears >= 3 ? 10 : 5;
  const businessMaturity = domainAge + archiveHistory;

  const emailList = (emails ?? []).filter(Boolean).map((e) => String(e));
  const namedEmail = emailList.some(looksLikeNamedEmail);
  const observedEmail = Boolean(observedEmailOnSite || emailList.length > 0);
  const decisionAccess = (hasPhone ? 5 : 0) + (observedEmail ? 5 : 0) + (namedEmail ? 5 : 0);

  const areaKey = String(area ?? "").trim().toLowerCase();
  const locationPremium = areaKey ? (PREMIUM_AREAS.has(areaKey) ? 15 : 8) : 4;

  const components = { categoryPotential, digitalInvestment, businessMaturity, decisionAccess, locationPremium };
  const score = clampScore(Object.values(components).reduce((a, b) => a + b, 0));

  const signals = [group === "other" ? "other category" : `${group} category ceiling`];
  if (liveWebsite) signals.push("live website");
  if (bookingOrWhatsApp) signals.push("booking/WhatsApp action");
  if (customDomainEmail) signals.push("custom-domain email");
  if (socialPlatformCount >= 2) signals.push(`${socialPlatformCount} social platforms`);
  if (domainAge > 0) signals.push(domainYears >= 5 ? "domain 5+ years old" : "domain age recorded");
  if (archiveHistory > 0) signals.push("archive history");
  if (hasPhone) signals.push("phone route");
  if (observedEmail) signals.push("email route");
  if (namedEmail) signals.push("named inbox");
  if (locationPremium >= 15) signals.push("premium commercial area");

  return {
    score, components, signals,
    notes: ["Value is a proxy from public business signals (category ceiling, digital investment, maturity, decision-maker access, location). It is not a verified budget or willingness to pay."],
  };
}

/** Account tier from the public-proxy account fit score. */
export function accountTierFor(score, closed = false) {
  if (closed) return "closed";
  const n = clampScore(score);
  if (n >= ACCOUNT_TIER_THRESHOLDS.enterprise) return "enterprise";
  if (n >= ACCOUNT_TIER_THRESHOLDS.core) return "core";
  if (n >= ACCOUNT_TIER_THRESHOLDS.high_ticket_local) return "high_ticket_local";
  if (n >= ACCOUNT_TIER_THRESHOLDS.small) return "small";
  return "micro";
}

/**
 * Account fit (0–100): public-proxy estimate of whether a business looks
 * established enough to be a mid-market or high-ticket client. It is NOT a
 * verified revenue or budget measure; it is a target-tier ordering gate.
 *   category tier 45, digital investment 25, establishment maturity 18,
 *   location access 12
 */
export function computeAccountFit(facts = {}) {
  const {
    group = "other", closed = false, area = null,
    hasWebsite = false, liveWebsite = false, bookingOrWhatsApp = false,
    customDomainEmail = false, emails = [], hasPhone = false,
    phoneCount = 0, emailCount = 0, socialPlatformCount = 0,
    rdapRegisteredAt = null, archiveFirstSnapshotAt = null,
  } = facts;

  const zero = { categoryTier: 0, digitalInvestment: 0, establishmentMaturity: 0, locationAccess: 0 };
  if (closed) {
    return {
      score: 0, tier: "closed", components: zero,
      signals: ["listed as permanently closed"],
      notes: ["Account fit is zero for permanently closed businesses; do not contact."],
    };
  }

  const categoryTier = ACCOUNT_CATEGORY_TIER[group] ?? ACCOUNT_CATEGORY_TIER.other;
  const websiteSignal = (hasWebsite || liveWebsite) ? 11 : 0;
  const domainEmailSignal = customDomainEmail ? 8 : 0;
  const bookingSignal = bookingOrWhatsApp ? 4 : 0;
  const socialSignal = Number(socialPlatformCount) > 0 ? 2 : 0;
  const digitalInvestment = websiteSignal + domainEmailSignal + bookingSignal + socialSignal;

  const emailList = (emails ?? []).filter(Boolean).map((e) => String(e));
  const namedEmail = emailList.some(looksLikeNamedEmail);
  const domainYears = yearsSince(rdapRegisteredAt);
  const domainAge = domainYears == null ? 0 : domainYears >= 5 ? 4 : domainYears >= 2 ? 2 : 0;
  const archiveYears = yearsSince(archiveFirstSnapshotAt);
  const archiveMaturity = archiveYears == null ? 0 : archiveYears >= 3 ? 2 : 1;
  const establishmentMaturity =
    (namedEmail ? 5 : 0)
    + (hasPhone ? 4 : 0)
    + (Number(phoneCount) > 1 ? 3 : 0)
    + (Number(emailCount) > 1 || emailList.length > 1 ? 2 : 0)
    + domainAge
    + archiveMaturity;

  const areaKey = String(area ?? "").trim().toLowerCase();
  const locationAccess = areaKey ? (ACCOUNT_PREFERRED_AREAS.has(areaKey) ? 12 : 6) : 2;

  const components = { categoryTier, digitalInvestment, establishmentMaturity, locationAccess };
  const score = clampScore(Object.values(components).reduce((a, b) => a + b, 0));
  const tier = accountTierFor(score);

  const signals = [group === "other" ? "other category" : `${group} category tier`];
  if (hasWebsite || liveWebsite) signals.push("website presence");
  if (customDomainEmail) signals.push("custom-domain email");
  if (bookingOrWhatsApp) signals.push("booking/WhatsApp action");
  if (namedEmail) signals.push("named inbox");
  if (hasPhone) signals.push("phone route");
  if (Number(phoneCount) > 1) signals.push("multiple phone lines");
  if (domainAge > 0) signals.push(domainYears >= 5 ? "domain 5+ years old" : "domain age recorded");
  if (archiveMaturity > 0) signals.push("archive history");
  if (locationAccess >= 12) signals.push("premium commercial area");

  return {
    score, tier, components, signals,
    notes: [
      "Account fit is a public-proxy tier for targeting established SMEs and mid-market businesses; it is not verified revenue, headcount or budget.",
      "Fit = category tier 45 + digital investment 25 + establishment maturity 18 + location access 12.",
    ],
  };
}

/**
 * Contact route quality (0–100): prefer website-observed, custom-domain and
 * named inboxes; treat free webmail and generic role inboxes as lower-confidence
 * routes. Never validates deliverability by itself.
 */
export function computeContactQuality(facts = {}) {
  const {
    emails = [], emailObservedOnSite = false, hasPhone = false,
    hasSocial = false, hasWhatsApp = false,
  } = facts;
  const emailList = [...new Set((emails ?? []).map((e) => String(e ?? "").trim()).filter(Boolean))];
  if (!emailList.length) {
    if (hasWhatsApp) {
      return { score: 55, label: "WhatsApp route", signals: ["whatsapp"], notes: ["No email found; WhatsApp is the strongest known route. Delivery is not verified."] };
    }
    if (hasPhone) {
      return { score: 45, label: "Phone only", signals: ["phone"], notes: ["No email found; phone is the only high-intent route. Number type is not verified."] };
    }
    if (hasSocial) {
      return { score: 25, label: "Social only", signals: ["social"], notes: ["Only public social profiles were found; no direct email or phone route."] };
    }
    return { score: 0, label: "No route", signals: ["none"], notes: ["No contact route found; do not draft."] };
  }
  const domainOf = (email) => String(email).split("@")[1]?.toLowerCase() ?? "";
  const customDomain = emailList.some((email) => {
    const domain = domainOf(email);
    return Boolean(domain) && !FREE_EMAIL_DOMAINS.has(domain);
  });
  const named = emailList.some(looksLikeNamedEmail);
  let score = 35;
  if (customDomain) score += 25;
  if (named) score += 15;
  if (emailObservedOnSite) score += 20;
  if (hasPhone) score += 3;
  if (hasSocial) score += 2;
  score = clampScore(Math.min(100, score));
  const source = emailObservedOnSite ? "website-observed" : "listing";
  const domainLabel = customDomain ? "custom domain" : "free webmail";
  const inboxLabel = named ? "named inbox" : "role inbox";
  const signals = [source, domainLabel, inboxLabel];
  if (hasPhone) signals.push("phone backup");
  if (hasSocial) signals.push("social backup");
  const label = `${source} · ${domainLabel} · ${inboxLabel}`;
  return {
    score, label, signals,
    notes: [
      "Contact quality ranks route preference only: website-observed > custom domain > named inbox, then phone/WhatsApp/social fallback.",
      "Free webmail and generic role inboxes are lower-confidence routes; none of these checks verify mailbox deliverability.",
    ],
  };
}

/**
 * Priority = expected value: deal value times win probability / 100.
 * Win probability blends fit (45%), measured gap (35%) and evidence confidence (20%).
 */
export function computePriority(input = {}) {
  if (input.closed) {
    return { score: 0, dealValue: 0, winProbability: 0, notes: ["Listed as permanently closed; priority is zero."] };
  }
  const dealValue = clampScore(input.valueScore);
  const fit = clampScore(input.fitScore);
  const gap = clampScore(input.gapScore);
  const confidence = clampScore(input.confidence);
  const winProbability = clampScore(0.45 * fit + 0.35 * gap + 0.20 * confidence);
  return {
    score: clampScore((dealValue * winProbability) / 100),
    dealValue,
    winProbability,
    notes: [
      "Priority = deal value × win probability / 100 (0–100).",
      "Win probability = 0.45×fit + 0.35×gap + 0.20×confidence.",
      "Ordering aid only: a high-value, verified gap still needs a human-approved draft and a real reply before pricing assumptions are confirmed.",
    ],
  };
}

// ── findings → website quality + offer selection ────────────────────────────
/**
 * Opportunity (0–100): who to work on next.
 *
 * Need comes first, gated by a contactable route and offer fit. Deal value is
 * only a ±5 tie-breaker, so established businesses with polished sites do not
 * crowd out businesses with a verified problem we can fix.
 *
 *   opportunity = 55% need + 20% reachability + 15% fit + 10% confidence
 *                 + value tie-breaker (-5..+5)
 *   need = max(measured gap, 100 − website quality); no live site = 100
 *   reachability = email 100, phone 60, social-only 35
 *   no contact route: capped at 40 so unactionable cards stay out of the way
 */
export function computeOpportunity(input = {}) {
  if (input.closed) {
    return {
      score: 0, need: 0, reachability: 0, valueNudge: 0,
      components: { need: 0, reachability: 0, fit: 0, confidence: 0, valueNudge: 0 },
      notes: ["Listed as permanently closed; opportunity is zero."],
    };
  }
  const value = clampScore(input.valueScore);
  const fit = clampScore(input.fitScore);
  const gap = clampScore(input.gapScore);
  const confidence = clampScore(input.confidence);
  const quality = input.websiteQuality == null ? null : clampScore(input.websiteQuality);
  const liveWebsite = Boolean(input.liveWebsite);
  const hasEmail = Boolean(input.hasEmail);
  const hasPhone = Boolean(input.hasPhone);
  const hasSocial = Boolean(input.hasSocial);

  const qualityNeed = liveWebsite ? (quality == null ? gap : Math.max(0, 100 - quality)) : 100;
  const need = clampScore(Math.max(gap, qualityNeed));
  const hasContactQuality = input.contactQuality != null && Number.isFinite(Number(input.contactQuality));
  const reachability = hasContactQuality
    ? clampScore(input.contactQuality)
    : hasEmail ? 100 : hasPhone ? 60 : hasSocial ? 35 : 0;
  const valueNudge = Math.round((value - 50) * 0.1); // -5..+5
  const components = {
    need: Math.round(0.55 * need),
    reachability: Math.round(0.20 * reachability),
    fit: Math.round(0.15 * fit),
    confidence: Math.round(0.10 * confidence),
    valueNudge,
  };
  let score = clampScore(Object.values(components).reduce((a, b) => a + b, 0));
  const notes = [
    "Opportunity = 55% need + 20% reachability + 15% fit + 10% confidence, with deal value only as a ±5 tie-breaker.",
    "Need = max(measured gap, 100 − website quality); no live website counts as 100 need.",
    "Reachability: published email 100, phone 60, social only 35; when contact quality is known it uses route confidence (website-observed/custom-domain/named inbox higher; free webmail/generic inbox lower).",
    "Ranking is an ordering aid for human-reviewed outreach; it never auto-contacts anyone.",
  ];
  if (!reachability) {
    score = Math.min(score, 40);
    notes.push("No contact route found, so the score is capped at 40.");
  }
  return {
    score,
    need,
    reachability,
    valueNudge,
    components,
    notes,
  };
}

const OFFER_CODE_MAP = {
  website: ["no_website", "website_unreachable", "not_verified_business_site", "not_mobile_friendly"],
  booking: ["no_booking_path", "no_clear_next_step", "no_contact_form", "weak_form_validation"],
  seo: ["missing_page_title", "missing_h1", "missing_seo_description", "no_structured_data", "search_visibility_weak"],
  care: ["site_not_secure", "slow_site", "domain_expiry_risk"],
};

export function chooseOfferFromFindings(findings, { hasSiteRecord = false, liveWebsite = false } = {}) {
  if (!hasSiteRecord && !liveWebsite) return "website";
  if (hasSiteRecord && !liveWebsite) {
    const codes = new Set((findings ?? []).map((f) => f.code));
    if (codes.has("website_unreachable")) return "care";
    return "other";
  }
  const byOffer = { website: 0, booking: 0, seo: 0, care: 0 };
  for (const finding of findings ?? []) {
    const impact = Number(finding?.impact) || 0;
    for (const [offer, codes] of Object.entries(OFFER_CODE_MAP)) {
      if (codes.includes(finding.code)) byOffer[offer] += impact;
    }
  }
  let best = "other";
  let bestScore = 0;
  for (const offer of ["website", "booking", "seo", "care"]) {
    if (byOffer[offer] > bestScore) {
      best = offer;
      bestScore = byOffer[offer];
    }
  }
  return bestScore >= 12 ? best : "other";
}

/**
 * Website quality score (0–100, higher is better): 100 minus measured finding
 * impacts across conversion, discovery, trust, mobile and performance. Only
 * categories with measured findings count; performance is included only when
 * PageSpeed answered.
 */
export function computeWebsiteQuality(findings, { psi = null } = {}) {
  const penalties = { conversion: 0, discovery: 0, trust: 0, mobile: 0, performance: 0 };
  for (const finding of findings ?? []) {
    const category = finding?.category;
    if (!(category in penalties)) continue;
    penalties[category] += Number(finding.impact) || 0;
  }
  const clamp = (n) => Math.max(0, Math.min(100, Math.round(100 - n)));
  const components = {
    conversion: clamp(penalties.conversion),
    discovery: clamp(penalties.discovery),
    trust: clamp(penalties.trust),
    mobile: clamp(penalties.mobile),
    performance: psi && typeof psi.score === "number" ? Math.max(0, Math.min(100, Math.round(psi.score))) : null,
  };
  const weights = { conversion: 0.35, discovery: 0.25, trust: 0.15, mobile: 0.15, performance: 0.1 };
  let weighted = 0;
  let totalWeight = 0;
  for (const [key, weight] of Object.entries(weights)) {
    if (components[key] == null) continue;
    weighted += weight * components[key];
    totalWeight += weight;
  }
  const score = totalWeight > 0 ? Math.round(weighted / totalWeight) : 0;
  const signals = [];
  if (components.conversion < 80) signals.push("conversion path needs work");
  if (components.discovery < 80) signals.push("discovery / search snippet gaps");
  if (components.trust < 80) signals.push("trust issues");
  if (components.mobile < 80) signals.push("mobile experience");
  if (components.performance != null && components.performance < 70) signals.push("slow mobile performance");
  return {
    score,
    components,
    signals,
    notes: ["Website quality (0–100, higher is better) is derived from measured findings across conversion, discovery, trust, mobile and performance. Performance is included only when PageSpeed answered."],
  };
}

// ── recommendation + one-sentence summary ────────────────────────────────────
const PLATFORM_NAMES = {
  instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube",
  linkedin: "LinkedIn", x: "X", threads: "Threads", whatsapp: "WhatsApp", other: "other profile link",
};

export function buildNarrative(input) {
  const {
    name, group = "other", area = null, closed = false, site = null, hasSiteRecord = false, liveWebsite = false,
    robotsDisallowed = false, gapComponents = {}, gapScore = 0, hasEmail = false, hasPhone = false,
    socialPlatforms = [], whatsappLink = false, candidateAttempted = false, candidateBlockedRobots = false,
    searchChecked = false,
  } = input;

  const platforms = [...new Set(socialPlatforms.filter((p) => p && p !== "google" && p !== "other"))];
  const hasSocial = platforms.length > 0;
  const channel = hasEmail ? "email"
    : whatsappLink ? "whatsapp"
    : hasPhone ? "phone"
    : platforms.includes("instagram") ? "instagram"
    : "other";

  const routeParts = [];
  if (hasEmail) routeParts.push("email");
  if (hasPhone) routeParts.push("phone");
  for (const platform of platforms) routeParts.push(PLATFORM_NAMES[platform] ?? platform);
  const routes = routeParts.length ? routeParts.join(", ") : "none found";

  const routeLabel = channel === "email" ? "published email"
    : channel === "whatsapp" ? "observed WhatsApp link"
    : channel === "phone" ? "published phone"
    : channel === "instagram" ? "Instagram profile"
    : "no public contact route";

  const checkBits = [];
  if (!hasSiteRecord) {
    checkBits.push("Overture records no website");
    if (candidateBlockedRobots) checkBits.push("candidate site blocked by robots.txt");
    else if (candidateAttempted) checkBits.push("candidate site did not confirm a live matching site");
    if (searchChecked) checkBits.push("web search returned no matching official site");
  }
  const checkSummary = checkBits.length ? checkBits.join("; ") : "no website recorded";

  let sitePhrase;
  let siteDetail = "";
  if (liveWebsite) {
    const bits = [`live website ${hostOf(site.finalUrl || site.url)}`, site.https ? "HTTPS" : "plain HTTP"];
    bits.push(site.viewport === false ? "no mobile viewport" : "mobile viewport");
    bits.push(site.booking || site.whatsapp ? "booking/WhatsApp route detected" : "no booking or WhatsApp action detected");
    if (site.title) bits.push("page title present");
    if (site.h1 === 0) bits.push("no H1 heading");
    sitePhrase = bits.join(", ");
  } else if (!hasSiteRecord) {
    sitePhrase = `no live website found (${checkSummary})`;
  } else if (robotsDisallowed) {
    sitePhrase = "website listed but not checked because robots.txt disallows automated access";
  } else if (!site) {
    sitePhrase = "website listed but not checked this run";
  } else if (site.reachable && site.matchesBusiness === false) {
    sitePhrase = `listed website loads (HTTP ${site.status}) but its homepage does not mention the business name, phone or email`;
  } else if (site?.status != null) {
    siteDetail = site.error === "non_html" ? `non-HTML response (HTTP ${site.status})` : `HTTP ${site.status}`;
    sitePhrase = `listed website did not verify live during the check (${siteDetail})`;
  } else {
    siteDetail = site?.error || "no response";
    sitePhrase = `listed website did not verify live during the check (${siteDetail})`;
  }

  const gapText = gapSignalsText(gapComponents) || "no measured gap";
  let offer;
  let rationale;
  if (closed) {
    offer = "other";
    rationale = "Overture lists this business as permanently closed; do not contact.";
  } else if (!liveWebsite) {
    if (!hasSiteRecord) {
      offer = "website";
      rationale = `No live website was found (${checkSummary}). Main gaps: ${gapText}. Best available route: ${routeLabel}.`;
    } else if (robotsDisallowed) {
      offer = "other";
      rationale = `The website check was skipped because robots.txt disallows automated access; no site gap was scored. Route: ${routeLabel}.`;
    } else if (!site) {
      offer = "other";
      rationale = `The listed website was not checked this run, so no live gap was scored. Route: ${routeLabel}.`;
    } else if (site.reachable && site.matchesBusiness === false) {
      offer = "other";
      rationale = `The listed website loads but its homepage does not mention the business name, phone or email, so it was not counted as this business's site. Verify manually before outreach. Route: ${routeLabel}.`;
    } else if (site?.status != null && [401, 403, 429, 451].includes(site.status)) {
      offer = "other";
      rationale = `The listed website returned HTTP ${site.status}, which may be bot protection rather than a broken site. Verify in a browser before outreach. Route: ${routeLabel}.`;
    } else {
      offer = "care";
      rationale = `The listed website did not verify live during the check (${siteDetail || "no response"}). Verify manually, then lead with a care/rebuild offer. Main gaps: ${gapText}. Route: ${routeLabel}.`;
    }
  } else if (site.https === false) {
    offer = "care";
    rationale = `The homepage is live but loads over plain HTTP (no HTTPS observed). Main gaps: ${gapText}. Route: ${routeLabel}.`;
  } else if (site.viewport === false) {
    offer = "website";
    rationale = `The homepage is live but has no mobile viewport meta tag, so it renders desktop-width on phones. Main gaps: ${gapText}. Route: ${routeLabel}.`;
  } else if (!(site.booking || site.whatsapp) && ["salon", "dental", "restaurant"].includes(group)) {
    offer = "booking";
    rationale = `The homepage is live and mobile-ready, but no booking or WhatsApp action was detected. Main gaps: ${gapText}. Route: ${routeLabel}.`;
  } else if (!site.title || site.h1 === 0) {
    offer = "seo";
    rationale = `The homepage is live but is missing ${!site.title ? "a page title" : "an H1 heading"}. Main gaps: ${gapText}. Route: ${routeLabel}.`;
  } else if (gapScore < 15) {
    offer = "other";
    rationale = `The live homepage passed the checks that were run. Main gaps: ${gapText}. Deprioritise for now. Route: ${routeLabel}.`;
  } else {
    offer = group === "restaurant" ? "seo" : "care";
    rationale = `The live homepage has measured gaps: ${gapText}. Route: ${routeLabel}.`;
  }

  const where = area ? ` in ${area}` : "";
  const summary = closed
    ? `${name} (${group}${where}): Overture lists it as permanently closed; do not contact.`
    : `${name} (${group}${where}): ${sitePhrase}; routes: ${routes}.`;

  return { recommendation: { offer, channel: closed ? "other" : channel, rationale }, summary };
}



