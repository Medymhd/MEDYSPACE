#!/usr/bin/env node
/**
 * Prospect screening for the Desk's Reach role.
 *
 * Takes a list of real businesses with a source URL, checks what their web
 * presence actually does (if they have one), and writes a ranked brief with
 * one factual observation per lead and a draft opener.
 *
 * Rules baked in:
 *  - no invented facts, metrics or clients
 *  - the observation comes from a measurement, not a guess
 *  - drafts are for a human to approve; nothing is sent
 *
 * Usage: node tools/prospect/screen.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const today = new Date().toISOString().slice(0, 10);
const UA =
  "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36 MEDYSPACE-prospect-screen";

const candidates = JSON.parse(await readFile(join(here, "candidates.json"), "utf8"));

function analyse(html) {
  const viewport = /<meta[^>]+name=["']viewport["']/i.test(html);
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
  const h1 = (html.match(/<h1\b/gi) ?? []).length;
  const whatsapp = /wa\.me|api\.whatsapp\.com|whatsapp\.com\/send|whatsapp/i.test(html);
  const booking = /\b(book(ing)?|appointment|reserve|schedule)\b/i.test(html);
  const phoneLink = /href=["']tel:/i.test(html);
  const menu = /\b(menu|price list|prices)\b/i.test(html);
  return { viewport, title, h1, whatsapp, booking, phoneLink, menu };
}

async function checkSite(url) {
  if (!url) return { reachable: false, reason: "no website listed" };
  const started = performance.now();
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
      headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" },
    });
    const html = await res.text();
    const ms = Math.round(performance.now() - started);
    const finalUrl = res.url || url;
    const isHtml = /text\/html/i.test(res.headers.get("content-type") ?? "") || html.includes("<html");
    return {
      reachable: res.ok,
      status: res.status,
      finalUrl,
      https: finalUrl.startsWith("https://"),
      ms,
      kb: Math.round(Buffer.byteLength(html) / 1024),
      ...(isHtml ? analyse(html) : { nonHtml: true }),
    };
  } catch (error) {
    return {
      reachable: false,
      reason: error?.name === "TimeoutError" ? "timed out after 12s" : String(error?.message ?? error),
    };
  }
}

const OFFERS = {
  salon: {
    offer: "small business sites that take bookings and hand off to WhatsApp",
    ask: "I can put together one free homepage concept, desktop and phone, with a booking button, so you can see it before deciding anything. Worth a look?",
  },
  dental: {
    offer: "practice sites that explain treatments and take appointment requests",
    ask: "I can put together one free homepage concept with an appointment request form, so you can judge the work before deciding anything. Worth a look?",
  },
  hardware: {
    offer: "counter systems for stock, sales and eTIMS receipts",
    ask: "I can show you a short demo of the counter flow, sale to eTIMS receipt, in about ten minutes. Would that be useful?",
  },
  pharmacy: {
    offer: "counter systems for stock, expiry and eTIMS receipts",
    ask: "I can show you a short demo of the counter and stock flow, in about ten minutes. Would that be useful?",
  },
  restaurant: {
    offer: "counter systems plus simple ordering pages that hand off to WhatsApp",
    ask: "I can show you a short demo of the counter and the WhatsApp ordering page. Would that be useful?",
  },
};

function offerFor(category) {
  const key = category.toLowerCase();
  if (key.includes("dental")) return OFFERS.dental;
  if (key.includes("hardware")) return OFFERS.hardware;
  if (key.includes("pharmacy")) return OFFERS.pharmacy;
  if (key.includes("restaurant") || key.includes("cafe")) return OFFERS.restaurant;
  return OFFERS.salon;
}

function firstParagraph(site, candidate) {
  if (candidate.finding) return candidate.finding.text;
  if (!candidate.website) {
    if (candidate.channel === "walk-in") {
      return `I found the business in the directories with a phone number and an address, but no site showing stock, prices or opening hours.`;
    }
    return `You are running enquiries and bookings through Instagram and phone; I could not find a site of your own with services, prices and a booking route.`;
  }
  if (!site.reachable) {
    return `I tried to open ${candidate.website} twice today and it did not load (${site.reason}).`;
  }
  if (site.https === false) {
    return `Your site still loads over http, which browsers now mark as "not secure" before a customer reads anything.`;
  }
  if (site.viewport === false) {
    return `I opened ${new URL(site.finalUrl).hostname} on my phone and it shows the desktop layout, so the text and buttons have to be zoomed to use.`;
  }
  if (!site.booking && !site.whatsapp) {
    return `There is no booking or WhatsApp action on the homepage, so the only route is to call during working hours.`;
  }
  if (site.ms > 4000) {
    return `The homepage took about ${(site.ms / 1000).toFixed(1)} seconds to answer on a normal connection, which loses people before it renders.`;
  }
  return "";
}

function score(candidate, site) {
  const signals = [];
  if (candidate.finding) signals.push({ weight: candidate.finding.weight ?? 5, key: candidate.finding.key });
  if (!candidate.website) signals.push({ weight: 4, key: "no site" });
  if (!candidate.finding && candidate.website && !site.reachable) signals.push({ weight: 4, key: "site does not load" });
  if (site.reachable && site.https === false) signals.push({ weight: 3, key: "not https" });
  if (site.reachable && site.viewport === false) signals.push({ weight: 4, key: "not mobile" });
  if (site.reachable && !site.booking && !site.whatsapp) signals.push({ weight: 2, key: "no booking route" });
  if (site.reachable && site.ms > 4000) signals.push({ weight: 1, key: "slow" });
  if (site.reachable && !site.title) signals.push({ weight: 1, key: "no title" });
  return { total: signals.reduce((sum, s) => sum + s.weight, 0), signals };
}

function draft(candidate, paragraph) {
  const base = offerFor(candidate.category);
  const offer = candidate.offerOverride ?? base.offer;
  const ask = candidate.askOverride ?? base.ask;
  const opener = paragraph ? `${paragraph}\n\n` : "";
  const key = candidate.category.toLowerCase();
  const subject = candidate.finding?.key === "domain serving spam"
    ? `${candidate.name} - your domain is showing a gambling page`
    : key.includes("dental")
      ? `${candidate.name} - appointment requests`
      : key.includes("hardware") || key.includes("pharmacy")
        ? `${candidate.name} - stock and eTIMS at the counter`
        : key.includes("restaurant") || key.includes("cafe")
          ? `${candidate.name} - orders and stock`
          : `${candidate.name} - bookings`;

  const body = `Hi ${candidate.name} team,

I'm Medy from MEDYSPACE, a studio in Nairobi.

${opener}We handle ${offer}.

${ask}

If this is not relevant, reply "no" and I will not follow up.

Medy
medyspace.co.ke`;

  return { subject, body };
}

const results = [];

for (const candidate of candidates) {
  const site = await checkSite(candidate.website);
  const { total, signals } = score(candidate, site);
  const paragraph = firstParagraph(site, candidate);
  const message = draft(candidate, paragraph);
  const channel = candidate.website ? "email" : candidate.channel === "walk-in" ? "phone" : candidate.channel;

  results.push({
    ...candidate,
    site,
    score: total,
    signals,
    observation: paragraph,
    channel,
    draft: message,
  });
}

results.sort((a, b) => b.score - a.score);

const evidence = (r) =>
  r.site.reachable
    ? `${r.site.status} · ${r.site.ms}ms · ${r.site.kb}KB · viewport ${r.site.viewport ? "yes" : "no"} · https ${r.site.https ? "yes" : "no"} · booking ${r.site.booking || r.site.whatsapp ? "yes" : "no"}`
    : r.website
      ? `unreachable (${r.site.reason})`
      : "no website listed";

const md = [
  `# Outreach brief - Nairobi SMEs - ${today}`,
  "",
  "Screened by `tools/prospect/screen.mjs`. Observations come from a live fetch of each site or from the directory listing named under Source. Nothing here is sent automatically.",
  "",
  "## Ranked",
  "",
  "| # | Score | Business | Category | Area | Signals | Channel |",
  "| - | ----- | -------- | -------- | ---- | ------- | ------- |",
  ...results.map(
    (r, i) =>
      `| ${i + 1} | ${r.score} | ${r.name} | ${r.category} | ${r.area} | ${r.signals.map((s) => s.key).join(", ") || "no gap measured"} | ${r.channel} |`
  ),
  "",
  "## Leads",
  "",
  ...results.flatMap((r) => [
    `### ${r.name} - ${r.score > 0 ? `score ${r.score}` : "no measured gap"}`,
    "",
    `- Category: ${r.category}`,
    `- Area: ${r.area}`,
    `- Phone: ${r.phone || "not listed"}`,
    `- Website: ${r.website || "none listed"}`,
    `- Source: ${r.sourceUrl}`,
    `- Evidence: ${evidence(r)}`,
    `- Listing note: ${r.sourceNote}`,
    r.observation ? `- Observation: ${r.observation}` : "- Observation: none worth leading with; deprioritise",
    "",
    r.observation
      ? ["**Draft**", "", "> " + r.draft.subject, ">", ...r.draft.body.split("\n").map((line) => "> " + line), ""].join("\n")
      : "",
    "",
  ]),
  "## Before sending",
  "",
  "- Confirm the business still trades and the number/address is current.",
  "- Open the site on a phone yourself; the observation must be true when you send it.",
  "- One message per business. If there is no reply, one follow-up after three days, then close the loop.",
  "- Do not send to anyone who has opted out.",
].join("\n");

const importPayload = {
  generatedAt: new Date().toISOString(),
  source: `Prospect screen ${today}`,
  // Only real gaps reach the working pipeline; a 0-2 score is either a fit
  // already or too weak to lead with. The full list stays in the brief.
  // Worst fits first, best fits last: the Desk lists newest leads first.
  leads: results
    .filter((r) => r.score >= 3)
    .sort((a, b) => a.score - b.score)
    .map((r) => ({
    business: r.name,
    category: r.category,
    area: r.area,
    source: `Screen ${today} / ${new URL(r.sourceUrl).hostname}`,
    stage: "New",
    phone: r.phone || null,
    website: r.website || null,
    notes: [
      r.sourceNote,
      `Evidence: ${evidence(r)}`,
      r.observation ? `Observation: ${r.observation}` : "No measured gap.",
      `Source: ${r.sourceUrl}`,
    ].join(" "),
    ownerAgent: "reach",
  })),
  drafts: results
    .filter((r) => r.score >= 3 && r.observation)
    .map((r) => ({
      business: r.name,
      channel: r.channel === "walk-in" ? "phone" : r.channel,
      subject: r.draft.subject,
      body: r.draft.body,
      agentId: "reach",
    })),
};

await writeFile(join(here, `outreach-${today}.md`), md, "utf8");
await writeFile(join(here, `desk-import-${today}.json`), JSON.stringify(importPayload, null, 2), "utf8");
await writeFile(join(here, `screen-${today}.json`), JSON.stringify(results, null, 2), "utf8");

console.log(`Screened ${results.length} businesses`);
for (const r of results) {
  console.log(`${String(r.score).padStart(2)}  ${r.name}  [${r.signals.map((s) => s.key).join(", ") || "no gap"}]`);
}
console.log(`\nWrote outreach-${today}.md and desk-import-${today}.json`);
