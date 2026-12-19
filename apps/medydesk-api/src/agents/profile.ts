/**
 * Workspace business profile + playbooks.
 *
 * The platform ships no company-specific copy. Each workspace describes what
 * it sells, how it sounds, who it targets and which screening playbook it uses.
 * MEDYSPACE and a furniture/hospitality seller are merely templates.
 */
import type { PrismaClient } from "@prisma/client";
import { completeWithChain } from "./composer.js";

export interface BusinessProfile {
  companyName: string;
  website: string;
  description: string;
  whatWeSell: string[];
  valueProps: string[];
  offers: string[];
  proof: string[];
  bannedClaims: string[];
  tone: string[];
  signature: string;
  senderEmail: string;
  bookingLink: string;
  targetCustomers: string[];
  persisted?: boolean;
}

export interface PlaybookSegment {
  name: string;
  description: string;
  criteria: string[];
}

export interface PlaybookConfig {
  template: string;
  summary: string;
  segments: PlaybookSegment[];
  sources: Array<{ id: string; label: string; note?: string }>;
  probes: Array<{ id: string; label: string; note?: string }>;
  findings: Array<{ code: string; label: string; category: string; pitch: string }>;
  offerRules: Array<{ offer: string; when: string[]; pitch: string }>;
  qualification: Array<{ key: string; label: string; question: string }>;
  scoring: { valueWeight: number; winFit: number; winGap: number; winConfidence: number };
}

export interface PlaybookTemplate {
  id: string;
  name: string;
  description: string;
  config: PlaybookConfig;
}

