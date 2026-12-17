/**
 * Network + cache layer for the MEDYSPACE recon worker.
 * Free sources only: business website (robots-respecting, <=2 pages), DNS,
 * TLS, RDAP, Wayback CDX, Tavily search. Every raw response is cached with a
 * timestamp so a Recon Card's claims are replayable.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { resolve4, resolve6, resolveMx, resolveTxt } from "node:dns/promises";
import { connect } from "node:tls";
import { setTimeout as sleep } from "node:timers/promises";
import {
  UA, BOT_TOKEN, DAY_MS, iso, shortHash, hostOf, parseRobotsTxt, robotsPolicyFor, isPathAllowed,
  analyzeHtml, socialProfileFromUrl,
} from "./recon-lib.mjs";

export const TTL = {
  robots: DAY_MS,
  http: 7 * DAY_MS,
  domain: 7 * DAY_MS,
  wayback: 7 * DAY_MS,
  search: 14 * DAY_MS,
  iana: 30 * DAY_MS,
  psi: 14 * DAY_MS,
};
export const SOURCE_CAPS = { siteFetch: 1200, tavily: 60, wayback: 200, rdap: 160, domain: 160, psi: 60 };

export class ReconCache {
  constructor(root, { refresh = false } = {}) {
    this.root = root;
    this.refresh = refresh;
  }
  pathFor(kind, key) {
    const safe = String(key).replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 70);
    return join(this.root, kind, `${safe}-${shortHash(String(key)).slice(0, 8)}.json`);
  }
  rel(path) {
    return relative(process.cwd(), path).split(sep).join("/");
  }
  async read(kind, key, ttlMs) {
    if (this.refresh) return null;
    const path = this.pathFor(kind, key);
    try {
      const parsed = JSON.parse(await readFile(path, "utf8"));
      const at = Date.parse(parsed.fetchedAt || "");
      if (Number.isFinite(at) && Date.now() - at <= ttlMs) {
        return { data: parsed.data, fetchedAt: parsed.fetchedAt, path: this.rel(path), absolute: path };
      }
    } catch {}
    return null;
  }
  async write(kind, key, data, fetchedAt = iso()) {
    const path = this.pathFor(kind, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify({ fetchedAt, key: String(key), data }), "utf8");
    return { path: this.rel(path), absolute: path, fetchedAt };
  }
}

export class Quota {
  constructor(path, { dailyCap = 30 } = {}) {
    this.path = path;
    this.dailyCap = dailyCap;
    this.data = { date: iso().slice(0, 10), cards: 0, bySource: {} };
  }
  async load() {
    const today = iso().slice(0, 10);
    try {
      const parsed = JSON.parse(await readFile(this.path, "utf8"));
      if (parsed && parsed.date === today) {
        this.data = { date: today, cards: Number(parsed.cards) || 0, bySource: parsed.bySource ?? {} };
      }
    } catch {}
  }
  async save() {
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(this.path, JSON.stringify(this.data, null, 2) + "\n", "utf8");
  }
  cardsLeft() {
    return Math.max(0, this.dailyCap - (this.data.cards || 0));
  }
  can(source) {
    return (this.data.bySource?.[source] ?? 0) < (SOURCE_CAPS[source] ?? Infinity);
  }
  async record(source) {
    if (!this.can(source)) return false;
    this.data.bySource[source] = (this.data.bySource[source] ?? 0) + 1;
    await this.save();
    return true;
  }
  async recordCard() {
    this.data.cards = (this.data.cards || 0) + 1;
    await this.save();
  }
}

function errorText(error) {
  if (!error) return "unknown_error";
  if (error.name === "TimeoutError" || error.code === "ABORT_ERR") return "timeout";
  return String(error.message || error.code || error).slice(0, 160);
}

// ── robots + site fetch ─────────────────────────────────────────────────────
export async function loadRobots(origin, ctx) {
  const host = new URL(origin).hostname.toLowerCase();
  let data;
  let fetchedAt;
  let cachePath = null;
  const hit = await ctx.cache.read("robots", host, TTL.robots);
  if (hit) {
    data = hit.data;
    fetchedAt = hit.fetchedAt;
    cachePath = hit.path;
  } else {
    if (!ctx.quota.can("siteFetch")) {
      return { quotaBlocked: true, label: "quota_blocked", policy: { rules: [], crawlDelayMs: 0, sitemaps: [] }, fetchedAt: iso(), cachePath: null };
    }
    let res = null;
    let error = null;
    try {
      const r = await fetch(`${origin}/robots.txt`, {
        redirect: "follow",
        signal: AbortSignal.timeout(ctx.timeouts.robots),
        headers: { "user-agent": UA, accept: "text/plain,*/*;q=0.1" },
      });
      res = { status: r.status, body: (await r.text()).slice(0, 200_000) };
    } catch (e) {
      error = errorText(e);
    }
    await ctx.quota.record("siteFetch");
    fetchedAt = iso();
    data = res ? { status: res.status, body: res.body } : { status: null, body: "", error };
    if (res) {
      const written = await ctx.cache.write("robots", host, data, fetchedAt);
      cachePath = written.path;
    }
  }
  const parsed = parseRobotsTxt(data.body || "");
  const policy = robotsPolicyFor(parsed, BOT_TOKEN);
  const status = data.status;
  let label;
  if (status == null) label = "unreachable";
  else if (status === 404 || status === 410) label = "not_found";
  else if (status >= 200 && status < 300) label = "allowed";
  else label = `http_${status}`;
  return { label, policy, sitemaps: policy.sitemaps, crawlDelayMs: policy.crawlDelayMs, fetchedAt, cachePath, status, hasRules: policy.rules.length > 0 };
}

