/**
 * Desk client for the Growth OS: Business Truth, Growth Checkup, visibility
 * hub (Google Business Profile / Search Console + checklist / snapshots),
 * attribution and unified inbox.
 */
import { apiUrl, getToken, getWorkspaceId } from "./api";

export interface GrowthResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  hint?: string;
  missing?: string[];
  status?: number;
}

function gWs(): string {
  return getWorkspaceId() ?? "";
}

function withWs(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}workspaceId=${encodeURIComponent(gWs())}`;
}

async function gFetch<T>(path: string, init: RequestInit = {}): Promise<GrowthResult<T>> {
  const base = apiUrl();
  if (!base) return { ok: false, error: "api_not_configured", hint: "VITE_API_URL is not set for this build." };
  const token = getToken();
  try {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        ...(init.body ? { "content-type": "application/json" } : { accept: "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json().catch(() => null)) as (T & { error?: string; hint?: string; message?: string; missing?: string[] }) | null;
    if (!res.ok) {
      if (res.status === 401 && token) {
        try {
          window.dispatchEvent(new Event("desk:unauthorized"));
        } catch {
          /* non-browser */
        }
      }
      return {
        ok: false,
        status: res.status,
        error: body?.error ?? body?.message ?? `request_failed_${res.status}`,
        ...(body?.hint ? { hint: body.hint } : {}),
        ...(Array.isArray(body?.missing) ? { missing: body.missing } : {}),
      };
    }
    return { ok: true, status: res.status, data: (body ?? {}) as T };
  } catch {
    return { ok: false, error: "network_error", hint: "Could not reach the API. Check your connection and try again." };
  }
}

export interface GrowthTruthServiceInfo {
  id: string;
  name: string;
  description: string;
  price: string;
  durationMinutes: number;
  kind: "service" | "meeting";
  active: boolean;
  cycleDays: number | null;
  depositPct: number | null;
}

export interface GrowthTruthInfo {
  companyName: string;
  tagline: string;
  description: string;
  category: string;
  website: string;
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  mapUrl: string;
  bookingUrl: string;
  reviewLink: string;
  currency: string;
  hours: Record<string, { open: string; close: string; closed: boolean }>;
  services: GrowthTruthServiceInfo[];
  faq: Array<{ id: string; q: string; a: string }>;
  whatWeSell: string[];
  valueProps: string[];
  offers: string[];
  proof: string[];
  highlights: string[];
  targetCustomers: string[];
  tone: string[];
  bannedClaims: string[];
  signature: string;
  senderEmail: string;
  updatedAt: string;
}

export interface GrowthDimensionInfo {
  key: "presence" | "visibility" | "conversion" | "reputation";
  label: string;
  score: number;
  summary: string;
  wins: string[];
  gaps: string[];
}

export interface GrowthActionInfo {
  id: string;
  title: string;
  why: string;
  area: string;
  priority: number;
  screen: "growth" | "concepts" | "media" | "social" | "frontdesk" | "pipeline" | "approvals";
  tab?: string;
  link?: string;
  cta: string;
}

export interface GrowthMetricsInfo {
  activeServices: number;
  liveSites: number;
  conceptDrafts: number;
  assets: number;
  arrivals: number;
  bookingReady: boolean;
  connectedSocialAccounts: number;
  socialPending: number;
  socialScheduled: number;
  socialPublished: number;
  socialDrafts: number;
  planItems: number;
  newInbox: number;
  totalInbox: number;
  reviews: number;
  averageRating: number | null;
  repliedReviews: number;
  reviewRequests: number;
  pendingBookings: number;
  upcomingBookings: number;
  openTasks: number;
  leads: number;
  enquiries: number;
  bookings: number;
  won: number;
  siteViews: number;
  googleBusinessConnected: boolean;
  searchConsoleConnected: boolean;
  visibilityChecklistDone: number;
  visibilityChecklistTotal: number;
  visibilitySnapshots: number;
  truthCompleteness: number;
  truthGaps: string[];
  hoursSummary: string;
}

export interface GrowthHistoryInfo {
  at: string;
  overall: number;
  presence: number;
  visibility: number;
  conversion: number;
  reputation: number;
}

export interface GrowthCheckupInfo {
  overall: number;
  grade: "A" | "B" | "C" | "D" | "E";
  dimensions: GrowthDimensionInfo[];
  actions: GrowthActionInfo[];
  metrics: GrowthMetricsInfo;
  history: GrowthHistoryInfo[];
  computedAt: string;
  note: string;
}

export interface VisibilityChecklistInfo {
  id: string;
  area: "google_business" | "search_console" | "presence";
  title: string;
  detail: string;
  link?: string;
  checked: boolean;
}

export interface VisibilitySnapshotInfo {
  id: string;
  date: string;
  gbpViews: number;
  gbpSearches: number;
  gbpCalls: number;
  gbpDirections: number;
  websiteVisits: number;
  notes: string;
  createdAt: string;
}

export interface VisibilityProviderInfo {
  provider: "google_business" | "search_console";
  label: string;
  configured: boolean;
  missing: string[];
  redirectUri: string;
  connected: boolean;
  connectedAt: string | null;
}

export interface GrowthBusinessDataInfo {
  accountName: string;
  locationName: string;
  title: string;
  address: string;
  phone: string;
  website: string;
  mapsUri: string;
  averageRating: number | null;
  reviewCount: number | null;
  recentReviews: Array<{ author: string; rating: number; text: string; createdAt: string }>;
  fetchedAt: string;
  error?: string | null;
}

export interface GrowthSearchConsoleInfo {
  siteUrl: string;
  sites: string[];
  topQueries: Array<{ query: string; clicks: number; impressions: number; ctr: number; position: number }>;
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  fetchedAt: string;
  error?: string | null;
}

export interface GrowthVisibilityInfo {
  providers: VisibilityProviderInfo[];
  checklist: VisibilityChecklistInfo[];
  snapshots: VisibilitySnapshotInfo[];
  googleBusiness: GrowthBusinessDataInfo | null;
  searchConsole: GrowthSearchConsoleInfo | null;
  note: string;
}

export interface GrowthAttributionBucket {
  source: string;
  medium: string;
  campaign: string;
  leads: number;
  enquiries: number;
  bookings: number;
  won: number;
}

export interface GrowthEventInfo {
  id: string;
  type: string;
  source: string;
  medium: string;
  campaign: string;
  content: string;
  path: string;
  leadId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface GrowthAttributionInfo {
  totals: { leads: number; enquiries: number; bookings: number; won: number; siteViews: number; arrivalViews: number };
  sources: GrowthAttributionBucket[];
  campaigns: Array<{ campaign: string; leads: number; bookings: number; won: number }>;
  eventsByType: Record<string, number>;
  recentEvents: GrowthEventInfo[];
  note: string;
}

export interface UnifiedInboxItemInfo {
  id: string;
  kind: "thread" | "social" | "website_enquiry" | "booking_request";
  channel: string;
  fromName: string;
  preview: string;
  status: "needs_reply" | "open" | "drafted" | "done" | "ignored" | "confirmed";
  leadId: string | null;
  updatedAt: string;
  action: { screen: "inbox" | "social" | "pipeline" | "frontdesk"; tab?: string; label: string; threadId?: string };
}

export interface GrowthInboxInfo {
  items: UnifiedInboxItemInfo[];
  counts: { total: number; needsReply: number; byChannel: Record<string, number> };
  note: string;
}

export interface GrowthLinksInfo {
  booking: string | null;
  sites: Array<{ conceptId: string; business: string; slug: string; url: string }>;
  arrivals: Array<{ id: string; businessName: string; token: string; url: string; routeStatus: string }>;
  reviewLink: string | null;
}

export interface GrowthOverviewInfo {
  checkup: GrowthCheckupInfo;
  truth: GrowthTruthInfo;
  visibility: GrowthVisibilityInfo;
  attribution: GrowthAttributionInfo;
  inbox: GrowthInboxInfo;
  links: GrowthLinksInfo;
  note: string;
}

export function getGrowthOverview(): Promise<GrowthResult<GrowthOverviewInfo>> {
  return gFetch<GrowthOverviewInfo>(withWs("/v1/growth/overview"));
}

export function saveGrowthTruth(truth: Partial<GrowthTruthInfo>): Promise<GrowthResult<{ truth: GrowthTruthInfo; note: string }>> {
  return gFetch("/v1/growth/truth", { method: "PUT", body: JSON.stringify({ workspaceId: gWs(), ...truth }) });
}

export function runGrowthCheckup(): Promise<GrowthResult<{ checkup: GrowthCheckupInfo; note: string }>> {
  return gFetch("/v1/growth/checkup", { method: "POST", body: JSON.stringify({ workspaceId: gWs() }) });
}

export function updateVisibilityChecklist(id: string, checked: boolean): Promise<GrowthResult<GrowthVisibilityInfo>> {
  return gFetch("/v1/growth/visibility/checklist", { method: "PATCH", body: JSON.stringify({ workspaceId: gWs(), id, checked }) });
}

export function addVisibilitySnapshot(input: {
  date?: string;
  gbpViews: number;
  gbpSearches: number;
  gbpCalls: number;
  gbpDirections: number;
  websiteVisits: number;
  notes?: string;
}): Promise<GrowthResult<GrowthVisibilityInfo>> {
  return gFetch("/v1/growth/visibility/snapshot", { method: "POST", body: JSON.stringify({ workspaceId: gWs(), ...input }) });
}

export function deleteVisibilitySnapshot(id: string): Promise<GrowthResult<GrowthVisibilityInfo>> {
  return gFetch(`/v1/growth/visibility/snapshot/${encodeURIComponent(id)}`, { method: "DELETE", body: JSON.stringify({ workspaceId: gWs() }) });
}

export function startVisibilityOAuth(provider: "google_business" | "search_console"): Promise<GrowthResult<{ url: string; provider: string; redirectUri: string; note: string }>> {
  return gFetch(withWs(`/v1/growth/visibility/oauth/${provider}/start`));
}

export function syncVisibility(provider: "google_business" | "search_console"): Promise<GrowthResult<GrowthVisibilityInfo>> {
  return gFetch("/v1/growth/visibility/sync", { method: "POST", body: JSON.stringify({ workspaceId: gWs(), provider }) });
}

export function disconnectVisibility(provider: "google_business" | "search_console"): Promise<GrowthResult<GrowthVisibilityInfo>> {
  return gFetch(`/v1/growth/visibility/${provider}`, { method: "DELETE", body: JSON.stringify({ workspaceId: gWs() }) });
}

/** Build a UTM-tagged URL from base + fields (client-side convenience mirror of backend withUtm). */
export function buildUtmLink(base: string, params: { source?: string; medium?: string; campaign?: string; content?: string }): string {
  const raw = base.trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (params.source?.trim()) url.searchParams.set("utm_source", params.source.trim());
    if (params.medium?.trim()) url.searchParams.set("utm_medium", params.medium.trim());
    if (params.campaign?.trim()) url.searchParams.set("utm_campaign", params.campaign.trim());
    if (params.content?.trim()) url.searchParams.set("utm_content", params.content.trim());
    return url.toString();
  } catch {
    return raw;
  }
}