export const PLAYBOOK_TEMPLATES: Record<string, PlaybookTemplate> = {
  "medyspace-website": {
    id: "medyspace-website",
    name: "Website discovery & conversion",
    description: "Established SMEs and mid-market businesses across Kenya and remote/international English-speaking markets whose website does not turn visitors into enquiries, bookings or sales.",
    config: {
      template: "medyspace-website",
      summary: "Target established SMEs, mid-market and high-ticket businesses countrywide in Kenya as the home-market priority, plus remote and international English-speaking businesses when fit. Audit their public website for discovery, conversion, trust, mobile and performance; pitch outcomes in plain language, with published guide rates as starting points only.",
      segments: [
        { name: "Dental, medical & specialist clinics", description: "Clinics, dental practices, diagnostic centres and specialist care providers that need patient bookings and trust online.", criteria: ["established practice or clinic", "accepts appointments", "Kenya countrywide or international remote"] },
        { name: "Professional & financial services", description: "Law firms, accountants, consultants, financial services and B2B professional firms.", criteria: ["credible website or domain email", "B2B or high-ticket services", "decision-maker reachable"] },
        { name: "Property, construction & design", description: "Real estate, architecture, engineering, construction, interiors and design businesses.", criteria: ["project-based or high-ticket work", "public portfolio or listings", "established presence"] },
        { name: "Education & training", description: "Private schools, colleges, training institutes and specialist education providers.", criteria: ["admissions or enrolments", "campus or recognised programme", "parent or student enquiries"] },
        { name: "Hospitality, events & travel", description: "Hotels, lodges, event venues, event services and travel businesses.", criteria: ["bookings or enquiries", "venue or property detail", "established operation, not a micro stall"] },
        { name: "Industrial, logistics & automotive", description: "Manufacturers, distributors, transport and logistics firms, dealers and established automotive services.", criteria: ["B2B or quote-led work", "premises or operations", "multiple contact routes or team signals"] },
        { name: "High-ticket local & retail", description: "Established spas, wellness centres, pharmacies, hardware and specialist retail with real premises and growth potential.", criteria: ["premium or high-ticket services", "branded domain or established footfall", "not a micro stall"] },
        { name: "Corporate & enterprise (ABM)", description: "Larger companies and institutions with procurement or multiple departments; handle selectively, not with bulk outreach.", criteria: ["multiple branches or departments", "procurement or tender path", "paid discovery rather than free spec work"] },
        { name: "International remote & diaspora", description: "English-speaking businesses outside Kenya that are comfortable buying and receiving services remotely worldwide.", criteria: ["outside Kenya", "clear public website or online footprint", "remote-friendly decision-maker", "Kenya countrywide stays the priority"] },
      ],
      sources: [
        { id: "overture", label: "Overture Places inventory", note: "Open licensed business listings across target mid-market and local categories." },
        { id: "website", label: "Business website", note: "Robots-respecting, max 5 pages." },
        { id: "search", label: "Public web search", note: "Directory, official-site and public footprint verification." },
      ],
      probes: [
        { id: "account_fit", label: "Account fit tier from public proxies (category, website, domain email, phone lines, area, maturity)" },
        { id: "multi_page_crawl", label: "Homepage + high-intent pages (contact, booking, services, about, team)" },
        { id: "forms", label: "Contact, enquiry and booking forms; static validation hints" },
        { id: "seo", label: "Title, description, H1, structured data, sitemap, search presence" },
        { id: "conversion", label: "Clear next step: booking, WhatsApp, call, form, quote request, CTA copy" },
        { id: "trust", label: "HTTPS, domain expiry risk" },
        { id: "mobile", label: "Mobile viewport and layout readiness" },
        { id: "performance", label: "Mobile PageSpeed / LCP when available" },
      ],
      findings: [
        { code: "no_website", label: "No website found", category: "conversion", pitch: "Customers cannot find or buy from you online." },
        { code: "website_unreachable", label: "Website not loading", category: "reachability", pitch: "Visitors hit a dead end." },
        { code: "site_not_secure", label: "Not secure warning", category: "trust", pitch: "Browsers warn visitors, which costs enquiries." },
        { code: "not_mobile_friendly", label: "Hard to use on phones", category: "mobile", pitch: "Most local customers browse on a phone." },
        { code: "no_clear_next_step", label: "No clear next step", category: "conversion", pitch: "Interested visitors do not know how to contact or buy." },
        { code: "no_booking_path", label: "No booking path", category: "conversion", pitch: "Appointments depend on manual messages or calls." },
        { code: "no_contact_form", label: "No enquiry form", category: "conversion", pitch: "Visitors who will not call have no easy way to ask." },
        { code: "weak_form_validation", label: "Enquiry form needs validation", category: "conversion", pitch: "Enquiries can arrive incomplete or fail to send." },
        { code: "missing_seo_description", label: "Weak search snippet", category: "discovery", pitch: "Google has to guess what the business offers." },
        { code: "search_visibility_weak", label: "Hard to find in search", category: "discovery", pitch: "Directories or competitors show up before the business." },
        { code: "slow_site", label: "Slow on mobile", category: "performance", pitch: "People leave before the page loads." },
        { code: "domain_expiry_risk", label: "Domain expiry risk", category: "trust", pitch: "The site and email could go offline." },
      ],
      offerRules: [
        { offer: "website", when: ["no_website", "website_unreachable", "not_mobile_friendly"], pitch: "A website built to turn visitors into enquiries and bookings. Guide packages: Landing Page from KES 30,000, Presence Starter from KES 45,000, Business Growth from KES 75,000 ? indicative and subject to scope." },
        { offer: "booking", when: ["no_booking_path", "no_clear_next_step", "no_contact_form", "weak_form_validation"], pitch: "Simple booking and enquiry paths that capture customers." },
        { offer: "seo", when: ["missing_seo_description", "search_visibility_weak"], pitch: "Better visibility when customers search for the service." },
        { offer: "care", when: ["site_not_secure", "slow_site", "domain_expiry_risk"], pitch: "Care, hosting and fixes that keep the site fast, secure and online. Essential Care from KES 10,000/month guide rate; scope confirmed in writing." },
      ],
      qualification: [
        { key: "need", label: "what they need", question: "What are you trying to fix or launch first?" },
        { key: "timeline", label: "timeline", question: "When do you need it live by?" },
        { key: "budgetBand", label: "budget range", question: "Do you have a budget range in mind? Guide packages start at KES 30,000 for a Landing Page, KES 45,000 for Presence Starter and KES 75,000 for Business Growth; final pricing is subject to scope and what you need." },
        { key: "decisionMaker", label: "who decides", question: "Who else will weigh in on the decision?" },
        { key: "location", label: "location", question: "Which town or area is the business in?" },
      ],
      scoring: { valueWeight: 0.7, winFit: 0.45, winGap: 0.35, winConfidence: 0.2 },
    },
  },
  "furniture-hospitality": {
    id: "furniture-hospitality",
    name: "Furniture & hospitality projects",
    description: "Example playbook for a furniture brand selling to hotels, lodges, restaurants and designers.",
    config: {
      template: "furniture-hospitality",
      summary: "Find hospitality and commercial properties with a concrete reason to buy furniture or fittings: openings, renovations, new venues or outdoor spaces. Pitch project fit and a low-friction next step (samples, mock-up or site visit).",
      segments: [
        { name: "Boutique hotels & lodges", description: "Independent properties with 15–120 rooms.", criteria: ["independent or small group", "public site or tourism listing", "bar, restaurant, pool or event spaces"] },
        { name: "Restaurants, cafés & bars", description: "Venues opening, expanding or refreshing interiors.", criteria: ["new opening or renovation", "seating area or terrace", "contact route on own site"] },
        { name: "Interior designers & project studios", description: "Studios furnishing client hospitality projects.", criteria: ["hospitality portfolio", "public contact route", "active projects"] },
        { name: "Event venues & clubs", description: "Spaces that refresh seating and furniture regularly.", criteria: ["weddings or corporate events", "outdoor or terrace space", "public venue details"] },
      ],
      sources: [
        { id: "hospitality_directories", label: "Hospitality & tourism directories", note: "Public property listings for target towns." },
        { id: "property_websites", label: "Property websites and venue pages", note: "Verify room counts, spaces and contact routes on the property's own site." },
        { id: "public_news_search", label: "Public news & opening announcements", note: "Search for openings, refurbishments and new venues." },
        { id: "csv", label: "Uploaded prospect CSV", note: "Owner-provided lists remain first-class." },
      ],
      probes: [
        { id: "property_profile", label: "Property type, room/seat count, public spaces" },
        { id: "opening_or_renovation", label: "New opening, expansion or refurbishment signal" },
        { id: "outdoor_or_event_space", label: "Terrace, pool, garden or event space" },
        { id: "image_or_catalogue_need", label: "Product imagery, catalogue or quote path on their site" },
        { id: "contact_route", label: "Public general/manager/procurement contact route" },
      ],
      findings: [
        { code: "new_opening", label: "New opening", category: "timing", pitch: "New venues need furniture and fittings before opening." },
        { code: "renovation_signal", label: "Renovation / refurbishment", category: "timing", pitch: "A refresh is the right moment to propose new pieces." },
        { code: "outdoor_space", label: "Outdoor or event space", category: "opportunity", pitch: "Outdoor dining, pool or event areas need durable sets." },
        { code: "growth_signal", label: "Expansion or new branch", category: "timing", pitch: "More rooms or seats mean more furniture." },
        { code: "no_quote_path", label: "No easy quote or sample request on their site", category: "conversion", pitch: "Make it easy for their team to request samples or a quote." },
        { code: "visual_gap", label: "Weak product visuals or category pages", category: "discovery", pitch: "Property buyers judge furniture from clear photos and specs." },
      ],
      offerRules: [
        { offer: "samples", when: ["new_opening", "no_quote_path"], pitch: "A curated sample box or swatch set for the property." },
        { offer: "concept", when: ["renovation_signal", "outdoor_space", "visual_gap"], pitch: "A no-obligation concept or moodboard for one space." },
        { offer: "project_quote", when: ["growth_signal", "new_opening"], pitch: "A room-by-room quote for the opening or expansion." },
        { offer: "contract_supply", when: [], pitch: "Contract-grade furniture supply with lead-time planning." },
      ],
      qualification: [
        { key: "propertyType", label: "property type", question: "Is this for a hotel, restaurant, lodge or another space?" },
        { key: "scale", label: "rooms or seats", question: "Roughly how many rooms, seats or units are involved?" },
        { key: "timeline", label: "timeline", question: "When would the furniture need to be on site?" },
        { key: "decisionMaker", label: "who decides", question: "Who is handling the interiors or purchasing decision?" },
      ],
      scoring: { valueWeight: 0.7, winFit: 0.4, winGap: 0.35, winConfidence: 0.25 },
    },
  },
};

