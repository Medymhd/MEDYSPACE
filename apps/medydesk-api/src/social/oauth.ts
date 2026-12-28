/**
 * Social OAuth helpers: signed state, Meta (Facebook Pages + Instagram
 * Business) authorization-code exchange and TikTok Login Kit.
 *
 * Everything runs against the free tiers of the platforms' own APIs using
 * app credentials supplied by the workspace owner in Render env vars. When a
 * pair of credentials is missing the routes return an explicit
 * `oauth_not_configured` response with the exact variable names instead of
 * pretending to connect.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env.js";

export const GRAPH_VERSION = "v21.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;
const TIKTOK_API = "https://open.tiktokapis.com/v2";

export const META_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "pages_messaging",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_comments",
  "instagram_manage_messages",
];

export const TIKTOK_SCOPES = ["user.info.basic", "video.publish", "video.upload"];

export type OAuthPlatform = "meta" | "tiktok";

export function oauthPlatformConfig(platform: string): {
  platform: OAuthPlatform | null;
  configured: boolean;
  missing: string[];
} {
  if (platform === "meta" || platform === "facebook" || platform === "instagram") {
    const missing = [
      ...(env.metaAppId ? [] : ["META_APP_ID"]),
      ...(env.metaAppSecret ? [] : ["META_APP_SECRET"]),
    ];
    return { platform: "meta", configured: missing.length === 0, missing };
  }
  if (platform === "tiktok") {
    const missing = [
      ...(env.tiktokClientKey ? [] : ["TIKTOK_CLIENT_KEY"]),
      ...(env.tiktokClientSecret ? [] : ["TIKTOK_CLIENT_SECRET"]),
    ];
    return { platform: "tiktok", configured: missing.length === 0, missing };
  }
  return { platform: null, configured: false, missing: [] };
}

export function oauthCallbackUrl(platform: OAuthPlatform): string {
  const explicit = platform === "meta" ? env.metaRedirectUri : env.tiktokRedirectUri;
  return explicit || `${env.publicUrl.replace(/\/$/, "")}/oauth/social/${platform}/callback`;
}

export function socialReturnUrl(params: Record<string, string>): string {
  const base = (env.socialOAuthReturnUrl || "https://desk.medyspace.co.ke/").replace(/\/$/, "");
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

function stateSecret(): string {
  return `${env.secretMasterKey}:social-oauth`;
}

export function signOAuthState(input: { workspaceId: string; userId: string; platform: OAuthPlatform }, now = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({ w: input.workspaceId, u: input.userId, p: input.platform, exp: now + 15 * 60 * 1000 }),
  ).toString("base64url");
  const sig = createHmac("sha256", stateSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyOAuthState(
  state: string,
  now = Date.now(),
): { workspaceId: string; userId: string; platform: OAuthPlatform } | null {
  const [payload, sig] = String(state ?? "").split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", stateSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      w?: unknown; u?: unknown; p?: unknown; exp?: unknown;
    };
    const workspaceId = typeof parsed.w === "string" ? parsed.w : "";
    const userId = typeof parsed.u === "string" ? parsed.u : "";
    const platform = parsed.p === "meta" || parsed.p === "tiktok" ? parsed.p : null;
    const exp = Number(parsed.exp);
    if (!workspaceId || !userId || !platform || !Number.isFinite(exp) || exp < now) return null;
    return { workspaceId, userId, platform };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Meta: Facebook Pages + linked Instagram Business accounts
// ---------------------------------------------------------------------------

export function buildMetaAuthUrl(state: string, redirectUri = oauthCallbackUrl("meta")): string {
  const params = new URLSearchParams({
    client_id: env.metaAppId,
    redirect_uri: redirectUri,
    state,
    response_type: "code",
    scope: META_SCOPES.join(","),
  });
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
}

export interface MetaPage {
  id: string;
  name: string;
  accessToken: string;
  instagram?: { id: string; username: string } | null;
}

export async function exchangeMetaCode(input: {
  code: string;
  redirectUri: string;
  appId?: string;
  appSecret?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ userToken: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const params = new URLSearchParams({
    client_id: input.appId ?? env.metaAppId,
    client_secret: input.appSecret ?? env.metaAppSecret,
    redirect_uri: input.redirectUri,
    code: input.code,
  });
  const res = await fetchImpl(`${GRAPH}/oauth/access_token?${params.toString()}`, { signal: AbortSignal.timeout(15000) });
  const json = (await res.json().catch(() => null)) as { access_token?: string; error?: { message?: string } } | null;
  if (!res.ok || !json?.access_token) {
    throw new Error(json?.error?.message || `meta_token_exchange_${res.status}`);
  }
  return { userToken: json.access_token };
}

export async function fetchMetaPages(input: {
  userToken: string;
  fetchImpl?: typeof fetch;
}): Promise<MetaPage[]> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const params = new URLSearchParams({
    fields: "id,name,access_token,instagram_business_account{id,username}",
    limit: "50",
    access_token: input.userToken,
  });
  const res = await fetchImpl(`${GRAPH}/me/accounts?${params.toString()}`, { signal: AbortSignal.timeout(20000) });
  const json = (await res.json().catch(() => null)) as {
    data?: Array<{
      id?: string;
      name?: string;
      access_token?: string;
      instagram_business_account?: { id?: string; username?: string };
    }>;
    error?: { message?: string };
  } | null;
  if (!res.ok) throw new Error(json?.error?.message || `meta_pages_${res.status}`);
  const pages: MetaPage[] = [];
  for (const row of json?.data ?? []) {
    if (!row.id || !row.access_token) continue;
    const ig = row.instagram_business_account;
    pages.push({
      id: row.id,
      name: row.name || row.id,
      accessToken: row.access_token,
      ...(ig?.id ? { instagram: { id: ig.id, username: ig.username || ig.id } } : {}),
    });
  }
  return pages;
}

// ---------------------------------------------------------------------------
// TikTok Login Kit
// ---------------------------------------------------------------------------

export function buildTikTokAuthUrl(state: string, redirectUri = oauthCallbackUrl("tiktok")): string {
  const params = new URLSearchParams({
    client_key: env.tiktokClientKey,
    scope: TIKTOK_SCOPES.join(","),
    response_type: "code",
    redirect_uri: redirectUri,
    state,
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}

export async function exchangeTikTokCode(input: {
  code: string;
  redirectUri: string;
  clientKey?: string;
  clientSecret?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; openId: string; refreshToken?: string; expiresIn?: number; refreshExpiresIn?: number }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    client_key: input.clientKey ?? env.tiktokClientKey,
    client_secret: input.clientSecret ?? env.tiktokClientSecret,
    code: input.code,
    grant_type: "authorization_code",
    redirect_uri: input.redirectUri,
  });
  const res = await fetchImpl(`${TIKTOK_API}/oauth/token/`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "cache-control": "no-cache" },
    body,
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => null)) as {
    access_token?: string; open_id?: string; refresh_token?: string; expires_in?: number; refresh_expires_in?: number;
    error?: string; error_description?: string;
  } | null;
  if (!res.ok || !json?.access_token || !json?.open_id) {
    throw new Error(json?.error_description || json?.error || `tiktok_token_exchange_${res.status}`);
  }
  return {
    accessToken: json.access_token,
    openId: json.open_id,
    ...(json.refresh_token ? { refreshToken: json.refresh_token } : {}),
    ...(typeof json.expires_in === "number" ? { expiresIn: json.expires_in } : {}),
    ...(typeof json.refresh_expires_in === "number" ? { refreshExpiresIn: json.refresh_expires_in } : {}),
  };
}

export async function fetchTikTokUser(input: {
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{ username: string; displayName: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const res = await fetchImpl(`${TIKTOK_API}/user/info/?fields=open_id,display_name,username`, {
    headers: { authorization: `Bearer ${input.accessToken}` },
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => null)) as {
    data?: { user?: { username?: string; display_name?: string } };
    error?: { message?: string };
  } | null;
  if (!res.ok) throw new Error(json?.error?.message || `tiktok_user_${res.status}`);
  const user = json?.data?.user;
  return {
    username: String(user?.username || user?.display_name || "tiktok").slice(0, 120),
    displayName: String(user?.display_name || user?.username || "TikTok").slice(0, 160),
  };
}