export async function fetchPage(url, ctx) {
  const hit = await ctx.cache.read("http", url, TTL.http);
  if (hit) return { ...hit.data, fetchedAt: hit.fetchedAt, cachePath: hit.path, fromCache: true };
  if (!ctx.quota.can("siteFetch")) return { quotaBlocked: true, url, fetchedAt: iso(), status: null, ok: false, html: "", bytes: 0, ms: 0, error: "quota_reached" };
  const started = Date.now();
  let finalUrl = url;
  let status = null;
  let headers = {};
  let html = "";
  let bytes = 0;
  let data;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(ctx.timeouts.site),
      headers: {
        "user-agent": UA,
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "accept-language": "en-KE,en;q=0.8",
      },
    });
    finalUrl = res.url || url;
    status = res.status;
    headers = {
      server: res.headers.get("server"),
      xPoweredBy: res.headers.get("x-powered-by"),
      contentType: res.headers.get("content-type"),
    };
    const text = await res.text();
    bytes = Buffer.byteLength(text, "utf8");
    html = text.length > 750_000 ? text.slice(0, 750_000) : text;
    const type = headers.contentType ?? "";
    const isHtml = /text\/html|application\/xhtml/i.test(type) || /^\s*(?:<!doctype html|<html)/i.test(html) || /<html[\s>]/i.test(html.slice(0, 2000));
    data = {
      url, finalUrl, status, ok: res.ok, isHtml, headers, html, bytes,
      ms: Date.now() - started,
      error: res.ok ? (isHtml ? null : "non_html") : `http_${res.status}`,
      errorName: null,
      truncated: text.length > html.length,
    };
  } catch (e) {
    const error = errorText(e);
    data = {
      url, finalUrl, status: null, ok: false, isHtml: false, headers: {}, html: "", bytes: 0,
      ms: Date.now() - started, error, errorName: e.name || "Error", truncated: false,
    };
  }
  await ctx.quota.record("siteFetch");
  const fetchedAt = iso();
  let cachePath = null;
  if (status != null) {
    const written = await ctx.cache.write("http", url, data, fetchedAt);
    cachePath = written.path;
  }
  return { ...data, fetchedAt, cachePath, fromCache: false };
}

