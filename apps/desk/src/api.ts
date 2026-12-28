/**
 * Desk API client.
 *
 * The Desk is web-first and talks to the MEDYSPACE API. When no API URL is
 * configured (or the API is unreachable) the UI keeps its preview data and
 * says so — it never pretends to be live.
 */

const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";

const TOKEN_KEY = "desk.token";
const WORKSPACE_KEY = "desk.workspaceId";

export interface Lead {
  id: string;
  business: string;
  category?: string | null;
  area?: string | null;
  source?: string | null;
  stage: string;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  notes?: string | null;
  ownerAgent?: string | null;
  optOut?: boolean;
  demoted?: boolean;
  emailStatus?: string | null;
  escalated?: boolean;
  escalationReason?: string | null;
  score?: number;
  qualificationJson?: Record<string, unknown>;
  nextActionAt?: string | null;
  lastContactAt?: string | null;
  createdAt?: string;
}

export interface Thread {
  id: string;
  leadId?: string | null;
  channel: string;
  subject?: string | null;
  status: string;
  lastActivityAt?: string;
}

export interface Draft {
  id: string;
  leadId?: string | null;
  threadId?: string | null;
  channel: string;
  subject?: string | null;
  body: string;
  agentId?: string | null;
  kind?: string | null;
  status: string;
  deliveryStatus?: string | null;
  providerMessageId?: string | null;
  autoSent?: boolean;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Campaign {
  id: string;
  name: string;
  channel: string;
  status: string;
  sequenceJson?: unknown;
}

export function apiEnabled(): boolean {
  return Boolean(API_URL);
}

/** Base API origin for building public links and binary downloads. */
export function apiUrl(): string {
  return API_URL;
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getWorkspaceId(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_KEY);
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(WORKSPACE_KEY);
  } catch {
    /* storage unavailable */
  }
}

export interface ApiReadiness {
  ok: boolean;
  status: number | string;
  database?: string;
  error?: string;
}

/** Probe the API + database readiness route without mutating anything. */
export async function checkApiReady(): Promise<ApiReadiness> {
  if (!API_URL) return { ok: false, status: "not_configured", error: "API URL is not configured for this build." };
  try {
    const res = await fetch(`${API_URL}/v1/health/ready`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; database?: string; error?: string };
    if (res.ok && data.ok !== false) return { ok: true, status: res.status, database: data.database ?? "ok" };
    return {
      ok: false,
      status: res.status,
      database: data.database ?? (res.status === 503 ? "unreachable" : "unknown"),
      error: data.error ?? (res.status === 503 ? "database_unreachable" : "api_unavailable"),
    };
  } catch {
    return { ok: false, status: 0, error: "network_error" };
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  if (!API_URL) return null;
  const token = getToken();
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      let errorMessage = "";
      try {
        const body = (await res.clone().json()) as { error?: string; message?: string };
        errorMessage = body.error ?? body.message ?? "";
      } catch {
        /* non-json error */
      }
      if (res.status === 401 && token) {
        try {
          window.dispatchEvent(new Event("desk:unauthorized"));
        } catch {
          /* non-browser */
        }
      } else if (res.status >= 500 && /can't reach database|database server|prisma/i.test(errorMessage)) {
        try {
          window.dispatchEvent(new CustomEvent("desk:api-error", {
            detail: { status: res.status, error: errorMessage.slice(0, 300) },
          }));
        } catch {
          /* non-browser */
        }
      }
      return null;
    }
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Email + password sign-in. The password is set once via /v1/auth/bootstrap. */
export async function signIn(email: string, password: string): Promise<boolean> {
  if (!API_URL) return false;
  try {
    const res = await fetch(`${API_URL}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { token?: string; workspaceId?: string };
    if (!data.token || !data.workspaceId) return false;
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(WORKSPACE_KEY, data.workspaceId);
    return true;
  } catch {
    return false;
  }
}

export interface OnboardingSegment {
  name: string;
  description: string;
  criteria: string[];
  searchTerms: string[];
}

export interface OnboardingIcp {
  summary: string;
  segments: OnboardingSegment[];
  roles: string[];
  geographies: string[];
  signals: string[];
}

export interface OnboardingEmail {
  subject: string;
  body: string;
  why: string;
}

export interface OnboardingSource {
  kind: "website" | "pdf" | "image" | "description";
  label: string;
  chars: number;
  warning?: string;
}

export interface OnboardingAnalysis {
  profile: BusinessProfile;
  icp: OnboardingIcp;
  sampleEmails: OnboardingEmail[];
  sources: OnboardingSource[];
  warnings: string[];
  provider: string;
  model: string;
  generatedAt: string;
}

export interface OnboardingInput {
  website?: string;
  description?: string;
  files?: Array<{ filename: string; mimeType?: string; base64: string }>;
}

/** Public onboarding analysis ? no session required, nothing is sent. */
export async function analyzeOnboarding(
  input: OnboardingInput,
): Promise<
  | { ok: true; analysis: OnboardingAnalysis }
  | { ok: false; error: string; hint?: string; website?: string; detectedName?: string }
> {
  if (!API_URL) return { ok: false, error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/onboarding/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as {
      analysis?: OnboardingAnalysis;
      error?: string;
      hint?: string;
      website?: string;
      detectedName?: string;
    };
    if (!res.ok || !data.analysis) {
      return {
        ok: false,
        error: data.error ?? `http_${res.status}`,
        ...(data.hint ? { hint: data.hint } : {}),
        ...(data.website ? { website: data.website } : {}),
        ...(data.detectedName ? { detectedName: data.detectedName } : {}),
      };
    }
    return { ok: true, analysis: data.analysis };
  } catch {
    return { ok: false, error: "network_error", hint: "Check your connection and try again." };
  }
}

export interface SignUpInput {
  email: string;
  password: string;
  displayName?: string;
  workspaceName?: string;
  website?: string;
  description?: string;
  profile?: Partial<BusinessProfile>;
  icp?: OnboardingIcp;
}

/** Self-serve sign-up after onboarding; stores the session token for the PWA. */
export async function signUp(
  input: SignUpInput,
): Promise<{ ok: true; starterProspects?: number } | { ok: false; error: string; hint?: string }> {
  if (!API_URL) return { ok: false, error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/auth/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      workspaceId?: string;
      starterProspects?: number;
      error?: string;
      hint?: string;
    };
    if (!res.ok || !data.token || !data.workspaceId) {
      return { ok: false, error: data.error ?? `http_${res.status}`, ...(data.hint ? { hint: data.hint } : {}) };
    }
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(WORKSPACE_KEY, data.workspaceId);
    return { ok: true, ...(typeof data.starterProspects === "number" ? { starterProspects: data.starterProspects } : {}) };
  } catch {
    return { ok: false, error: "network_error", hint: "Check your connection and try again." };
  }
}

/** Runs the workspace's starter prospect search and refreshes from the shared inventory. */
export async function findProspects(limit = 20): Promise<{ ok: boolean; added?: number; total?: number; error?: string; hint?: string }> {
  if (!API_URL) return { ok: false, error: "api_not_configured" };
  const token = getToken();
  if (!token) return { ok: false, error: "unauthorized" };
  try {
    const res = await fetch(`${API_URL}/v1/desk/find-prospects`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ workspaceId: ws(), limit }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; added?: number; total?: number; error?: string; hint?: string };
    if (!res.ok || !data.ok) return { ok: false, error: data.error ?? `http_${res.status}`, ...(data.hint ? { hint: data.hint } : {}) };
    return { ok: true, added: data.added ?? 0, total: data.total };
  } catch {
    return { ok: false, error: "network_error", hint: "Check your connection and try again." };
  }
}

function ws(): string {
  return getWorkspaceId() ?? "";
}

export async function listLeads(): Promise<Lead[] | null> {
  const data = await request<{ leads: Lead[] }>(`/v1/verticals/desk/leads?workspaceId=${encodeURIComponent(ws())}`);
  return data?.leads ?? null;
}

export async function listThreads(): Promise<Thread[] | null> {
  const data = await request<{ threads: Thread[] }>(`/v1/verticals/desk/threads?workspaceId=${encodeURIComponent(ws())}`);
  return data?.threads ?? null;
}

export async function listDrafts(): Promise<Draft[] | null> {
  const data = await request<{ drafts: Draft[] }>(`/v1/verticals/desk/drafts?workspaceId=${encodeURIComponent(ws())}`);
  return data?.drafts ?? null;
}

export async function listCampaigns(): Promise<Campaign[] | null> {
  const data = await request<{ campaigns: Campaign[] }>(`/v1/verticals/desk/campaigns?workspaceId=${encodeURIComponent(ws())}`);
  return data?.campaigns ?? null;
}

export async function updateDraft(id: string, patch: Partial<Pick<Draft, "status" | "subject" | "body">>): Promise<Draft | null> {
  const data = await request<{ draft: Draft }>(`/v1/verticals/desk/drafts/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ ...patch, workspaceId: ws() }),
  });
  return data?.draft ?? null;
}

