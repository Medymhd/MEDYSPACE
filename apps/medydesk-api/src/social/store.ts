/**
 * JSON-backed state for the social assistant: plan, inbox, reviews and ads.
 *
 * Stored under Workspace.policyJson.social (and local growth under
 * .local) so no migration is required. Everything is plain data that can be
 * exported, inspected and edited by the workspace owner.
 */
import { normalizePlanItem, type SocialPlanItem } from "./planner.js";

export interface SocialInboxItem {
  id: string;
  platform: string;
  kind: "dm" | "comment" | "mention" | "manual";
  fromName: string;
  handle?: string | null;
  text: string;
  postRef?: string | null;
  permalink?: string | null;
  status: "new" | "drafted" | "done" | "ignored";
  replyDraft?: string | null;
  leadId?: string | null;
  source: "webhook" | "manual";
  createdAt: string;
}

export interface ReviewItem {
  id: string;
  platform: string;
  author: string;
  rating: number;
  text: string;
  reviewedAt: string;
  status: "new" | "drafted" | "replied" | "ignored";
  replyDraft?: string | null;
  createdAt: string;
}

export interface ReviewRequest {
  id: string;
  customerName: string;
  contact: string;
  channel: "whatsapp" | "email";
  service?: string | null;
  message: string;
  status: "draft" | "sent" | "done";
  createdAt: string;
  sentAt?: string | null;
}

export interface AdCampaign {
  id: string;
  name: string;
  platform: "facebook" | "instagram" | "meta" | "tiktok";
  objective: string;
  dailyBudget: number;
  currency: string;
  durationDays: number;
  audience: {
    location: string;
    ageMin: number;
    ageMax: number;
    interests: string[];
    radiusKm?: number | null;
  };
  creative: {
    postId?: string | null;
    body: string;
    mediaUrl?: string | null;
  };
  status: "draft" | "ready" | "pushed_paused" | "archived";
  createdAt: string;
  updatedAt: string;
  externalId?: string | null;
  notes?: string | null;
}

export interface AdsState {
  currency: string;
  maxDailyBudget: number;
  maxMonthlyBudget: number;
  metaAdAccountId: string;
  campaigns: AdCampaign[];
  updatedAt: string;
}

export interface SocialPolicyState {
  plan: {
    generatedAt: string | null;
    kind: string;
    focus: string;
    items: SocialPlanItem[];
  };
  inbox: SocialInboxItem[];
  reviews: ReviewItem[];
  reviewRequests: ReviewRequest[];
  ads: AdsState;
  updatedAt: string;
}

export function normaliseSocialPolicy(raw: unknown): SocialPolicyState {
  const row = obj(raw);
  const plan = obj(row.plan);
  const ads = normaliseAdsState(row.ads);
  return {
    plan: {
      generatedAt: text(plan.generatedAt, 40) || null,
      kind: text(plan.kind, 40) || "general",
      focus: text(plan.focus, 200),
      items: Array.isArray(plan.items)
        ? plan.items.map(normalizePlanItem).filter((i): i is SocialPlanItem => Boolean(i)).slice(0, 60)
        : [],
    },
    inbox: Array.isArray(row.inbox)
      ? row.inbox.map(normaliseInboxItem).filter((i): i is SocialInboxItem => Boolean(i)).slice(0, 200)
      : [],
    reviews: Array.isArray(row.reviews)
      ? row.reviews.map(normaliseReview).filter((r): r is ReviewItem => Boolean(r)).slice(0, 200)
      : [],
    reviewRequests: Array.isArray(row.reviewRequests)
      ? row.reviewRequests.map(normaliseReviewRequest).filter((r): r is ReviewRequest => Boolean(r)).slice(0, 200)
      : [],
    ads,
    updatedAt: text(row.updatedAt, 40) || new Date().toISOString(),
  };
}