function emptyDiscovered() {
  return { emails: [], phones: [], socialProfiles: [] };
}

function profileKey(profile) {
  return `${profile.platform}|${profile.url.toLowerCase()}`;
}

function addProfiles(target, urls, baseUrl, observedAt) {
  const seen = new Set(target.map(profileKey));
  for (const url of urls) {
    const profile = socialProfileFromUrl(url, baseUrl, observedAt);
    if (profile && !seen.has(profileKey(profile))) {
      seen.add(profileKey(profile));
      target.push(profile);
    }
  }
}

/**
 * Fetch a candidate website politely and measure the homepage plus at most one
 * contact/about page. Returns { site, homeHtml, discovered, ... } or
 * { site: null, quotaBlocked: true }.
 */
export async function inspectWebsite(url, ctx, { maxPages = 5 } = {}) {
  let parsed;
  try {
    parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { site: null, error: "invalid_url" };
  } catch {
    return { site: null, error: "invalid_url" };
  }
  const robots = await loadRobots(parsed.origin, ctx);
  if (robots.quotaBlocked) return { site: null, quotaBlocked: true, error: "quota_reached" };
  const host = parsed.hostname.toLowerCase();
  const pathWithQuery = parsed.pathname + parsed.search;
  const allowed = isPathAllowed(robots.policy, pathWithQuery);

  if (!allowed) {
    const site = {
      url, finalUrl: url, reachable: false, status: null, https: parsed.protocol === "https:", ms: null, kb: null,
      title: null, viewport: null, h1: null, booking: null, whatsapp: null, menu: null, phoneLink: null,
      emailsFound: 0, socialLinks: [], technologies: [], robots: "disallowed",
      sitemap: robots.sitemaps.length > 0, checkedAt: robots.fetchedAt, contactUrl: null, contactStatus: null,
      pagesChecked: 0, error: "robots_disallowed",
    };
    return { site, allowed: false, robots, host, discovered: emptyDiscovered(), cachePaths: { robots: robots.cachePath, home: null, contact: null }, origin: parsed.origin, homeHtml: "" };
  }

  // Honour Crawl-delay between robots.txt and the first page, capped so one
  // slow host cannot stall the whole batch.
  if (robots.crawlDelayMs > 0) await sleep(Math.min(robots.crawlDelayMs, 4000));
  const page = await fetchPage(url, ctx);
  if (page.quotaBlocked) return { site: null, quotaBlocked: true, error: "quota_reached", robots };

  const reachable = page.ok && page.isHtml && Boolean(page.html);
  const base = {
    url, finalUrl: page.finalUrl || url, reachable, status: page.status,
    https: String(page.finalUrl || url).startsWith("https://"), ms: page.ms, kb: Math.round((page.bytes || 0) / 1024),
    title: null, viewport: null, h1: null, booking: null, whatsapp: null, menu: null, phoneLink: null,
    emailsFound: 0, socialLinks: [], technologies: [], robots: robots.label,
    sitemap: robots.sitemaps.length > 0, checkedAt: page.fetchedAt, contactUrl: null, contactStatus: null,
    pagesChecked: 1,
  };

  if (!reachable) {
    const site = { ...base, error: page.error || (page.isHtml ? "not_ok" : "non_html") };
    return { site, allowed: true, robots, host, discovered: emptyDiscovered(), cachePaths: { robots: robots.cachePath, home: page.cachePath, contact: null }, origin: parsed.origin, homeHtml: page.html || "" };
  }

  const analysis = analyzeHtml(page.html, page.finalUrl || url, page.headers);
  const analyses = [analysis];
  const pages = [page];
  const emails = [...analysis.emails];
  const phones = [...analysis.phones];
  const profiles = [];
  addProfiles(profiles, analysis.socialLinks, page.finalUrl || url, page.fetchedAt);
  let contactPage = null;
  let contactUrl = analysis.contactUrl;
  const homeHostNorm = host.replace(/^www\./, "");
  const sameHostUrl = (rawUrl) => {
    try {
      const u = new URL(rawUrl);
      if (u.hostname.toLowerCase().replace(/^www\./, "") !== homeHostNorm) return null;
      u.hash = "";
      return u.href;
    } catch {
      return null;
    }
  };
  // Deep pass: up to maxPages-1 high-intent same-site pages (contact, book,
  // about, services). Sequential and polite; skipped if Crawl-delay is huge.
  if (maxPages > 1 && robots.crawlDelayMs <= 4000) {
    const seen = new Set([sameHostUrl(page.finalUrl || url) || url, sameHostUrl(url) || url].filter(Boolean));
    const queue = (analysis.internalLinks ?? []).slice(0, 12);
    for (const candidate of queue) {
      if (pages.length >= maxPages) break;
      const href = sameHostUrl(candidate);
      if (!href || seen.has(href)) continue;
      seen.add(href);
      try {
        const cu = new URL(href);
        if (!isPathAllowed(robots.policy, cu.pathname + cu.search)) continue;
        if (robots.crawlDelayMs > 0) await sleep(robots.crawlDelayMs);
        const cp = await fetchPage(href, ctx);
        if (cp.quotaBlocked) break;
        const isContact = Boolean(contactUrl && sameHostUrl(contactUrl) === href);
        if (isContact) {
          contactPage = cp;
          contactUrl = cp.finalUrl || href;
        }
        if (!cp.ok || !cp.isHtml || !cp.html) continue;
        pages.push(cp);
        const ca = analyzeHtml(cp.html, cp.finalUrl || href, cp.headers);
        analyses.push(ca);
        for (const email of ca.emails) if (!emails.includes(email)) emails.push(email);
        for (const phone of ca.phones) if (!phones.includes(phone)) phones.push(phone);
        addProfiles(profiles, ca.socialLinks, cp.finalUrl || href, cp.fetchedAt);
        if (!contactUrl && ca.contactUrl) contactUrl = ca.contactUrl;
      } catch {}
    }
  }

  const anyAnalysis = (fn) => analyses.some(fn);
  const firstString = (fn) => {
    for (const a of analyses) {
      const v = fn(a);
      if (typeof v === "string" && v) return v;
    }
    return null;
  };
  const socialLinks = [];
  for (const profile of profiles) if (!socialLinks.includes(profile.url)) socialLinks.push(profile.url);
  const bookingForm = anyAnalysis((a) => a.bookingForm === true || (a.forms?.bookingForms ?? 0) > 0);
  const contactForm = anyAnalysis((a) => a.contactForm === true || (a.forms?.contactForms ?? 0) > 0);
  const contactFormValidated = anyAnalysis((a) => a.contactFormValidated === true);
  const forms = {
    pagesChecked: analyses.length,
    contactForms: Math.max(0, ...analyses.map((a) => a.forms?.contactForms ?? 0)),
    bookingForms: Math.max(0, ...analyses.map((a) => a.forms?.bookingForms ?? 0)),
    newsletterForms: Math.max(0, ...analyses.map((a) => a.forms?.newsletterForms ?? 0)),
    captcha: anyAnalysis((a) => a.forms?.captcha === true),
    contactFormValidated,
    contactFormRequiredCount: Math.max(0, ...analyses.map((a) => a.forms?.contactFormRequiredCount ?? 0)),
  };
  const structuredData = [...new Set(analyses.flatMap((a) => a.structuredData ?? []))].slice(0, 10);
  const metaDescriptionPages = analyses.filter((a) => Boolean(a.metaDescription)).length;
  const metaDescription = firstString((a) => a.metaDescription);
  const booking = anyAnalysis((a) => a.booking) || bookingForm;
  const whatsapp = anyAnalysis((a) => a.whatsapp);
  const phoneLink = anyAnalysis((a) => a.phoneLink);
  const mailtoLink = anyAnalysis((a) => a.mailtoLink);
  const ctaText = anyAnalysis((a) => a.ctaText);
  const imagesMissingAlt = analyses.reduce((total, a) => total + (Number(a.imagesMissingAlt) || 0), 0);
  const hasClearNextStep = Boolean(booking || whatsapp || phoneLink || mailtoLink || contactForm || ctaText || emails.length > 0);
  const site = {
    ...base,
    finalUrl: page.finalUrl || url,
    reachable: true,
    title: analysis.title || null,
    viewport: analysis.viewport,
    h1: analysis.h1,
    booking,
    whatsapp,
    menu: analysis.menu,
    phoneLink,
    mailtoLink,
    ctaText,
    emailsFound: emails.length,
    socialLinks: socialLinks.slice(0, 20),
    technologies: analysis.technologies,
    sitemap: Boolean(robots.sitemaps.length || anyAnalysis((a) => a.htmlSitemap)),
    checkedAt: page.fetchedAt,
    contactUrl: contactPage ? (contactPage.finalUrl || contactPage.url) : (contactUrl || null),
    contactStatus: contactPage ? contactPage.status : null,
    pagesChecked: pages.length,
    metaDescription,
    metaDescriptionPages,
    canonical: analysis.canonical || null,
    lang: firstString((a) => a.lang),
    structuredData,
    imagesMissingAlt,
    bookingForm,
    contactForm,
    contactFormValidated,
    forms,
    hasClearNextStep,
  };
  return {
    site,
    allowed: true,
    robots,
    host,
    discovered: { emails: emails.slice(0, 20), phones: phones.slice(0, 10), socialProfiles: profiles.slice(0, 20) },
    cachePaths: { robots: robots.cachePath, home: page.cachePath, contact: contactPage?.cachePath ?? null },
    origin: parsed.origin,
    homeHtml: page.html,
  };
}

