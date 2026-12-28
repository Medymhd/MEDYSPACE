/**
 * Desk client for Media Studio: BYOK image/video providers, shared media
 * library, free local offer cards and "How to find us" arrival pages.
 */
import { apiUrl, getToken, getWorkspaceId } from "./api";

export interface MediaResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  hint?: string;
  detail?: string;
  status?: number;
}

function msWs(): string {
  return getWorkspaceId() ?? "";
}

function withWs(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}workspaceId=${encodeURIComponent(msWs())}`;
}

async function mFetch<T>(path: string, init: RequestInit = {}): Promise<MediaResult<T>> {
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
    const body = (await res.json().catch(() => null)) as (T & { error?: string; hint?: string; detail?: string; message?: string }) | null;
    if (!res.ok) {
      if (res.status === 401 && token) {
        try {
          window.dispatchEvent(new Event("desk:unauthorized"));
        } catch {
          /* non-browser */
        }
      }
      const hint = body?.hint ?? body?.detail ?? body?.message;
      return { ok: false, status: res.status, error: body?.error ?? body?.message ?? `request_failed_${res.status}`, ...(hint ? { hint } : {}) };
    }
    const data = (body ?? {}) as T;
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, error: "network_error", hint: "Could not reach the API. Check your connection and try again." };
  }
}

function post<T>(path: string, body: unknown = {}): Promise<MediaResult<T>> {
  return mFetch<T>(path, { method: "POST", body: JSON.stringify(body) });
}

function patch<T>(path: string, body: unknown = {}): Promise<MediaResult<T>> {
  return mFetch<T>(path, { method: "PATCH", body: JSON.stringify(body) });
}

function del<T>(path: string, body: unknown = {}): Promise<MediaResult<T>> {
  return mFetch<T>(path, { method: "DELETE", body: JSON.stringify(body) });
}

export interface MediaProviderStatus {
  provider: string;
  label: string;
  capabilities: Array<"image" | "video">;
  connected: boolean;
  modelId: string | null;
  baseUrl: string | null;
  updatedAt: string | null;
  notes: string;
  keyHint: string;
  modelHint: string;
  defaultModel: string;
}

export interface MediaAssetInfo {
  id: string;
  kind: string;
  filename: string;
  mimeType: string;
  mediaKind: "image" | "video";
  sizeBytes: number;
  width: number | null;
  height: number | null;
  description: string;
  alt: string;
  library: string;
  url: string;
  usableForPublish: boolean;
  createdAt: string;
}

export interface MediaJobInfo {
  id: string;
  kind: "image" | "video";
  mode: string;
  status: "queued" | "running" | "completed" | "failed";
  provider: string;
  model: string;
  prompt: string;
  userPrompt: string;
  sourceAssetIds: string[];
  options: { aspectRatio?: string; durationSeconds?: number; description?: string; formats?: string[] };
  error?: string | null;
  assetId?: string | null;
  assetIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ArrivalRouteInfo {
  status: "ok" | "unavailable";
  distanceMeters: number;
  durationSeconds: number;
  geometry: Array<[number, number]>;
  steps: Array<{ instruction: string; name: string; distanceMeters: number; durationSeconds: number }>;
  attribution: string;
  fetchedAt: string;
  error?: string;
}

export interface ArrivalStoryboardInfo {
  title: string;
  totalSeconds: number;
  aspectRatio: string;
  routeSummary: string;
  shots: Array<{ id: string; title: string; startSeconds: number; durationSeconds: number; sourceAssetId: string | null; onScreenText: string; camera: string; prompt: string }>;
  workflowNote: string;
}

export interface ArrivalProjectInfo {
  id: string;
  token: string;
  businessName: string;
  tagline: string;
  address: string;
  destinationQuery: string;
  originQuery: string;
  destination?: { lat: number; lon: number; label: string; displayName?: string } | null;
  origin?: { lat: number; lon: number; label: string; displayName?: string } | null;
  entranceAssetId: string | null;
  interiorAssetIds: string[];
  logoAssetId: string | null;
  videoAssetId: string | null;
  phone: string;
  whatsapp: string;
  email: string;
  bookingUrl: string;
  mapUrl: string;
  route: ArrivalRouteInfo | null;
  routeError: string | null;
  createdAt: string;
  updatedAt: string;
  publicUrl?: string;
  mapsUrl?: string;
  storyboard?: ArrivalStoryboardInfo;
}

export interface ArrivalResponse {
  arrival: ArrivalProjectInfo;
  publicUrl: string;
  mapsUrl: string;
  storyboard: ArrivalStoryboardInfo;
  media: Array<{ id: string; filename: string; mimeType: string; description: string; url: string }>;
  note?: string;
}

export interface MediaStudioInfo {
  providers: MediaProviderStatus[];
  jobs: MediaJobInfo[];
  arrivals: ArrivalProjectInfo[];
  assets: MediaAssetInfo[];
  offerFormats: Array<{ key: string; label: string; width: number; height: number }>;
  offerThemes: Array<{ key: string; label: string; accent: string }>;
  businessName: string;
  modes: Array<{ key: string; label: string; kind: "image" | "video" }>;
  note: string;
}

export function getMediaStudio(): Promise<MediaResult<MediaStudioInfo>> {
  return mFetch<MediaStudioInfo>(withWs("/v1/media/studio"));
}

export function saveMediaProvider(input: { provider: string; secret: string; modelId?: string; baseUrl?: string }): Promise<MediaResult<{ connection: unknown; providers: MediaProviderStatus[]; note: string }>> {
  return post("/v1/media/providers", { workspaceId: msWs(), ...input });
}

export function deleteMediaProvider(provider: string): Promise<MediaResult<{ ok: boolean; providers: MediaProviderStatus[] }>> {
  return del(`/v1/media/providers/${encodeURIComponent(provider)}`, { workspaceId: msWs() });
}

export function uploadMediaAsset(input: { kind: "image" | "video"; filename: string; base64: string; description?: string; alt?: string }): Promise<MediaResult<{ asset: MediaAssetInfo }>> {
  return post("/v1/media/assets", { workspaceId: msWs(), ...input });
}

export function deleteMediaAsset(id: string): Promise<MediaResult<{ ok: boolean }>> {
  return del(`/v1/media/assets/${encodeURIComponent(id)}`, { workspaceId: msWs() });
}

export function createMediaJob(input: {
  kind: "image" | "video";
  provider: string;
  mode: string;
  prompt: string;
  model?: string;
  sourceAssetIds?: string[];
  aspectRatio?: string;
  durationSeconds?: number;
  description?: string;
  providerInput?: Record<string, unknown>;
}): Promise<MediaResult<{ job: MediaJobInfo; asset?: MediaAssetInfo; assets?: MediaAssetInfo[]; note: string }>> {
  return post("/v1/media/jobs", { workspaceId: msWs(), ...input });
}

export function pollMediaJob(id: string): Promise<MediaResult<{ job: MediaJobInfo; asset?: MediaAssetInfo; assets?: MediaAssetInfo[]; note: string }>> {
  return post(`/v1/media/jobs/${encodeURIComponent(id)}/poll`, { workspaceId: msWs() });
}

export function createOfferCards(input: {
  assetId: string;
  logoAssetId?: string | null;
  headline: string;
  subline?: string;
  offer?: string;
  badge?: string;
  cta?: string;
  theme?: string;
  formats?: string[];
}): Promise<MediaResult<{ cards: MediaAssetInfo[]; job: MediaJobInfo; note: string }>> {
  return post("/v1/media/offer-cards", { workspaceId: msWs(), ...input });
}

export function createArrival(input: {
  businessName?: string;
  tagline?: string;
  address: string;
  destinationQuery?: string;
  originQuery?: string;
  entranceAssetId?: string | null;
  interiorAssetIds?: string[];
  logoAssetId?: string | null;
  videoAssetId?: string | null;
  phone?: string;
  whatsapp?: string;
  email?: string;
  bookingUrl?: string;
  mapUrl?: string;
}): Promise<MediaResult<ArrivalResponse>> {
  return post("/v1/media/arrivals", { workspaceId: msWs(), ...input });
}

export function updateArrival(id: string, input: Record<string, unknown>): Promise<MediaResult<ArrivalResponse>> {
  return patch(`/v1/media/arrivals/${encodeURIComponent(id)}`, { workspaceId: msWs(), ...input });
}

export function deleteArrival(id: string): Promise<MediaResult<{ ok: boolean }>> {
  return del(`/v1/media/arrivals/${encodeURIComponent(id)}`, { workspaceId: msWs() });
}