export function templateList() {
  return Object.values(PLAYBOOK_TEMPLATES).map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    summary: t.config.summary,
    segments: t.config.segments,
    sources: t.config.sources,
    probes: t.config.probes,
    offers: t.config.offerRules,
  }));
}

function strings(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(/\r?\n|,/).map((v) => v.trim()).filter(Boolean);
  return [];
}

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function normaliseProfile(input: Record<string, unknown>, fallback: Partial<BusinessProfile> = {}): BusinessProfile {
  const profileJson = (typeof input.profileJson === "object" && input.profileJson ? input.profileJson : input) as Record<string, unknown>;
  const pick = (key: string) => (profileJson[key] !== undefined ? profileJson[key] : input[key]);
  return {
    companyName: cleanString(input.companyName) || cleanString(pick("companyName")) || fallback.companyName || "Your company",
    website: cleanString(input.website ?? pick("website") ?? fallback.website) || "",
    description: cleanString(input.description ?? pick("description") ?? fallback.description) || "",
    whatWeSell: strings(pick("whatWeSell") ?? fallback.whatWeSell),
    valueProps: strings(pick("valueProps") ?? fallback.valueProps),
    offers: strings(pick("offers") ?? fallback.offers),
    proof: strings(pick("proof") ?? fallback.proof),
    bannedClaims: strings(pick("bannedClaims") ?? fallback.bannedClaims),
    tone: strings(pick("tone") ?? fallback.tone),
    signature: cleanString(pick("signature") ?? fallback.signature) || "",
    senderEmail: cleanString(pick("senderEmail") ?? fallback.senderEmail) || "",
    bookingLink: cleanString(pick("bookingLink") ?? fallback.bookingLink) || "",
    targetCustomers: strings(pick("targetCustomers") ?? fallback.targetCustomers),
  };
}