// ── DNS / TLS / RDAP ────────────────────────────────────────────────────────
function dnsValues(result) {
  return result.status === "fulfilled" ? result.value : null;
}

async function lookupDns(host) {
  const selectors = ["default", "google", "selector1", "selector2"];
  const results = await Promise.allSettled([
    resolve4(host), resolve6(host), resolveMx(host), resolveTxt(host), resolveTxt(`_dmarc.${host}`),
    ...selectors.map((selector) => resolveTxt(`${selector}._domainkey.${host}`)),
  ]);
  const [aR, aaaaR, mxR, txtR, dmarcR, ...dkimR] = results;
  const txt = (dnsValues(txtR) ?? []).map((chunks) => chunks.join(""));
  const dmarcTxt = (dnsValues(dmarcR) ?? []).map((chunks) => chunks.join(""));
  const mxRecords = (dnsValues(mxR) ?? []).slice().sort((a, b) => a.priority - b.priority).map((record) => record.exchange);
  const errors = {};
  const noteError = (key, result) => {
    if (result.status === "rejected") {
      const code = result.reason?.code || errorText(result.reason);
      if (!["ENODATA", "ENOTFOUND", "ENOTFOUND"].includes(code)) errors[key] = code;
    }
  };
  noteError("a", aR);
  noteError("aaaa", aaaaR);
  noteError("mx", mxR);
  noteError("txt", txtR);
  noteError("dmarc", dmarcR);
  return {
    a: (dnsValues(aR) ?? []).slice(0, 4),
    aaaa: (dnsValues(aaaaR) ?? []).slice(0, 4),
    mx: mxRecords,
    spf: txt.find((record) => /^v=spf1\b/i.test(record)) ?? null,
    dmarc: dmarcTxt.find((record) => /^v=DMARC1\b/i.test(record)) ?? null,
    dkimFound: dkimR.some((result) => result.status === "fulfilled" && (result.value ?? []).some((chunks) => chunks.join("").trim().length > 0)),
    txt: txt.slice(0, 8),
    ...(Object.keys(errors).length ? { errors } : {}),
    checkedAt: iso(),
  };
}

