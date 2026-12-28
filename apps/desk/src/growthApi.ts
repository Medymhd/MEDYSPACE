/**
 * Client for the growth tools added on top of Desk: Social Studio, Front Desk
 * (local bookings), CSV import, suppressions and concept publishing.
 *
 * Like api.ts these calls never fake success: every helper returns a
 * GrowthResult with the server's error/hint so the UI can explain exactly
 * what is missing (for example which OAuth env var an admin must add).
 */
import { apiUrl, getToken, getWorkspaceId } from "./api";

export interface GrowthResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  hint?: string;
  missing?: string[];
  status?: number;
  raw?: T;
}

export function growthWs(): string {
  return getWorkspaceId() ?? "";
}

function withWs(path: string): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}workspaceId=${encodeURIComponent(growthWs())}`;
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
    const body = (await res.json().catch(() => null)) as
      | (T & { error?: string; hint?: string; reason?: string; missing?: string[]; message?: string })
      | null;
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
        ...(body?.hint || body?.reason ? { hint: body.hint ?? body.reason } : {}),
        ...(Array.isArray(body?.missing) ? { missing: body.missing } : {}),
      };
    }
    const data = (body ?? {}) as T;
    return { ok: true, status: res.status, data, raw: data };
  } catch {
    return { ok: false, error: "network_error", hint: "Could not reach the API. Check your connection and try again." };
  }
}

function postJson<T>(path: string, body: unknown = {}): Promise<GrowthResult<T>> {
  return gFetch<T>(path, { method: "POST", body: JSON.stringify(body) });
}

function patchJson<T>(path: string, body: unknown = {}): Promise<GrowthResult<T>> {
  return gFetch<T>(path, { method: "PATCH", body: JSON.stringify(body) });
}

function deleteJson<T>(path: string, body: unknown = {}): Promise<GrowthResult<T>> {
  return gFetch<T>(path, { method: "DELETE", body: JSON.stringify(body) });
}

// ---------------------------------------------------------------------------
// Social Studio
// ---------------------------------------------------------------------------

export interface SocialMediaItem {
  id: string;
  filename: string;
  mimeType: string;
  mediaKind: "image" | "video";
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  description: string;
  alt: string;
  url: string;
  usableForPublish: boolean;
  createdAt: string;
}

export interface SocialPlanItemInfo {
  id: string;
  date: string;
  dayLabel: string;
  pillarId: string;
  pillar: string;
  format: string;
  platforms: string[];
  idea: string;
  caption: string;
  status: "planned" | "drafted" | "posted" | "skipped";
  postId?: string | null;
  createdAt: string;
}

export interface SocialPillarInfo {
  id: string;
  label: string;
  description: string;
  formats: string[];
  idea: string;
}

export interface SocialInboxItemInfo {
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

export interface SocialReviewInfo {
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

export interface ReviewRequestInfo {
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

export interface AdCampaignInfo {
  id: string;
  name: string;
  platform: "facebook" | "instagram" | "meta" | "tiktok";
  objective: string;
  dailyBudget: number;
  currency: string;
  durationDays: number;
  audience: { location: string; ageMin: number; ageMax: number; interests: string[]; radiusKm?: number | null };
  creative: { postId?: string | null; body: string; mediaUrl?: string | null };
  status: "draft" | "ready" | "pushed_paused" | "archived";
  createdAt: string;
  updatedAt: string;
  externalId?: string | null;
  notes?: string | null;
}

export interface AdsStateInfo {
  currency: string;
  maxDailyBudget: number;
  maxMonthlyBudget: number;
  metaAdAccountId: string;
  campaigns: AdCampaignInfo[];
  updatedAt: string;
}

export interface OAuthChannelInfo {
  configured: boolean;
  missing: string[];
  redirectUri: string;
}

export interface SocialStudioInfo {
  plan: { generatedAt: string | null; kind: string; focus: string; items: SocialPlanItemInfo[] };
  planKind: string;
  pillars: SocialPillarInfo[];
  inbox: SocialInboxItemInfo[];
  reviews: SocialReviewInfo[];
  reviewRequests: ReviewRequestInfo[];
  ads: AdsStateInfo;
  adObjectives: Array<{ key: string; label: string }>;
  media: SocialMediaItem[];
  oauth: { meta: OAuthChannelInfo; tiktok: OAuthChannelInfo };
  webhooks: { meta: string; metaVerifyConfigured: boolean; tiktok: string };
  approvedConcepts: Array<{ id: string; business: string; title: string; status: string; category?: string | null; city?: string | null }>;
  businessName: string;
  localConfigured: boolean;
  reviewLink: string;
  goal: string;
}

export function getSocialStudio(): Promise<GrowthResult<SocialStudioInfo>> {
  return gFetch<SocialStudioInfo>(withWs("/v1/social/studio"));
}

export function startSocialOAuth(platform: "meta" | "tiktok"): Promise<GrowthResult<{ url: string; platform: string; configured: boolean; note: string }>> {
  return gFetch(withWs(`/v1/social/oauth/${platform}/start`));
}

export function disconnectSocialAccount(id: string): Promise<GrowthResult<{ ok: boolean }>> {
  return deleteJson(`/v1/social/accounts/${encodeURIComponent(id)}`, { workspaceId: growthWs() });
}

export function uploadSocialMedia(input: {
  kind: "image" | "video";
  filename: string;
  base64: string;
  description?: string;
  alt?: string;
}): Promise<GrowthResult<{ media: SocialMediaItem }>> {
  return postJson("/v1/social/media", { workspaceId: growthWs(), ...input });
}

export function deleteSocialMedia(id: string): Promise<GrowthResult<{ ok: boolean }>> {
  return deleteJson(`/v1/social/media/${encodeURIComponent(id)}`, { workspaceId: growthWs() });
}

export function composeSocialDraft(input: {
  brief: string;
  platform: string;
  mediaDescription?: string;
  cta?: string;
}): Promise<GrowthResult<{ text: string; provider: string; model: string }>> {
  return postJson("/v1/social/draft", { workspaceId: growthWs(), ...input });
}

export function generateSocialPlan(input: { startDate?: string; platforms?: string[]; focus?: string }): Promise<GrowthResult<{ plan: SocialStudioInfo["plan"]; pillars: SocialPillarInfo[]; kind: string; note: string }>> {
  return postJson("/v1/social/plan", { workspaceId: growthWs(), ...input });
}

export function updateSocialPlanItem(
  itemId: string,
  patch: { status?: SocialPlanItemInfo["status"]; caption?: string; idea?: string; platforms?: string[] },
): Promise<GrowthResult<{ item: SocialPlanItemInfo; plan: SocialStudioInfo["plan"] }>> {
  return patchJson(`/v1/social/plan/${encodeURIComponent(itemId)}`, { workspaceId: growthWs(), ...patch });
}

export function draftFromPlanItem(itemId: string): Promise<GrowthResult<{ post: unknown; plan: SocialStudioInfo["plan"]; note: string }>> {
  return postJson(`/v1/social/plan/${encodeURIComponent(itemId)}/draft`, { workspaceId: growthWs() });
}

export function createConceptSocialPosts(conceptProjectId: string, platforms?: string[]): Promise<GrowthResult<{ posts: unknown[]; source: { id: string; business: string; highlights: number }; note: string }>> {
  return postJson("/v1/social/from-concept", { workspaceId: growthWs(), conceptProjectId, ...(platforms ? { platforms } : {}) });
}

export function addSocialInboxMessage(input: {
  platform?: string;
  kind?: "dm" | "comment" | "mention" | "manual";
  fromName?: string;
  handle?: string;
  text: string;
  permalink?: string;
}): Promise<GrowthResult<{ item: SocialInboxItemInfo }>> {
  return postJson("/v1/social/inbox", { workspaceId: growthWs(), ...input });
}

export function draftSocialInboxReply(id: string): Promise<GrowthResult<{ item: SocialInboxItemInfo; reply: string; provider: string; model: string; note: string }>> {
  return postJson(`/v1/social/inbox/${encodeURIComponent(id)}/reply-draft`, { workspaceId: growthWs() });
}

export function updateSocialInboxItem(id: string, patch: { status?: SocialInboxItemInfo["status"]; replyDraft?: string }): Promise<GrowthResult<{ item: SocialInboxItemInfo }>> {
  return patchJson(`/v1/social/inbox/${encodeURIComponent(id)}`, { workspaceId: growthWs(), ...patch });
}

export function convertSocialInboxToLead(id: string): Promise<GrowthResult<{ item: SocialInboxItemInfo; lead: { id: string; business: string }; note: string }>> {
  return postJson(`/v1/social/inbox/${encodeURIComponent(id)}/to-lead`, { workspaceId: growthWs() });
}

export function addSocialReview(input: { platform?: string; author: string; rating: number; text: string; reviewedAt?: string }): Promise<GrowthResult<{ review: SocialReviewInfo }>> {
  return postJson("/v1/social/reviews", { workspaceId: growthWs(), ...input });
}

export function updateSocialReview(id: string, patch: { status?: SocialReviewInfo["status"]; replyDraft?: string }): Promise<GrowthResult<{ review: SocialReviewInfo }>> {
  return patchJson(`/v1/social/reviews/${encodeURIComponent(id)}`, { workspaceId: growthWs(), ...patch });
}

export function draftSocialReviewReply(id: string): Promise<GrowthResult<{ review: SocialReviewInfo; reply: string; provider: string; model: string; note: string }>> {
  return postJson(`/v1/social/reviews/${encodeURIComponent(id)}/reply-draft`, { workspaceId: growthWs() });
}

export function createReviewRequest(input: {
  customerName: string;
  contact: string;
  channel: "whatsapp" | "email";
  service?: string;
  template?: string;
}): Promise<GrowthResult<{ request: ReviewRequestInfo; links: Array<{ label: string; href: string }>; warning: string | null; note: string }>> {
  return postJson("/v1/social/review-requests", { workspaceId: growthWs(), ...input });
}

export function updateReviewRequest(id: string, patch: { status?: ReviewRequestInfo["status"] }): Promise<GrowthResult<{ request: ReviewRequestInfo }>> {
  return patchJson(`/v1/social/review-requests/${encodeURIComponent(id)}`, { workspaceId: growthWs(), ...patch });
}

export function saveAdsSettings(patch: { currency?: string; maxDailyBudget?: number; maxMonthlyBudget?: number; metaAdAccountId?: string }): Promise<GrowthResult<{ ads: AdsStateInfo; note: string }>> {
  return patchJson("/v1/social/ads/settings", { workspaceId: growthWs(), ...patch });
}

export function createAdCampaign(input: {
  name: string;
  platform: string;
  objective: string;
  dailyBudget: number;
  durationDays: number;
  currency?: string;
  postId?: string | null;
  creativeBody?: string;
  mediaUrl?: string | null;
  location?: string;
  ageMin?: number;
  ageMax?: number;
  interests?: string;
  radiusKm?: number;
}): Promise<GrowthResult<{ campaign: AdCampaignInfo; ads: AdsStateInfo; note: string }>> {
  return postJson("/v1/social/ads", { workspaceId: growthWs(), ...input });
}

export function updateAdCampaign(id: string, patch: Record<string, unknown>): Promise<GrowthResult<{ campaign: AdCampaignInfo; ads: AdsStateInfo }>> {
  return patchJson(`/v1/social/ads/${encodeURIComponent(id)}`, { workspaceId: growthWs(), ...patch });
}

export function pushAdCampaign(id: string): Promise<GrowthResult<{ campaign: AdCampaignInfo; note: string }>> {
  return postJson(`/v1/social/ads/${encodeURIComponent(id)}/push`, { workspaceId: growthWs() });
}

// ---------------------------------------------------------------------------
// Front Desk (local growth)
// ---------------------------------------------------------------------------

export interface LocalDayHoursInfo { open: string; close: string; closed: boolean }
export interface LocalHoursInfo { mon: LocalDayHoursInfo; tue: LocalDayHoursInfo; wed: LocalDayHoursInfo; thu: LocalDayHoursInfo; fri: LocalDayHoursInfo; sat: LocalDayHoursInfo; sun: LocalDayHoursInfo }
export interface LocalServiceInfo {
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
export interface LocalFaqInfo { id: string; q: string; a: string }
export interface LocalConfigInfo {
  displayName: string;
  tagline: string;
  about: string;
  category: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  mapUrl: string;
  reviewLink: string;
  currency: string;
  hours: LocalHoursInfo;
  slotStepMinutes: number;
  bufferMinutes: number;
  capacity: number;
  leadTimeHours: number;
  maxDaysAhead: number;
  bookingToken: string;
  services: LocalServiceInfo[];
  faq: LocalFaqInfo[];
  template: string;
  updatedAt: string;
}
export interface LocalBookingInfo {
  id: string;
  ref: string;
  serviceId: string;
  serviceName: string;
  kind: "service" | "meeting";
  date: string;
  time: string;
  durationMinutes: number;
  customerName: string;
  phone: string;
  email: string;
  notes: string;
  status: "pending" | "confirmed" | "completed" | "cancelled" | "no_show";
  leadId: string | null;
  createdAt: string;
  updatedAt: string;
  reminderSentAt: string | null;
  source: "public_page" | "manual";
}
export interface LocalCustomerInfo {
  id: string;
  name: string;
  phone: string;
  email: string;
  tags: string[];
  notes: string;
  lastVisitDate: string | null;
  totalBookings: number;
  createdAt: string;
  updatedAt: string;
}
export interface LocalTaskInfo {
  id: string;
  title: string;
  dueDate: string;
  leadId: string | null;
  done: boolean;
  createdAt: string;
  completedAt: string | null;
}
export interface LocalTemplateInfo {
  key: string;
  label: string;
  description: string;
  services: Array<{ name: string; description: string; durationMinutes: number; kind: "service" | "meeting"; cycleDays?: number | null }>;
  hours: LocalHoursInfo;
  tagline: string;
  about: string;
  category?: string;
  faqQuestions: string[];
}
export interface LocalNotificationInfo { id: string; kind: string; title: string; detail: string; href?: string; createdAt: string }
export interface LocalOverviewInfo {
  config: LocalConfigInfo;
  publicUrl: string;
  today: string;
  upcoming: LocalBookingInfo[];
  todayBookings: LocalBookingInfo[];
  past: LocalBookingInfo[];
  customers: LocalCustomerInfo[];
  tasks: LocalTaskInfo[];
  notifications: LocalNotificationInfo[];
  templates: LocalTemplateInfo[];
  suggestedTemplate: string;
  counts: { upcoming: number; today: number; openTasks: number; customers: number };
}
export interface ContactLinkInfo { label: string; href: string }

export function getLocalOverview(): Promise<GrowthResult<LocalOverviewInfo>> {
  return gFetch<LocalOverviewInfo>(withWs("/v1/local/overview"));
}

export function saveLocalConfig(
  patch: Partial<LocalConfigInfo> & { applyTemplate?: string; regenerateToken?: boolean },
): Promise<GrowthResult<{ config: LocalConfigInfo; publicUrl: string; note: string }>> {
  return patchJson("/v1/local/config", { workspaceId: growthWs(), ...patch });
}

export function createLocalBooking(input: {
  serviceId: string;
  date: string;
  time: string;
  customerName: string;
  phone?: string;
  email?: string;
  notes?: string;
  override?: boolean;
}): Promise<GrowthResult<{ booking: LocalBookingInfo; state: unknown }>> {
  return postJson("/v1/local/bookings", { workspaceId: growthWs(), ...input });
}

export function updateLocalBooking(id: string, patch: { status?: LocalBookingInfo["status"]; notes?: string; reminderSentAt?: boolean | null }): Promise<GrowthResult<{ booking: LocalBookingInfo }>> {
  return patchJson(`/v1/local/bookings/${encodeURIComponent(id)}`, { workspaceId: growthWs(), ...patch });
}

export function getBookingReminder(id: string): Promise<GrowthResult<{ message: string; links: ContactLinkInfo[]; note: string }>> {
  return postJson(`/v1/local/bookings/${encodeURIComponent(id)}/reminder`, { workspaceId: growthWs() });
}

export function updateLocalCustomer(id: string, patch: { notes?: string; tags?: string[]; name?: string; phone?: string; email?: string }): Promise<GrowthResult<{ customer: LocalCustomerInfo }>> {
  return patchJson(`/v1/local/customers/${encodeURIComponent(id)}`, { workspaceId: growthWs(), ...patch });
}

export function getRebookMessage(id: string): Promise<GrowthResult<{ message: string; links: ContactLinkInfo[] }>> {
  return postJson(`/v1/local/customers/${encodeURIComponent(id)}/rebook-message`, { workspaceId: growthWs() });
}

export function localQuickReply(question: string): Promise<GrowthResult<{ reply: string; links: ContactLinkInfo[]; note: string }>> {
  return postJson("/v1/local/quick-reply", { workspaceId: growthWs(), question });
}

export function createLocalTask(input: { title: string; dueDate?: string; leadId?: string }): Promise<GrowthResult<{ task: LocalTaskInfo }>> {
  return postJson("/v1/local/tasks", { workspaceId: growthWs(), ...input });
}

export function updateLocalTask(id: string, patch: { done?: boolean; title?: string; dueDate?: string }): Promise<GrowthResult<{ task: LocalTaskInfo }>> {
  return patchJson(`/v1/local/tasks/${encodeURIComponent(id)}`, { workspaceId: growthWs(), ...patch });
}

export function deleteLocalTask(id: string): Promise<GrowthResult<{ ok: boolean }>> {
  return deleteJson(`/v1/local/tasks/${encodeURIComponent(id)}`, { workspaceId: growthWs() });
}

// ---------------------------------------------------------------------------
// CRM: CSV import, suppressions, export
// ---------------------------------------------------------------------------

export interface LeadImportResult {
  imported: number;
  skipped: number;
  duplicates: Array<{ row: number; reason: string; business?: string }>;
  errors: Array<{ row: number; reason: string; business?: string }>;
  totalRows: number;
  note: string;
}

export function importLeadsCsv(csv: string, source?: string): Promise<GrowthResult<LeadImportResult>> {
  return postJson("/v1/desk/leads/import", { workspaceId: growthWs(), csv, ...(source ? { source } : {}) });
}

export interface SuppressionInfo { id: string; email: string; reason: string; providerMessageId?: string | null; createdAt?: string }

export function listSuppressions(): Promise<GrowthResult<{ suppressions: SuppressionInfo[] }>> {
  return gFetch(withWs("/v1/desk/suppressions"));
}

export function addSuppression(email: string): Promise<GrowthResult<{ suppression: SuppressionInfo | null; leads: number; draftsRejected: number; note: string }>> {
  return postJson("/v1/desk/suppressions", { workspaceId: growthWs(), email });
}

export function deleteSuppression(id: string): Promise<GrowthResult<{ ok: boolean }>> {
  return deleteJson(`/v1/desk/suppressions/${encodeURIComponent(id)}`, { workspaceId: growthWs() });
}

export async function downloadWorkspaceExport(): Promise<{ ok: boolean; error?: string }> {
  const base = apiUrl();
  const token = getToken();
  const workspaceId = growthWs();
  if (!base || !workspaceId) return { ok: false, error: "api_not_configured" };
  try {
    const res = await fetch(`${base}/v1/desk/workspace-export?workspaceId=${encodeURIComponent(workspaceId)}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return { ok: false, error: "export_failed" };
    const blob = await res.blob();
    const disposition = res.headers.get("content-disposition") ?? "";
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] ?? `medyspace-desk-export-${new Date().toISOString().slice(0, 10)}.json`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return { ok: true };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

