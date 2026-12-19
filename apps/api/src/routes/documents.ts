/**
 * Printable quotation and service-agreement documents for Desk leads.
 *
 * Returns a self-contained HTML document that opens in a new tab/window with a
 * "Save / print PDF" toolbar. The same branded design as contracts/*.pdf.
 * Rates are guide starting points; final fee depends on scope and needs.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProfile, type BusinessProfile } from "../agents/profile.js";

type Json = Record<string, unknown>;
type PackageKey = "landing" | "starter" | "growth";
type CareChoice = "essential" | "landing_lite" | "none";

interface PackageDef {
  key: PackageKey;
  name: string;
  price: number;
  care: CareChoice;
  delivery: string;
  detail: string;
  includes: string[];
  excludes: string[];
  payment: number[];
}

const PACKAGES: Record<PackageKey, PackageDef> = {
  landing: {
    key: "landing",
    name: "Landing Page",
    price: 30000,
    care: "landing_lite",
    delivery: "1–2 weeks",
    detail: "A focused single page for one offer, campaign or service.",
    includes: [
      "One campaign or offer page",
      "Mobile-first design and build",
      "Conversion copy editing",
      "One primary call to action",
      "WhatsApp or contact form",
      "Basic SEO and analytics",
      "One revision round",
      "14 days post-launch support",
    ],
    excludes: [
      "Extra pages or features outside the scope",
      "E-commerce checkout, card or M-Pesa payments",
      "Custom apps or booking systems",
      "Full brand identity or logo design unless quoted",
      "Photography, video or paid advertising",
      "Third-party licences, domains or hosting outside any allowance",
    ],
    payment: [50, 50],
  },
  starter: {
    key: "starter",
    name: "Presence Starter",
    price: 45000,
    care: "essential",
    delivery: "2–4 weeks",
    detail: "A complete, credible website for an established local business.",
    includes: [
      "Up to 4 pages: Home, About, Services, Contact",
      "Mobile-first design and build",
      "Content structuring and page copy",
      "WhatsApp and enquiry form",
      "Google Maps and Business Profile setup",
      "Local SEO foundations",
      "Analytics setup",
      "30 days post-launch support",
    ],
    excludes: [
      "Extra pages or features outside the scope",
      "E-commerce checkout, card or M-Pesa payments",
      "Custom web or mobile applications",
      "Full brand identity or logo design unless quoted",
      "Photography, video or paid advertising",
      "Ongoing SEO, content or growth work",
    ],
    payment: [50, 50],
  },
  growth: {
    key: "growth",
    name: "Business Growth",
    price: 75000,
    care: "essential",
    delivery: "3–5 weeks",
    detail: "Up to 8–10 pages, built around turning visitors into enquiries and bookings.",
    includes: [
      "Up to 8–10 website pages",
      "Conversion-focused layout",
      "Core page copy and structure",
      "Service or location pages",
      "Booking or enquiry flow",
      "WhatsApp and contact forms",
      "Local SEO foundations",
      "Google Business Profile setup",
      "Analytics and conversion tracking",
      "Mobile and speed basics",
      "Two revision rounds",
      "60 days post-launch support",
    ],
    excludes: [
      "Extra pages or features outside the scope",
      "E-commerce checkout, card or M-Pesa payments unless quoted",
      "Custom web or mobile applications",
      "Full brand identity or logo design unless quoted",
      "Photography, video or paid advertising",
      "Third-party licences, domains or hosting outside any agreed allowance",
      "Ongoing SEO, content or growth work (Growth Care quoted separately)",
    ],
    payment: [50, 50],
  },
};

const CARE = {
  essential: { name: "Essential Care", price: 10000, note: "starts after the included post-launch support period" },
  landing_lite: { name: "Landing Care Lite", price: 5000, note: "starts after the included post-launch support period" },
  none: { name: "No care plan", price: 0, note: "optional after launch" },
} as const;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../");
const SOURCE_DIR = resolve(ROOT, "contracts/source");
const CSS_PATH = resolve(ROOT, "contracts/assets/document.css");

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function money(value: number): string {
  return Math.round(value).toLocaleString("en-KE");
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });
}

function defaultNumber(prefix: string): string {
  const year = new Date().getFullYear();
  const random = Math.floor(100 + Math.random() * 900);
  return `MEDY-${prefix}-${year}-${random}`;
}

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function packageOf(raw: unknown): PackageDef {
  return PACKAGES[text(raw) as PackageKey] ?? PACKAGES.growth;
}

function careOf(raw: unknown, fallback: CareChoice): { key: CareChoice; name: string; price: number; note: string } {
  const key = text(raw) as CareChoice;
  const selected = key && key in CARE ? key : fallback;
  return { key: selected, ...CARE[selected] };
}

function documentCss(): string {
  try {
    const css = readFileSync(CSS_PATH, "utf8");
    return css
      .replace(/url\('\.\/fonts\//g, "url('https://medyspace.co.ke/fonts/")
      .replace(/url\("\.\/fonts\//g, 'url("https://medyspace.co.ke/fonts/');
  } catch {
    return "";
  }
}

function printToolbar(): string {
  return `<div class="doc-toolbar no-print">
    <span>Print or save this document as PDF</span>
    <button type="button" onclick="window.print()">Save / print PDF</button>
  </div>
  <style>
    .doc-toolbar{position:fixed;top:12px;right:14px;z-index:99;display:flex;gap:10px;align-items:center;padding:8px 10px 8px 14px;background:#071221;color:#fff;font-family:Archivo,Arial,sans-serif;font-size:12px;border-radius:6px;box-shadow:0 12px 30px rgba(0,0,0,.25)}
    .doc-toolbar button{border:0;background:#fff;color:#071221;font-weight:700;padding:7px 11px;border-radius:4px;cursor:pointer}
    @media print{.no-print{display:none!important}}
    body{background:#e8edf2;padding-top:6px}
  </style>`;
}

function providerOf(profile: BusinessProfile) {
  const name = profile.companyName || "MEDYSPACE";
  const website = (profile.website || "https://medyspace.co.ke").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const email = profile.senderEmail || "medyspaces@gmail.com";
  const alt = name.toUpperCase().includes("MEDYSPACE") ? "hemedymhd@gmail.com" : email;
  return { name, website, email, alt };
}

export function renderQuotationHtml(input: {
  lead: Json;
  profile: BusinessProfile;
  packageKey?: unknown;
  carePlan?: unknown;
  quoteNumber?: unknown;
  date?: unknown;
  validDays?: unknown;
  projectName?: unknown;
  addonsAmount?: unknown;
  addonsNote?: unknown;
  notes?: unknown;
}): string {
  const lead = input.lead;
  const pkg = packageOf(input.packageKey);
  const care = careOf(input.carePlan, pkg.care);
  const provider = providerOf(input.profile);
  const quoteNo = text(input.quoteNumber) || defaultNumber("QUO");
  const now = new Date();
  const date = text(input.date) || formatDate(now);
  const validDays = Math.max(1, Math.round(Number(input.validDays) || 30));
  const validUntil = new Date(now.getTime() + validDays * 86400000);
  const business = text(lead.business) || "Client business";
  const contact = text(lead.contactName) || "The team";
  const project = text(input.projectName) || `${pkg.name} website`;
  const addons = Math.max(0, Number(input.addonsAmount) || 0);
  const addonsNote = text(input.addonsNote) || "Extra pages, copywriting, integrations or migration";
  const oneOff = pkg.price + addons;
  const vat = 0;
  const totalOneOff = oneOff + vat;
  const careMonthly = care.price;
  const paymentRows = pkg.payment.map((pct, index) => {
    const names = ["50% deposit to start", "50% balance on delivery"];
    const label = names[index] ?? `Instalment ${index + 1}`;
    return `<tr><td>${label}</td><td>${pct}%</td><td>[${money((oneOff * pct) / 100)}]</td></tr>`;
  }).join("");
  const timeline = pkg.key === "landing"
    ? [["Kick-off & content", "Confirm offer, audience, copy and one call to action", "Days 1–2"], ["Design & build", "Single-page design, mobile build, form and analytics", "Days 3–7"], ["Review & launch", "One revision round, QA and launch handover", "Week 2"]]
    : [["Kick-off & discovery", "Review goals, customers, current website, content and access", "Week 1"], ["Structure & homepage direction", "Sitemap, page structure and one tailored homepage concept for review", "Week 1–2"], ["Build & content", "Design, copy, page build, forms, booking flow and SEO setup", "Week 2–4"], ["Review & launch", "Consolidated revisions, quality checks, analytics and launch handover", "Week 4–5"]];
  const timelineRows = timeline.map(([phase, what, when]) => `<tr><td><b>${escapeHtml(phase)}</b></td><td>${escapeHtml(what)}</td><td>${escapeHtml(when)}</td></tr>`).join("");
  const includeList = pkg.includes.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const excludeList = pkg.excludes.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const careLine = care.price > 0
    ? `<b style="color:var(--navy)">Optional care after launch:</b> ${escapeHtml(care.name)} from <b style="color:var(--navy)">KES ${money(care.price)}/month</b>, ${escapeHtml(care.note)}.`
    : `<b style="color:var(--navy)">Care after launch:</b> no monthly care plan selected; hosting and support can be quoted separately.`;
  const addonsRow = addons > 0
    ? `<tr><td><b>Additional items</b><br><span class="small">${escapeHtml(addonsNote)}</span></td><td>One-off</td><td>[${money(addons)}]</td></tr>`
    : `<tr><td><b>Additional items</b><br><span class="small">[Extra pages, copywriting, integrations, e-commerce, migration or other scope]</span></td><td>One-off</td><td>[0]</td></tr>`;
  const careRow = care.price > 0
    ? `<tr><td><b>Optional: ${escapeHtml(care.name)} after launch</b><br><span class="small">Hosting/SSL coordination, backups, updates, monitoring, small edits and support</span></td><td>Monthly</td><td>[${money(care.price)}] / month</td></tr>`
    : "";
  const notes = text(input.notes);
  const notesHtml = notes ? `<div class="callout"><b>Notes for this quotation</b><p>${escapeHtml(notes)}</p></div>` : "";
  const providerAlt = provider.alt !== provider.email ? ` · ${escapeHtml(provider.alt)}` : "";

  return `<!doctype html>
<html lang="en-KE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(provider.name)} Quotation — ${escapeHtml(business)}</title>
<style>${documentCss()}</style>
</head>
<body>
${printToolbar()}
<section class="page">
  <header class="doc-head">
    <div class="brand"><img src="https://medyspace.co.ke/icon.svg" alt="${escapeHtml(provider.name)}"><div><div class="brand__name">${escapeHtml(provider.name)}</div><div class="brand__sub">Technology · Business Systems · Digital</div></div></div>
    <div class="doc-meta"><div>Quotation No. <b>${escapeHtml(quoteNo)}</b></div><div>Date <b>${escapeHtml(date)}</b></div><div>Valid until <b>${escapeHtml(formatDate(validUntil))}</b></div></div>
  </header>
  <div class="quote-hero">
    <div class="eyebrow">Quotation</div>
    <h1>A website built to <em>bring in enquiries.</em></h1>
    <p class="lede">Prepared for <b style="color:#fff">${escapeHtml(business)}</b>. This quotation sets out the recommended scope, guide pricing, timeline and next steps. Final pricing and terms are confirmed once the scope is agreed in writing.</p>
  </div>
  <div class="quote-meta">
    <div><span>Prepared for</span><b>${escapeHtml(contact)}<br>${escapeHtml(business)}</b></div>
    <div><span>Prepared by</span><b>${escapeHtml(provider.name)}<br>Nairobi, Kenya</b></div>
    <div><span>Project</span><b>${escapeHtml(project)}</b></div>
    <div><span>Quote validity</span><b>${validDays} days</b></div>
  </div>
  <div class="package-box">
    <div class="package-box__top">
      <div>
        <span class="eyebrow" style="margin-bottom:4px">Recommended package</span>
        <h2>${escapeHtml(pkg.name)}</h2>
        <p class="small" style="margin-top:3px">${escapeHtml(pkg.detail)}</p>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
        ${pkg.key === "growth" ? '<span class="badge">Recommended</span>' : ""}
        <div class="price-big"><span>Guide rate</span><b>KES ${money(pkg.price)}</b><small>one-off · excluding VAT where applicable</small></div>
      </div>
    </div>
    <p class="small" style="margin-bottom:1mm">${careLine}</p>
  </div>
  <div class="cols-2" style="margin-bottom:6mm">
    <div>
      <div class="section-head" style="margin-bottom:3px"><span class="sec-no">01</span><h2>What is included</h2></div>
      <ul class="two-col-list">${includeList}</ul>
    </div>
    <div>
      <div class="section-head" style="margin-bottom:3px"><span class="sec-no">02</span><h2>What is not included</h2></div>
      <ul class="plain-list">${excludeList}</ul>
    </div>
  </div>
  ${notesHtml}
  <div class="callout">
    <b>How the scope is confirmed</b>
    <p>We will review your current website, services, customers and goals before production. The final pages, content responsibilities and integrations are written into the agreed scope. Anything extra is quoted before work starts.</p>
  </div>
  <div class="doc-foot"><div><b>${escapeHtml(provider.name)}</b> · ${escapeHtml(provider.website)} · ${escapeHtml(provider.email)}${providerAlt}</div><div class="page-no">Page 1</div></div>
</section>
<section class="page page--quote2">
  <header class="doc-head">
    <div class="brand"><img src="https://medyspace.co.ke/icon.svg" alt="${escapeHtml(provider.name)}"><div><div class="brand__name">${escapeHtml(provider.name)}</div><div class="brand__sub">Quotation</div></div></div>
    <div class="doc-meta"><div>Quotation No. <b>${escapeHtml(quoteNo)}</b></div><div>Client <b>${escapeHtml(business)}</b></div></div>
  </header>
  <div class="section">
    <div class="section-head"><span class="sec-no">03</span><h2>Estimated timeline</h2></div>
    <table><thead><tr><th>Phase</th><th>What happens</th><th>Timing</th></tr></thead><tbody>${timelineRows}</tbody></table>
    <p class="small" style="margin-top:3mm">Timeline starts from receipt of the deposit and complete inputs. Delays in feedback, content or access may shift the dates. Estimated delivery: <b>${escapeHtml(pkg.delivery)}</b>. Final dates are confirmed in the written scope.</p>
  </div>
  <div class="section">
    <div class="section-head"><span class="sec-no">04</span><h2>Investment</h2></div>
    <table>
      <thead><tr><th>Item</th><th>Billing</th><th>Amount (KES)</th></tr></thead>
      <tbody>
        <tr><td><b>${escapeHtml(pkg.name)} website</b><br><span class="small">${escapeHtml(pkg.detail)}</span></td><td>One-off</td><td>[${money(pkg.price)}]</td></tr>
        ${careRow}
        ${addonsRow}
        <tr><td><b>Third-party costs</b><br><span class="small">[Domain, hosting, licences or payment fees — passed through at cost or included up to allowance]</span></td><td>As incurred / allowance</td><td>[At cost]</td></tr>
        <tr><td><b>VAT</b><br><span class="small">Add 16% where applicable</span></td><td>—</td><td>[${money(vat)}]</td></tr>
        <tr class="total"><td>Total one-off (excluding VAT)</td><td></td><td>KES [${money(totalOneOff)}]</td></tr>
      </tbody>
    </table>
  </div>
  <div class="section" style="margin-top:1mm">
    <div class="section-head"><span class="sec-no">05</span><h2>Payment schedule</h2></div>
    <table><thead><tr><th>Stage</th><th>Share</th><th>Amount (KES)</th></tr></thead><tbody>${paymentRows}</tbody></table>
    <p class="small" style="margin-top:3mm">${care.price > 0 ? `Monthly care is billed in advance once the included support period ends. ` : ""}Standard payment terms: 50% deposit to start and the 50% balance on delivery. Payment is by bank transfer or M-PESA only; MEDYSPACE does not collect card details. Fees are payable by the due date on the invoice.</p>
  </div>
  <div class="warm">
    <b>Guide pricing and scope note</b>
    <p>All prices in this quotation are guide rates unless stated as fixed after scope review. Published rates are indicative and subjective to scope, requirements, ${escapeHtml(provider.name)}'s understanding of the Client's needs, third-party costs and any changes to the work, and may change. This quotation is valid for ${validDays} days and is not a binding contract until accepted in writing and the parties sign the Service Agreement. A quote becomes binding only when set out in writing and accepted.</p>
  </div>
  <div class="accept-box">
    <h3>Acceptance</h3>
    <p class="small">By signing below, the Client accepts this quotation and confirms the stated scope, fees and payment schedule. ${escapeHtml(provider.name)} will countersign and issue the deposit invoice.</p>
    <div class="accept-grid">
      <div><div class="sign-line">For the Client: <b>${escapeHtml(business)}</b><br><br>Name / Title: ________________________________<br><br>Signature: ___________________________________<br><br>Date: ${escapeHtml(date)}</div></div>
      <div><div class="sign-line">For ${escapeHtml(provider.name)}: <b>${escapeHtml(provider.name)}</b><br><br>Name / Title: ________________________________<br><br>Signature: ___________________________________<br><br>Date: ${escapeHtml(date)}</div></div>
    </div>
  </div>
  <div class="doc-foot"><div><b>${escapeHtml(provider.name)}</b> · ${escapeHtml(provider.website)} · ${escapeHtml(provider.email)}${providerAlt}</div><div class="page-no">Page 2</div></div>
</section>
</body>
</html>`;
}

export function renderContractHtml(input: {
  lead: Json;
  profile: BusinessProfile;
  packageKey?: unknown;
  agreementNumber?: unknown;
  quotationNumber?: unknown;
  date?: unknown;
  fee?: unknown;
  timelineWeeks?: unknown;
}): string {
  const lead = input.lead;
  const pkg = packageOf(input.packageKey);
  const provider = providerOf(input.profile);
  const business = text(lead.business) || "Client legal name";
  const contact = text(lead.contactName) || "Contact name";
  const email = text(lead.email) || "Client email";
  const phone = text(lead.phone) || "Client phone / WhatsApp";
  const area = text(lead.area);
  const address = area ? `${area}, Nairobi` : "Postal / physical address";
  const now = new Date();
  const date = text(input.date) || formatDate(now);
  const agreementNo = text(input.agreementNumber) || defaultNumber("AGR");
  const quoteNo = text(input.quotationNumber) || defaultNumber("QUO");
  const fee = input.fee != null && Number.isFinite(Number(input.fee)) ? Number(input.fee) : pkg.price;
  const timeline = text(input.timelineWeeks) || pkg.delivery;
  const template = readFileSync(resolve(SOURCE_DIR, "service-agreement.html"), "utf8");
  const css = documentCss();
  const replacements: Array<[string, string]> = [
    ["[MEDY-AGR-YYYY-###]", agreementNo],
    ["[MEDY-QUO-YYYY-###]", quoteNo],
    ["[DD Month YYYY]", date],
    ["[Client legal name]", business],
    ["[Registration or ID number, if applicable]", "Registration or ID number (if applicable)"],
    ["[Postal / physical address]", address],
    ["[Contact name and title]", contact],
    ["[Client email]", email],
    ["[Client phone / WhatsApp]", phone],
    ["[Project name]", `${pkg.name} website`],
    ["[Package: Landing Page / Presence Starter / Business Growth / Custom]", pkg.name],
    ["[KES 0,000]", `KES ${money(fee)}`],
    ["[00 weeks]", timeline],
    ["[Name]", contact.includes(" ") ? contact.split(/\s+/)[0]! : "Authorised signatory"],
    ["[Title]", "Authorised signatory"],
  ];
  let html = template;
  for (const [token, value] of replacements) {
    html = html.split(token).join(escapeHtml(value));
  }
  html = html
    .replace(/<link rel="stylesheet" href="\.\.\/assets\/document\.css">/, `<style>${css}</style>`)
    .replace(/\.\.\/assets\/icon\.svg/g, "https://medyspace.co.ke/icon.svg")
    .replace(/<body>/, `<body>${printToolbar()}`)
    .replace(/MEDYSPACE/g, escapeHtml(provider.name))
    .replace(/medyspace\.co\.ke/g, escapeHtml(provider.website))
    .replace(/medyspaces@gmail\.com/g, escapeHtml(provider.email))
    .replace(/hemedymhd@gmail\.com/g, escapeHtml(provider.alt));
  // Restore brand spelling if the provider replacement touched the icon alt etc.
  return html;
}

export function documentRoutes(app: FastifyInstance, db: PrismaClient): void {
  const loadContext = async (body: Json) => {
    const workspaceId = text(body.workspaceId);
    const leadId = text(body.leadId);
    if (!workspaceId) return { error: "workspaceId required" as const };
    if (!leadId) return { error: "leadId required" as const };
    const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
    if (!lead) return { error: "lead_not_found" as const };
    const profile = await loadProfile(db, workspaceId);
    return { workspaceId, lead: lead as unknown as Json, profile };
  };

  app.post("/v1/documents/quotation", async (req, reply) => {
    const body = bodyOf(req);
    const ctx = await loadContext(body);
    if ("error" in ctx) {
      return reply.status(ctx.error === "lead_not_found" ? 404 : 400).send({ error: ctx.error });
    }
    const packageKey = packageOf(body.packageKey).key;
    const quoteNumber = text(body.quoteNumber) || defaultNumber("QUO");
    const html = renderQuotationHtml({
      lead: ctx.lead,
      profile: ctx.profile,
      packageKey,
      carePlan: body.carePlan,
      quoteNumber,
      date: body.date,
      validDays: body.validDays,
      projectName: body.projectName,
      addonsAmount: body.addonsAmount,
      addonsNote: body.addonsNote,
      notes: body.notes,
    });
    const slug = (text(ctx.lead.business) || "client").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    return reply.send({ html, filename: `${providerOf(ctx.profile).name.replace(/[^A-Za-z0-9]+/g, "-")}-Quotation-${quoteNumber}-${slug}.html`, kind: "quotation", quoteNumber, packageKey });
  });

  app.post("/v1/documents/contract", async (req, reply) => {
    const body = bodyOf(req);
    const ctx = await loadContext(body);
    if ("error" in ctx) {
      return reply.status(ctx.error === "lead_not_found" ? 404 : 400).send({ error: ctx.error });
    }
    const packageKey = packageOf(body.packageKey).key;
    const agreementNumber = text(body.agreementNumber) || defaultNumber("AGR");
    const html = renderContractHtml({
      lead: ctx.lead,
      profile: ctx.profile,
      packageKey,
      agreementNumber,
      quotationNumber: body.quotationNumber,
      date: body.date,
      fee: body.fee,
      timelineWeeks: body.timelineWeeks,
    });
    const slug = (text(ctx.lead.business) || "client").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    return reply.send({ html, filename: `${providerOf(ctx.profile).name.replace(/[^A-Za-z0-9]+/g, "-")}-Service-Agreement-${agreementNumber}-${slug}.html`, kind: "contract", agreementNumber, packageKey });
  });
}