function lookupTls(host, timeoutMs = 8000) {
  return new Promise((resolvePromise) => {
    let settled = false;
    let socket = null;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      try { socket?.destroy(); } catch {}
      resolvePromise(value);
    };
    try {
      socket = connect({ host, port: 443, servername: host, timeout: timeoutMs }, () => {
        try {
          const cert = socket.getPeerCertificate();
          if (!cert || !cert.valid_from) return settle(null);
          settle({
            subject: cert.subject?.CN ?? null,
            issuer: cert.issuer?.O || cert.issuer?.CN || null,
            validFrom: iso(new Date(cert.valid_from)),
            validTo: iso(new Date(cert.valid_to)),
            firstCertAt: null,
          });
        } catch {
          settle(null);
        }
      });
      socket.on("timeout", () => settle(null));
      socket.on("error", () => settle(null));
    } catch {
      settle(null);
    }
  });
}

async function getRdapBootstrap(ctx) {
  const hit = await ctx.cache.read("iana", "dns", TTL.iana);
  if (hit) return hit.data;
  try {
    const res = await fetch("https://data.iana.org/rdap/dns.json", {
      signal: AbortSignal.timeout(10000),
      headers: { "user-agent": UA, accept: "application/json" },
    });
    if (!res.ok) return { map: {} };
    const body = await res.json();
    const map = {};
    for (const [tlds, urls] of body.services ?? []) {
      for (const tld of tlds ?? []) {
        if (!map[tld] && Array.isArray(urls) && urls[0]) map[tld] = urls[0];
      }
    }
    await ctx.cache.write("iana", "dns", { map }, iso());
    return { map };
  } catch {
    return { map: {} };
  }
}

