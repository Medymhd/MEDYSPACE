/**
 * Growth attribution: lightweight event log + source-to-booking summary.
 *
 * Events live in Workspace.policyJson.growthEvents (no migration). Public
 * site views, enquiries, bookings, social messages, reviews and publishes all
 * append here; lead qualification stores the original UTM attribution when
 * present. The summary turns that into plain-language channel performance.
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { asJsonObject, cleanText, updatePolicySection, type Json } from "../workspaceState.js";

export type GrowthEventType =
  | "site_view"
  | "arrival_view"
  | "enquiry"
  | "booking_request"
  | "booking_confirmed"
  | "social_message"
  | "review_received"
  | "post_published"
  | "concept_shared"
  | "leads_imported";

export interface GrowthEvent {
  id: string;
  type: GrowthEventType;
  source: string;
  medium: string;
  campaign: string;
  content: string;
  path: string;
  leadId: string | null;
  metadata: Json;
  createdAt: string;
}

const EVENT_TYPES = new Set<string>([
  "site_view", "arrival_view", "enquiry", "booking_request", "booking_confirmed",
  "social_message", "review_received", "post_published", "concept_shared", "leads_imported",
]);
const MAX_EVENTS = 1500;

function normaliseEvent(raw: unknown): GrowthEvent | null {
  const row = asJsonObject(raw);
  const id = cleanText(row.id, 80);
  if (!id) return null;
  const typeRaw = cleanText(row.type, 40);
  const type = (EVENT_TYPES.has(typeRaw) ? typeRaw : "site_view") as GrowthEventType;
  return {
    id,
    type,
    source: cleanText(row.source, 80) || "direct",
    medium: cleanText(row.medium, 80),
    campaign: cleanText(row.campaign, 120),
    content: cleanText(row.content, 120),
    path: cleanText(row.path, 300),
    leadId: cleanText(row.leadId, 80) || null,
    metadata: asJsonObject(row.metadata),
    createdAt: cleanText(row.createdAt, 40) || new Date().toISOString(),
  };
}

export async function listGrowthEvents(db: PrismaClient, workspaceId: string): Promise<GrowthEvent[]> {
  try {
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } }).catch(() => null);
    const policy = asJsonObject(workspace?.policyJson);
    return Array.isArray(policy.growthEvents)
      ? policy.growthEvents.map(normaliseEvent).filter((e): e is GrowthEvent => Boolean(e))
      : [];
  } catch {
    return [];
  }
}

export interface GrowthEventInput {
  type: GrowthEventType;
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  content?: string | null;
  path?: string | null;
  leadId?: string | null;
  metadata?: Json;
}

export async function recordGrowthEvent(db: PrismaClient, workspaceId: string, input: GrowthEventInput): Promise<GrowthEvent | null> {
  if (!workspaceId) return null;
  const event: GrowthEvent = {
    id: `ge_${randomBytes(6).toString("hex")}`,
    type: input.type,
    source: cleanText(input.source, 80) || "direct",
    medium: cleanText(input.medium, 80),
    campaign: cleanText(input.campaign, 120),
    content: cleanText(input.content, 120),
    path: cleanText(input.path, 300),
    leadId: cleanText(input.leadId, 80) || null,
    metadata: input.metadata ?? {},
    createdAt: new Date().toISOString(),
  };
  try {
    await updatePolicySection<GrowthEvent[]>(db, workspaceId, "growthEvents", (current) => {
      const list = Array.isArray(current)
        ? current.map(normaliseEvent).filter((e): e is GrowthEvent => Boolean(e))
        : [];
      return [event, ...list].slice(0, MAX_EVENTS);
    });
    return event;
  } catch {
    return null;
  }
}

/** Extract attribution from a public request body + referrer + path. */
export function attributionFromRequest(input: {
  body?: Record<string, unknown>;
  referrer?: string | null;
  path?: string | null;
  fallbackSource?: string;
}): { source: string; medium: string; campaign: string; content: string; referrer: string } {
  const body = input.body ?? {};
  const populated = (value: unknown) => typeof value === "string" && value.trim().length > 0;
  const utm = asJsonObject(body.utm);
  const source = populated(body.utm_source) ? cleanText(body.utm_source, 80) : populated(utm.source) ? cleanText(utm.source, 80) : "";
  const medium = populated(body.utm_medium) ? cleanText(body.utm_medium, 80) : populated(utm.medium) ? cleanText(utm.medium, 80) : "";
  const campaign = populated(body.utm_campaign) ? cleanText(body.utm_campaign, 120) : populated(utm.campaign) ? cleanText(utm.campaign, 120) : "";
  const content = populated(body.utm_content) ? cleanText(body.utm_content, 120) : populated(utm.content) ? cleanText(utm.content, 120) : "";
  const explicitSource = populated(body.source) ? cleanText(body.source, 80) : "";
  let referrerHost = "";
  if (typeof input.referrer === "string" && input.referrer.trim()) {
    try {
      referrerHost = new URL(input.referrer).hostname.replace(/^www\./, "");
    } catch {
      referrerHost = "";
    }
  }
  let defaultMedium = "";
  if (!source && referrerHost) defaultMedium = "referral";
  const resolvedSource = source || explicitSource || (referrerHost ? referrerHost : input.fallbackSource || "direct");
  const resolvedMedium = medium || (referrerHost ? "referral" : defaultMedium || input.fallbackSource ? "owned" : "direct");
  return {
    source: resolvedSource.slice(0, 80),
    medium: resolvedMedium.slice(0, 80),
    campaign: campaign.slice(0, 120),
    content: content.slice(0, 120),
    referrer: referrerHost.slice(0, 120),
  };
}