export async function updateLead(id: string, patch: Partial<Lead>): Promise<Lead | null> {
  const data = await request<{ lead: Lead }>(`/v1/verticals/desk/leads/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ ...patch, workspaceId: ws() }),
  });
  return data?.lead ?? null;
}

export async function deleteDraft(id: string): Promise<boolean> {
  const data = await request<{ ok: boolean }>(
    `/v1/verticals/desk/drafts/${encodeURIComponent(id)}?workspaceId=${encodeURIComponent(ws())}`,
    { method: "DELETE" },
  );
  return Boolean(data?.ok);
}

/** Returns an error code so the UI can explain why a send did not happen. */
export async function sendDraft(id: string): Promise<{ ok: true } | { ok: false; error: string; hint?: string }> {
  if (!API_URL) return { ok: false, error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/verticals/desk/drafts/${encodeURIComponent(id)}/send`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
      },
      body: JSON.stringify({ workspaceId: ws() }),
    });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => ({}))) as { error?: string; hint?: string };
    return { ok: false, error: data.error ?? "send_failed", hint: data.hint };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

export interface SocialPost {
  id: string;
  body: string;
  mediaUrl: string | null;
  platforms: string[];
  status: string;
  scheduledAt: string | null;
  publishedAt: string | null;
  results: Record<string, { ok: boolean; id?: string; error?: string }>;
}

export interface SocialAccount {
  id: string;
  platform: string;
  handle: string | null;
  status: string;
  connected: boolean;
}

export async function listSocialPosts(): Promise<SocialPost[] | null> {
  const data = await request<{ posts: SocialPost[] }>(`/v1/social/posts?workspaceId=${encodeURIComponent(ws())}`);
  return data?.posts ?? null;
}

export async function listSocialAccounts(): Promise<SocialAccount[] | null> {
  const data = await request<{ accounts: SocialAccount[] }>(`/v1/social/accounts?workspaceId=${encodeURIComponent(ws())}`);
  return data?.accounts ?? null;
}

export async function createSocialPost(input: {
  body: string;
  platforms: string[];
  mediaUrl?: string;
  scheduledAt?: string | null;
}): Promise<SocialPost | null> {
  const data = await request<{ post: SocialPost }>(`/v1/social/posts`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), ...input }),
  });
  return data?.post ?? null;
}

export async function submitSocialPost(id: string): Promise<SocialPost | null> {
  const data = await request<{ post: SocialPost }>(`/v1/social/posts/${encodeURIComponent(id)}/submit`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws() }),
  });
  return data?.post ?? null;
}

export async function approveSocialPost(id: string): Promise<SocialPost | null> {
  const data = await request<{ post: SocialPost }>(`/v1/social/posts/${encodeURIComponent(id)}/approve`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws() }),
  });
  return data?.post ?? null;
}

export async function publishSocialPost(id: string): Promise<SocialPost | null> {
  const data = await request<{ post: SocialPost }>(`/v1/social/posts/${encodeURIComponent(id)}/publish`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws() }),
  });
  return data?.post ?? null;
}

export async function createSocialAccount(input: {
  platform: string;
  handle?: string;
  externalId: string;
  accessToken: string;
}): Promise<SocialAccount | null> {
  const data = await request<{ account: SocialAccount }>(`/v1/social/accounts`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), ...input }),
  });
  return data?.account ?? null;
}

export interface WorkspaceFact {
  id: string;
  kind: string;
  title: string;
  body: string;
  source: string | null;
  active: boolean;
}

export async function listMemoryFacts(): Promise<WorkspaceFact[] | null> {
  const data = await request<{ facts: WorkspaceFact[] }>(`/v1/memory/facts?workspaceId=${encodeURIComponent(ws())}`);
  return data?.facts ?? null;
}

export async function seedMemory(): Promise<{ created: number; updated: number; total: number } | null> {
  return request(`/v1/memory/seed`, { method: "POST", body: JSON.stringify({ workspaceId: ws() }) });
}

export async function createMemoryFact(input: {
  kind: string;
  title: string;
  body: string;
}): Promise<WorkspaceFact | null> {
  const data = await request<{ fact: WorkspaceFact }>(`/v1/memory/facts`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), ...input }),
  });
  return data?.fact ?? null;
}

export async function deleteMemoryFact(id: string): Promise<boolean> {
  const data = await request<{ ok: boolean }>(`/v1/memory/facts/${encodeURIComponent(id)}?workspaceId=${encodeURIComponent(ws())}`, {
    method: "DELETE",
  });
  return Boolean(data?.ok);
}

export interface WorkspaceNote {
  id: string;
  day: string;
  body: string;
  createdAt: string;
}

export async function listMemoryNotes(): Promise<WorkspaceNote[] | null> {
  const data = await request<{ notes: WorkspaceNote[] }>(`/v1/memory/notes?workspaceId=${encodeURIComponent(ws())}`);
  return data?.notes ?? null;
}

export async function runHeartbeat(): Promise<{ note: WorkspaceNote } | null> {
  return request(`/v1/memory/heartbeat`, { method: "POST", body: JSON.stringify({ workspaceId: ws() }) });
}