function registrarFromEntities(entities) {
  for (const entity of entities ?? []) {
    if (!Array.isArray(entity?.roles) || !entity.roles.includes("registrar")) continue;
    const vcard = entity.vcardArray?.[1];
    if (Array.isArray(vcard)) {
      const fn = vcard.find((entry) => Array.isArray(entry) && entry[0] === "fn");
      if (fn?.[3]) return String(fn[3]);
    }
    if (entity.handle) return String(entity.handle);
  }
  return null;
}

async function lookupRdap(host, ctx) {
  let url = `https://rdap.org/domain/${encodeURIComponent(host)}`;
  try {
    const bootstrap = await getRdapBootstrap(ctx);
    const tld = host.split(".").pop().toLowerCase();
    const base = bootstrap.map?.[tld];
    if (base) url = new URL(`domain/${encodeURIComponent(host)}`, base.endsWith("/") ? base : base + "/").href;
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
      headers: { "user-agent": UA, accept: "application/rdap+json, application/json" },
    });
    if (!res.ok) return { url, success: false, error: `rdap_${res.status}` };
    const body = await res.json().catch(() => null);
    if (!body) return { url, success: false, error: "rdap_invalid_json" };
    const events = {};
    for (const event of body.events ?? []) {
      if (event?.eventAction && event?.eventDate) events[String(event.eventAction).toLowerCase()] = event.eventDate;
    }
    return {
      url, success: true,
      registeredAt: events.registration ?? null,
      expiresAt: events.expiration ?? events["registrar expiration"] ?? null,
      lastChangedAt: events["last changed"] ?? null,
      registrar: registrarFromEntities(body.entities),
      statuses: Array.isArray(body.status) ? body.status.slice(0, 8) : [],
      nameservers: (body.nameservers ?? []).map((n) => n.ldhName).filter(Boolean).slice(0, 6),
    };
  } catch (e) {
    return { url, success: false, error: errorText(e) };
  }
}

