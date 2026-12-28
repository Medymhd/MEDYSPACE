/**
 * Convert discovered candidates + optional live website screening into
 * workspace-scoped Recon Cards. Scores are explicit public proxies (not
 * verified revenue or client facts) and every finding cites its source URL.
 */
import { createHash } from "node:crypto";
import { DISCOVERY_CATEGORIES } from "./catalog.js";
import { screenWebsite, type SiteScreeningResult } from "./screen.js";
import type { DiscoveryCandidate } from "./providers.js";

const FREE_EMAIL_HOSTS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "ymail.com", "outlook.com", "hotmail.com",
  "hotmail.co.uk", "live.com", "msn.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com",
  "mail.com", "zoho.com",
]);
const GENERIC_EMAIL_LOCALS = new Set([
  "info", "contact", "contacts", "hello", "hi", "admin", "administrator", "sales", "support", "bookings",
  "booking", "reception", "office", "enquiries", "enquiry", "inquiries", "inquiry", "mail", "email", "team",
  "care", "customercare", "orders", "order", "service", "services", "frontdesk", "appointments", "appointment",
  "help", "marketing", "accounts", "billing",
]);
const PREMIUM_AREAS = new Set([
  "westlands", "kilimani", "kileleshwa", "lavington", "gigiri", "riverside", "parklands", "upper hill",
  "nairobi cbd", "cbd", "karen", "runda", "muthaiga", "spring valley", "hurlingham", "loresho", "kitisuru",
  "rosslyn", "nyari", "woodley",
]);
const ACCOUNT_CATEGORY_TIER: Record<string, number> = {
  professional: 45, property: 42, healthcare: 42, education: 41, industrial: 41, hospitality: 38, automotive: 38,
  creative: 36, dental: 38, pharmacy: 32, hardware: 30, salon: 20, restaurant: 14, other: 18,
};

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function tierFor(score: number): string {
  if (score >= 85) return "enterprise";
  if (score >= 70) return "core";
  if (score >= 55) return "high_ticket_local";
  if (score >= 35) return "small";
  return "micro";
}

function mapGroupForTier(candidate: DiscoveryCandidate): string {
  const group = candidate.categoryGroup;
  if (group === "dental") return "healthcare";
  if (group === "restaurant" || group === "hospitality") return "hospitality";
  return ACCOUNT_CATEGORY_TIER[group] ? group : "other";
}

function pickEmail(candidate: DiscoveryCandidate, screening: SiteScreeningResult | null): { email: string | null; observed: boolean } {
  if (screening?.emails.length) return { email: screening.emails[0]!, observed: true };
  if (candidate.email) return { email: candidate.email.toLowerCase(), observed: false };
  return { email: null, observed: false };
}

function pickPhone(candidate: DiscoveryCandidate, screening: SiteScreeningResult | null): string | null {
  return candidate.phone || screening?.phones[0] || null;
}

function contactQualityFor(input: {
  emails: string[];
  observedEmail: boolean;
  phone: string | null;
  socials: Array<{ platform: string; url: string }>;
}): { score: number; label: string } {
  if (!input.emails.length) {
    if (input.phone) return { score: 45, label: "Phone listed · no email yet" };
    if (input.socials.length) return { score: 25, label: "Social route only" };
    return { score: 0, label: "No contact route yet" };
  }
  const email = input.emails[0]!;
  const [local = "", domain = ""] = email.split("@");
  const custom = Boolean(domain) && !FREE_EMAIL_HOSTS.has(domain);
  const named = local.length >= 3 && !GENERIC_EMAIL_LOCALS.has(local) && !/^\d+$/.test(local);
  let score = 35 + (custom ? 25 : 0) + (named ? 15 : 0) + (input.observedEmail ? 20 : 0);
  if (input.phone) score += 3;
  if (input.socials.length) score += 2;
  const label = `${input.observedEmail ? "website-observed" : "listing"} · ${custom ? "custom domain" : "free webmail"} · ${named ? "named inbox" : "role inbox"}`;
  return { score: clamp(Math.min(100, score)), label };
}

