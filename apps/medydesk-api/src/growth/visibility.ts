/**
 * Visibility hub: Google Business Profile + Search Console connection
 * (optional free Google Cloud OAuth app), guided local visibility checklist
 * and manual visibility snapshots so owners can track progress even before
 * API access is approved.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { env } from "../env.js";
import { secretBox } from "../secrets.js";
import { asJsonObject, cleanText, updatePolicySection, type Json } from "../workspaceState.js";

export type VisibilityProviderId = "google_business" | "search_console";

export interface VisibilityChecklistItem {
  id: string;
  area: "google_business" | "search_console" | "presence";
  title: string;
  detail: string;
  link?: string;
}

export const VISIBILITY_CHECKLIST: VisibilityChecklistItem[] = [
  { id: "gbp_claim", area: "google_business", title: "Claim and verify your Google Business Profile", detail: "Own the listing customers see in Google Search and Maps.", link: "https://business.google.com/" },
  { id: "gbp_consistency", area: "google_business", title: "Match name, address, phone and hours to Business Truth", detail: "Keep every place customers look identical to your canonical Business Truth in Desk.", link: "https://business.google.com/" },
  { id: "gbp_services", area: "google_business", title: "Add your services and real prices", detail: "List the same services and prices you entered in Front Desk / Business Truth." },
  { id: "gbp_photos", area: "google_business", title: "Upload 10+ real photos", detail: "Exterior, entrance, interior, team and real work examples. Use your Media Studio library." },
  { id: "gbp_post_weekly", area: "google_business", title: "Publish a weekly Google post or update", detail: "Share an offer, new service, hours update or behind-the-scenes post every week." },
  { id: "gbp_review_requests", area: "google_business", title: "Ask happy customers for reviews every week", detail: "Use Social Studio → Reviews to draft and send personal review requests with your real review link." },
  { id: "gbp_review_replies", area: "google_business", title: "Reply to every review within 48 hours", detail: "Use grounded review reply drafts; never argue or invent compensation." },
  { id: "gsc_verify", area: "search_console", title: "Verify your website in Google Search Console", detail: "Connect Search Console or add the verification tag for your published site.", link: "https://search.google.com/search-console" },
  { id: "gsc_sitemap", area: "search_console", title: "Submit your sitemap", detail: "Every published Desk site exposes /sites/:slug/sitemap.xml automatically." },
  { id: "gsc_queries", area: "search_console", title: "Review top search queries monthly", detail: "See what people actually search; add services or FAQ answers for real queries." },
  { id: "gsc_local_pages", area: "search_console", title: "Add location and service detail for areas you serve", detail: "Mention real neighbourhoods and landmark directions using your arrival page." },
  { id: "presence_consistency", area: "presence", title: "Keep website, booking page, arrival page and social bios consistent", detail: "Same business name, hours, phone, address and services everywhere — all generated from Business Truth." },
  { id: "presence_utm", area: "presence", title: "Share tagged links for your website, booking page and social bio", detail: "Use the Growth → Attribution link builder so enquiries and bookings show which channel brought them." },
];

export interface VisibilitySnapshot {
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

export interface GoogleBusinessData {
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

export interface SearchConsoleData {
  siteUrl: string;
  sites: string[];
  topQueries: Array<{ query: string; clicks: number; impressions: number; ctr: number; position: number }>;
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  fetchedAt: string;
  error?: string | null;
}

export interface VisibilityState {
  checklist: Record<string, boolean>;
  snapshots: VisibilitySnapshot[];
  googleBusiness: GoogleBusinessData | null;
  searchConsole: SearchConsoleData | null;
}

function asObj(value: unknown): Json {
  return asJsonObject(value);
}

function asNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function normaliseSnapshot(raw: unknown): VisibilitySnapshot | null {
  const row = asObj(raw);
  const id = cleanText(row.id, 80);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(cleanText(row.date, 10)) ? cleanText(row.date, 10) : new Date().toISOString().slice(0, 10);
  if (!id) return null;
  return {
    id,
    date,
    gbpViews: asNumber(row.gbpViews),
    gbpSearches: asNumber(row.gbpSearches),
    gbpCalls: asNumber(row.gbpCalls),
    gbpDirections: asNumber(row.gbpDirections),
    websiteVisits: asNumber(row.websiteVisits),
    notes: cleanText(row.notes, 500),
    createdAt: cleanText(row.createdAt, 40) || new Date().toISOString(),
  };
}

function normaliseGoogleBusiness(raw: unknown): GoogleBusinessData | null {
  const row = asObj(raw);
  if (!Object.keys(row).length) return null;
  return {
    accountName: cleanText(row.accountName, 160),
    locationName: cleanText(row.locationName, 200),
    title: cleanText(row.title, 160),
    address: cleanText(row.address, 300),
    phone: cleanText(row.phone, 80),
    website: cleanText(row.website, 300),
    mapsUri: cleanText(row.mapsUri, 400),
    averageRating: row.averageRating != null && Number.isFinite(Number(row.averageRating)) ? Number(row.averageRating) : null,
    reviewCount: row.reviewCount != null && Number.isFinite(Number(row.reviewCount)) ? Math.round(Number(row.reviewCount)) : null,
    recentReviews: Array.isArray(row.recentReviews) ? row.recentReviews.slice(0, 10).map((r) => {
      const item = asObj(r);
      return { author: cleanText(item.author, 100), rating: Math.max(1, Math.min(5, Math.round(Number(item.rating) || 5))), text: cleanText(item.text, 500), createdAt: cleanText(item.createdAt, 40) };
    }) : [],
    fetchedAt: cleanText(row.fetchedAt, 40) || new Date().toISOString(),
    error: cleanText(row.error, 300) || null,
  };
}

function normaliseSearchConsole(raw: unknown): SearchConsoleData | null {
  const row = asObj(raw);
  if (!Object.keys(row).length) return null;
  return {
    siteUrl: cleanText(row.siteUrl, 300),
    sites: Array.isArray(row.sites) ? row.sites.map((s) => cleanText(s, 300)).filter(Boolean).slice(0, 30) : [],
    topQueries: Array.isArray(row.topQueries) ? row.topQueries.slice(0, 20).map((q) => {
      const item = asObj(q);
      return {
        query: cleanText(item.query, 200),
        clicks: asNumber(item.clicks),
        impressions: asNumber(item.impressions),
        ctr: Math.max(0, Number(item.ctr) || 0),
        position: Math.max(0, Number(item.position) || 0),
      };
    }).filter((q) => q.query) : [],
    totals: (() => {
      const t = asObj(row.totals);
      return { clicks: asNumber(t.clicks), impressions: asNumber(t.impressions), ctr: Math.max(0, Number(t.ctr) || 0), position: Math.max(0, Number(t.position) || 0) };
    })(),
    fetchedAt: cleanText(row.fetchedAt, 40) || new Date().toISOString(),
    error: cleanText(row.error, 300) || null,
  };
}

export function emptyVisibilityState(): VisibilityState {
  return { checklist: {}, snapshots: [], googleBusiness: null, searchConsole: null };
}

export function parseVisibilityState(rawValue: unknown): VisibilityState {
  const raw = asObj(rawValue);
  const checklist: Record<string, boolean> = {};
  const rawChecklist = asObj(raw.checklist);
  for (const item of VISIBILITY_CHECKLIST) checklist[item.id] = rawChecklist[item.id] === true;
  return {
    checklist,
    snapshots: Array.isArray(raw.snapshots) ? raw.snapshots.map(normaliseSnapshot).filter((s): s is VisibilitySnapshot => Boolean(s)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 52) : [],
    googleBusiness: normaliseGoogleBusiness(raw.googleBusiness),
    searchConsole: normaliseSearchConsole(raw.searchConsole),
  };
}

export async function loadVisibilityState(db: PrismaClient, workspaceId: string): Promise<VisibilityState> {
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } }).catch(() => null);
  const policy = asObj(workspace?.policyJson);
  return parseVisibilityState(policy.growthVisibility);
}

export async function updateVisibilityChecklist(db: PrismaClient, workspaceId: string, checklist: Record<string, unknown>): Promise<VisibilityState> {
  return updatePolicySection<VisibilityState>(db, workspaceId, "growthVisibility", (current) => {
    const state = parseVisibilityState(current);
    for (const item of VISIBILITY_CHECKLIST) {
      if (item.id in checklist) state.checklist[item.id] = checklist[item.id] === true;
    }
    return state;
  });
}

export async function addVisibilitySnapshot(
  db: PrismaClient,
  workspaceId: string,
  input: Record<string, unknown>,
): Promise<VisibilityState> {
  return updatePolicySection<VisibilityState>(db, workspaceId, "growthVisibility", (current) => {
    const state = parseVisibilityState(current);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(cleanText(input.date, 10)) ? cleanText(input.date, 10) : new Date().toISOString().slice(0, 10);
    const snapshot: VisibilitySnapshot = {
      id: `vs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      date,
      gbpViews: asNumber(input.gbpViews),
      gbpSearches: asNumber(input.gbpSearches),
      gbpCalls: asNumber(input.gbpCalls),
      gbpDirections: asNumber(input.gbpDirections),
      websiteVisits: asNumber(input.websiteVisits),
      notes: cleanText(input.notes, 500),
      createdAt: new Date().toISOString(),
    };
    const existingIndex = state.snapshots.findIndex((item) => item.date === date);
    if (existingIndex >= 0) state.snapshots[existingIndex] = snapshot;
    else state.snapshots.unshift(snapshot);
    state.snapshots = state.snapshots.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 52);
    return state;
  });
}

export async function removeVisibilitySnapshot(db: PrismaClient, workspaceId: string, id: string): Promise<VisibilityState> {
  return updatePolicySection<VisibilityState>(db, workspaceId, "growthVisibility", (current) => {
    const state = parseVisibilityState(current);
    state.snapshots = state.snapshots.filter((snapshot) => snapshot.id !== id);
    return state;
  });
}

// ---------------------------------------------------------------------------
// Google OAuth + API fetchers
// ---------------------------------------------------------------------------

const SCOPES: Record<VisibilityProviderId, string> = {
  google_business: "https://www.googleapis.com/auth/business.manage",
  search_console: "https://www.googleapis.com/auth/webmasters.readonly",
};

const PROVIDER_KEYS: Record<VisibilityProviderId, string> = {
  google_business: "visibility_google_business",
  search_console: "visibility_search_console",
};

export function visibilityOAuthConfig(provider: string): { provider: VisibilityProviderId | null; configured: boolean; missing: string[] } {
  if (provider !== "google_business" && provider !== "search_console") return { provider: null, configured: false, missing: [] };
  const missing = [
    ...(env.googleClientId ? [] : ["GOOGLE_CLIENT_ID"]),
    ...(env.googleClientSecret ? [] : ["GOOGLE_CLIENT_SECRET"]),
  ];
  return { provider, configured: missing.length === 0, missing };
}

export function googleVisibilityRedirectUri(): string {
  return env.googleRedirectUri || `${env.publicUrl.replace(/\/$/, "")}/oauth/google/visibility/callback`;
}

function stateSecret(): string {
  return `${env.secretMasterKey}:growth-visibility-oauth`;
}

export function signVisibilityState(input: { workspaceId: string; userId: string; provider: VisibilityProviderId }, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ w: input.workspaceId, u: input.userId, p: input.provider, exp: now + 15 * 60 * 1000 })).toString("base64url");
  const sig = createHmac("sha256", stateSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyVisibilityState(state: string, now = Date.now()): { workspaceId: string; userId: string; provider: VisibilityProviderId } | null {
  const [payload, sig] = String(state ?? "").split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", stateSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { w?: unknown; u?: unknown; p?: unknown; exp?: unknown };
    const workspaceId = typeof parsed.w === "string" ? parsed.w : "";
    const userId = typeof parsed.u === "string" ? parsed.u : "";
    const provider = parsed.p === "google_business" || parsed.p === "search_console" ? parsed.p : null;
    const exp = Number(parsed.exp);
    if (!workspaceId || !userId || !provider || !Number.isFinite(exp) || exp < now) return null;
    return { workspaceId, userId, provider };
  } catch {
    return null;
  }
}

export function buildGoogleVisibilityAuthUrl(provider: VisibilityProviderId, state: string, redirectUri = googleVisibilityRedirectUri()): string {
  const params = new URLSearchParams({
    client_id: env.googleClientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES[provider],
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

interface GoogleTokenBundle {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scope: string;
}

export async function exchangeGoogleVisibilityCode(input: {
  code: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
  clientId?: string;
  clientSecret?: string;
}): Promise<GoogleTokenBundle> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    code: input.code,
    client_id: input.clientId ?? env.googleClientId,
    client_secret: input.clientSecret ?? env.googleClientSecret,
    redirect_uri: input.redirectUri,
    grant_type: "authorization_code",
  });
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => null)) as {
    access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string;
  } | null;
  if (!res.ok || !json?.access_token) throw new Error(json?.error_description || json?.error || `google_token_exchange_${res.status}`);
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? "",
    expiresAt: Date.now() + Math.max(60, Number(json.expires_in) || 3600) * 1000,
    scope: json.scope ?? "",
  };
}

export async function saveGoogleVisibilityConnection(db: PrismaClient, workspaceId: string, provider: VisibilityProviderId, tokens: GoogleTokenBundle): Promise<void> {
  const sealed = secretBox.seal(JSON.stringify(tokens)).sealed;
  const existing = await db.providerConnection.findFirst({ where: { workspaceId, provider: PROVIDER_KEYS[provider] }, orderBy: { createdAt: "desc" } });
  const metadata = { connectedAt: new Date().toISOString(), provider, scope: tokens.scope };
  if (existing) {
    await db.providerConnection.update({
      where: { id: existing.id },
      data: { secretRef: sealed, authMode: "oauth", status: "active", metadataJson: metadata as never },
    });
  } else {
    await db.providerConnection.create({
      data: {
        workspaceId,
        provider: PROVIDER_KEYS[provider],
        authMode: "oauth",
        secretRef: sealed,
        status: "active",
        capabilities: ["visibility"] as never,
        metadataJson: metadata as never,
      },
    });
  }
}

export async function listGoogleVisibilityConnections(db: PrismaClient, workspaceId: string): Promise<Record<VisibilityProviderId, { connected: boolean; connectedAt: string | null }>> {
  const rows = await db.providerConnection.findMany({
    where: { workspaceId, provider: { in: Object.values(PROVIDER_KEYS) } },
    orderBy: { createdAt: "desc" },
  }).catch(() => []);
  const result: Record<VisibilityProviderId, { connected: boolean; connectedAt: string | null }> = {
    google_business: { connected: false, connectedAt: null },
    search_console: { connected: false, connectedAt: null },
  };
  for (const provider of Object.keys(PROVIDER_KEYS) as VisibilityProviderId[]) {
    const row = rows.find((r) => r.provider === PROVIDER_KEYS[provider] && r.status === "active" && r.secretRef);
    if (!row) continue;
    const meta = asObj(row.metadataJson);
    result[provider] = { connected: true, connectedAt: cleanText(meta.connectedAt, 40) || null };
  }
  return result;
}

export async function removeGoogleVisibilityConnection(db: PrismaClient, workspaceId: string, provider: VisibilityProviderId): Promise<void> {
  await db.providerConnection.deleteMany({ where: { workspaceId, provider: PROVIDER_KEYS[provider] } });
  await updatePolicySection<VisibilityState>(db, workspaceId, "growthVisibility", (current) => {
    const state = parseVisibilityState(current);
    if (provider === "google_business") state.googleBusiness = null;
    else state.searchConsole = null;
    return state;
  });
}

async function getGoogleAccessToken(db: PrismaClient, workspaceId: string, provider: VisibilityProviderId, fetchImpl: typeof fetch = fetch): Promise<string> {
  const row = await db.providerConnection.findFirst({ where: { workspaceId, provider: PROVIDER_KEYS[provider], status: "active" }, orderBy: { createdAt: "desc" } });
  if (!row?.secretRef) throw new Error("google_not_connected");
  let bundle: GoogleTokenBundle;
  try {
    bundle = JSON.parse(secretBox.open(row.secretRef)) as GoogleTokenBundle;
  } catch {
    throw new Error("google_token_unreadable");
  }
  if (bundle.accessToken && bundle.expiresAt > Date.now() + 60_000) return bundle.accessToken;
  if (!bundle.refreshToken) throw new Error("google_refresh_token_missing");
  const body = new URLSearchParams({
    client_id: env.googleClientId,
    client_secret: env.googleClientSecret,
    refresh_token: bundle.refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error_description?: string } | null;
  if (!res.ok || !json?.access_token) throw new Error(json?.error_description || `google_refresh_${res.status}`);
  const refreshed: GoogleTokenBundle = {
    ...bundle,
    accessToken: json.access_token,
    expiresAt: Date.now() + Math.max(60, Number(json.expires_in) || 3600) * 1000,
  };
  await db.providerConnection.update({ where: { id: row.id }, data: { secretRef: secretBox.seal(JSON.stringify(refreshed)).sealed } });
  return refreshed.accessToken;
}

async function googleGet(url: string, accessToken: string, fetchImpl: typeof fetch = fetch): Promise<Json> {
  const res = await fetchImpl(url, {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json().catch(() => null) as Json | null;
  if (!res.ok) {
    const err = asObj(json?.error);
    const message = cleanText(err.message, 240) || cleanText(json?.error_description, 240) || `google_http_${res.status}`;
    throw new Error(message);
  }
  return asObj(json);
}

export async function fetchSearchConsoleData(
  accessToken: string,
  opts: { preferredWebsite?: string | null; fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<SearchConsoleData> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sitesRes = await googleGet("https://www.googleapis.com/webmasters/v3/sites", accessToken, fetchImpl);
  const sites = Array.isArray(sitesRes.siteEntry)
    ? sitesRes.siteEntry.map((entry) => cleanText(asObj(entry).siteUrl, 300)).filter(Boolean)
    : [];
  let siteUrl = sites[0] ?? "";
  const preferredHost = (() => {
    try {
      return opts.preferredWebsite ? new URL(opts.preferredWebsite.startsWith("http") ? opts.preferredWebsite : `https://${opts.preferredWebsite}`).hostname.replace(/^www\./, "") : "";
    } catch {
      return "";
    }
  })();
  if (preferredHost) {
    siteUrl = sites.find((site) => site.toLowerCase().includes(preferredHost)) ?? siteUrl;
  }
  if (!siteUrl) {
    return { siteUrl: "", sites: [], topQueries: [], totals: { clicks: 0, impressions: 0, ctr: 0, position: 0 }, fetchedAt: new Date().toISOString(), error: "no_search_console_site" };
  }
  const end = new Date((opts.now ?? new Date()).getTime() - 86_400_000);
  const start = new Date(end.getTime() - 27 * 86_400_000);
  const body = {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
    dimensions: ["query"],
    rowLimit: 10,
  };
  const analyticsRes = await fetchImpl(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const analyticsJson = await analyticsRes.json().catch(() => null) as Json | null;
  if (!analyticsRes.ok) throw new Error(cleanText(asObj(analyticsJson?.error).message, 240) || `search_console_${analyticsRes.status}`);
  const analytics = asObj(analyticsJson);
  const rows = Array.isArray(analytics.rows) ? analytics.rows : [];
  const topQueries = rows.map((raw) => {
    const row = asObj(raw);
    return {
      query: cleanText(Array.isArray(row.keys) ? row.keys[0] : "", 200),
      clicks: asNumber(row.clicks),
      impressions: asNumber(row.impressions),
      ctr: Math.max(0, Number(row.ctr) || 0),
      position: Math.max(0, Number(row.position) || 0),
    };
  }).filter((row) => row.query);
  const totals = topQueries.reduce((sum, row) => ({
    clicks: sum.clicks + row.clicks,
    impressions: sum.impressions + row.impressions,
    ctr: 0,
    position: 0,
  }), { clicks: 0, impressions: 0, ctr: 0, position: 0 });
  totals.ctr = totals.impressions ? totals.clicks / totals.impressions : 0;
  totals.position = topQueries.length ? topQueries.reduce((sum, row) => sum + row.position, 0) / topQueries.length : 0;
  return { siteUrl, sites, topQueries, totals, fetchedAt: new Date().toISOString(), error: null };
}

export async function fetchGoogleBusinessData(accessToken: string, opts: { fetchImpl?: typeof fetch } = {}): Promise<GoogleBusinessData> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const accountsRes = await googleGet("https://mybusinessaccountmanagement.googleapis.com/v1/accounts", accessToken, fetchImpl);
  const accounts = Array.isArray(accountsRes.accounts) ? accountsRes.accounts.map(asObj) : [];
  const accountName = cleanText(accounts[0]?.name, 160);
  if (!accountName) {
    return {
      accountName: "", locationName: "", title: "", address: "", phone: "", website: "", mapsUri: "",
      averageRating: null, reviewCount: null, recentReviews: [], fetchedAt: new Date().toISOString(),
      error: "no_google_business_account",
    };
  }
  const locationsRes = await googleGet(
    `https://mybusinessbusinessinformation.googleapis.com/v1/${accountName}/locations?readMask=name,title,storefrontAddress,phoneNumbers,websiteUri,metadata`,
    accessToken,
    fetchImpl,
  );
  const locations = Array.isArray(locationsRes.locations) ? locationsRes.locations.map(asObj) : [];
  const location = locations[0];
  if (!location) {
    return {
      accountName, locationName: "", title: "", address: "", phone: "", website: "", mapsUri: "",
      averageRating: null, reviewCount: null, recentReviews: [], fetchedAt: new Date().toISOString(),
      error: "no_google_business_location",
    };
  }
  const locationName = cleanText(location.name, 200);
  const title = cleanText(location.title, 160);
  const storefront = asObj(location.storefrontAddress);
  const address = [
    ...(Array.isArray(storefront.addressLines) ? storefront.addressLines.map((l) => cleanText(l, 120)).filter(Boolean) : []),
    cleanText(storefront.locality, 80),
    cleanText(storefront.administrativeArea, 80),
  ].filter(Boolean).join(", ");
  const phone = cleanText(asObj(location.phoneNumbers).primaryPhone, 80);
  const website = cleanText(location.websiteUri, 300);
  const mapsUri = cleanText(asObj(location.metadata).mapsUri, 400);
  let averageRating: number | null = null;
  let reviewCount: number | null = null;
  let recentReviews: GoogleBusinessData["recentReviews"] = [];
  // Reviews live on the legacy v4 API; access may require Google approval.
  try {
    const parts = locationName.split("/");
    const locationId = parts[parts.length - 1] ?? "";
    const accountId = cleanText(locationName, 200).split("/")[1] ?? accountName.split("/")[1] ?? "";
    if (accountId && locationId) {
      const reviewsRes = await googleGet(`https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/reviews?pageSize=10`, accessToken, fetchImpl);
      if (reviewsRes.averageRating != null) averageRating = Number(reviewsRes.averageRating);
      if (reviewsRes.totalReviewCount != null) reviewCount = Number(reviewsRes.totalReviewCount);
      recentReviews = (Array.isArray(reviewsRes.reviews) ? reviewsRes.reviews : []).slice(0, 10).map((raw) => {
        const review = asObj(raw);
        return {
          author: cleanText(asObj(review.reviewer).displayName, 100),
          rating: Math.max(1, Math.min(5, Math.round(Number(review.starRating) || 5))),
          text: cleanText(review.comment, 500),
          createdAt: cleanText(review.createTime, 40),
        };
      });
    }
  } catch {
    // Location data still returned; reviews error stays non-fatal.
  }
  return { accountName, locationName, title, address, phone, website, mapsUri, averageRating, reviewCount, recentReviews, fetchedAt: new Date().toISOString(), error: null };
}

/** Fetch and persist both Google visibility snapshots from stored OAuth token(s). */
export async function syncGoogleVisibility(
  db: PrismaClient,
  workspaceId: string,
  provider: VisibilityProviderId,
  opts: { preferredWebsite?: string | null; fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<VisibilityState> {
  let fetched: GoogleBusinessData | SearchConsoleData;
  try {
    const accessToken = await getGoogleAccessToken(db, workspaceId, provider, opts.fetchImpl);
    fetched = provider === "search_console"
      ? await fetchSearchConsoleData(accessToken, opts)
      : await fetchGoogleBusinessData(accessToken, opts);
  } catch (error) {
    const message = String((error as Error)?.message ?? error).slice(0, 260);
    fetched = provider === "search_console"
      ? { siteUrl: "", sites: [], topQueries: [], totals: { clicks: 0, impressions: 0, ctr: 0, position: 0 }, fetchedAt: new Date().toISOString(), error: message }
      : { accountName: "", locationName: "", title: "", address: "", phone: "", website: "", mapsUri: "", averageRating: null, reviewCount: null, recentReviews: [], fetchedAt: new Date().toISOString(), error: message };
  }
  // Merge into the latest policy so checklist/snapshot edits made during the
  // external API call are preserved.
  return updatePolicySection<VisibilityState>(db, workspaceId, "growthVisibility", (current) => {
    const state = parseVisibilityState(current);
    if (provider === "search_console") state.searchConsole = fetched as SearchConsoleData;
    else state.googleBusiness = fetched as GoogleBusinessData;
    return state;
  });
}