export async function draftSocialPost(
  brief: string,
  platform: string
): Promise<{ text?: string; provider?: string; model?: string; error?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/social/draft`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
      },
      body: JSON.stringify({ workspaceId: ws(), brief, platform }),
    });
    const data = (await res.json().catch(() => null)) as
      | { text?: string; provider?: string; model?: string; error?: string }
      | null;
    if (!res.ok) return { error: data?.error ?? "draft_failed" };
    return data ?? { error: "draft_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export interface AgentRun {
  id: string;
  agentId: string;
  status: string;
  inputJson?: { kind?: string } | null;
  outputJson?: { summary?: string; stats?: Record<string, number> } | null;
  startedAt?: string;
  completedAt?: string | null;
}

export async function runAgentPipeline(): Promise<{ summary?: string } | null> {
  return request(`/v1/agents/run`, { method: "POST", body: JSON.stringify({ workspaceId: ws() }) });
}

export interface AutopilotPolicy {
  mode: "manual" | "canary" | "autopilot";
  persisted?: boolean;
  dailyOutreachCap: number;
  dailyFollowupCap: number;
  dailyReplyCap: number;
  canaryOutreachCap: number;
  canaryFollowupCap: number;
  canaryReplyCap: number;
  minOpportunity: number;
  minConfidence: number;
  minContactQuality: number;
  allowedTiers: string[];
  allowedCountries: string[];
  autoFollowUps: boolean;
  quietStartHour: number;
  quietEndHour: number;
  timezoneOffsetMinutes: number;
  weekdaysOnly: boolean;
}

export interface AutopilotActivity {
  policy: AutopilotPolicy;
  activity: {
    date: string;
    sentToday: { new: number; follow_up: number; reply: number };
    recentDrafts: Array<{
      id: string;
      leadId?: string | null;
      business?: string | null;
      kind?: string | null;
      subject?: string | null;
      status: string;
      deliveryStatus?: string | null;
      reviewedAt?: string | null;
      updatedAt?: string;
    }>;
  };
}

export async function getAutopilot(): Promise<AutopilotActivity | null> {
  return request<AutopilotActivity>(`/v1/agents/autopilot?workspaceId=${encodeURIComponent(ws())}`);
}

export async function saveAutopilot(policy: Partial<AutopilotPolicy>): Promise<AutopilotPolicy | null> {
  const data = await request<{ policy: AutopilotPolicy }>("/v1/agents/autopilot", {
    method: "PUT",
    body: JSON.stringify({ workspaceId: ws(), ...policy }),
  });
  return data?.policy ?? null;
}

export async function listAgentRuns(): Promise<AgentRun[] | null> {
  const data = await request<{ runs: AgentRun[] }>(`/v1/agents/runs?workspaceId=${encodeURIComponent(ws())}`);
  return data?.runs ?? null;
}

export async function qualifyLead(id: string, answers: Record<string, string>): Promise<boolean> {
  const data = await request(`/v1/agents/leads/${encodeURIComponent(id)}/qualify`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), answers }),
  });
  return Boolean(data);
}

export async function listThreadMessages(threadId: string): Promise<Array<{ id: string; direction: string; body: string; sentAt?: string; isAutomated?: boolean; automationKind?: string | null; automationReason?: string | null }> | null> {
  const data = await request<{ messages: Array<{ id: string; direction: string; body: string; sentAt?: string; isAutomated?: boolean; automationKind?: string | null; automationReason?: string | null }> }>(
    `/v1/verticals/desk/threads/${encodeURIComponent(threadId)}/messages?workspaceId=${encodeURIComponent(ws())}`
  );
  return data?.messages ?? null;
}

export interface ReconEvidence {
  id: string;
  kind: string;
  claim: string;
  method: string;
  sourceUrl?: string | null;
  observedAt: string;
  expiresAt?: string | null;
  weight?: number | null;
}

export interface ReconCardSummary {
  id: string;
  cardId: string;
  name: string;
  categoryGroup?: string | null;
  area?: string | null;
  status: string;
  summary?: string | null;
  offer?: string | null;
  channel?: string | null;
  accountFit?: number;
  accountTier?: string | null;
  contactQuality?: number;
  contactLabel?: string | null;
  scores: { presence: number; reach: number; gap: number; fit: number; value: number; priority: number; opportunity: number; accountFit?: number; contactQuality?: number; website?: number; confidence: number };
  observedAt?: string | null;
  updatedAt?: string | null;
  card: {
    identity?: {
      categoryGroup?: string | null;
      area?: string | null;
      website?: string | null;
      emails?: string[];
      phone?: { e164?: string } | null;
      socials?: Array<{ platform: string; url: string }>;
    };
    recommendation?: { offer?: string; channel?: string; rationale?: string } | null;
    evidence?: ReconEvidence[];
    findings?: Array<{ id: string; code: string; category: string; title: string; severity: string; confidence: number; claim: string; plainImpact: string; impact: number; method?: string; sourceUrl?: string | null; observedAt?: string }>;
    contacts?: Array<{ type: string; value: string; label?: string | null; source: string; verified: string }>;
    recon?: { site?: { finalUrl?: string; url?: string; reachable?: boolean; https?: boolean; title?: string | null } | null } | null;
  };
}

export interface ReconCardStats {
  total: number;
  screened: number;
  promoted: number;
  highPriority: number;
  highOpportunity: number;
  highGap: number;
  targetAccounts?: number;
  byTier?: Record<string, number>;
}

export type ReconCardSort = "opportunity" | "gap" | "value" | "recent" | "priority" | "account" | "contact";

export interface ReconCardQuery {
  limit?: number;
  offset?: number;
  q?: string;
  status?: string;
  sort?: ReconCardSort;
  tier?: string;
}

export interface ReconCardPage {
  cards: ReconCardSummary[];
  total: number;
  stats?: ReconCardStats;
}

export async function listReconCards(query: ReconCardQuery = {}): Promise<ReconCardPage | null> {
  const params = new URLSearchParams({
    workspaceId: ws(),
    limit: String(query.limit ?? 100),
    offset: String(query.offset ?? 0),
  });
  if (query.q?.trim()) params.set("q", query.q.trim());
  if (query.status) params.set("status", query.status);
  if (query.sort) params.set("sort", query.sort);
  if (query.tier && query.tier !== "all") params.set("tier", query.tier);
  const data = await request<{ cards: ReconCardSummary[]; total: number; stats?: ReconCardStats }>(`/v1/recon/cards?${params.toString()}`);
  if (!data) return null;
  return { cards: data.cards ?? [], total: data.total ?? 0, stats: data.stats };
}

export async function promoteReconCard(cardId: string): Promise<{ lead: Lead; card: ReconCardSummary } | null> {
  const data = await request<{ lead: Lead; card: ReconCardSummary }>(`/v1/recon/cards/${encodeURIComponent(cardId)}/promote`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws() }),
  });
  return data?.lead ? { lead: data.lead, card: data.card } : null;
}

export interface DraftEmailResult {
  draft?: Draft;
  provider?: string;
  model?: string;
  fallbackReason?: string | null;
  error?: string;
  hint?: string;
}

export async function draftLeadEmail(leadId: string): Promise<DraftEmailResult> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/agents/leads/${encodeURIComponent(leadId)}/draft`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
      },
      body: JSON.stringify({ workspaceId: ws() }),
    });
    const data = (await res.json().catch(() => null)) as DraftEmailResult | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}`, hint: data?.hint };
    return data ?? { error: "draft_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export interface GeneratedDocument {
  html: string;
  filename: string;
  kind?: string;
  quoteNumber?: string;
  agreementNumber?: string;
  packageKey?: string;
}

export async function generateQuotation(input: {
  leadId: string;
  packageKey?: "landing" | "starter" | "growth";
  carePlan?: "essential" | "landing_lite" | "none";
  notes?: string;
  validDays?: number;
}): Promise<GeneratedDocument | null> {
  return request<GeneratedDocument>("/v1/documents/quotation", {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), ...input }),
  });
}

export async function generateContract(input: {
  leadId: string;
  packageKey?: "landing" | "starter" | "growth";
  fee?: number;
  timelineWeeks?: string;
}): Promise<GeneratedDocument | null> {
  return request<GeneratedDocument>("/v1/documents/contract", {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), ...input }),
  });
}

export interface CopilotResult {
  subject?: string;
  body?: string;
  provider?: string;
  model?: string;
  persona?: { type?: string; label?: string };
  error?: string;
  hint?: string;
  detail?: string;
}

export async function reviseDraftWithCopilot(
  draftId: string,
  input: { instruction: string; subject?: string; body?: string }
): Promise<CopilotResult> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/agents/drafts/${encodeURIComponent(draftId)}/copilot`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
      },
      body: JSON.stringify({ workspaceId: ws(), ...input }),
    });
    const data = (await res.json().catch(() => null)) as CopilotResult | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}`, hint: data?.hint, detail: data?.detail };
    return data ?? { error: "copilot_failed" };
  } catch {
    return { error: "network_error" };
  }
}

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

export interface PlaybookSummary {
  id?: string;
  name: string;
  template?: string | null;
  description?: string | null;
  active?: boolean;
  config?: {
    summary?: string;
    segments?: Array<{ name: string; description: string; criteria: string[] }>;
    sources?: Array<{ id: string; label: string; note?: string }>;
    probes?: Array<{ id: string; label: string; note?: string }>;
    offerRules?: Array<{ offer: string; when: string[]; pitch: string }>;
  };
}

export interface PlaybookTemplate {
  id: string;
  name: string;
  description: string;
  summary: string;
  segments: Array<{ name: string; description: string }>;
  sources: Array<{ id: string; label: string }>;
  probes: Array<{ id: string; label: string }>;
  offers: Array<{ offer: string; pitch: string }>;
}

export interface ReconQueueInfo {
  inventoryTotal: number;
  processed: number;
  remaining: number;
  lastBatchSize: number;
  lastRunAt?: string | null;
  lastError?: string | null;
  screenedCards?: number;
  updatedAt?: string | null;
}

export async function getBusinessProfile(): Promise<BusinessProfile | null> {
  const data = await request<{ profile: BusinessProfile }>(`/v1/agents/profile?workspaceId=${encodeURIComponent(ws())}`);
  return data?.profile ?? null;
}

export async function saveBusinessProfile(profile: Partial<BusinessProfile>): Promise<BusinessProfile | null> {
  const data = await request<{ profile: BusinessProfile }>(`/v1/agents/profile`, {
    method: "PUT",
    body: JSON.stringify({ workspaceId: ws(), ...profile }),
  });
  return data?.profile ?? null;
}

export async function draftProfileFromWebsite(website: string): Promise<{ profile?: BusinessProfile; provider?: string; model?: string; error?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/agents/profile/from-website`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
      },
      body: JSON.stringify({ workspaceId: ws(), website }),
    });
    const data = (await res.json().catch(() => null)) as { profile?: BusinessProfile; provider?: string; model?: string; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? { error: "draft_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export async function listPlaybooks(): Promise<PlaybookSummary[] | null> {
  const data = await request<{ playbooks: PlaybookSummary[] }>(`/v1/agents/playbooks?workspaceId=${encodeURIComponent(ws())}`);
  return data?.playbooks ?? null;
}

export async function listPlaybookTemplates(): Promise<PlaybookTemplate[] | null> {
  const data = await request<{ templates: PlaybookTemplate[] }>(`/v1/agents/playbook-templates?workspaceId=${encodeURIComponent(ws())}`);
  return data?.templates ?? null;
}

export async function usePlaybookTemplate(templateId: string): Promise<PlaybookSummary | null> {
  const data = await request<{ playbook: PlaybookSummary }>(`/v1/agents/playbooks/from-template`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), templateId, activate: true }),
  });
  return data?.playbook ?? null;
}