function accountFitFor(input: {
  candidate: DiscoveryCandidate;
  website: string | null;
  emails: string[];
  phone: string | null;
  socials: Array<{ platform: string; url: string }>;
  bookingOrWhatsApp: boolean;
}): { score: number; tier: string } {
  if (!input.candidate.name) return { score: 0, tier: "closed" };
  const group = mapGroupForTier(input.candidate);
  const categoryTier = ACCOUNT_CATEGORY_TIER[group] ?? ACCOUNT_CATEGORY_TIER.other!;
  const customDomain = input.emails.some((email) => {
    const domain = email.split("@")[1]?.toLowerCase() ?? "";
    return domain && !FREE_EMAIL_HOSTS.has(domain);
  });
  const namedEmail = input.emails.some((email) => {
    const local = email.split("@")[0]?.toLowerCase() ?? "";
    return local.length >= 3 && !GENERIC_EMAIL_LOCALS.has(local) && !/^\d+$/.test(local);
  });
  const socialPlatforms = new Set(input.socials.map((social) => social.platform).filter((p) => p && p !== "google" && p !== "other"));
  const digital =
    (input.website ? 11 : 0) + (customDomain ? 8 : 0) + (input.bookingOrWhatsApp ? 4 : 0) + (socialPlatforms.size > 0 ? 2 : 0);
  const phoneCount = input.phone ? 1 : 0;
  const maturity = (namedEmail ? 5 : 0) + (phoneCount > 0 ? 4 : 0) + (input.emails.length > 1 ? 2 : 0);
  const areaKey = input.candidate.area.toLowerCase();
  const locationAccess = areaKey ? (PREMIUM_AREAS.has(areaKey) ? 12 : 6) : 2;
  const score = clamp(categoryTier + digital + maturity + locationAccess);
  return { score, tier: tierFor(score) };
}

export interface DiscoveryCardRow {
  cardId: string;
  name: string;
  categoryGroup: string | null;
  area: string | null;
  status: string;
  summary: string | null;
  offer: string | null;
  channel: string | null;
  presence: number;
  reach: number;
  gap: number;
  fit: number;
  value: number;
  priority: number;
  opportunity: number;
  accountFit: number;
  accountTier: string;
  contactQuality: number;
  contactLabel: string;
  confidence: number;
  cardJson: Record<string, unknown>;
  observedAt: Date;
}

export interface BuiltDiscoveryCard {
  cardId: string;
  card: Record<string, unknown>;
  row: DiscoveryCardRow;
}

export function cardIdForCandidate(candidate: DiscoveryCandidate): string {
  const digest = createHash("sha1")
    .update(`${candidate.provider}|${candidate.sourceId}|${candidate.area.toLowerCase()}`)
    .digest("hex")
    .slice(0, 16);
  return `rc_${digest}`;
}

