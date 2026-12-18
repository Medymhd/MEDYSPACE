#!/usr/bin/env node
/**
 * MEDYSPACE passive recon worker.
 *
 * Enriches base Recon Cards (from build_cards.py) with polite, free-source
 * measurements: robots-respecting business website fetch (<=2 pages), DNS/TLS,
 * RDAP via IANA bootstrap, Wayback CDX and keyless Tavily search. It never
 * logs in, never scrapes social networks, never reads follower/review counts
 * and never guesses contact routes.
 *
 * Usage:
 *   node tools/recon/recon-worker.mjs --limit 2
 *   node tools/recon/recon-worker.mjs --only rc_xxxxxxxxxxxxxxxx --refresh
 *   node tools/recon/recon-worker.mjs --category dental,salon --limit 5 --no-search
 *
 * Outputs (under --out-dir, default tools/recon/out):
 *   batches/recon-<timestamp>.jsonl.gz   enriched Recon Cards
 *   recon-state.json                     processed card ids
 *   recon-quota.json                     daily card + per-source counters
 *   cache/                               raw responses for replay (TTL-based)
 */
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import { setTimeout as sleep } from "node:timers/promises";
import {
  DAY_MS, OVERTURE_SOURCE_URL, FREE_EMAIL_DOMAINS, NON_OWNED_HOSTS, CATEGORY_FIT,
  iso, shortHash, hostOf, normalizeEmail, normalizePhone, nameTokens,
  socialPlatformForHost, socialProfileFromUrl, isDirectoryHost, decodeEntities,
  computeScores, computeValue, computePriority, computeOpportunity, computeWebsiteQuality, computeAccountFit, computeContactQuality, chooseOfferFromFindings, buildNarrative,
} from "./recon-lib.mjs";
import { ReconCache, Quota, inspectWebsite, reconDomain, reconWayback, tavilySearch, fetchPageSpeed } from "./recon-net.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const SHARED_THRESHOLD = 3;
export const EVIDENCE_TTL_DAYS = { site: 21, domain: 30, rdap: 90, wayback: 90, search: 30, listing: 90 };
const EXTRA_NON_OWNED = new Set([
  "calendly.com", "cal.com", "forms.gle", "m.me", "linktr.ee", "bio.link", "beacons.ai",
  "msha.ke", "carrd.co", "solo.to", "cutt.ly", "rb.gy", "shorturl.at", "tinyurl.com",
]);

// ── pure helpers ─────────────────────────────────────────────────────────────
export function uniqueStrings(values) {
  const seen = new Set();
  const out = [];
  for (const v of values ?? []) {
    if (v == null) continue;
    const s = String(v);
    const key = s.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(s);
    }
  }
  return out;
}

export function parseHttpUrl(raw) {
  try {
    const u = new URL(String(raw ?? "").trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname || !u.hostname.includes(".")) return null;
    return u;
  } catch {
    return null;
  }
}

export function badWebsiteHostReason(rawHost) {
  const host = String(rawHost ?? "").toLowerCase().replace(/^www\./, "");
  if (!host || !host.includes(".") || /\s/.test(host)) return "invalid host";
  if (FREE_EMAIL_DOMAINS.has(host)) return "free email host";
  if (NON_OWNED_HOSTS.has(host) || EXTRA_NON_OWNED.has(host)) return "link-in-bio, shortener or booking-link host";
  const platform = socialPlatformForHost(host);
  if (platform !== "other") return platform === "google" ? "map or Google-hosted page" : "social platform host";
  if (isDirectoryHost(host)) return "directory or listing host";
  return null;
}

export function isOwnedWebsiteHost(host) {
  return badWebsiteHostReason(host) === null;
}

/** Cross-card counts used to spot chains and shared/placeholder phones. */
export function buildCardIndex(cards) {
  const domainCounts = new Map();
  const phoneCounts = new Map();
  const emailCounts = new Map();
  for (const card of cards ?? []) {
    const identity = card?.identity ?? {};
    const hosts = new Set();
    const websites = [
      ...(Array.isArray(identity.websites) ? identity.websites : []),
      ...(identity.website ? [identity.website] : []),
    ];
    for (const raw of websites) {
      const u = parseHttpUrl(raw);
      if (!u) continue;
      const host = u.hostname.toLowerCase().replace(/^www\./, "");
      if (badWebsiteHostReason(host)) continue;
      hosts.add(host);
    }
    const emails = new Set();
    for (const raw of [
      ...(Array.isArray(identity.emails) ? identity.emails : []),
      ...((card.contacts ?? []).filter((c) => c.type === "email").map((c) => c.value)),
    ]) {
      const email = normalizeEmail(raw);
      if (!email) continue;
      emails.add(email);
      const domain = email.slice(email.lastIndexOf("@") + 1);
      if (!FREE_EMAIL_DOMAINS.has(domain)) hosts.add(domain);
    }
    for (const host of hosts) domainCounts.set(host, (domainCounts.get(host) ?? 0) + 1);
    for (const email of emails) emailCounts.set(email, (emailCounts.get(email) ?? 0) + 1);

    const phones = new Set();
    for (const raw of [
      ...(identity.phone?.e164 ? [identity.phone.e164] : []),
      ...((card.contacts ?? []).filter((c) => c.type === "phone").map((c) => c.value)),
    ]) {
      const phone = normalizePhone(raw);
      if (phone) phones.add(phone.replace(/\D/g, ""));
    }
    for (const phone of phones) phoneCounts.set(phone, (phoneCounts.get(phone) ?? 0) + 1);
  }
  return { domainCounts, phoneCounts, emailCounts };
}

const EMPTY_INDEX = { domainCounts: new Map(), phoneCounts: new Map(), emailCounts: new Map() };