export async function activatePlaybook(id: string): Promise<PlaybookSummary | null> {
  const data = await request<{ playbook: PlaybookSummary }>(`/v1/agents/playbooks/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ workspaceId: ws(), active: true }),
  });
  return data?.playbook ?? null;
}

export async function getReconQueue(): Promise<ReconQueueInfo | null> {
  const data = await request<{ queue: ReconQueueInfo }>(`/v1/recon/queue?workspaceId=${encodeURIComponent(ws())}`);
  return data?.queue ?? null;
}

export interface ConceptModelScore {
  id?: string;
  task: string;
  provider: string;
  model: string;
  uiUxScore: number;
  reliabilityScore: number;
  accessibilityScore: number;
  performanceScore: number;
  responsivenessScore: number;
  costPerConcept?: number | null;
  latencyMs?: number | null;
  sampleCount: number;
  evaluatorVersion?: string | null;
  notes?: string | null;
  active: boolean;
}

export interface ConceptModelSelection {
  task: string;
  provider: string | null;
  model: string | null;
  uiUxScore: number | null;
  reliabilityScore: number | null;
  accessibilityScore: number | null;
  reason: string;
  candidatesConsidered: number;
  notes: string;
}

export interface ConceptModelsInfo {
  tasks: string[];
  providers: Array<{ provider: string; defaultModel: string }>;
  configuredProviderCount: number;
  scores: ConceptModelScore[];
  health: { totalScores: number; measuredScores: number; configuredProviders: string[]; tasksWithMeasuredScores: string[]; tasksWithoutMeasuredScores: string[] };
  selections: Record<string, ConceptModelSelection>;
}

export interface ConceptDirectionOption {
  key: string;
  label: string;
  description: string;
  mood: string;
  bestFor: string[];
  palette: Record<string, string>;
  darkPalette?: Record<string, string>;
  defaultTheme?: "paper" | "dark";
}

export interface ConceptProject {
  id: string;
  leadId?: string | null;
  business: string;
  category?: string | null;
  city?: string | null;
  title: string;
  artDirection: string;
  artDirectionLabel?: string;
  signatureMoment: string;
  signatureMomentLabel?: string;
  tier: string;
  status: string;
  shareStatus: string;
  approvedAt?: string | null;
  approvedBy?: string | null;
  briefJson?: Record<string, unknown>;
  copyJson?: Record<string, unknown>;
  tokensJson?: Record<string, unknown>;
  modelRoutingJson?: Record<string, unknown>;
  memoryJson?: Record<string, unknown>;
  similarityJson?: Record<string, unknown>;
  qaJson?: { passed?: boolean; checks?: Array<{ id: string; label: string; passed: boolean; detail: string }>; scores?: Record<string, number> };
  feedbackJson?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
  hasPreview?: boolean;
  shareLinkActive?: boolean;
  shareLinkExpiresAt?: string | null;
  site?: {
    slug: string;
    status: "live" | "unpublished";
    publishedAt?: string | null;
    updatedAt?: string | null;
    url?: string | null;
  } | null;
}

export interface ConceptRevision {
  id: string;
  projectId: string;
  version: number;
  title: string;
  artDirection: string;
  signatureMoment: string;
  tier: string;
  instruction?: string | null;
  reason?: string | null;
  qaJson?: { passed?: boolean; checks?: Array<{ id: string; label: string; passed: boolean; detail: string }> };
  createdBy?: string | null;
  createdAt?: string | null;
  hasPreview: boolean;
}

export interface ConceptSignatureMomentOption {
  key: string;
  label: string;
  description: string;
  mood: string;
}

export interface ConceptQualityBenchmark {
  key: string;
  label: string;
  url: string;
  lessons: string[];
}

export interface ConceptSystemInfo {
  directions: ConceptDirectionOption[];
  moments: ConceptSignatureMomentOption[];
  sections: Array<{ key: string; label: string; purpose: string }>;
  tasks: string[];
  qualityBenchmarks?: ConceptQualityBenchmark[];
  revisionChat?: { suggestions: string[]; supports: string[] };
  assetRoles?: string[];
}

export async function getConceptModels(): Promise<ConceptModelsInfo | null> {
  return request<ConceptModelsInfo>(`/v1/concepts/models?workspaceId=${encodeURIComponent(ws())}`);
}

export async function getConceptSystem(): Promise<ConceptSystemInfo | null> {
  return request<ConceptSystemInfo>(`/v1/concepts/system?workspaceId=${encodeURIComponent(ws())}`);
}

export async function saveConceptModelScores(scores: Array<Partial<ConceptModelScore>>): Promise<{ saved?: number; error?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/models`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), scores }),
    });
    const data = (await res.json().catch(() => null)) as { saved?: number; error?: string } | null;
    return res.ok ? data ?? { saved: 0 } : { error: data?.error ?? `http_${res.status}` };
  } catch {
    return { error: "network_error" };
  }
}

export async function listConceptProjects(): Promise<ConceptProject[] | null> {
  const data = await request<{ projects: ConceptProject[] }>(`/v1/concepts/projects?workspaceId=${encodeURIComponent(ws())}`);
  return data?.projects ?? null;
}