export function buildDiscoveryCard(
  candidate: DiscoveryCandidate,
  screening: SiteScreeningResult | null,
  opts: { now?: Date } = {},
): BuiltDiscoveryCard {
  const now = opts.now ?? new Date();
  const cardId = cardIdForCandidate(candidate);
  const def = DISCOVERY_CATEGORIES[candidate.categoryKey];
  const emails = [...new Set([...(screening?.emails ?? []), ...(candidate.email ? [candidate.email] : [])].filter(Boolean))];
  const phone = pickPhone(candidate, screening);
  const emailPick = pickEmail(candidate, screening);
  const website = candidate.website || screening?.finalUrl || null;
  const socials = [...(candidate.socials ?? []), ...(screening?.socials ?? [])].slice(0, 6);
  const findings = (screening?.findings ?? []).map((finding) => ({
    code: finding.code,
    title: finding.title,
    category: finding.category,
    severity: finding.severity,
    confidence: finding.confidence,
    claim: finding.claim,
    plainImpact: finding.plainImpact,
    impact: finding.severity === "high" ? 80 : finding.severity === "medium" ? 55 : 30,
    sourceUrl: finding.sourceUrl,
    observedAt: finding.observedAt,
  }));
  const contact = contactQualityFor({ emails, observedEmail: emailPick.observed, phone, socials });
  const fitScore = accountFitFor({
    candidate, website, emails, phone, socials, bookingOrWhatsApp: Boolean(screening?.bookingOrWhatsApp),
  });

  const reach = emailPick.email ? (emailPick.observed ? 90 : 80) : phone ? 65 : website ? 45 : socials.length ? 30 : 10;
  const presence = website ? (screening?.reachable ? Math.max(35, screening.websiteScore) : 25) : 20;
  const gap = findings.length
    ? clamp(60 + findings.length * 8)
    : website
      ? (screening?.reachable ? 55 : 75)
      : 65;
  const confidence = website
    ? (screening?.reachable ? 62 : 50)
    : candidate.provider === "google_places" ? 48 : phone || emailPick.email ? 45 : 38;
  const value = 60;
  const fit = clamp(fitScore.score);
  const reachability = reach;
  const rawOpportunity = 0.55 * gap + 0.20 * reachability + 0.15 * fit + 0.10 * confidence + (value - 50) * 0.1;
  const opportunity = clamp(rawOpportunity);
  const priority = opportunity;

  const firstFinding = findings[0];
  let offer = "website";
  let offerRationale = "No website screening data yet; propose a short website/conversion conversation.";
  if (firstFinding) {
    if (["not_mobile_friendly", "website_unreachable"].includes(firstFinding.code)) {
      offer = "website";
      offerRationale = firstFinding.plainImpact;
    } else if (["no_booking_path", "no_contact_form"].includes(firstFinding.code)) {
      offer = "booking";
      offerRationale = firstFinding.plainImpact;
    } else if (["site_not_secure"].includes(firstFinding.code)) {
      offer = "care";
      offerRationale = firstFinding.plainImpact;
    } else if (["missing_page_title", "missing_seo_description", "missing_h1"].includes(firstFinding.code)) {
      offer = "seo";
      offerRationale = firstFinding.plainImpact;
    }
  }
  const channel = emailPick.email ? "email" : phone ? "whatsapp" : website ? "email" : "phone";

  const listingClaim = `Listed as ${candidate.categoryLabel} in ${candidate.area} via ${candidate.provider === "google_places" ? "Google Places" : "OpenStreetMap"}.`;
  const evidence: Array<Record<string, unknown>> = [
    {
      kind: "identity",
      claim: listingClaim,
      method: "overture_attr",
      sourceUrl: candidate.sourceUrl,
      observedAt: candidate.observedAt,
    },
  ];
  if (screening) {
    if (screening.reachable) {
      evidence.push({
        kind: "site",
        claim: `Website responded with HTTP ${screening.status ?? 200} at ${screening.finalUrl ?? website}; title: ${screening.title ?? "(none)"}.`,
        method: "site_fetch",
        sourceUrl: screening.finalUrl ?? website,
        observedAt: screening.observedAt,
      });
      for (const finding of screening.findings.slice(0, 8)) {
        evidence.push({
          kind: "finding",
          claim: finding.claim,
          method: "site_fetch",
          sourceUrl: finding.sourceUrl ?? screening.finalUrl ?? website,
          observedAt: finding.observedAt,
        });
      }
      if (screening.emails.length) {
        evidence.push({
          kind: "contact",
          claim: `Published email address found on website: ${screening.emails.join(", ")}.`,
          method: "site_fetch",
          sourceUrl: screening.finalUrl ?? website,
          observedAt: screening.observedAt,
        });
      }
    } else {
      evidence.push({
        kind: "site",
        claim: screening.findings[0]?.claim ?? "Website did not load when checked.",
        method: "site_fetch",
        sourceUrl: website,
        observedAt: screening.observedAt,
      });
    }
  }

  const contacts = [
    ...emails.map((value) => ({
      type: "email",
      value,
      source: screening?.emails.includes(value) ? "site_fetch" : (candidate.provider === "google_places" ? "google_places" : "overture"),
      verified: screening?.emails.includes(value) ? "observed" : "single_source",
      confidence: screening?.emails.includes(value) ? 0.75 : 0.45,
    })),
    ...(phone ? [{
      type: "phone",
      value: phone,
      source: candidate.phone ? (candidate.provider === "google_places" ? "google_places" : "overture") : "site_fetch",
      verified: candidate.phone ? "single_source" : "observed",
      confidence: 0.55,
    }] : []),
  ];

  const summaryParts = [
    `${candidate.categoryLabel} in ${candidate.area}`,
    `listed via ${candidate.provider === "google_places" ? "Google Places" : "OpenStreetMap"}`,
    website ? (screening?.reachable ? `website screened (${screening.websiteScore}/100)` : "website did not load") : "no website listed",
    findings.length ? `${findings.length} measured finding${findings.length === 1 ? "" : "s"}` : "",
  ].filter(Boolean);

  const card: Record<string, unknown> = {
    id: cardId,
    schemaVersion: "1.0",
    generatedAt: now.toISOString(),
    updatedAt: now.toISOString(),
    identity: {
      name: candidate.name,
      category: candidate.categoryLabel,
      categoryGroup: candidate.categoryGroup,
      area: candidate.area,
      country: candidate.country,
      address: candidate.address ?? null,
      website: website ?? "",
      websites: website ? [website] : [],
      emails,
      phone: phone ? { e164: phone, raw: phone } : {},
      socials,
      operatingStatus: "unknown",
    },
    contacts,
    scores: {
      presence: clamp(presence),
      reach: clamp(reach),
      gap: clamp(gap),
      fit: fit,
      value,
      confidence: clamp(confidence),
      priority,
      opportunity,
      accountFit: fitScore.score,
      contactQuality: contact.score,
      website: screening ? screening.websiteScore : null,
    },
    opportunity: {
      score: opportunity,
      confidence: clamp(confidence),
      need: clamp(gap),
      reachability: clamp(reach),
      note: "Public-proxy discovery baseline; human review or deeper screening confirms fit.",
    },
    accountFit: { score: fitScore.score, tier: fitScore.tier },
    contactQuality: { score: contact.score, label: contact.label },
    priority: { score: priority },
    findings,
    evidence,
    recon: {
      provider: candidate.provider,
      sourceUrl: candidate.sourceUrl,
      area: candidate.area,
      screens: screening ? {
        reachable: screening.reachable,
        url: screening.url,
        finalUrl: screening.finalUrl,
        status: screening.status,
        https: screening.https,
        title: screening.title,
        metaDescription: screening.metaDescription,
        h1: screening.h1,
        viewport: screening.viewport,
        booking: screening.bookingOrWhatsApp,
        whatsapp: screening.bookingOrWhatsApp,
        form: screening.formPresent,
        screenedAt: screening.observedAt,
        websiteScore: screening.websiteScore,
      } : null,
      site: screening ? {
        reachable: screening.reachable,
        finalUrl: screening.finalUrl,
        url: screening.url,
        status: screening.status,
        https: screening.https,
        title: screening.title,
        metaDescription: screening.metaDescription,
        h1: screening.h1,
        viewport: screening.viewport,
        booking: screening.bookingOrWhatsApp,
        whatsapp: screening.bookingOrWhatsApp,
        form: screening.formPresent,
      } : {},
    },
    recommendation: {
      offer,
      channel,
      rationale: offerRationale,
    },
    summary: `${summaryParts.join("; ")}.`,
  };

  const row: DiscoveryCardRow = {
    cardId,
    name: candidate.name,
    categoryGroup: candidate.categoryGroup,
    area: candidate.area,
    status: "screened",
    summary: String(card.summary),
    offer,
    channel,
    presence: clamp(presence),
    reach: clamp(reach),
    gap: clamp(gap),
    fit,
    value,
    priority,
    opportunity,
    accountFit: fitScore.score,
    accountTier: fitScore.tier,
    contactQuality: contact.score,
    contactLabel: contact.label,
    confidence: clamp(confidence),
    cardJson: card,
    observedAt: new Date(candidate.observedAt),
  };
  return { cardId, card, row };
}

export async function screenDiscoveryCandidates(
  candidates: DiscoveryCandidate[],
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number; concurrency?: number; observedAt?: string } = {},
): Promise<Array<{ candidate: DiscoveryCandidate; screening: SiteScreeningResult | null }>> {
  const out: Array<{ candidate: DiscoveryCandidate; screening: SiteScreeningResult | null }> = new Array(candidates.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(4, opts.concurrency ?? 4, candidates.length)) }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= candidates.length) return;
      const candidate = candidates[index]!;
      const screening = candidate.website
        ? await screenWebsite(candidate.website, {
            ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
            timeoutMs: opts.timeoutMs ?? 6000,
            observedAt: opts.observedAt,
          })
        : null;
      out[index] = { candidate, screening };
    }
  });
  await Promise.all(workers);
  return out.filter(Boolean);
}