export async function reconDomain(host, ctx) {
  const hit = await ctx.cache.read("domain", host, TTL.domain);
  if (hit) return { ...hit.data, checkedAt: hit.fetchedAt, cachePath: hit.path, fromCache: true };
  if (!ctx.quota.can("domain")) return { quotaBlocked: true, host };
  await ctx.quota.record("domain");
  const checkedAt = iso();
  const [dns, tls] = await Promise.all([lookupDns(host), lookupTls(host)]);
  let rdap = null;
  if (ctx.quota.can("rdap")) {
    await ctx.quota.record("rdap");
    rdap = await lookupRdap(host, ctx);
  }
  const data = { host, dns, tls, rdap, checkedAt };
  const written = await ctx.cache.write("domain", host, data, checkedAt);
  return { ...data, cachePath: written.path, fromCache: false };
}

// ── Wayback CDX ─────────────────────────────────────────────────────────────
function parseCdxTimestamp(ts) {
  const s = String(ts ?? "");
  if (!/^\d{14}$/.test(s)) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}Z`;
}

async function cdxQuery(host, suffix, ctx) {
  if (!ctx.quota.can("wayback")) return { error: "quota_reached" };
  await ctx.quota.record("wayback");
  const url = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(host)}&output=json&fl=timestamp,original,statuscode&filter=statuscode:200&collapse=timestamp:4${suffix}`;
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "user-agent": UA } });
    if (!res.ok) return { url, error: `wayback_${res.status}` };
    const text = await res.text();
    if (!text.trim()) return { url, timestamp: null };
    const rows = JSON.parse(text);
    if (!Array.isArray(rows) || rows.length < 2) return { url, timestamp: null };
    return { url, timestamp: rows[1]?.[0] ?? null };
  } catch (e) {
    return { url, error: errorText(e) };
  }
}

export async function reconWayback(host, ctx) {
  const hit = await ctx.cache.read("wayback", host, TTL.wayback);
  if (hit) return { ...hit.data, checkedAt: hit.fetchedAt, cachePath: hit.path, fromCache: true };
  if (!ctx.quota.can("wayback")) return { quotaBlocked: true, host };
  const checkedAt = iso();
  let earliest = await cdxQuery(host, "&limit=1", ctx);
  let latest = null;
  if (!earliest.error && earliest.timestamp && ctx.quota.can("wayback")) {
    latest = await cdxQuery(host, "&limit=-1", ctx);
  }
  const firstSnapshotAt = earliest.timestamp ? parseCdxTimestamp(earliest.timestamp) : null;
  const lastSnapshotAt = latest?.timestamp ? parseCdxTimestamp(latest.timestamp) : firstSnapshotAt;
  const errors = [earliest.error, latest?.error].filter(Boolean);
  const data = {
    firstSnapshotAt,
    lastSnapshotAt,
    snapshotCount: null,
    checkedAt,
    ...(errors.length ? { error: errors.join("; ") } : {}),
  };
  let cachePath = null;
  if (firstSnapshotAt || !errors.length) {
    const written = await ctx.cache.write("wayback", host, data, checkedAt);
    cachePath = written.path;
  }
  return { ...data, cachePath, fromCache: false };
}