export async function generateConceptProject(input: {
  leadId?: string | null;
  cardId?: string | null;
  business?: string;
  category?: string | null;
  city?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  summary?: string;
  description?: string;
  notes?: string;
  mood?: string | null;
  highlights?: string[];
  defaultTheme?: "paper" | "dark" | null;
  assetIds?: string[];
  tier?: "signature" | "flagship";
  artDirection?: string | null;
  signatureMoment?: string | null;
  preferFree?: boolean;
  autoScanModels?: boolean;
  brief?: Record<string, unknown>;
}): Promise<{ project?: ConceptProject; error?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/projects`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), ...input }),
    });
    const data = (await res.json().catch(() => null)) as { project?: ConceptProject; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? { error: "generation_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export async function issueConceptShareLink(projectId: string, expiryDays = 14): Promise<{ project?: ConceptProject; shareUrl?: string; expiresAt?: string; note?: string; error?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/projects/${encodeURIComponent(projectId)}/share-link`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), expiryDays }),
    });
    const data = (await res.json().catch(() => null)) as { project?: ConceptProject; shareUrl?: string; expiresAt?: string; note?: string; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? { error: "share_link_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export async function revokeConceptShareLink(projectId: string): Promise<{ project?: ConceptProject; ok?: boolean; error?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/projects/${encodeURIComponent(projectId)}/share-link?workspaceId=${encodeURIComponent(ws())}`, {
      method: "DELETE",
      headers: { ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
    });
    const data = (await res.json().catch(() => null)) as { project?: ConceptProject; ok?: boolean; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? {};
  } catch {
    return { error: "network_error" };
  }
}

export async function listConceptRevisions(projectId: string): Promise<ConceptRevision[] | null> {
  const data = await request<{ revisions: ConceptRevision[] }>(`/v1/concepts/projects/${encodeURIComponent(projectId)}/revisions?workspaceId=${encodeURIComponent(ws())}`);
  return data?.revisions ?? null;
}

export interface ConceptConversationMessage {
  role: "user" | "assistant";
  content: string;
  at: string;
  meta?: Record<string, unknown>;
}

export interface ConceptChatResult {
  project?: ConceptProject;
  revision?: ConceptRevision;
  reply?: string;
  conversation?: ConceptConversationMessage[];
  suggestions?: string[];
  copyGenerationStatus?: string;
  hints?: { applied?: string[]; artDirection?: string; signatureMoment?: string; tier?: string };
  note?: string;
  error?: string;
  detail?: string;
}

export async function chatWithConceptProject(
  projectId: string,
  input: { message: string; artDirection?: string; signatureMoment?: string; tier?: "signature" | "flagship"; defaultTheme?: "paper" | "dark"; assetIds?: string[] },
): Promise<ConceptChatResult> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/projects/${encodeURIComponent(projectId)}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), ...input }),
    });
    const data = (await res.json().catch(() => null)) as ConceptChatResult | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}`, detail: data?.detail };
    return data ?? { error: "revision_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export function conceptExportUrl(projectId: string, format: "zip" | "html" = "zip"): string | null {
  if (!API_URL) return null;
  const token = getToken();
  if (!token) return null;
  return `${API_URL}/v1/concepts/projects/${encodeURIComponent(projectId)}/export?workspaceId=${encodeURIComponent(ws())}&token=${encodeURIComponent(token)}&format=${format}`;
}

export async function reviseConceptProject(projectId: string, input: { instruction: string; artDirection?: string; signatureMoment?: string; tier?: "signature" | "flagship"; defaultTheme?: "paper" | "dark" }): Promise<{ project?: ConceptProject; revision?: ConceptRevision; note?: string; copyGenerationStatus?: string; reply?: string; conversation?: ConceptConversationMessage[]; error?: string; detail?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/projects/${encodeURIComponent(projectId)}/revise`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), ...input }),
    });
    const data = (await res.json().catch(() => null)) as { project?: ConceptProject; revision?: ConceptRevision; note?: string; copyGenerationStatus?: string; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? { error: "revision_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export async function restoreConceptRevision(projectId: string, version: number): Promise<{ project?: ConceptProject; restoredVersion?: number; note?: string; error?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/projects/${encodeURIComponent(projectId)}/revisions/${encodeURIComponent(String(version))}/restore`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws() }),
    });
    const data = (await res.json().catch(() => null)) as { project?: ConceptProject; restoredVersion?: number; note?: string; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? { error: "restore_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export function conceptRevisionPreviewUrl(projectId: string, version: number): string | null {
  if (!API_URL) return null;
  const token = getToken();
  if (!token) return null;
  return `${API_URL}/v1/concepts/projects/${encodeURIComponent(projectId)}/revisions/${encodeURIComponent(String(version))}/preview?workspaceId=${encodeURIComponent(ws())}&token=${encodeURIComponent(token)}`;
}

export async function approveConceptProject(id: string, approved: boolean, notes?: string): Promise<{ project?: ConceptProject; note?: string; error?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/projects/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), approved, notes: notes ?? "" }),
    });
    const data = (await res.json().catch(() => null)) as { project?: ConceptProject; note?: string; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? {};
  } catch {
    return { error: "network_error" };
  }
}

export interface ConceptAsset {
  id: string;
  leadId?: string | null;
  projectId?: string | null;
  kind: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  validationJson?: { warnings?: string[]; description?: string; caption?: string; role?: string } | null;
  createdAt?: string;
}

export async function listConceptAssets(leadId?: string | null): Promise<ConceptAsset[] | null> {
  const query = leadId ? `&leadId=${encodeURIComponent(leadId)}` : "";
  const data = await request<{ assets: ConceptAsset[] }>(`/v1/concepts/assets?workspaceId=${encodeURIComponent(ws())}${query}`);
  return data?.assets ?? null;
}