// ---------------------------------------------------------------------------
// Concept copy quick-edit and live site publishing
// ---------------------------------------------------------------------------

export interface ConceptSitePublishResult {
  project?: import("./api").ConceptProject;
  site?: { slug: string; status: string; publishedAt?: string | null; updatedAt?: string | null; url?: string };
  qa?: { passed: boolean; checks?: Array<{ id: string; label: string; passed: boolean; detail: string }> };
  note?: string;
  error?: string;
  hint?: string;
  reason?: string;
}

export function updateConceptCopy(
  projectId: string,
  input: { copy?: Record<string, unknown>; brief?: Record<string, string> },
): Promise<GrowthResult<ConceptSitePublishResult>> {
  return patchJson(`/v1/concepts/projects/${encodeURIComponent(projectId)}/copy`, { workspaceId: growthWs(), ...input });
}

export function publishConceptSite(projectId: string, regenerate = false): Promise<GrowthResult<ConceptSitePublishResult>> {
  return postJson(`/v1/concepts/projects/${encodeURIComponent(projectId)}/publish`, { workspaceId: growthWs(), regenerate });
}

export function unpublishConceptSite(projectId: string): Promise<GrowthResult<ConceptSitePublishResult>> {
  return postJson(`/v1/concepts/projects/${encodeURIComponent(projectId)}/unpublish`, { workspaceId: growthWs() });
}