// ── PageSpeed Insights (optional, free; no key needed for low volume) ────────
export async function fetchPageSpeed(url, ctx) {
  if (ctx.args.psi === false) return { disabled: true };
  const hit = await ctx.cache.read("psi", url, TTL.psi);
  if (hit) return { ...hit.data, checkedAt: hit.fetchedAt, cachePath: hit.path, fromCache: true };
  if (!ctx.quota.can("psi")) return { quotaBlocked: true, url };
  const endpoint = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  endpoint.searchParams.set("url", url);
  endpoint.searchParams.set("strategy", "mobile");
  endpoint.searchParams.append("category", "performance");
  if (process.env.PAGESPEED_API_KEY) endpoint.searchParams.set("key", process.env.PAGESPEED_API_KEY);
  try {
    const res = await fetch(endpoint, {
      signal: AbortSignal.timeout(25000),
      headers: { "user-agent": UA, accept: "application/json" },
    });
    await ctx.quota.record("psi");
    if (!res.ok) {
      const error = res.status === 429 ? "psi_quota_reached" : `psi_${res.status}`;
      return { url, success: false, error, checkedAt: iso(), cachePath: null, fromCache: false };
    }
    const body = await res.json().catch(() => null);
    const lhr = body?.lighthouseResult;
    const scoreRaw = lhr?.categories?.performance?.score;
    const metric = (id) => {
      const value = lhr?.audits?.[id]?.numericValue;
      return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
    };
    const hasScore = typeof scoreRaw === "number" && Number.isFinite(scoreRaw);
    const data = {
      url,
      success: hasScore,
      score: hasScore ? Math.max(0, Math.min(100, Math.round(scoreRaw * 100))) : null,
      lcpMs: metric("largest-contentful-paint"),
      cls: (() => {
        const value = lhr?.audits?.["cumulative-layout-shift"]?.numericValue;
        return typeof value === "number" && Number.isFinite(value) ? Number(value.toFixed(3)) : null;
      })(),
      tbtMs: metric("total-blocking-time"),
      checkedAt: iso(),
      error: hasScore ? null : "psi_no_score",
    };
    const written = await ctx.cache.write("psi", url, data, data.checkedAt);
    return { ...data, cachePath: written.path, fromCache: false };
  } catch (e) {
    await ctx.quota.record("psi");
    return { url, success: false, error: errorText(e), checkedAt: iso(), cachePath: null, fromCache: false };
  }
}

// ── Tavily search (keyless by default) ──────────────────────────────────────
export function buildSearchQuery(card) {
  const area = card.identity?.area && card.identity.area.toLowerCase() !== "nairobi" ? `${card.identity.area} ` : "";
  return `"${card.identity.name}" ${area}Nairobi Kenya website contact`;
}

export async function tavilySearch(card, ctx) {
  if (ctx.args.search === false) return { disabled: true };
  const query = buildSearchQuery(card);
  const hit = await ctx.cache.read("search", card.id, TTL.search);
  if (hit) return { ...hit.data, retrievedAt: hit.fetchedAt, cachePath: hit.path, fromCache: true };
  if (!ctx.quota.can("tavily")) return { quotaBlocked: true, query };
  const headers = { "content-type": "application/json" };
  if (process.env.TAVILY_API_KEY) headers.authorization = `Bearer ${process.env.TAVILY_API_KEY}`;
  else headers["X-Tavily-Access-Mode"] = "keyless";
  let res;
  let body;
  try {
    res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers,
      body: JSON.stringify({ query, max_results: 5, search_depth: "basic", include_answer: false }),
      signal: AbortSignal.timeout(25000),
    });
    body = await res.json().catch(() => null);
  } catch (e) {
    await ctx.quota.record("tavily");
    return { query, results: [], error: errorText(e), retrievedAt: iso(), cachePath: null, fromCache: false };
  }
  await ctx.quota.record("tavily");
  if (!res.ok) {
    const rawDetail = body?.detail?.error || body?.detail?.message || body?.detail || body?.error || `tavily_${res.status}`;
    const detail = typeof rawDetail === "string" ? rawDetail : JSON.stringify(rawDetail);
    return { query, results: [], error: detail.slice(0, 200), status: res.status, retrievedAt: iso(), cachePath: null, fromCache: false };
  }
  const results = (Array.isArray(body?.results) ? body.results : [])
    .map((r) => ({ title: String(r.title ?? "").slice(0, 200), url: String(r.url ?? ""), content: String(r.content ?? "").slice(0, 600), score: typeof r.score === "number" ? r.score : null }))
    .filter((r) => /^https?:\/\//i.test(r.url))
    .slice(0, 5);
  const retrievedAt = iso();
  const data = { query, results, retrievedAt };
  const written = await ctx.cache.write("search", card.id, data, retrievedAt);
  return { ...data, cachePath: written.path, fromCache: false };
}