/** Append UTM params to a URL, preserving existing query params and hash. */
export function withUtm(url: string, params: { source?: string; medium?: string; campaign?: string; content?: string }): string {
  const raw = String(url ?? "").trim();
  if (!raw) return raw;
  try {
    const parsed = new URL(raw);
    if (params.source) parsed.searchParams.set("utm_source", params.source);
    if (params.medium) parsed.searchParams.set("utm_medium", params.medium);
    if (params.campaign) parsed.searchParams.set("utm_campaign", params.campaign);
    if (params.content) parsed.searchParams.set("utm_content", params.content);
    return parsed.toString();
  } catch {
    return raw;
  }
}

export function friendlySource(source: string): string {
  const key = source.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const labels: Record<string, string> = {
    website_form: "Website form",
    website: "Website",
    website_enquiry: "Website form",
    booking_page: "Booking page",
    booking: "Booking page",
    import: "CSV import",
    csv: "CSV import",
    social_instagram: "Instagram",
    social_facebook: "Facebook",
    social_tiktok: "TikTok",
    social_threads: "Threads",
    instagram: "Instagram",
    facebook: "Facebook",
    tiktok: "TikTok",
    threads: "Threads",
    google: "Google",
    google_business: "Google Business Profile",
    direct: "Direct",
    whatsapp: "WhatsApp",
  };
  return labels[key] ?? source.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface AttributionBucket {
  source: string;
  medium: string;
  campaign: string;
  leads: number;
  enquiries: number;
  bookings: number;
  won: number;
}

export async function getAttributionSummary(db: PrismaClient, workspaceId: string) {
  const [leads, events] = await Promise.all([
    db.deskLead.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 5000,
      select: { id: true, business: true, source: true, stage: true, qualificationJson: true, createdAt: true },
    }).catch(() => []),
    listGrowthEvents(db, workspaceId),
  ]);

  const buckets = new Map<string, AttributionBucket>();
  const bump = (source: string, medium: string, campaign: string) => {
    const key = `${source}|${medium}|${campaign}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { source, medium, campaign, leads: 0, enquiries: 0, bookings: 0, won: 0 };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  for (const lead of leads) {
    const qual = asJsonObject(lead.qualificationJson);
    const attribution = asJsonObject(qual.attribution);
    const rawSource = cleanText(attribution.source, 80)
      || (asJsonObject(qual.websiteEnquiry).reference ? "website" : "")
      || (asJsonObject(qual.booking).ref ? "booking_page" : "")
      || cleanText(lead.source, 80)
      || "unknown";
    const source = friendlySource(rawSource);
    const medium = cleanText(attribution.medium, 80);
    const campaign = cleanText(attribution.campaign, 120);
    const bucket = bump(source, medium, campaign);
    bucket.leads += 1;
    if (asJsonObject(qual.websiteEnquiry).reference) bucket.enquiries += 1;
    if (asJsonObject(qual.booking).ref) bucket.bookings += 1;
    if (lead.stage === "Won") bucket.won += 1;
  }

  const sources = [...buckets.values()].sort((a, b) => b.leads - a.leads || b.bookings - a.bookings);
  const campaignBuckets = new Map<string, { campaign: string; leads: number; bookings: number; won: number }>();
  for (const bucket of buckets.values()) {
    if (!bucket.campaign) continue;
    const row = campaignBuckets.get(bucket.campaign) ?? { campaign: bucket.campaign, leads: 0, bookings: 0, won: 0 };
    row.leads += bucket.leads;
    row.bookings += bucket.bookings;
    row.won += bucket.won;
    campaignBuckets.set(bucket.campaign, row);
  }

  const eventsByType: Record<string, number> = {};
  for (const event of events) eventsByType[event.type] = (eventsByType[event.type] ?? 0) + 1;

  const totals = {
    leads: leads.length,
    enquiries: leads.filter((lead) => asJsonObject(asJsonObject(lead.qualificationJson).websiteEnquiry).reference).length,
    bookings: leads.filter((lead) => asJsonObject(asJsonObject(lead.qualificationJson).booking).ref).length,
    won: leads.filter((lead) => lead.stage === "Won").length,
    siteViews: eventsByType.site_view ?? 0,
    arrivalViews: eventsByType.arrival_view ?? 0,
  };

  return {
    totals,
    sources,
    campaigns: [...campaignBuckets.values()].sort((a, b) => b.leads - a.leads),
    eventsByType,
    recentEvents: events.slice(0, 40),
    note: leads.length || events.length
      ? "Sources come from lead attribution (UTM/referrer stored at capture) or the lead's original source. Untagged links show up as Website form, Booking page or Direct."
      : "No traffic or leads captured yet. Publish a concept or booking page and share its UTM link to see source-to-booking attribution here.",
  };
}