export function emptySocialPolicy(): SocialPolicyState {
  return {
    plan: { generatedAt: null, kind: "general", focus: "", items: [] },
    inbox: [],
    reviews: [],
    reviewRequests: [],
    ads: defaultAdsState(),
    updatedAt: new Date().toISOString(),
  };
}

export function defaultAdsState(): AdsState {
  return {
    currency: "KES",
    maxDailyBudget: 3000,
    maxMonthlyBudget: 60000,
    metaAdAccountId: "",
    campaigns: [],
    updatedAt: new Date().toISOString(),
  };
}

function obj(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown, max = 1000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function normaliseInboxItem(raw: unknown): SocialInboxItem | null {
  const row = obj(raw);
  const id = text(row.id, 80);
  const message = text(row.text, 2000);
  if (!id || !message) return null;
  const kindRaw = text(row.kind, 20);
  const kind = ["dm", "comment", "mention", "manual"].includes(kindRaw) ? (kindRaw as SocialInboxItem["kind"]) : "manual";
  const statusRaw = text(row.status, 20);
  const status = ["new", "drafted", "done", "ignored"].includes(statusRaw) ? (statusRaw as SocialInboxItem["status"]) : "new";
  return {
    id,
    platform: text(row.platform, 30) || "social",
    kind,
    fromName: text(row.fromName, 120) || "Someone",
    handle: text(row.handle, 80) || null,
    text: message,
    postRef: text(row.postRef, 160) || null,
    permalink: text(row.permalink, 400) || null,
    status,
    replyDraft: text(row.replyDraft, 3000) || null,
    leadId: text(row.leadId, 80) || null,
    source: row.source === "webhook" ? "webhook" : "manual",
    createdAt: text(row.createdAt, 40) || new Date().toISOString(),
  };
}

export function normaliseReview(raw: unknown): ReviewItem | null {
  const row = obj(raw);
  const id = text(row.id, 80);
  const body = text(row.text, 3000);
  if (!id || !body) return null;
  const statusRaw = text(row.status, 20);
  const status = ["new", "drafted", "replied", "ignored"].includes(statusRaw) ? (statusRaw as ReviewItem["status"]) : "new";
  return {
    id,
    platform: text(row.platform, 30) || "google",
    author: text(row.author, 120) || "Customer",
    rating: Math.max(1, Math.min(5, Math.round(num(row.rating, 5)))),
    text: body,
    reviewedAt: text(row.reviewedAt, 40) || new Date().toISOString().slice(0, 10),
    status,
    replyDraft: text(row.replyDraft, 2000) || null,
    createdAt: text(row.createdAt, 40) || new Date().toISOString(),
  };
}

export function normaliseReviewRequest(raw: unknown): ReviewRequest | null {
  const row = obj(raw);
  const id = text(row.id, 80);
  if (!id) return null;
  const statusRaw = text(row.status, 20);
  const status = ["draft", "sent", "done"].includes(statusRaw) ? (statusRaw as ReviewRequest["status"]) : "draft";
  return {
    id,
    customerName: text(row.customerName, 120) || "Customer",
    contact: text(row.contact, 160),
    channel: row.channel === "email" ? "email" : "whatsapp",
    service: text(row.service, 120) || null,
    message: text(row.message, 1200),
    status,
    createdAt: text(row.createdAt, 40) || new Date().toISOString(),
    sentAt: text(row.sentAt, 40) || null,
  };
}

export function normaliseAdCampaign(raw: unknown): AdCampaign | null {
  const row = obj(raw);
  const id = text(row.id, 80);
  const name = text(row.name, 140);
  if (!id || !name) return null;
  const platformRaw = text(row.platform, 20);
  const platform = ["facebook", "instagram", "meta", "tiktok"].includes(platformRaw)
    ? (platformRaw as AdCampaign["platform"])
    : "meta";
  const statusRaw = text(row.status, 24);
  const status = ["draft", "ready", "pushed_paused", "archived"].includes(statusRaw)
    ? (statusRaw as AdCampaign["status"])
    : "draft";
  const audience = obj(row.audience);
  const creative = obj(row.creative);
  return {
    id,
    name,
    platform,
    objective: text(row.objective, 60) || "awareness",
    dailyBudget: Math.max(0, Math.round(num(row.dailyBudget, 0))),
    currency: text(row.currency, 8) || "KES",
    durationDays: Math.max(1, Math.min(365, Math.round(num(row.durationDays, 7)))),
    audience: {
      location: text(audience.location, 140),
      ageMin: Math.max(13, Math.min(65, Math.round(num(audience.ageMin, 21)))),
      ageMax: Math.max(13, Math.min(65, Math.round(num(audience.ageMax, 55)))),
      interests: Array.isArray(audience.interests)
        ? audience.interests.map((i) => text(i, 80)).filter(Boolean).slice(0, 12)
        : [],
      radiusKm: audience.radiusKm != null ? Math.max(1, Math.min(80, Math.round(num(audience.radiusKm, 10)))) : null,
    },
    creative: {
      postId: text(creative.postId, 80) || null,
      body: text(creative.body, 1200),
      mediaUrl: text(creative.mediaUrl, 800) || null,
    },
    status,
    createdAt: text(row.createdAt, 40) || new Date().toISOString(),
    updatedAt: text(row.updatedAt, 40) || new Date().toISOString(),
    externalId: text(row.externalId, 120) || null,
    notes: text(row.notes, 600) || null,
  };
}

export function normaliseAdsState(raw: unknown): AdsState {
  const base = defaultAdsState();
  const row = obj(raw);
  const campaigns = Array.isArray(row.campaigns)
    ? row.campaigns.map(normaliseAdCampaign).filter((c): c is AdCampaign => Boolean(c))
    : [];
  return {
    currency: text(row.currency, 8) || base.currency,
    maxDailyBudget: Math.max(0, Math.round(num(row.maxDailyBudget, base.maxDailyBudget))),
    maxMonthlyBudget: Math.max(0, Math.round(num(row.maxMonthlyBudget, base.maxMonthlyBudget))),
    metaAdAccountId: text(row.metaAdAccountId, 80),
    campaigns: campaigns.slice(0, 80),
    updatedAt: text(row.updatedAt, 40) || base.updatedAt,
  };
}

export const AD_OBJECTIVES = [
  { key: "awareness", label: "Local awareness" },
  { key: "traffic", label: "Traffic to website or booking page" },
  { key: "engagement", label: "Engagement with posts" },
  { key: "leads", label: "Leads / messages" },
] as const;

/** Check a proposed campaign against the workspace's own hard budget caps. */
export function checkAdBudget(
  state: AdsState,
  candidate: { dailyBudget: number; durationDays: number; currency: string },
  opts: { excludeId?: string; now?: Date } = {},
): { ok: true } | { ok: false; error: string; hint: string } {
  if (!Number.isFinite(candidate.dailyBudget) || candidate.dailyBudget <= 0) {
    return { ok: false, error: "invalid_budget", hint: "Enter a daily budget greater than zero." };
  }
  if (candidate.currency && candidate.currency !== state.currency) {
    return { ok: false, error: "currency_mismatch", hint: `This workspace budget guardrail uses ${state.currency}.` };
  }
  if (state.maxDailyBudget > 0) {
    const active = state.campaigns.filter(
      (c) => c.id !== opts.excludeId && (c.status === "ready" || c.status === "pushed_paused"),
    );
    const othersDaily = active.reduce((sum, c) => sum + c.dailyBudget, 0);
    if (othersDaily + candidate.dailyBudget > state.maxDailyBudget) {
      return {
        ok: false,
        error: "daily_budget_guardrail",
        hint: `Active campaign budgets (${state.currency} ${othersDaily}/day) plus this one exceed the workspace cap of ${state.currency} ${state.maxDailyBudget}/day. Raise the cap in Guardrails or lower the budget.`,
      };
    }
  }
  if (state.maxMonthlyBudget > 0 && candidate.dailyBudget * Math.max(1, candidate.durationDays) > state.maxMonthlyBudget) {
    return {
      ok: false,
      error: "monthly_budget_guardrail",
      hint: `Daily budget x ${candidate.durationDays} days exceeds the workspace monthly cap of ${state.currency} ${state.maxMonthlyBudget}.`,
    };
  }
  return { ok: true };
}

export const REVIEW_REQUEST_TEMPLATES = [
  "Hi {name}, thank you for choosing {business}. If you have a minute, would you leave us an honest review here: {reviewLink}? It helps other local customers find us.",
  "Hi {name}, thanks again for visiting {business} for {service}. If you were happy with the service, a quick honest review would mean a lot: {reviewLink}. Thank you!",
];

export function buildReviewRequestBody(input: {
  customerName: string;
  business: string;
  service?: string | null;
  reviewLink: string;
  template?: string | null;
}): string {
  const template = (input.template && input.template.trim()) || REVIEW_REQUEST_TEMPLATES[0]!;
  return template
    .replace(/\{name\}/g, input.customerName || "there")
    .replace(/\{business\}/g, input.business || "us")
    .replace(/\{service\}/g, input.service || "your visit")
    .replace(/\{reviewLink\}/g, input.reviewLink || "[paste your Google or Facebook review link]");
}

/** Deterministic, non-fabricated reply draft for common social inbox messages. */
export function deterministicInboxReply(input: {
  business: string;
  text: string;
  phone?: string | null;
  bookingLink?: string | null;
  services?: string[];
  hours?: string | null;
}): string {
  const message = input.text.toLowerCase();
  const contact = [input.phone ? `call or WhatsApp ${input.phone}` : "", input.bookingLink ? `book here: ${input.bookingLink}` : ""]
    .filter(Boolean)
    .join(" or ");
  const name = input.business || "us";
  if (/price|cost|charge|how much|bei|gani/.test(message)) {
    return `Hi, thanks for reaching out to ${name}. Pricing depends on what you need - ${contact || "send us a message with a few details"} and we will confirm the exact price before you commit.`;
  }
  if (/book|appointment|available|slot|time|open|hours/.test(message)) {
    const hours = input.hours ? ` Our hours are ${input.hours}.` : "";
    return `Hi, thanks for asking about ${name}.${hours} ${contact ? `To book, ${contact}.` : "Send us the day and time that suits you and we will confirm."}`;
  }
  if (/where|location|address|directions|find you/.test(message)) {
    return `Hi, thanks for reaching out. ${input.bookingLink ? `Our booking page has our location and hours: ${input.bookingLink}.` : "Send us a message and we will share exact directions."}`;
  }
  if (/service|do you|offer/.test(message) && input.services?.length) {
    return `Hi, thanks for asking. At ${name} we help with ${input.services.slice(0, 4).join(", ")}.${contact ? ` To get started, ${contact}.` : ""}`;
  }
  return `Hi, thanks for messaging ${name}. We have seen your note and will help with the next step.${contact ? ` You can also ${contact}.` : ""}`;
}

/** Deterministic review reply draft that never invents facts or offers. */
export function deterministicReviewReply(input: {
  business: string;
  author: string;
  rating: number;
  text: string;
  phone?: string | null;
  email?: string | null;
}): string {
  const contact = [input.phone ? `phone ${input.phone}` : "", input.email ? input.email : ""].filter(Boolean).join(" or ");
  if (input.rating >= 4) {
    return `Thank you for taking the time to share this, ${input.author}. We are glad you had a good experience at ${input.business}${input.text ? " and appreciate the kind words" : ""}. We look forward to seeing you again.`;
  }
  return `Thank you for the honest feedback, ${input.author}. We are sorry this visit did not meet the standard we aim for at ${input.business}. ${contact ? `Please contact us on ${contact} so we can understand what happened and make it right.` : "Please contact us directly so we can understand what happened and make it right."}`;
}