export async function uploadConceptAsset(input: {
  leadId?: string | null;
  projectId?: string | null;
  kind: string;
  filename: string;
  base64: string;
  description?: string;
  caption?: string;
  role?: string;
}): Promise<{ asset?: ConceptAsset; error?: string; detail?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/assets`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), ...input }),
    });
    const data = (await res.json().catch(() => null)) as { asset?: ConceptAsset; error?: string; detail?: string; hint?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}`, detail: data?.detail ?? data?.hint };
    return data ?? { error: "upload_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export async function updateConceptAsset(id: string, patch: { description?: string; caption?: string; role?: string }): Promise<{ asset?: ConceptAsset; error?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/concepts/assets/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), ...patch }),
    });
    const data = (await res.json().catch(() => null)) as { asset?: ConceptAsset; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? { error: "asset_update_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export async function deleteConceptAsset(id: string): Promise<boolean> {
  const data = await request<{ ok: boolean }>(`/v1/concepts/assets/${encodeURIComponent(id)}?workspaceId=${encodeURIComponent(ws())}`, { method: "DELETE" });
  return Boolean(data?.ok);
}

export function conceptAssetUrl(assetId: string): string | null {
  if (!API_URL) return null;
  const token = getToken();
  if (!token) return null;
  return `${API_URL}/v1/concepts/assets/${encodeURIComponent(assetId)}/content?workspaceId=${encodeURIComponent(ws())}&token=${encodeURIComponent(token)}`;
}

/** Authenticated owner-only preview URL; raw HTML opens in a new tab. */
export interface ModelProviderSummary {
  models: number;
  free: number;
  permanentFree: number;
  limitedFree: number;
  trial: number;
  unknown: number;
  available: number;
}

export interface ModelIntelligenceProvider {
  key: string;
  name: string;
  category: string;
  baseUrl?: string | null;
  docsUrl?: string | null;
  discoveryMethod?: string;
  requiresApiKey?: boolean;
  configured?: boolean;
  status: string;
  freeAccessSummary?: string | null;
  lastDiscoveredAt?: string | null;
  lastHealthAt?: string | null;
  lastError?: string | null;
  metadataJson?: Record<string, unknown>;
  summary: ModelProviderSummary;
}

export interface ModelEndpointRow {
  id: string;
  providerKey: string;
  modelId: string;
  canonicalId: string;
  name: string;
  family?: string | null;
  openWeight?: boolean | null;
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
  capabilities: string[];
  pricingJson?: Record<string, unknown>;
  freeAccessType: string;
  status: string;
  parametersTotal?: number | null;
  parametersActive?: number | null;
  architecture?: string | null;
  license?: string | null;
  weightSourceUrl?: string | null;
  weightSpecJson?: Record<string, unknown>;
  lastSeenAt?: string;
  lastVerifiedAt?: string | null;
}

export interface ModelWeightedRow {
  id: string;
  providerKey: string;
  modelId: string;
  canonicalId: string;
  name: string;
  freeAccessType: string;
  contextWindow?: number | null;
  openWeight?: boolean | null;
  parametersTotal?: number | null;
  parametersActive?: number | null;
  architecture?: string | null;
  license?: string | null;
  weightSourceUrl?: string | null;
  weightSpecJson?: Record<string, unknown>;
  active: boolean;
}

export interface ModelRankingRow {
  id: string;
  task: string;
  providerKey: string;
  modelId: string;
  rank: number;
  overallScore: number;
  confidenceLow: number;
  confidenceHigh: number;
  provisional: boolean;
  eligible: boolean;
  sampleCount: number;
  failures: number;
  explanationJson?: Record<string, unknown>;
}

export interface ModelIntelligenceOverview {
  workspaceId: string;
  summary: {
    providers: number;
    readyProviders: number;
    needsCredentialsProviders: number;
    configuredProviders: number;
    discoveredModels: number;
    activeEndpoints: number;
    freeAccessModels: number;
    permanentFreeModels: number;
    limitedFreeModels: number;
    trialCreditModels: number;
    unknownFreeAccessModels: number;
    paidOnlyModels: number;
    openWeightModels: number;
    weightedModels?: number;
    benchmarkQualifiedModels: number;
    rankings: number;
    lastDiscoveryAt?: string | null;
    freeAccessTypes: string[];
  };
  providers: ModelIntelligenceProvider[];
  rankings: ModelRankingRow[];
  benchmarkRuns: Array<Record<string, unknown>>;
  weightedModels?: ModelWeightedRow[];
  models: { total: number; limit: number; offset: number; items: ModelEndpointRow[] };
}

export async function getModelIntelligenceOverview(query: {
  provider?: string;
  freeOnly?: boolean;
  openWeight?: boolean;
  capability?: string;
  q?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<ModelIntelligenceOverview | null> {
  const params = new URLSearchParams({ workspaceId: ws() });
  if (query.provider) params.set("provider", query.provider);
  if (query.freeOnly) params.set("freeOnly", "1");
  if (query.openWeight) params.set("openWeight", "1");
  if (query.capability) params.set("capability", query.capability);
  if (query.q?.trim()) params.set("q", query.q.trim());
  if (query.limit) params.set("limit", String(query.limit));
  if (query.offset) params.set("offset", String(query.offset));
  return request<ModelIntelligenceOverview>(`/v1/model-intelligence/overview?${params.toString()}`);
}

export async function runModelDiscovery(providers?: string[]): Promise<{ discovery?: { modelsDiscovered?: number; providersScanned?: number; summary?: Array<{ key: string; status: string; models: number; freeAccessModels: number; error?: string }> }; error?: string } | null> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/model-intelligence/discover`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), ...(providers?.length ? { providers } : {}) }),
    });
    const data = (await res.json().catch(() => null)) as { discovery?: { modelsDiscovered?: number; providersScanned?: number; summary?: Array<{ key: string; status: string; models: number; freeAccessModels: number; error?: string }> }; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? {};
  } catch {
    return { error: "network_error" };
  }
}

export async function crawlModelWeights(): Promise<{ weights?: { crawledAt?: string; hfChecked?: number; specs?: number; endpointsUpdated?: number; results?: Array<{ spec: string; ok: boolean; hfParametersTotal?: number; officialTotal?: number; error?: string }> }; error?: string } | null> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/model-intelligence/weights/crawl`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws() }),
    });
    const data = (await res.json().catch(() => null)) as { weights?: { crawledAt?: string; hfChecked?: number; specs?: number; endpointsUpdated?: number; results?: Array<{ spec: string; ok: boolean; hfParametersTotal?: number; officialTotal?: number; error?: string }> }; error?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}` };
    return data ?? {};
  } catch {
    return { error: "network_error" };
  }
}

export interface FreeModelSelection {
  task: string;
  scanned?: boolean;
  scanReason?: string;
  note?: string;
  error?: string;
  selected?: {
    providerKey: string;
    modelId: string;
    name: string;
    score: number;
    provisional: boolean;
    evidence: string;
    freeAccessType: string;
    reasons: string[];
  } | null;
  alternatives?: Array<{ providerKey: string; modelId: string; score: number; evidence: string; provisional: boolean }>;
}

export async function selectBestFreeModel(task = "concept.copy", autoScan = true): Promise<FreeModelSelection | null> {
  if (!API_URL) return { task, error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/model-intelligence/select`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), task, autoScan }),
    });
    const data = (await res.json().catch(() => null)) as FreeModelSelection | null;
    if (!res.ok) return { task, error: data?.error ?? `http_${res.status}` };
    return data;
  } catch {
    return { task, error: "network_error" };
  }
}

export interface ClosingAuditEvent {
  at: string;
  event: string;
  actor: string;
  detail?: unknown;
}

export interface ClosingWorkflow {
  id: string;
  leadId: string;
  status: string;
  packageKey: "landing" | "starter" | "growth" | string;
  carePlan: "essential" | "landing_lite" | "none" | string;
  fee?: number | null;
  timelineWeeks?: string | null;
  projectName?: string | null;
  notes?: string | null;
  scopeJson?: Record<string, unknown>;
  quoteNumber: string;
  agreementNumber: string;
  hasQuote: boolean;
  hasContract: boolean;
  portalTokenActive: boolean;
  portalTokenIssuedAt?: string | null;
  portalTokenExpiresAt?: string | null;
  scopeConfirmedAt?: string | null;
  quoteSentAt?: string | null;
  contractSentAt?: string | null;
  assetsRequestedAt?: string | null;
  signedAt?: string | null;
  signedByName?: string | null;
  signedByEmail?: string | null;
  signatureJson?: Record<string, unknown>;
  depositPct: number;
  paymentInstructions?: string | null;
  paymentLink?: string | null;
  audit?: ClosingAuditEvent[];
  createdAt?: string;
  updatedAt?: string;
  error?: string;
}

export interface ClosingResult {
  ok: boolean;
  error?: string;
  closing?: ClosingWorkflow | null;
  portalUrl?: string;
  expiresAt?: string;
  emailId?: string;
  autoSend?: { ok: boolean; error?: string; emailId?: string } | null;
}

async function closingCall(path: string, init: RequestInit = {}): Promise<ClosingResult> {
  if (!API_URL) return { ok: false, error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) return { ok: false, error: String(data?.error ?? `http_${res.status}`) };
    return { ok: true, ...(data ?? {}) } as ClosingResult;
  } catch {
    return { ok: false, error: "network_error" };
  }
}

export async function getClosing(leadId: string): Promise<ClosingResult> {
  const data = await closingCall(`/v1/closing/${encodeURIComponent(leadId)}?workspaceId=${encodeURIComponent(ws())}`);
  return data;
}

export async function saveClosing(leadId: string, input: Record<string, unknown>): Promise<ClosingResult> {
  return closingCall(`/v1/closing/${encodeURIComponent(leadId)}`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), ...input }),
  });
}

export async function confirmClosingScope(leadId: string, input: Record<string, unknown>): Promise<ClosingResult> {
  return closingCall(`/v1/closing/${encodeURIComponent(leadId)}/confirm-scope`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), ...input }),
  });
}

export async function issueClosingPortal(leadId: string, expiryDays = 14): Promise<ClosingResult> {
  return closingCall(`/v1/closing/${encodeURIComponent(leadId)}/portal-token`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), expiryDays }),
  });
}

export async function sendClosingEmail(leadId: string, kind: "assets" | "quote" | "contract" | "deposit"): Promise<ClosingResult> {
  return closingCall(`/v1/closing/${encodeURIComponent(leadId)}/send`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), kind }),
  });
}

export function closingDocumentUrl(leadId: string, kind: "quote" | "contract"): string | null {
  if (!API_URL) return null;
  const token = getToken();
  if (!token) return null;
  return `${API_URL}/v1/closing/${encodeURIComponent(leadId)}/document/${kind}?workspaceId=${encodeURIComponent(ws())}&token=${encodeURIComponent(token)}`;
}

