/**
 * TikTok Content Posting API connector (free to use; the business authorises
 * its own TikTok account through Login Kit).
 *
 * Direct Post uses PULL_FROM_URL, so the video must be reachable at a public
 * HTTPS URL. TikTok requires the domain to be verified in the developer app
 * and the app to pass TikTok's content-posting audit before public posting is
 * available; unaudited apps can post only to the authorised account's private
 * (SELF_ONLY) audience, which is the safe default here.
 */
const TIKTOK_API = "https://open.tiktokapis.com/v2";

export interface TikTokTarget {
  platform: string;
  externalId: string;
  accessToken: string;
}

export interface TikTokPostInput {
  body: string;
  mediaUrl?: string | null;
}

export function tiktokPrivacyLevel(): string {
  const raw = (process.env.TIKTOK_PRIVACY_LEVEL ?? "").trim().toUpperCase();
  return ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"].includes(raw)
    ? raw
    : "SELF_ONLY";
}

/** TikTok caption limit is 4000 characters; the title field carries the caption. */
export function tiktokTitle(body: string): string {
  return body.replace(/\s+/g, " ").trim().slice(0, 1500);
}

export async function publishTikTok(
  target: TikTokTarget,
  post: TikTokPostInput,
  opts: { fetchImpl?: typeof fetch; privacyLevel?: string } = {},
): Promise<string> {
  const mediaUrl = String(post.mediaUrl ?? "").trim();
  if (!mediaUrl) throw new Error("tiktok_requires_video_url");
  if (!/^https:\/\//i.test(mediaUrl)) throw new Error("tiktok_requires_public_https_video");
  const title = tiktokTitle(post.body);
  if (!title) throw new Error("tiktok_caption_required");

  const fetchImpl = opts.fetchImpl ?? fetch;
  const res = await fetchImpl(`${TIKTOK_API}/post/publish/video/init/`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${target.accessToken}`,
      "content-type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify({
      post_info: {
        title,
        privacy_level: opts.privacyLevel ?? tiktokPrivacyLevel(),
        disable_comment: false,
        disable_duet: false,
        disable_stitch: false,
      },
      source_info: {
        source: "PULL_FROM_URL",
        video_url: mediaUrl,
      },
    }),
  });
  const json = (await res.json().catch(() => null)) as
    | { data?: { publish_id?: string }; error?: { code?: string; message?: string } }
    | null;
  if (!res.ok || (json?.error?.code && json.error.code !== "ok")) {
    const message = json?.error?.message || json?.error?.code || `tiktok_${res.status}`;
    throw new Error(message);
  }
  const publishId = String(json?.data?.publish_id ?? "");
  if (!publishId) throw new Error("tiktok_publish_failed");
  return publishId;
}