export function evaluateCard(card, index = EMPTY_INDEX) {
  const identity = card?.identity ?? {};
  const group = identity.categoryGroup || "other";
  const closed = identity.operatingStatus === "permanently_closed";

  const listedWebsites = uniqueStrings([
    ...(Array.isArray(identity.websites) ? identity.websites : []),
    ...(identity.website ? [identity.website] : []),
  ]);
  const ownedWebsites = [];
  const rejectedWebsites = [];
  for (const raw of listedWebsites) {
    const u = parseHttpUrl(raw);
    if (!u) {
      rejectedWebsites.push({ url: String(raw), host: "", reason: "invalid URL" });
      continue;
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const reason = badWebsiteHostReason(host);
    if (reason) rejectedWebsites.push({ url: raw, host, reason });
    else ownedWebsites.push(raw);
  }

  const emails = uniqueStrings([
    ...(Array.isArray(identity.emails) ? identity.emails : []),
    ...((card?.contacts ?? []).filter((c) => c.type === "email").map((c) => c.value)),
  ].map(normalizeEmail).filter(Boolean));
  const phones = uniqueStrings([
    ...(identity.phone?.e164 ? [identity.phone.e164] : []),
    ...((card?.contacts ?? []).filter((c) => c.type === "phone").map((c) => c.value)),
  ].map(normalizePhone).filter(Boolean));

  const emailDomains = uniqueStrings(
    emails.map((e) => e.slice(e.lastIndexOf("@") + 1)).filter((d) => d && !FREE_EMAIL_DOMAINS.has(d)),
  );
  const domainHosts = uniqueStrings([...ownedWebsites.map(hostOf).filter(Boolean), ...emailDomains]);
  const chainDomains = domainHosts.filter((h) => (index.domainCounts?.get(h) ?? 0) > SHARED_THRESHOLD);
  const sharedPhones = phones.filter((p) => (index.phoneCounts?.get(p.replace(/\D/g, "")) ?? 0) > SHARED_THRESHOLD);
  const sharedEmails = emails.filter((e) => (index.emailCounts?.get(e) ?? 0) > SHARED_THRESHOLD);
  const usableEmails = emails.filter((e) => !sharedEmails.includes(e));
  const usablePhones = phones.filter((p) => !sharedPhones.includes(p));

  const socials = Array.isArray(identity.socials) ? identity.socials : [];
  const platforms = uniqueStrings(
    socials.map((s) => s?.platform).filter((p) => p && p !== "google" && p !== "other"),
  );
  const linkHubOnly = socials.length > 0 && platforms.length === 0;
  const contactable = usableEmails.length > 0 || usablePhones.length > 0;

  return {
    group, closed, ownedWebsites: uniqueStrings(ownedWebsites), rejectedWebsites,
    emails, phones, emailDomains, chainDomains, sharedPhones, sharedEmails,
    usableEmails, usablePhones, socials, platforms, linkHubOnly, contactable,
    hasWhatsApp: socials.some((s) => s?.platform === "whatsapp"),
  };
}

/** Eligible, non-chain, contactable cards in deterministic priority order. */
export function rankEligible(cards, index = EMPTY_INDEX, { categories = [] } = {}) {
  const wanted = new Set((categories ?? []).map((c) => String(c).toLowerCase()));
  const ranked = [];
  for (const card of cards ?? []) {
    const profile = evaluateCard(card, index);
    if (profile.closed) continue;
    if (profile.chainDomains.length) continue;
    if (!profile.contactable) continue;
    if (wanted.size && !wanted.has(profile.group.toLowerCase())) continue;
    // Queue order: target established SMEs / mid-market first by public-proxy
    // account fit, then within that tier prefer reachable businesses with a
    // genuine missing-site / conversion need. This is an ordering aid only.
    const accountFit = computeAccountFit({
      group: profile.group, closed: profile.closed, area: card.identity?.area ?? null,
      hasWebsite: profile.ownedWebsites.length > 0,
      liveWebsite: false,
      bookingOrWhatsApp: profile.hasWhatsApp,
      customDomainEmail: profile.emailDomains.length > 0,
      emails: profile.usableEmails,
      hasPhone: profile.usablePhones.length > 0,
      phoneCount: profile.usablePhones.length,
      emailCount: profile.usableEmails.length,
      socialPlatformCount: profile.platforms.length,
    });
    const provisional = computeValue({
      group: profile.group, closed: profile.closed, area: card.identity?.area ?? null,
      liveWebsite: false, bookingOrWhatsApp: profile.hasWhatsApp,
      customDomainEmail: profile.emailDomains.length > 0, emails: profile.usableEmails,
      observedEmailOnSite: false, hasPhone: profile.usablePhones.length > 0,
      socialPlatformCount: profile.platforms.length,
    });
    const contact = computeContactQuality({
      emails: profile.usableEmails,
      emailObservedOnSite: false,
      hasPhone: profile.usablePhones.length > 0,
      hasSocial: profile.platforms.length > 0,
      hasWhatsApp: profile.hasWhatsApp,
    });
    const needProxy = (profile.ownedWebsites.length ? 0 : 24)
      + (profile.usableEmails.length ? contact.score * 0.15 : 0)
      + (profile.usablePhones.length ? 6 : 0)
      + (profile.platforms.length ? 2 : 0);
    const tierBoost =
      accountFit.tier === "enterprise" ? 500
        : accountFit.tier === "core" ? 350
          : accountFit.tier === "high_ticket_local" ? 180
            : accountFit.tier === "small" ? 40 : 0;
    const country = String(card.identity?.country ?? "").toUpperCase();
    const marketBoost = country === "KE" ? 70 : country ? 30 : 0;
    const rank = accountFit.score * 8 + tierBoost + needProxy + contact.score * 0.08 + marketBoost + provisional.score * 0.05;
    ranked.push({ card, profile, rank, provisionalValue: provisional.score, accountFit, contact, provisionalOpportunity: needProxy });
  }
  ranked.sort((a, b) => b.rank - a.rank || String(a.card.id).localeCompare(String(b.card.id)));
  return ranked;
}

function visibleLowerText(raw) {
  return decodeEntities(
    String(raw ?? "")
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ").trim().toLowerCase();
}

function headingLowerText(raw) {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] ?? "";
  const h1s = [...raw.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => m[1]).join(" ");
  return decodeEntities((title + " " + h1s).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().toLowerCase();
}

/** Strict-ish verification: phone/email on page, or name in heading / full name in text. */
export function verifySiteMatch(html, card) {
  const raw = String(html ?? "");
  const via = [];
  if (!raw) return { matched: false, via };
  const identity = card?.identity ?? {};
  const text = visibleLowerText(raw);
  const headings = headingLowerText(raw);
  const compactText = text.replace(/[^a-z0-9]+/g, "");
  const compactHeadings = headings.replace(/[^a-z0-9]+/g, "");

  const emails = uniqueStrings([
    ...(Array.isArray(identity.emails) ? identity.emails : []),
    ...((card?.contacts ?? []).filter((c) => c.type === "email").map((c) => c.value)),
  ].map(normalizeEmail).filter(Boolean));
  const rawLower = raw.toLowerCase();
  const emailHit = emails.some((email) => rawLower.includes(email));

  const rawDigits = raw.replace(/\D/g, "");
  const phones = uniqueStrings([
    ...(identity.phone?.e164 ? [identity.phone.e164] : []),
    ...((card?.contacts ?? []).filter((c) => c.type === "phone").map((c) => c.value)),
  ].map(normalizePhone).filter(Boolean));
  const phoneHit = phones.some((phone) => {
    const digits = phone.replace(/\D/g, "");
    const tail = digits.slice(-9);
    return tail.length >= 9 && rawDigits.includes(tail);
  });

  const name = String(identity.name ?? "");
  const tokens = nameTokens(name);
  const compactName = name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const nameInText = compactName.length >= 4 && compactText.includes(compactName);
  const tokenInHeading = tokens.some((t) => t.length >= 3 && compactHeadings.includes(t));
  const tokenHits = tokens.filter((t) => t.length >= 3 && compactText.includes(t));
  const nameHit = nameInText || tokenInHeading || (tokens.length >= 2 && tokenHits.length >= 2);

  if (emailHit) via.push("email");
  if (phoneHit) via.push("phone");
  if (nameHit) via.push("name");
  return { matched: via.length > 0, via };
}

/** A search-result social profile is only kept when its title/handle matches the business name. */
export function searchProfileMatches(profile, result, card) {
  if (!profile) return false;
  const name = String(card?.identity?.name ?? "");
  const title = String(result?.title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const handle = String(profile.handle ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const hay = `${title}${handle}`;
  const compactName = name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (compactName.length >= 4 && hay.includes(compactName)) return true;
  return nameTokens(name).some((t) => t.length >= 4 && hay.includes(t));
}

// ── evidence + card enrichment ──────────────────────────────────────────────
function evidenceEntry(card, index, kind, claim, value, method, sourceUrl, observedAt, ttlDays, weight = null) {
  const observedIso = iso(new Date(observedAt));
  const expiresAt = ttlDays ? iso(new Date(Date.parse(observedIso) + ttlDays * DAY_MS)) : null;
  return {
    id: "ev_" + shortHash(card.id, index, kind, method, claim).slice(0, 10),
    kind,
    claim,
    value: value === undefined ? null : value,
    method,
    sourceUrl: sourceUrl || null,
    observedAt: observedIso,
    expiresAt,
    weight,
  };
}

function sourceEntry(card, source, { sourceId = null, url = null, license = null, retrievedAt, fields = [], snapshotPath = null }) {
  return {
    source,
    sourceId,
    url: url || null,
    license,
    retrievedAt: iso(new Date(retrievedAt)),
    fields,
    snapshotPath,
  };
}

function upToDate(previous, cardId, nowMs = Date.now()) {
  if (!previous || previous.id !== cardId) return false;
  for (const item of previous.evidence ?? []) {
    if (item.method === "overture_attr") continue;
    if (!item.expiresAt) continue;
    const expires = Date.parse(item.expiresAt);
    if (Number.isFinite(expires) && expires < nowMs) return false;
  }
  return true;
}

function contactTypesForSocial(platform) {
  return ["instagram", "facebook", "whatsapp"].includes(platform) ? platform : "other";
}

function mergeContacts(existing, additions) {
  const seen = new Set((existing ?? []).map((c) => `${c.type}|${String(c.value).toLowerCase()}`));
  const out = [...(existing ?? [])];
  for (const item of additions) {
    const key = `${item.type}|${String(item.value).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function mergeSocials(existing, profiles, observedAt) {
  const out = [...(existing ?? [])];
  const seen = new Set(out.map((s) => `${s.platform}|${String(s.url).toLowerCase()}`));
  for (const profile of profiles) {
    const platform = profile.platform === "google" || profile.platform === "other" ? "other" : profile.platform;
    const url = profile.url;
    const key = `${platform}|${String(url).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      platform,
      url,
      handle: profile.handle ?? null,
      followers: null,
      observedAt: iso(new Date(observedAt)),
    });
  }
  return out;
}

/**
 * Enrich one base card with live measurements. Network results are cached via
 * ctx.cache and every added claim goes through evidenceEntry with a TTL.
 */
export async function enrichCard(previous, ctx, index = EMPTY_INDEX) {
  const now = iso();
  const profile = evaluateCard(previous, index);
  const identity = previous.identity;
  const group = profile.group;
  const name = identity.name;
  const area = identity.area || null;

  const card = structuredClone(previous);
  // Base Overture evidence keeps identity provenance but loses provisional
  // gap weights once live measurements are written.
  card.evidence = (card.evidence ?? []).map((item) => ({ ...item, weight: item.method === "overture_attr" ? null : item.weight }));
  card.contacts = [...(card.contacts ?? [])];
  card.sources = [...(card.sources ?? [])];
  card.recon = card.recon ?? {};

  if (profile.rejectedWebsites.length) {
    for (const rejected of profile.rejectedWebsites) {
      card.evidence.push(evidenceEntry(
        card, card.evidence.length, "risk",
        `Overture lists ${rejected.host || rejected.url} as a website, but it is a ${rejected.reason} and is not credited as an owned website.`,
        { url: rejected.url, host: rejected.host, reason: rejected.reason },
        "overture_attr", OVERTURE_SOURCE_URL, now, EVIDENCE_TTL_DAYS.listing,
      ));
    }
  }

  // 1) Website inspection: listed owned site, or email-domain candidate.
  const listedWebsite = profile.ownedWebsites[0] ?? null;
  let site = null;
  let siteResult = null;
  let candidate = null;
  let candidateAttempted = false;
  let candidateBlockedRobots = false;
  let discoveredEmails = [];
  let discoveredPhones = [];
  let discoveredProfiles = [];
  let siteObservedAt = now;
  let siteFromCandidate = false;

  const tryInspect = async (url, { isCandidate = false } = {}) => {
    const result = await inspectWebsite(url, ctx);
    if (result.quotaBlocked) return { quotaBlocked: true, result };
    if (isCandidate) candidateAttempted = true;
    const reachable = Boolean(result.site?.reachable);
    const matches = reachable ? verifySiteMatch(result.homeHtml, previous).matched : false;
    const robotsDisallowed = result.site?.robots === "disallowed";
    if (isCandidate && robotsDisallowed) candidateBlockedRobots = true;
    // A listed site is measured as-is; a candidate only counts when verified.
    if (isCandidate && !matches) return { result, matches, accepted: false };
    if (reachable) {
      result.site.matchesBusiness = matches;
      if (matches) result.site.matchEvidence = verifySiteMatch(result.homeHtml, previous).via;
    }
    return { result, matches, accepted: true };
  };

  let acceptedResult = null;
  if (listedWebsite) {
    const outcome = await tryInspect(listedWebsite, { isCandidate: false });
    if (outcome.quotaBlocked) return { card: previous, skipped: true, reason: "quota_reached" };
    acceptedResult = outcome.result;
  }

  // 2) Search (when a keyless/API call is allowed) — needed for candidates too.
  let search = null;
  if (ctx.args.search !== false) {
    search = await tavilySearch(previous, ctx);
  }
  const searchUsed = Boolean(search && !search.disabled && !search.quotaBlocked && !search.error);
  const searchResults = searchUsed ? search.results ?? [] : [];
  const directoryHits = searchResults.filter((r) => isDirectoryHost(hostOf(r.url)));
  const searchProfiles = [];
  for (const result of searchResults) {
    const host = hostOf(result.url);
    const platform = socialPlatformForHost(host);
    if (platform === "other" || platform === "google") continue;
    const profile = socialProfileFromUrl(result.url, result.url, search?.retrievedAt ?? now);
    if (profile && searchProfileMatches(profile, result, previous)) {
      searchProfiles.push({ profile, result });
    }
  }

  // 3) Candidate sites: email-domain first, then search-discovered owned host.
  if (!listedWebsite && !site) {
    const candidateHosts = [];
    for (const domain of profile.emailDomains) candidateHosts.push({ host: domain, url: `https://${domain}`, from: "email_domain" });
    if (searchUsed) {
      for (const result of searchResults) {
        const host = hostOf(result.url);
        if (!host || badWebsiteHostReason(host)) continue;
        if (candidateHosts.some((c) => c.host === host)) continue;
        // Only follow a result whose title/snippet references the business name.
        const hay = `${result.title ?? ""} ${result.content ?? ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "");
        const compactName = name.toLowerCase().replace(/[^a-z0-9]+/g, "");
        const hit = (compactName.length >= 4 && hay.includes(compactName))
          || nameTokens(name).some((t) => t.length >= 4 && hay.includes(t));
        if (hit) candidateHosts.push({ host, url: `https://${host}`, from: "search" });
      }
    }
    for (const item of candidateHosts.slice(0, 2)) {
      const outcome = await tryInspect(item.url, { isCandidate: true });
      if (outcome.quotaBlocked) break;
      if (outcome.accepted && outcome.result.site?.reachable && outcome.matches) {
        acceptedResult = outcome.result;
        siteFromCandidate = true;
        candidate = { ...item, matchedVia: outcome.result.site.matchEvidence ?? [] };
        break;
      }
    }
  }

  let siteCachePath = null;
  if (acceptedResult) {
    site = acceptedResult.site ?? null;
    siteResult = site;
    siteCachePath = acceptedResult.cachePaths?.home ?? null;
    siteObservedAt = site?.checkedAt || now;
    discoveredEmails = acceptedResult.discovered?.emails ?? [];
    discoveredPhones = acceptedResult.discovered?.phones ?? [];
    discoveredProfiles = acceptedResult.discovered?.socialProfiles ?? [];
  }
  const siteIsLive = Boolean(site?.reachable);
  const siteConfirmed = Boolean(siteIsLive && site?.matchesBusiness !== false);
  const siteHost = site ? hostOf(site.finalUrl || site.url) : "";

  // 4) DNS / TLS / RDAP for owned domains (listed site host, confirmed candidate host, or non-free email domain).
  const domainHosts = [];
  const addDomainHost = (host) => {
    const h = String(host ?? "").toLowerCase().replace(/^www\./, "");
    if (!h || !h.includes(".") || badWebsiteHostReason(h)) return;
    if (!domainHosts.includes(h)) domainHosts.push(h);
  };
  if (listedWebsite) addDomainHost(hostOf(listedWebsite));
  if (siteConfirmed) addDomainHost(siteHost);
  for (const domain of profile.emailDomains) addDomainHost(domain);
  const domainInfo = {};
  for (const host of domainHosts.slice(0, 2)) {
    const info = await reconDomain(host, ctx);
    if (info?.quotaBlocked) break;
    domainInfo[host] = info;
  }

  // 5) Wayback history for the primary domain host.
  let wayback = null;
  let waybackHost = "";
  if (ctx.args.wayback !== false) {
    waybackHost = siteConfirmed ? siteHost : (domainHosts[0] ?? "");
    if (waybackHost) {
      wayback = await reconWayback(waybackHost, ctx);
      if (wayback?.quotaBlocked) wayback = null;
    }
  }

  // 5b) Optional mobile PageSpeed sensor for verified live sites.
  let psi = null;
  if (siteConfirmed && (site.finalUrl || site.url)) {
    psi = await fetchPageSpeed(site.finalUrl || site.url, ctx);
    if (psi && (psi.quotaBlocked || psi.disabled)) psi = null;
  }

  // ── persist recon ─────────────────────────────────────────────────────────
  const recon = {
    domain: null,
    site: null,
    archive: null,
    search: null,
    performance: null,
  };

  if (site) {
    recon.site = {
      url: site.url, finalUrl: site.finalUrl, reachable: Boolean(site.reachable),
      status: site.status ?? null, https: Boolean(site.https), ms: site.ms ?? null, kb: site.kb ?? null,
      title: site.title ?? null, viewport: site.viewport ?? null, h1: site.h1 ?? null,
      booking: site.booking ?? null, whatsapp: site.whatsapp ?? null, menu: site.menu ?? null,
      phoneLink: site.phoneLink ?? null, emailsFound: site.emailsFound ?? null,
      socialLinks: site.socialLinks ?? [], technologies: site.technologies ?? [],
      robots: site.robots ?? null, sitemap: site.sitemap ?? null, checkedAt: site.checkedAt,
      contactUrl: site.contactUrl ?? null, contactStatus: site.contactStatus ?? null,
      pagesChecked: site.pagesChecked ?? 0, error: site.error ?? null,
      matchesBusiness: siteConfirmed,
      discoveredVia: siteFromCandidate ? "candidate_email_domain_or_search" : "overture_listing",
      metaDescription: site.metaDescription ?? null,
      canonical: site.canonical ?? null,
      structuredData: site.structuredData ?? [],
      imagesMissingAlt: site.imagesMissingAlt ?? 0,
      bookingForm: Boolean(site.bookingForm),
      contactForm: Boolean(site.contactForm),
      contactFormValidated: Boolean(site.contactFormValidated),
      forms: site.forms ?? null,
      mailtoLink: Boolean(site.mailtoLink),
      ctaText: Boolean(site.ctaText),
      hasClearNextStep: site.hasClearNextStep ?? null,
    };
    if (siteFromCandidate && candidate) {
      recon.site.candidate = { host: candidate.host, url: candidate.url, from: candidate.from, matchedVia: candidate.matchedVia ?? [] };
    }
  }

  const primaryDomain = domainHosts[0] ? domainInfo[domainHosts[0]] : null;
  if (primaryDomain) {
    recon.domain = {
      host: primaryDomain.host,
      dns: primaryDomain.dns ?? null,
      tls: primaryDomain.tls ?? null,
      rdap: primaryDomain.rdap ?? null,
      checkedAt: primaryDomain.checkedAt,
    };
  }
  if (wayback && (wayback.firstSnapshotAt || wayback.error)) {
    recon.archive = {
      firstSnapshotAt: wayback.firstSnapshotAt ?? null,
      lastSnapshotAt: wayback.lastSnapshotAt ?? null,
      snapshotCount: null,
      checkedAt: wayback.checkedAt,
      ...(wayback.error ? { error: wayback.error } : {}),
    };
  }
  if (searchUsed) {
    recon.search = {
      queries: [{
        q: search.query, engine: process.env.TAVILY_API_KEY ? "tavily" : "tavily_keyless",
        resultCount: searchResults.length, retrievedAt: search.retrievedAt,
      }],
      resultUrls: searchResults.map((r) => r.url).filter((u) => /^https?:\/\//i.test(u)),
      directoryHits: directoryHits.map((r) => ({ site: hostOf(r.url), url: r.url, title: r.title || null })),
    };
  }
  if (psi && psi.success) {
    recon.performance = {
      mobilePerformance: psi.score ?? null,
      largestContentfulPaintMs: psi.lcpMs ?? null,
      checkedAt: psi.checkedAt,
      cls: psi.cls ?? null,
      totalBlockingTimeMs: psi.tbtMs ?? null,
    };
  }
  card.recon = recon;

  // ── identity + contacts ───────────────────────────────────────────────────
  const allDiscoveredProfiles = [...discoveredProfiles, ...searchProfiles.map((p) => p.profile)];
  card.identity.socials = mergeSocials(card.identity.socials, allDiscoveredProfiles, siteIsLive ? siteObservedAt : search?.retrievedAt ?? now);
  if (siteFromCandidate && siteConfirmed && !card.identity.website) {
    card.identity.websites = uniqueStrings([...(card.identity.websites ?? []), `https://${siteHost}`]);
    card.identity.website = `https://${siteHost}`;
    card.fingerprint.domainKey = card.fingerprint.domainKey || siteHost;
  }

  const contactAdditions = [];
  const siteSourceUrl = site ? (site.finalUrl || site.url) : null;
  if (siteConfirmed) {
    for (const email of discoveredEmails) {
      contactAdditions.push({
        type: "email", value: email, label: `Published on ${siteHost}`,
        source: "site_fetch", sourceUrl: siteSourceUrl, verified: "observed", confidence: 0.75,
      });
    }
    for (const phone of discoveredPhones) {
      contactAdditions.push({
        type: "phone", value: phone, label: `Published on ${siteHost}`,
        source: "site_fetch", sourceUrl: siteSourceUrl, verified: "observed", confidence: 0.7,
      });
    }
    for (const profileItem of discoveredProfiles) {
      contactAdditions.push({
        type: contactTypesForSocial(profileItem.platform), value: profileItem.url,
        label: `${profileItem.platform} profile${profileItem.handle ? ` (@${profileItem.handle})` : ""} linked from ${siteHost}`,
        source: "site_fetch", sourceUrl: siteSourceUrl, verified: "observed", confidence: 0.6,
      });
    }
  }
  for (const { profile: profileItem, result } of searchProfiles) {
    contactAdditions.push({
      type: contactTypesForSocial(profileItem.platform), value: profileItem.url,
      label: `${profileItem.platform} profile${profileItem.handle ? ` (@${profileItem.handle})` : ""} found in search results`,
      source: "tavily_search", sourceUrl: result.url, verified: "single_source", confidence: 0.4,
    });
  }
  card.contacts = mergeContacts(card.contacts, contactAdditions);

  // ── evidence ──────────────────────────────────────────────────────────────
  const searchChecked = searchUsed;
  const archiveChecked = Boolean(recon.archive && !recon.archive.error);
  const archiveFirst = recon.archive?.firstSnapshotAt ?? null;
  const rdapOk = Boolean(primaryDomain?.rdap?.success);
  const domainChecked = Boolean(primaryDomain && (primaryDomain.dns || primaryDomain.tls || primaryDomain.rdap));
  const socialPlatforms = uniqueStrings((card.identity.socials ?? []).map((s) => s.platform).filter((p) => p && p !== "google" && p !== "other"));
  const finalEmails = uniqueStrings([
    ...profile.emails,
    ...((siteConfirmed ? discoveredEmails : []).filter((e) => profile.emails.includes(e))),
  ]);
  const hasEmail = finalEmails.length > 0;
  const hasPhone = profile.phones.length > 0 || (siteConfirmed && discoveredPhones.length > 0);
  const hasSocial = socialPlatforms.length > 0;
  const emailObservedOnSite = siteConfirmed && discoveredEmails.some((e) => profile.emails.includes(e));
  const emailDomainCandidate = !listedWebsite && !siteConfirmed && profile.emailDomains.length > 0;

  const facts = {
    group, closed: profile.closed, site: siteResult, hasSiteRecord: Boolean(listedWebsite || siteConfirmed),
    searchChecked, searchResultCount: searchResults.length, directoryHitCount: directoryHits.length,
    archiveChecked, archiveFirstSnapshotAt: archiveFirst,
    hasEmail, hasPhone, hasSocial, socialPlatformCount: socialPlatforms.length,
    candidateAttempted, candidateBlockedRobots,
    domainChecked, rdapOk, emailObservedOnSite,
  };
  const computed = computeScores(facts);
  const gapComponents = computed.gapComponents;

  // ── findings: independent observations that can coexist ────────────────────
  const findings = [];
  const addFinding = (input) => {
    const observedIso = iso(new Date(input.observedAt || now));
    const expiresAt = input.ttlDays ? iso(new Date(Date.parse(observedIso) + input.ttlDays * DAY_MS)) : null;
    findings.push({
      id: "fd_" + shortHash(card.id, findings.length, input.code).slice(0, 10),
      code: input.code,
      category: input.category,
      title: input.title,
      severity: input.severity,
      confidence: Math.max(0, Math.min(1, Number(input.confidence) || 0.7)),
      claim: input.claim,
      plainImpact: input.plainImpact,
      impact: Math.max(0, Math.min(100, Math.round(Number(input.impact) || 0))),
      method: input.method,
      sourceUrl: input.sourceUrl || null,
      observedAt: observedIso,
      expiresAt,
      ...(input.value !== undefined ? { value: input.value } : {}),
    });
  };
  const liveSite = Boolean(siteConfirmed && site?.reachable && site?.matchesBusiness !== false);
  const openSiteUrl = site ? (site.finalUrl || site.url) : (profile.emailDomains[0] ? `https://${profile.emailDomains[0]}` : OVERTURE_SOURCE_URL);
  if (!profile.closed) {
    if (!listedWebsite && !siteConfirmed) {
      const checks = ["Overture records no website"];
      if (candidateAttempted && !candidateBlockedRobots) checks.push("candidate did not confirm a live matching site");
      if (searchChecked) checks.push("web search returned no matching official site");
      addFinding({
        code: "no_website", category: "conversion", title: "No website found yet", severity: "blocker", confidence: 0.85,
        claim: `No live website was found for ${name}: ${checks.join("; ")}.`,
        plainImpact: "Customers searching for the business cannot find a website that turns interest into enquiries or sales.",
        impact: 50, method: "site_fetch", sourceUrl: openSiteUrl, observedAt: now, ttlDays: EVIDENCE_TTL_DAYS.site,
        value: { checks, candidateBlockedRobots },
      });
    } else if (listedWebsite && !siteConfirmed && !computed.robotsDisallowed && site && !site.reachable && site.status != null && ![401, 403, 429, 451].includes(site.status)) {
      addFinding({
        code: "website_unreachable", category: "reachability", title: "Website did not load", severity: "blocker", confidence: 0.85,
        claim: `The listed website ${site.url} returned HTTP ${site.status} during the check.`,
        plainImpact: "Visitors looking for the business hit a dead end instead of seeing what it offers.",
        impact: 45, method: "site_fetch", sourceUrl: site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        value: { status: site.status },
      });
    } else if (listedWebsite && site && site.reachable && site.matchesBusiness === false) {
      addFinding({
        code: "not_verified_business_site", category: "trust", title: "Listed website may not match the business", severity: "high", confidence: 0.7,
        claim: `The website ${site.finalUrl || site.url} loads but does not mention the business name, phone or email.`,
        plainImpact: "The website listed for the business may be sending customers somewhere unrelated.",
        impact: 25, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
      });
    }
    if (liveSite) {
      if (site.https === false) {
        addFinding({
          code: "site_not_secure", category: "trust", title: "Shows a “Not secure” warning", severity: "high", confidence: 0.95,
          claim: `The website loads over plain HTTP without HTTPS at ${site.finalUrl || site.url}.`,
          plainImpact: "Browsers warn visitors that the site is not secure, which can cost trust and enquiries.",
          impact: 30, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      }
      if (site.viewport === false) {
        addFinding({
          code: "not_mobile_friendly", category: "mobile", title: "Hard to use on a phone", severity: "high", confidence: 0.95,
          claim: "The homepage has no mobile viewport meta tag.",
          plainImpact: "The site is hard to read and use on phones, where most local customers browse.",
          impact: 35, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      }
      if (site.hasClearNextStep === false) {
        addFinding({
          code: "no_clear_next_step", category: "conversion", title: "No clear next step for visitors", severity: "high", confidence: 0.75,
          claim: `No booking flow, contact form, phone/email link, WhatsApp link or clear call-to-action was detected across ${site.pagesChecked ?? 1} page(s).`,
          plainImpact: "Visitors cannot see how to call, message, book or buy, so many leave without enquiring.",
          impact: 35, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      }
      if (!(site.booking || site.bookingForm || site.whatsapp) && ["salon", "dental", "restaurant", "healthcare"].includes(group)) {
        addFinding({
          code: "no_booking_path", category: "conversion", title: "No online booking path", severity: "medium", confidence: 0.7,
          claim: "No booking platform link or booking form was detected on the checked pages.",
          plainImpact: "Clients have to call or message instead of booking straight from the site.",
          impact: 20, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      }
      if (site.contactForm !== true) {
        addFinding({
          code: "no_contact_form", category: "conversion", title: "No enquiry form", severity: "medium", confidence: 0.65,
          claim: `No contact or enquiry form was detected across ${site.pagesChecked ?? 1} page(s).`,
          plainImpact: "Visitors who prefer not to call have no easy form to ask a question or request a quote.",
          impact: 15, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      } else if (site.contactFormValidated !== true) {
        addFinding({
          code: "weak_form_validation", category: "conversion", title: "Enquiry form needs basic checks", severity: "medium", confidence: 0.6,
          claim: "A contact form was detected, but required/validated fields (email or phone) were not found in the form markup.",
          plainImpact: "Enquiries can arrive incomplete or fail to send because the form has no basic checks.",
          impact: 15, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      }
      if (!site.title) {
        addFinding({
          code: "missing_page_title", category: "discovery", title: "Homepage has no page title", severity: "medium", confidence: 0.9,
          claim: "The homepage has no HTML title element.",
          plainImpact: "Search results have nothing clear to show, so fewer people click through to the business.",
          impact: 15, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      }
      if (!site.metaDescription) {
        addFinding({
          code: "missing_seo_description", category: "discovery", title: "Search listing is likely thin", severity: "medium", confidence: 0.85,
          claim: "The homepage has no meta description.",
          plainImpact: "Google has to guess what the business offers under its name, which lowers clicks.",
          impact: 12, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      }
      if (site.h1 === 0) {
        addFinding({
          code: "missing_h1", category: "discovery", title: "No clear main heading", severity: "low", confidence: 0.8,
          claim: "The homepage has no H1 heading.",
          plainImpact: "Visitors and search engines get a weaker idea of what the business offers.",
          impact: 5, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      }
      if (!site.structuredData?.length) {
        addFinding({
          code: "no_structured_data", category: "discovery", title: "No rich business details for search", severity: "low", confidence: 0.8,
          claim: "No JSON-LD structured data was detected on the homepage.",
          plainImpact: "Search engines may not show rich details like location, hours or services.",
          impact: 5, method: "site_fetch", sourceUrl: site.finalUrl || site.url, observedAt: siteObservedAt, ttlDays: EVIDENCE_TTL_DAYS.site,
        });
      }
      if (searchUsed && siteHost) {
        const ownedInSearch = searchResults.some((r) => {
          const h = hostOf(r.url);
          return h === siteHost || h.endsWith("." + siteHost) || siteHost.endsWith("." + h);
        });
        if (!ownedInSearch) {
          addFinding({
            code: "search_visibility_weak", category: "discovery", title: "Own site missing from top search results", severity: "medium", confidence: 0.55,
            claim: `In a top-5 web search for "${search.query}", the business's own site (${siteHost}) did not appear.`,
            plainImpact: "People searching for the business may find directories or competitors before the official site.",
            impact: 18, method: "tavily_search", sourceUrl: searchResults[0]?.url || "https://api.tavily.com/search", observedAt: search.retrievedAt, ttlDays: EVIDENCE_TTL_DAYS.search,
            value: { query: search.query, resultUrls: searchResults.map((r) => r.url).slice(0, 5) },
          });
        }
      }
    }
    if (psi && psi.success && typeof psi.score === "number" && psi.score < 70) {
      const slow = psi.score < 50;
      addFinding({
        code: "slow_site", category: "performance", title: slow ? "Slow on mobile" : "Could be faster on mobile", severity: slow ? "high" : "medium", confidence: 0.8,
        claim: `PageSpeed mobile performance score ${psi.score}/100${typeof psi.lcpMs === "number" ? `, largest content paint ${psi.lcpMs}ms` : ""}.`,
        plainImpact: "The site is slow on mobile, and visitors often leave before it finishes loading.",
        impact: slow ? 30 : 18, method: "pagespeed", sourceUrl: site?.finalUrl || site?.url || openSiteUrl, observedAt: psi.checkedAt, ttlDays: 14,
        value: { score: psi.score, lcpMs: psi.lcpMs ?? null, cls: psi.cls ?? null, tbtMs: psi.tbtMs ?? null },
      });
    }
    const rdapExpiry = primaryDomain?.rdap?.expiresAt;
    if (rdapExpiry && Number.isFinite(Date.parse(rdapExpiry))) {
      const daysLeft = Math.floor((Date.parse(rdapExpiry) - Date.now()) / DAY_MS);
      if (daysLeft < 30) {
        addFinding({
          code: "domain_expiry_risk", category: "trust", title: "Website address may lapse", severity: "high", confidence: 0.95,
          claim: daysLeft < 0 ? `RDAP shows the domain expired on ${rdapExpiry.slice(0, 10)}.` : `RDAP shows the domain expires on ${rdapExpiry.slice(0, 10)} (${daysLeft} day(s) away).`,
          plainImpact: "If the domain lapses, the website and business email could go offline.",
          impact: 30, method: "rdap", sourceUrl: primaryDomain.rdap.url, observedAt: primaryDomain.checkedAt, ttlDays: EVIDENCE_TTL_DAYS.rdap,
          value: { expiresAt: rdapExpiry, daysLeft },
        });
      }
    }
  }
  const severityRank = { blocker: 0, high: 1, medium: 2, low: 3 };
  findings.sort((a, b) => (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9) || b.impact - a.impact);
  card.findings = findings;
  const websiteQuality = liveSite ? computeWebsiteQuality(findings, { psi: psi && psi.success ? psi : null }) : null;

  const addEv = (kind, claim, value, method, sourceUrl, observedAt, ttlDays, weight = null) => {
    card.evidence.push(evidenceEntry(card, card.evidence.length, kind, claim, value, method, sourceUrl, observedAt, ttlDays, weight));
  };

  // site evidence
  if (site && site.robots === "disallowed") {
    addEv("risk", `The listed website ${site.url} could not be checked because robots.txt disallows automated access. No site gaps were scored.`,
      { url: site.url, robots: "disallowed" }, "site_fetch", site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site);
  } else if (site && siteIsLive && !siteConfirmed) {
    addEv("risk", `Website ${siteHost} responds with HTTP ${site.status}, but the page does not mention ${name}, its listed phone or its listed email. It was not counted as the business's own site.`,
      { url: site.finalUrl || site.url, status: site.status, title: site.title ?? null },
      "site_fetch", site.finalUrl || site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site);
  } else if (siteConfirmed) {
    const bits = [
      `Live website ${siteHost} responded with HTTP ${site.status}`,
      site.https ? "served over HTTPS" : "served over plain HTTP",
      site.viewport === false ? "without a mobile viewport meta tag" : "with a mobile viewport meta tag",
      site.booking || site.whatsapp ? "with a booking or WhatsApp action" : "without a detected booking or WhatsApp action",
      site.title ? "with a page title" : "without a page title",
      site.h1 === 0 ? "and no H1 heading" : "and an H1 heading",
    ];
    addEv("presence", bits.join(", ") + ".",
      { url: site.finalUrl || site.url, status: site.status, https: site.https, viewport: site.viewport, booking: site.booking, whatsapp: site.whatsapp, h1: site.h1, title: site.title ?? null, technologies: site.technologies ?? [], pagesChecked: site.pagesChecked ?? 0, fromCandidate: siteFromCandidate },
      "site_fetch", site.finalUrl || site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site);
    if (!site.https) {
      addEv("gap", `The live website loads over plain HTTP; no HTTPS was observed at ${site.finalUrl || site.url}.`,
        { finalUrl: site.finalUrl || site.url }, "site_fetch", site.finalUrl || site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site, gapComponents.noHttps);
    }
    if (site.viewport === false) {
      addEv("gap", "The homepage has no viewport meta tag, so it renders at desktop width on mobile phones.",
        { viewport: false }, "site_fetch", site.finalUrl || site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site, gapComponents.noMobileViewport);
    }
    if (!(site.booking || site.whatsapp)) {
      addEv("gap", "No booking flow or WhatsApp action was detected on the homepage or its contact page.",
        { booking: false, whatsapp: false, pagesChecked: site.pagesChecked ?? 0 }, "site_fetch", site.finalUrl || site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site, gapComponents.noBookingOrWhatsApp);
    }
    if (!site.title) {
      addEv("gap", "The homepage has no HTML <title> element.", { title: null }, "site_fetch", site.finalUrl || site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site, gapComponents.noTitle);
    }
    if (site.h1 === 0) {
      addEv("gap", "The homepage has no H1 heading.", { h1: 0 }, "site_fetch", site.finalUrl || site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site, gapComponents.noH1);
    }
    if (discoveredEmails.length) {
      addEv("contact", `Published email address${discoveredEmails.length > 1 ? "es" : ""} found on ${siteHost}: ${discoveredEmails.join(", ")}.`,
        discoveredEmails, "site_fetch", siteSourceUrl, siteObservedAt, EVIDENCE_TTL_DAYS.site);
    }
    if (discoveredPhones.length) {
      addEv("contact", `Published phone number${discoveredPhones.length > 1 ? "s" : ""} found on ${siteHost}.`,
        discoveredPhones, "site_fetch", siteSourceUrl, siteObservedAt, EVIDENCE_TTL_DAYS.site);
    }
    if (discoveredProfiles.length) {
      addEv("reach", `${siteHost} links to ${discoveredProfiles.length} social profile${discoveredProfiles.length > 1 ? "s" : ""}: ${uniqueStrings(discoveredProfiles.map((p) => p.platform)).join(", ")}.`,
        discoveredProfiles.map((p) => p.url), "site_fetch", siteSourceUrl, siteObservedAt, EVIDENCE_TTL_DAYS.site);
    }
  } else if (site && !siteIsLive && site.robots !== "disallowed") {
    const botBlocked = [401, 403, 429, 451].includes(site.status);
    if (botBlocked) {
      addEv("risk", `The listed website ${site.url} returned HTTP ${site.status}, which may be bot protection rather than a broken site. It was not scored as a gap; verify in a browser.`,
        { url: site.url, status: site.status }, "site_fetch", site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site);
    } else {
      const detail = site.status == null ? (site.error || "no response") : site.error === "non_html" ? `a non-HTML response (HTTP ${site.status})` : `HTTP ${site.status}`;
      addEv("gap", `The listed website ${site.url} did not verify as a live HTML page during the check (${detail}).`,
        { url: site.url, status: site.status ?? null, error: site.error ?? null },
        "site_fetch", site.url, siteObservedAt, EVIDENCE_TTL_DAYS.site, gapComponents.websiteUnreachable);
    }
  }

  // no-website evidence (only when no owned site is listed and candidate/search checks did not confirm one)
  if (!listedWebsite && !siteConfirmed && !profile.closed) {
    const checks = ["Overture records no website"];
    if (candidateAttempted && !candidateBlockedRobots) checks.push("email-domain or search candidate did not confirm a live matching site");
    if (candidateBlockedRobots) checks.push("a candidate domain blocks automated access via robots.txt and was not checked");
    if (searchChecked) checks.push("web search returned no matching official website");
    const blocked = candidateBlockedRobots;
    addEv("gap", `No live website found for ${name}: ${checks.join("; ")}.`,
      { candidateAttempted, candidateBlockedRobots, searchChecked, emailDomains: profile.emailDomains },
      "site_fetch", profile.emailDomains[0] ? `https://${profile.emailDomains[0]}` : (searchResults[0]?.url ?? OVERTURE_SOURCE_URL),
      now, EVIDENCE_TTL_DAYS.site, gapComponents.noWebsiteFound);
  }

  // DNS / TLS / RDAP evidence
  for (const host of domainHosts.slice(0, 2)) {
    const info = domainInfo[host];
    if (!info) continue;
    const dns = info.dns;
    if (dns) {
      const parts = [];
      if (dns.a?.length) parts.push(`${dns.a.length} A record(s)`);
      if (dns.mx?.length) parts.push(`${dns.mx.length} MX record(s)`);
      if (dns.spf) parts.push("SPF published");
      if (dns.dmarc) parts.push("DMARC published");
      if (dns.dkimFound) parts.push("DKIM selector found");
      addEv("trust", `DNS for ${host}: ${parts.length ? parts.join(", ") : "no A, MX or mail-authentication records observed"}.`,
        { host, a: dns.a ?? [], mx: dns.mx ?? [], spf: dns.spf ?? null, dmarc: dns.dmarc ?? null, dkimFound: dns.dkimFound ?? null },
        "dns", `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=A`, info.checkedAt, EVIDENCE_TTL_DAYS.domain);
    }
    if (info.tls) {
      addEv("trust", `TLS certificate for ${host} is valid until ${info.tls.validTo} (issuer: ${info.tls.issuer || "not reported"}).`,
        info.tls, "dns", `https://${host}/`, info.checkedAt, EVIDENCE_TTL_DAYS.domain);
    }
    const rdap = info.rdap;
    if (rdap?.success) {
      const bits = [];
      if (rdap.registeredAt) bits.push(`registered ${rdap.registeredAt.slice(0, 10)}`);
      if (rdap.expiresAt) bits.push(`expires ${rdap.expiresAt.slice(0, 10)}`);
      if (rdap.registrar) bits.push(`registrar ${rdap.registrar}`);
      addEv("trust", `Registration data (RDAP) for ${host}: ${bits.length ? bits.join(", ") : "no dates reported"}.`,
        { host, registeredAt: rdap.registeredAt ?? null, expiresAt: rdap.expiresAt ?? null, registrar: rdap.registrar ?? null, statuses: rdap.statuses ?? [], nameservers: rdap.nameservers ?? [] },
        "rdap", rdap.url, info.checkedAt, EVIDENCE_TTL_DAYS.rdap);
      if (rdap.expiresAt && Number.isFinite(Date.parse(rdap.expiresAt))) {
        const daysLeft = Math.floor((Date.parse(rdap.expiresAt) - Date.now()) / DAY_MS);
        if (daysLeft < 30) {
          addEv("risk", daysLeft < 0
            ? `RDAP shows the domain registration for ${host} expired on ${rdap.expiresAt.slice(0, 10)}; it may be in a grace period and the site could go offline.`
            : `RDAP shows the domain registration for ${host} expires on ${rdap.expiresAt.slice(0, 10)} (${daysLeft} day(s) away).`,
            { host, expiresAt: rdap.expiresAt, daysLeft }, "rdap", rdap.url, info.checkedAt, EVIDENCE_TTL_DAYS.rdap);
        }
      }
    } else if (rdap && rdap.error) {
      addEv("risk", `RDAP registration lookup for ${host} did not return data (${rdap.error}).`,
        { host, error: rdap.error }, "rdap", rdap.url || null, info.checkedAt, EVIDENCE_TTL_DAYS.rdap);
    }
  }

  // Wayback evidence
  if (wayback && archiveChecked) {
    if (wayback.firstSnapshotAt) {
      addEv("reach", `Wayback Machine has archived ${waybackHost} since ${wayback.firstSnapshotAt.slice(0, 10)}${wayback.lastSnapshotAt && wayback.lastSnapshotAt !== wayback.firstSnapshotAt ? ` (latest snapshot ${wayback.lastSnapshotAt.slice(0, 10)})` : ""}.`,
        { host: waybackHost, firstSnapshotAt: wayback.firstSnapshotAt, lastSnapshotAt: wayback.lastSnapshotAt ?? wayback.firstSnapshotAt },
        "wayback", `https://web.archive.org/web/*/${waybackHost}`, wayback.checkedAt, EVIDENCE_TTL_DAYS.wayback);
    } else {
      addEv("reach", `No WayBack Machine snapshot with HTTP 200 was found for ${waybackHost}.`,
        { host: waybackHost, firstSnapshotAt: null }, "wayback", `https://web.archive.org/web/*/${waybackHost}`, wayback.checkedAt, EVIDENCE_TTL_DAYS.wayback);
    }
  }

  // Search evidence
  if (searchUsed) {
    addEv("reach", `Web search for "${search.query}" returned ${searchResults.length} result(s), including ${directoryHits.length} directory listing(s).`,
      { query: search.query, resultUrls: searchResults.map((r) => r.url), directoryHits: directoryHits.map((r) => r.url) },
      "tavily_search", "https://api.tavily.com/search", search.retrievedAt, EVIDENCE_TTL_DAYS.search);
    if (directoryHits.length) {
      addEv("reach", `Directory listings found in search: ${uniqueStrings(directoryHits.map((r) => hostOf(r.url))).join(", ")}.`,
        directoryHits.map((r) => r.url), "tavily_search", directoryHits[0].url, search.retrievedAt, EVIDENCE_TTL_DAYS.search);
    }
    if (searchProfiles.length) {
      addEv("reach", `Search results include matching social profile(s): ${uniqueStrings(searchProfiles.map((p) => p.profile.platform)).join(", ")}.`,
        searchProfiles.map((p) => p.profile.url), "tavily_search", searchProfiles[0].result.url, search.retrievedAt, EVIDENCE_TTL_DAYS.search);
    }
  } else if (search && search.error) {
    addEv("risk", `Web search was attempted but failed (${search.error}); search presence was not scored this run.`,
      { query: search.query, error: search.error, status: search.status ?? null }, "tavily_search", "https://api.tavily.com/search", search.retrievedAt || now, null);
  }
  if (search && search.quotaBlocked) {
    // no search evidence; reach notes already say search was not checked
  }

  // sources provenance
  const addSource = (entry) => {
    if (card.sources.some((s) => s.source === entry.source && (s.sourceId ?? "") === (entry.sourceId ?? "") && (s.url ?? "") === (entry.url ?? "") && s.retrievedAt === entry.retrievedAt)) return;
    card.sources.push(entry);
  };
  if (siteResult) {
    addSource(sourceEntry(card, "site_fetch", {
      sourceId: hostOf(siteResult.finalUrl || siteResult.url),
      url: siteResult.finalUrl || siteResult.url || null,
      retrievedAt: siteObservedAt,
      fields: ["recon.site", "scores", "evidence", "contacts"],
      snapshotPath: siteCachePath,
    }));
  }
  for (const host of domainHosts.slice(0, 2)) {
    const info = domainInfo[host];
    if (!info) continue;
    addSource(sourceEntry(card, "dns", {
      sourceId: host, url: `https://${host}/`, retrievedAt: info.checkedAt,
      fields: ["recon.domain.dns", "recon.domain.tls"], snapshotPath: info.cachePath ?? null,
    }));
    if (info.rdap?.success || info.rdap?.error) {
      addSource(sourceEntry(card, "rdap", {
        sourceId: host, url: info.rdap.url ?? null, retrievedAt: info.checkedAt,
        fields: ["recon.domain.rdap"], snapshotPath: info.cachePath ?? null,
      }));
    }
  }
  if (wayback && archiveChecked) {
    addSource(sourceEntry(card, "wayback", {
      sourceId: waybackHost, url: `https://web.archive.org/web/*/${waybackHost}`,
      retrievedAt: wayback.checkedAt, fields: ["recon.archive", "evidence"], snapshotPath: wayback.cachePath ?? null,
    }));
  }
  if (searchUsed) {
    addSource(sourceEntry(card, "tavily", {
      sourceId: null, url: "https://api.tavily.com/search", retrievedAt: search.retrievedAt,
      fields: ["recon.search", "evidence"], snapshotPath: search.cachePath ?? null,
    }));
  }

  // ── scores + narrative ────────────────────────────────────────────────────
  const gapScore = computed.scores.gap.score;
  const narrative = buildNarrative({
    name, group, area, closed: profile.closed, site: siteResult, hasSiteRecord: Boolean(listedWebsite || siteConfirmed),
    liveWebsite: computed.liveWebsite, robotsDisallowed: computed.robotsDisallowed,
    gapComponents, gapScore, hasEmail, hasPhone, socialPlatforms,
    whatsappLink: Boolean(siteConfirmed && site?.whatsapp) || profile.hasWhatsApp,
    candidateAttempted, candidateBlockedRobots, searchChecked,
  });

  // Social reach metrics are intentionally never measured from scraping.
  computed.scores.reach.metrics = {
    instagramFollowers: null, facebookFollowers: null, tiktokFollowers: null, youtubeSubscribers: null,
    reviewCount: null, rating: null, lastPostAt: null, directoryListingCount: directoryHits.length || null,
  };

  // Deal value (public proxies) and expected-value priority. Kept separate from
  // fit/gap so the Desk can show both ability to invest and likelihood to act.
  const valueEmailDomains = uniqueStrings([
    ...profile.emailDomains,
    ...(siteConfirmed ? discoveredEmails : [])
      .map((email) => String(email).slice(String(email).lastIndexOf("@") + 1))
      .filter((domain) => domain && !FREE_EMAIL_DOMAINS.has(domain)),
  ]);
  const valueBlock = computeValue({
    group, closed: profile.closed, area,
    liveWebsite: computed.liveWebsite,
    bookingOrWhatsApp: Boolean(siteConfirmed && (site?.booking || site?.whatsapp)),
    customDomainEmail: valueEmailDomains.length > 0,
    emails: uniqueStrings([...finalEmails, ...(siteConfirmed ? discoveredEmails : [])]),
    observedEmailOnSite: emailObservedOnSite,
    hasPhone,
    socialPlatformCount: socialPlatforms.length,
    rdapRegisteredAt: primaryDomain?.rdap?.registeredAt ?? null,
    archiveFirstSnapshotAt: archiveFirst,
  });
  computed.scores.value = valueBlock;
  if (websiteQuality) computed.scores.website = websiteQuality;
  const priority = computePriority({
    valueScore: valueBlock.score,
    fitScore: computed.scores.fit.score,
    gapScore: computed.scores.gap.score,
    confidence: computed.scores.confidence,
    closed: profile.closed,
  });
  const allFinalEmails = uniqueStrings([...finalEmails, ...(siteConfirmed ? discoveredEmails : [])]);
  const contactQuality = computeContactQuality({
    emails: allFinalEmails,
    emailObservedOnSite: siteConfirmed && discoveredEmails.length > 0,
    hasPhone,
    hasSocial: socialPlatforms.length > 0,
    hasWhatsApp: Boolean(profile.hasWhatsApp || (siteConfirmed && site?.whatsapp)),
  });
  const opportunity = computeOpportunity({
    valueScore: valueBlock.score,
    fitScore: computed.scores.fit.score,
    gapScore: computed.scores.gap.score,
    confidence: computed.scores.confidence,
    websiteQuality: websiteQuality?.score ?? null,
    liveWebsite: computed.liveWebsite,
    hasEmail: allFinalEmails.length > 0,
    hasPhone,
    hasSocial: socialPlatforms.length > 0,
    contactQuality: contactQuality.score,
    closed: profile.closed,
  });
  const allFinalPhones = uniqueStrings([...profile.phones, ...(siteConfirmed ? discoveredPhones : [])]);
  const accountFit = computeAccountFit({
    group, closed: profile.closed, area,
    hasWebsite: Boolean(listedWebsite || siteConfirmed),
    liveWebsite: computed.liveWebsite,
    bookingOrWhatsApp: Boolean(siteConfirmed && (site?.booking || site?.whatsapp)),
    customDomainEmail: valueEmailDomains.length > 0,
    emails: allFinalEmails,
    hasPhone,
    phoneCount: allFinalPhones.length,
    emailCount: allFinalEmails.length,
    socialPlatformCount: socialPlatforms.length,
    rdapRegisteredAt: primaryDomain?.rdap?.registeredAt ?? null,
    archiveFirstSnapshotAt: archiveFirst,
  });

  let recommendation = narrative.recommendation;
  if (findings.length) {
    const plainTop = findings.slice(0, 3).map((f) => f.plainImpact).filter(Boolean).join(" ");
    const findingsOffer = chooseOfferFromFindings(findings, {
      hasSiteRecord: Boolean(listedWebsite || siteConfirmed),
      liveWebsite: computed.liveWebsite,
    });
    const offer = findingsOffer && findingsOffer !== "other" ? findingsOffer : recommendation.offer;
    recommendation = {
      offer,
      channel: recommendation.channel,
      rationale: [plainTop, recommendation.rationale].filter(Boolean).join(" "),
    };
  }

  card.scores = computed.scores;
  card.priority = priority;
  card.opportunity = opportunity;
  card.accountFit = accountFit;
  card.contactQuality = contactQuality;
  card.recommendation = recommendation;
  card.summary = narrative.summary + (websiteQuality ? ` Website quality ${websiteQuality.score}/100.` : "");
  card.status = "screened";
  card.updatedAt = now;
  card.generatedAt = previous.generatedAt || now;

  return {
    card,
    meta: {
      id: previous.id, name, group,
      listedWebsite, siteHost, siteConfirmed, siteFromCandidate,
      candidateAttempted, candidateBlockedRobots, searchChecked, archiveChecked, rdapOk,
      scores: {
        presence: card.scores.presence.score, reach: card.scores.reach.score, gap: card.scores.gap.score,
        fit: card.scores.fit.score, value: card.scores.value.score, priority: card.priority.score,
        opportunity: card.opportunity.score,
        accountFit: card.accountFit.score, accountTier: card.accountFit.tier,
        contactQuality: card.contactQuality.score, contactLabel: card.contactQuality.label,
        website: websiteQuality?.score ?? null,
        confidence: card.scores.confidence,
      },
      findings: findings.length,
      offer: card.recommendation?.offer ?? null, channel: card.recommendation?.channel ?? null,
      summary: card.summary,
    },
  };
}

// ── filesystem + CLI ────────────────────────────────────────────────────────
export function parseArgs(argv) {
  const args = {
    outDir: join(HERE, "out"), input: null, only: [], categories: [], limit: 5, dailyCap: 30,
    search: true, wayback: true, psi: true, refresh: false, pauseMs: 400, help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value == null || value.startsWith("--")) throw new Error(`missing value for ${token}`);
      i += 1;
      return value;
    };
    if (token === "--help" || token === "-h") args.help = true;
    else if (token === "--out-dir") args.outDir = resolvePath(next());
    else if (token === "--input") args.input = resolvePath(next());
    else if (token === "--only") args.only = next().split(",").map((s) => s.trim()).filter(Boolean);
    else if (token === "--category") args.categories = next().split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    else if (token === "--limit") args.limit = Math.max(1, Number(next()) || 1);
    else if (token === "--daily-cap") args.dailyCap = Math.max(0, Number(next()) || 0);
    else if (token === "--no-search") args.search = false;
    else if (token === "--no-wayback") args.wayback = false;
    else if (token === "--no-psi") args.psi = false;
    else if (token === "--refresh") args.refresh = true;
    else if (token === "--pause-ms") args.pauseMs = Math.max(0, Number(next()) || 0);
    else throw new Error(`unknown argument: ${token}`);
  }
  return args;
}

export async function loadCards(inputPath) {
  const compressed = await readFile(inputPath);
  const text = gunzipSync(compressed).toString("utf8");
  const cards = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    cards.push(JSON.parse(line));
  }
  return cards;
}

export function serialiseCards(cards) {
  return gzipSync(Buffer.from(cards.map((c) => JSON.stringify(c)).join("\n") + "\n", "utf8"));
}

export async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return fallback;
  }
}

export async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2) + "\n", "utf8");
}

async function newestCardsFile(outDir) {
  let entries = [];
  try {
    entries = await readdir(outDir);
  } catch {
    return null;
  }
  const names = entries.filter((n) => /^recon-cards-.*\.jsonl\.gz$/.test(n));
  let best = null;
  for (const name of names) {
    const full = join(outDir, name);
    const info = await stat(full);
    if (!best || info.mtimeMs > best.mtimeMs) best = { full, mtimeMs: info.mtimeMs, name };
  }
  return best?.full ?? null;
}

export function selectCandidates(cards, { args, index, state }) {
  const processed = state?.cards ?? {};
  const skipProcessed = (card) => !args.refresh && Boolean(processed[card.id]?.lastRunAt);
  if (args.only.length) {
    const wanted = new Set(args.only);
    return cards.filter((c) => wanted.has(c.id)).map((card) => ({ card, profile: evaluateCard(card, index), rank: null }));
  }
  return rankEligible(cards, index, { categories: args.categories }).filter((entry) => !skipProcessed(entry.card));
}

export function stateEntry(meta, batchName, at = iso()) {
  return {
    lastRunAt: at,
    batch: batchName,
    group: meta.group,
    hasSite: meta.siteConfirmed,
    accountTier: meta.scores?.accountTier ?? null,
    scores: meta.scores,
    offer: meta.offer,
    channel: meta.channel,
  };
}

const HELP = `MEDYSPACE recon worker — passive enrichment for base Recon Cards

Options:
  --limit N          max cards this run (default 5)
  --daily-cap N      max cards per UTC day across runs (default 30)
  --only id[,id]     process specific card id(s), bypassing eligibility ranking
  --category a,b     restrict to category groups (dental,healthcare,professional,property,education,industrial,hospitality,automotive,creative,salon,hardware,pharmacy,restaurant,other)
  --input PATH       base cards JSONL.GZ (default: newest recon-cards-*.jsonl.gz in --out-dir)
  --out-dir PATH     output directory (default tools/recon/out)
  --no-search        skip Tavily search this run
  --no-wayback       skip Wayback CDX this run
  --no-psi           skip PageSpeed Insights this run
  --refresh          re-process cards already in recon-state.json
  --pause-ms N       delay between cards in ms (default 400)
  -h, --help         show this help
`;

export async function runWorker(argv = process.argv.slice(2), { log = console.log, error = console.error } = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    error(String(e.message || e));
    return 2;
  }
  if (args.help) {
    log(HELP);
    return 0;
  }
  await mkdir(join(args.outDir, "batches"), { recursive: true });
  const inputPath = args.input ?? await newestCardsFile(args.outDir);
  if (!inputPath) {
    error("No input cards found. Run build_cards.py first or pass --input.");
    return 2;
  }
  const cards = await loadCards(inputPath);
  const index = buildCardIndex(cards);
  const statePath = join(args.outDir, "recon-state.json");
  const quotaPath = join(args.outDir, "recon-quota.json");
  const state = await readJson(statePath, { version: 1, cards: {} });
  const quota = new Quota(quotaPath, { dailyCap: args.dailyCap });
  await quota.load();
  quota.dailyCap = args.dailyCap;

  const candidates = selectCandidates(cards, { args, index, state });
  const capacity = Math.min(args.limit, quota.cardsLeft());
  if (!candidates.length) {
    log(`No eligible cards to process (${cards.length} cards read from ${inputPath}).`);
    return 0;
  }
  if (capacity <= 0) {
    log(`Daily card cap reached (${quota.data.cards}/${args.dailyCap} today). Nothing processed.`);
    return 0;
  }
  const plan = candidates.slice(0, capacity);
  log(`Input: ${inputPath} (${cards.length} cards)`);
  log(`Selected: ${plan.length} of ${candidates.length} eligible (daily cap ${quota.data.cards}/${args.dailyCap} used, limit ${args.limit})`);

  const cache = new ReconCache(join(args.outDir, "cache"), { refresh: false });
  const ctx = {
    cache, quota, args,
    timeouts: { robots: 8000, site: 15000 },
  };
  const stamp = iso().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z").replace("T", "-");
  const batchName = `recon-${stamp}.jsonl.gz`;
  const batchPath = join(args.outDir, "batches", batchName);
  const enriched = [];
  let failures = 0;

  for (let i = 0; i < plan.length; i += 1) {
    const { card } = plan[i];
    const started = Date.now();
    try {
      const outcome = await enrichCard(card, ctx, index);
      if (outcome.skipped) {
        log(`- ${card.id} skipped (${outcome.reason})`);
        continue;
      }
      enriched.push(outcome.card);
      state.version = 1;
      state.updatedAt = iso();
      state.cards = state.cards ?? {};
      state.cards[card.id] = stateEntry(outcome.meta, batchName, state.updatedAt);
      await quota.recordCard();
      await writeJson(statePath, state);
      const m = outcome.meta;
      log(`✓ ${m.id} ${m.name} [${m.group}] O${m.scores.opportunity ?? "-"} P${m.scores.presence} R${m.scores.reach} G${m.scores.gap} F${m.scores.fit} V${m.scores.value} #${m.scores.priority} C${m.scores.confidence} → ${m.offer}/${m.channel} (${Date.now() - started}ms)`);
    } catch (e) {
      failures += 1;
      error(`✗ ${card.id} ${card.identity?.name ?? ""}: ${e?.message || e}`);
    }
    if (i < plan.length - 1 && args.pauseMs > 0) await sleep(args.pauseMs);
  }

  if (enriched.length) {
    await mkdir(dirname(batchPath), { recursive: true });
    await writeFile(batchPath, serialiseCards(enriched));
    log(`Wrote ${enriched.length} enriched card(s) -> ${batchPath}`);
  } else {
    log("No cards were enriched in this run; no batch written.");
  }
  const used = quota.data.cards;
  log(`Daily cards used: ${used}/${args.dailyCap}. Source counters: ${JSON.stringify(quota.data.bySource)}. Failures: ${failures}.`);
  const processedTotal = Object.keys(state.cards ?? {}).length;
  const queuePath = join(args.outDir, "recon-queue.json");
  await writeJson(queuePath, {
    inventoryTotal: cards.length,
    processed: processedTotal,
    remaining: Math.max(0, cards.length - processedTotal),
    lastBatchSize: enriched.length,
    lastRunAt: iso(),
    dailyCap: args.dailyCap,
    cardsToday: used,
    eligibleRemaining: Math.max(0, candidates.length - plan.length),
  });
  log(`Queue: ${processedTotal}/${cards.length} cards processed, ${Math.max(0, cards.length - processedTotal)} remaining -> ${queuePath}`);
  return failures && !enriched.length ? 1 : 0;
}

if (process.argv[1] && resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runWorker().then((code) => { process.exitCode = code; }).catch((e) => {
    console.error(e?.stack || e);
    process.exitCode = 1;
  });
}