export async function setClosingStatus(leadId: string, status: string): Promise<ClosingResult> {
  return closingCall(`/v1/closing/${encodeURIComponent(leadId)}/status`, {
    method: "POST",
    body: JSON.stringify({ workspaceId: ws(), status }),
  });
}

export function conceptPreviewUrl(projectId: string): string | null {
  if (!API_URL) return null;
  const token = getToken();
  if (!token) return null;
  return `${API_URL}/v1/concepts/projects/${encodeURIComponent(projectId)}/preview?workspaceId=${encodeURIComponent(ws())}&token=${encodeURIComponent(token)}`;
}


export interface ProviderConnectionInfo {
  id: string;
  workspaceId: string;
  provider: string;
  authMode: string;
  status: string;
  hasKey: boolean;
  modelId?: string | null;
  baseUrl?: string | null;
  capabilities?: string[];
  createdAt?: string;
}

export async function listProviderConnections(): Promise<ProviderConnectionInfo[] | null> {
  const data = await request<{ connections: ProviderConnectionInfo[] }>(
    `/v1/provider-connections?workspaceId=${encodeURIComponent(ws())}`,
  );
  return data?.connections ?? null;
}

export async function saveProviderConnection(input: {
  provider: string;
  secret: string;
  modelId?: string;
  baseUrl?: string;
}): Promise<{ ok: boolean; connection?: ProviderConnectionInfo; error?: string; hint?: string }> {
  if (!API_URL) return { ok: false, error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/provider-connections`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
      },
      body: JSON.stringify({ workspaceId: ws(), ...input }),
    });
    const data = (await res.json().catch(() => ({}))) as { connection?: ProviderConnectionInfo; error?: string; hint?: string };
    if (!res.ok || !data.connection) return { ok: false, error: data.error ?? `http_${res.status}`, ...(data.hint ? { hint: data.hint } : {}) };
    return { ok: true, connection: data.connection };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

export async function testProviderConnection(id: string): Promise<{ ok: boolean; latencyMs?: number; error?: string; model?: string }> {
  if (!API_URL) return { ok: false, error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/provider-connections/${encodeURIComponent(id)}/test?workspaceId=${encodeURIComponent(ws())}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}),
      },
      body: "{}",
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; latencyMs?: number; error?: string; model?: string };
    if (!res.ok) return { ok: false, error: data.error ?? `http_${res.status}` };
    return { ok: Boolean(data.ok), ...(data.latencyMs != null ? { latencyMs: data.latencyMs } : {}), ...(data.model ? { model: data.model } : {}), ...(data.error ? { error: data.error } : {}) };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

export async function deleteProviderConnection(id: string): Promise<boolean> {
  if (!API_URL) return false;
  try {
    const res = await fetch(`${API_URL}/v1/provider-connections/${encodeURIComponent(id)}?workspaceId=${encodeURIComponent(ws())}`, {
      method: "DELETE",
      headers: getToken() ? { authorization: `Bearer ${getToken()}` } : {},
    });
    return res.ok;
  } catch {
    return false;
  }
}


export interface SendingIdentityInfo {
  fromName: string;
  fromEmail: string;
  replyTo: string;
  physicalAddress: string;
  sendingDomain: string;
}

export interface DomainHealthCheckInfo {
  status: "pass" | "missing";
  value: string;
}

export interface DomainHealthInfo {
  domain: string;
  spf: DomainHealthCheckInfo;
  dkim: DomainHealthCheckInfo;
  dmarc: DomainHealthCheckInfo & { policy?: string };
  mx: DomainHealthCheckInfo;
  score: number;
  health: "healthy" | "watch" | "missing";
  checkedAt: string;
}

export interface SendingMailboxInfo {
  id: string;
  name: string;
  fromEmail: string;
  replyTo: string;
  dailyCap: number;
  active: boolean;
  todayUsed?: number;
  todayCap?: number;
}

export interface SendingWarmupInfo {
  enabled: boolean;
  startDate: string;
  initialDailyCap: number;
  incrementPerDay: number;
  maxDailyCap: number;
}

export interface SendingResponse {
  identity: SendingIdentityInfo;
  health: DomainHealthInfo;
  mailboxes?: SendingMailboxInfo[];
  warmup?: SendingWarmupInfo;
  warmupCap?: number;
  usage?: { date: string; counts: Record<string, number> };
}

export async function getSendingIdentity(): Promise<SendingResponse | null> {
  return request(`/v1/workspaces/${encodeURIComponent(ws())}/sending`);
}

export async function saveSendingIdentity(patch: Partial<SendingIdentityInfo> & { mailboxes?: Partial<SendingMailboxInfo>[]; warmup?: Partial<SendingWarmupInfo> }): Promise<SendingResponse | null> {
  return request(`/v1/workspaces/${encodeURIComponent(ws())}/sending`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export interface DeskAnalytics {
  leads: { total: number; byStage: Record<string, number>; contacted: number; replied: number; meetings: number; won: number; bounced: number; optOut: number; demoted: number };
  drafts: { total: number; pending: number; approved: number; sent: number; rejected: number; autoSent: number; delivered: number; bounced: number; delayed: number; failed: number; byKind: { new: number; follow_up: number; reply: number }; byChannel?: Record<string, number> };
  inbox: { threads: number; needsReply: number };
  rates: { deliveryRatePct: number; bounceRatePct: number; replyRatePct: number; positiveReplyRatePct: number; meetingRatePct: number; approvalRatePct: number };
  conversion?: { contactToReplyPct: number; replyToMeetingPct: number; meetingToWonPct: number; replyToWonPct: number };
  replyIntents?: { total: number; positive: number; question: number; commit: number; later: number; not_interested: number; opt_out: number; escalate: number; neutral: number };
  velocity?: { medianHoursToFirstReply: number | null; medianDaysToMeeting: number | null; medianDaysToWon: number | null };
  deliverability: { status: "not_started" | "healthy" | "watch" | "critical"; label: string; recommendation: string };
  daily: Array<{ date: string; sent: number; delivered: number; bounced: number }>;
  generatedAt: string;
}

export async function getDeskAnalytics(): Promise<DeskAnalytics | null> {
  const data = await request<{ analytics: DeskAnalytics }>(`/v1/desk/analytics?workspaceId=${encodeURIComponent(ws())}`);
  return data?.analytics ?? null;
}

// ---------------------------------------------------------------------------
// Onboarding live prospect preview
// ---------------------------------------------------------------------------

export interface OnboardingProspectPreview {
  name: string;
  categoryGroup?: string | null;
  area?: string | null;
  summary?: string | null;
  offer?: string | null;
  opportunity: number;
  accountFit: number;
  contactQuality: number;
  why: string;
}

export async function previewOnboardingProspects(
  analysis: unknown,
  limit = 3,
): Promise<{ available: boolean; items: OnboardingProspectPreview[]; inventorySize?: number; note?: string; reason?: string }> {
  if (!API_URL) return { available: false, items: [], reason: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/onboarding/preview-prospects`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ analysis, limit }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      preview?: { available?: boolean; items?: OnboardingProspectPreview[]; inventorySize?: number; note?: string; reason?: string };
    };
    if (!res.ok || !data.preview) return { available: false, items: [], reason: "preview_failed" };
    return {
      available: data.preview.available !== false,
      items: Array.isArray(data.preview.items) ? data.preview.items : [],
      ...(data.preview.inventorySize != null ? { inventorySize: data.preview.inventorySize } : {}),
      ...(data.preview.note ? { note: data.preview.note } : {}),
      ...(data.preview.reason ? { reason: data.preview.reason } : {}),
    };
  } catch {
    return { available: false, items: [], reason: "network_error" };
  }
}

// ---------------------------------------------------------------------------
// Research dossier, relationship memory, critic QA, evals, memory search
// ---------------------------------------------------------------------------