export function signatureLines(profile: BusinessProfile): string[] {
  const raw = profile.signature.trim();
  if (raw) return raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const lines: string[] = [];
  const sender = profile.senderEmail ? "" : "";
  void sender;
  lines.push("The team");
  lines.push(profile.companyName);
  if (profile.website) {
    try {
      lines.push(new URL(profile.website).hostname.replace(/^www\./, ""));
    } catch {
      lines.push(profile.website);
    }
  }
  return lines;
}

export async function loadProfile(db: PrismaClient, workspaceId: string): Promise<BusinessProfile> {
  const row = await db.workspaceProfile.findUnique({ where: { workspaceId } });
  if (row) {
    return normaliseProfile({
      companyName: row.companyName,
      website: row.website,
      description: row.description,
      profileJson: row.profileJson,
    }, { companyName: row.companyName, website: row.website ?? "", description: row.description ?? "", persisted: true });
  }
  const facts = await db.workspaceFact.findMany({
    where: { workspaceId, active: true },
    orderBy: [{ kind: "asc" }, { title: "asc" }],
    take: 40,
  });
  const factByTitle = (title: string) => facts.find((f) => f.title.toLowerCase() === title.toLowerCase())?.body ?? "";
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId } }).catch(() => null);
  const description = factByTitle("What the company does");
  const companyName = cleanString(workspace?.name) || "Your company";
  return normaliseProfile(
    {
      companyName,
      description,
      signature: factByTitle("Signature") || `${companyName}`,
      tone: factByTitle("Tone") ? [factByTitle("Tone")] : [],
    },
    { companyName, persisted: false },
  );
}

export async function syncProfileFacts(db: PrismaClient, workspaceId: string, profile: BusinessProfile): Promise<void> {
  const upsert = async (kind: string, title: string, body: string) => {
    if (!body.trim()) return;
    await db.workspaceFact.upsert({
      where: { workspaceId_kind_title: { workspaceId, kind, title } },
      update: { body, active: true },
      create: { workspaceId, kind, title, body, source: "Business profile" },
    });
  };
  if (profile.description) await upsert("fact", "What the company does", profile.description);
  if (profile.whatWeSell.length) await upsert("fact", "What we sell", profile.whatWeSell.join(", "));
  if (profile.offers.length) await upsert("fact", "Offers", profile.offers.join("; "));
  if (profile.valueProps.length) await upsert("fact", "Value proposition", profile.valueProps.join("; "));
  if (profile.proof.length) await upsert("fact", "Proof", profile.proof.join("; "));
  if (profile.targetCustomers.length) await upsert("fact", "Who we serve", profile.targetCustomers.join("; "));
  if (profile.tone.length) await upsert("voice", "Tone", profile.tone.join(" "));
  if (profile.bannedClaims.length) await upsert("rule", "Claims to avoid", profile.bannedClaims.join("; "));
  if (profile.signature) await upsert("voice", "Signature", profile.signature);
}

export async function saveProfile(db: PrismaClient, workspaceId: string, input: Record<string, unknown>): Promise<BusinessProfile> {
  const current = await loadProfile(db, workspaceId);
  const merged = normaliseProfile(input, current);
  const json = {
    whatWeSell: merged.whatWeSell,
    valueProps: merged.valueProps,
    offers: merged.offers,
    proof: merged.proof,
    bannedClaims: merged.bannedClaims,
    tone: merged.tone,
    signature: merged.signature,
    senderEmail: merged.senderEmail,
    bookingLink: merged.bookingLink,
    targetCustomers: merged.targetCustomers,
  };
  await db.workspaceProfile.upsert({
    where: { workspaceId },
    update: {
      companyName: merged.companyName,
      website: merged.website || null,
      description: merged.description || null,
      profileJson: json as never,
    },
    create: {
      workspaceId,
      companyName: merged.companyName,
      website: merged.website || null,
      description: merged.description || null,
      profileJson: json as never,
    },
  });
  await syncProfileFacts(db, workspaceId, merged);
  return { ...merged, persisted: true };
}