export interface DossierCitation {
  id: string;
  kind: string;
  label: string;
  url?: string | null;
  claim: string;
  observedAt?: string | null;
}

export interface DossierFinding {
  code: string;
  title: string;
  severity: string;
  plainImpact: string;
  sourceUrl?: string | null;
  citationId?: string | null;
}

export interface RelationshipTimelineEvent {
  at: string;
  kind: string;
  channel?: string;
  summary: string;
}

export interface RelationshipMemoryInfo {
  leadId: string;
  business: string;
  stage: string;
  known: Record<string, string>;
  timeline: RelationshipTimelineEvent[];
  counts: { outbound: number; inbound: number; notes: number; sentDrafts: number; openDrafts: number };
  lastIntent: { intent: string; reason: string | null; at: string | null } | null;
  openQuestions: string[];
  nextAction: string;
  summary: string;
}

export interface LeadDossierInfo {
  leadId: string;
  business: string;
  generatedAt: string;
  summary: string;
  identity: Record<string, unknown>;
  verifiedFindings: DossierFinding[];
  evidence: Array<{ claim: string; citationId?: string | null; sourceUrl?: string | null; observedAt?: string | null }>;
  contactRoutes: Array<{ kind: string; value: string; quality: string; observed?: boolean }>;
  buyingSignals: string[];
  knownFacts: Array<{ key: string; value: string }>;
  gaps: string[];
  citations: DossierCitation[];
  relationship: RelationshipMemoryInfo;
}

export async function getLeadDossier(leadId: string): Promise<{ dossier?: LeadDossierInfo; memory?: RelationshipMemoryInfo } | null> {
  return request(`/v1/agents/leads/${encodeURIComponent(leadId)}/dossier?workspaceId=${encodeURIComponent(ws())}`);
}

export async function getLeadMemory(leadId: string): Promise<RelationshipMemoryInfo | null> {
  const data = await request<{ memory: RelationshipMemoryInfo }>(`/v1/agents/leads/${encodeURIComponent(leadId)}/memory?workspaceId=${encodeURIComponent(ws())}`);
  return data?.memory ?? null;
}

export interface CriticReview {
  ok: boolean;
  score: number;
  issues: Array<{ code: string; severity: "block" | "warn" | "info"; message: string }>;
  checks: Array<{ id: string; label: string; passed: boolean; detail: string }>;
  summary: string;
  wordCount: number;
  channel: string;
}

export async function reviewDraftWithCritic(draftId: string): Promise<CriticReview | null> {
  const data = await request<{ review: CriticReview }>(`/v1/agents/drafts/${encodeURIComponent(draftId)}/review?workspaceId=${encodeURIComponent(ws())}`);
  return data?.review ?? null;
}

export interface EvalSummaryInfo {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  generatedAt: string;
  cases: Array<{ id: string; name: string; passed: boolean; detail: string }>;
}

export async function runQualityEvals(): Promise<EvalSummaryInfo | null> {
  const data = await request<{ evals: EvalSummaryInfo }>(`/v1/agents/evals?workspaceId=${encodeURIComponent(ws())}`);
  return data?.evals ?? null;
}

export interface MemorySearchResult {
  id: string;
  kind: string;
  title: string;
  text: string;
  source?: string | null;
  updatedAt?: string | null;
  score: number;
  semanticScore: number;
  lexicalScore: number;
  matchedTerms: string[];
}

export async function searchMemory(query: string, limit = 8): Promise<{ results: MemorySearchResult[]; indexed?: Record<string, number>; note?: string } | null> {
  return request(`/v1/memory/search?workspaceId=${encodeURIComponent(ws())}&q=${encodeURIComponent(query)}&limit=${limit}`);
}

// ---------------------------------------------------------------------------
// Multi-channel manual assist
// ---------------------------------------------------------------------------

export interface ChannelDraftResult {
  draft?: Draft;
  channel?: string;
  actionUrl?: string | null;
  review?: CriticReview;
  updatedExisting?: boolean;
  error?: string;
  hint?: string;
}

export async function draftLeadChannel(leadId: string, channel: "whatsapp" | "linkedin"): Promise<ChannelDraftResult> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/agents/leads/${encodeURIComponent(leadId)}/channel-draft`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), channel }),
    });
    const data = (await res.json().catch(() => null)) as ChannelDraftResult | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}`, hint: data?.hint, review: data?.review };
    return data ?? { error: "draft_failed" };
  } catch {
    return { error: "network_error" };
  }
}

export async function markDraftSent(draftId: string): Promise<{ ok?: boolean; draft?: Draft; error?: string; hint?: string }> {
  if (!API_URL) return { error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/desk/drafts/${encodeURIComponent(draftId)}/mark-sent`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws() }),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; draft?: Draft; error?: string; hint?: string } | null;
    if (!res.ok) return { error: data?.error ?? `http_${res.status}`, hint: data?.hint };
    return data ?? { ok: true };
  } catch {
    return { error: "network_error" };
  }
}

// ---------------------------------------------------------------------------
// Hosted discovery queue
// ---------------------------------------------------------------------------

export interface DiscoveryJobInfo {
  id: string;
  category: string;
  area: string;
  limit: number;
  status: "queued" | "running" | "done" | "failed";
  attempts: number;
  createdAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  found?: number;
  imported?: number;
  screened?: number;
  error?: string | null;
  providers?: Array<{ provider: string; label?: string; ok: boolean; candidates: number; durationMs?: number; error?: string }>;
}

export interface DiscoveryQueueInfo {
  workspaceId: string;
  counts: { queued: number; running: number; done: number; failed: number };
  jobs: DiscoveryJobInfo[];
  providers: Array<{ id: string; label: string; configured: boolean }>;
  categories: Array<{ key: string; label: string; group: string }>;
  areas: string[];
  note?: string;
}

export async function getDiscoveryQueue(): Promise<DiscoveryQueueInfo | null> {
  const data = await request<{ queue: DiscoveryQueueInfo }>(`/v1/recon/discovery/queue?workspaceId=${encodeURIComponent(ws())}`);
  return data?.queue ?? null;
}

export async function enqueueDiscovery(input: { jobs: Array<{ category: string; area: string; limit?: number }> }): Promise<{ ok: boolean; queued?: DiscoveryJobInfo[]; skipped?: Array<{ reason: string; category?: string; area?: string }>; queue?: DiscoveryQueueInfo; error?: string; hint?: string }> {
  if (!API_URL) return { ok: false, error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/recon/discovery/queue`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}) },
      body: JSON.stringify({ workspaceId: ws(), jobs: input.jobs }),
    });
    const data = (await res.json().catch(() => null)) as { queued?: DiscoveryJobInfo[]; skipped?: Array<{ reason: string; category?: string; area?: string }>; queue?: DiscoveryQueueInfo; error?: string; hint?: string } | null;
    if (!res.ok) return { ok: false, error: data?.error ?? `http_${res.status}`, skipped: data?.skipped, queue: data?.queue };
    return { ok: true, queued: data?.queued ?? [], skipped: data?.skipped, ...(data?.queue ? { queue: data.queue } : {}) };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

export async function cancelDiscoveryJob(id: string): Promise<{ ok: boolean; queue?: DiscoveryQueueInfo; error?: string }> {
  if (!API_URL) return { ok: false, error: "api_not_configured" };
  try {
    const res = await fetch(`${API_URL}/v1/recon/discovery/queue/${encodeURIComponent(id)}?workspaceId=${encodeURIComponent(ws())}`, {
      method: "DELETE",
      headers: getToken() ? { authorization: `Bearer ${getToken()}` } : {},
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; queue?: DiscoveryQueueInfo; error?: string } | null;
    if (!res.ok) return { ok: false, error: data?.error ?? `http_${res.status}` };
    return { ok: Boolean(data?.ok), ...(data?.queue ? { queue: data.queue } : {}) };
  } catch {
    return { ok: false, error: "network_error" };
  }
}