export async function listPlaybooks(db: PrismaClient, workspaceId: string) {
  return db.workspacePlaybook.findMany({
    where: { workspaceId },
    orderBy: [{ active: "desc" }, { updatedAt: "desc" }],
  });
}

export async function createPlaybookFromTemplate(
  db: PrismaClient,
  workspaceId: string,
  templateId: string,
  options: { activate?: boolean; name?: string } = {},
) {
  const template = PLAYBOOK_TEMPLATES[templateId];
  if (!template) throw new Error("unknown_template");
  const existing = await db.workspacePlaybook.findUnique({ where: { workspaceId_name: { workspaceId, name: options.name || template.name } } });
  const activate = options.activate !== false;
  if (activate) {
    await db.workspacePlaybook.updateMany({ where: { workspaceId, active: true }, data: { active: false } });
  }
  const row = existing
    ? await db.workspacePlaybook.update({
        where: { id: existing.id },
        data: { template: template.id, description: template.description, active: activate || existing.active, configJson: template.config as never },
      })
    : await db.workspacePlaybook.create({
        data: {
          workspaceId,
          name: options.name || template.name,
          template: template.id,
          description: template.description,
          active: activate,
          configJson: template.config as never,
        },
      });
  return row;
}

export async function loadActivePlaybook(db: PrismaClient, workspaceId: string) {
  const row = await db.workspacePlaybook.findFirst({ where: { workspaceId, active: true }, orderBy: { updatedAt: "desc" } });
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    template: row.template,
    description: row.description,
    config: row.configJson as unknown as PlaybookConfig,
  };
}

function htmlToText(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export async function draftProfileFromWebsite(inputUrl: string, workspaceName = "Your company"): Promise<{ profile: BusinessProfile; provider: string; model: string; sourceUrl: string }> {
  let url = inputUrl.trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  let parsed: URL;
  try {
    parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("invalid");
  } catch {
    throw new Error("invalid_url");
  }
  const res = await fetch(parsed.href, {
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
    headers: { "user-agent": "MEDYSPACE-Desk/1.0 (+https://medyspace.co.ke; profile draft)", accept: "text/html,application/xhtml+xml" },
  });
  if (!res.ok) throw new Error(`website_http_${res.status}`);
  const raw = (await res.text()).slice(0, 400_000);
  const text = htmlToText(raw).slice(0, 9000);
  const title = htmlToText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] ?? "").slice(0, 160);
  const metaDesc = htmlToText(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(raw)?.[1] ?? "").slice(0, 300);
  const fallback = normaliseProfile({
    companyName: workspaceName !== "Your company" ? workspaceName : title.split(/[|\-–—]/)[0]?.trim() || parsed.hostname.replace(/^www\./, ""),
    website: parsed.href.replace(/\/$/, ""),
    description: metaDesc || title,
    signature: "",
  });
  const system = [
    "You read a company's public website and draft a clear business profile for outbound sales.",
    "Use only what the website actually says. Never invent offers, proof, metrics or clients.",
    "Return strict JSON with keys: companyName, description, whatWeSell (string[]), valueProps (string[]), offers (string[]), proof (string[]), targetCustomers (string[]), tone (string[]), bannedClaims (string[]).",
    "Signature and senderEmail are not inferred here; leave them out. Keep arrays short and factual.",
  ].join("\n");
  const user = [`WEBSITE: ${parsed.href}`, `TITLE: ${title}`, `META DESCRIPTION: ${metaDesc}`, "", "PAGE TEXT:", text].join("\n");
  try {
    const completion = await completeWithChain({ system, user, temperature: 0.3, maxTokens: 800 });
    const cleaned = completion.text.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    const parsedJson = JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned) as Record<string, unknown>;
    const profile = normaliseProfile({ ...parsedJson, website: parsed.href.replace(/\/$/, "") }, { ...fallback, companyName: fallback.companyName });
    return { profile: { ...profile, website: parsed.href.replace(/\/$/, "") }, provider: completion.provider, model: completion.model, sourceUrl: parsed.href };
  } catch (error) {
    if (String((error as Error)?.message ?? "").includes("no_llm_configured")) {
      return { profile: fallback, provider: "template", model: "website-basics", sourceUrl: parsed.href };
    }
    return { profile: fallback, provider: "template", model: "website-basics", sourceUrl: parsed.href };
  }
}
