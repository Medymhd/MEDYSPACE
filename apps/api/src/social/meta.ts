/**
 * Meta publishing connectors.
 *
 * Instagram and Threads publish in two steps: create a container, then publish
 * it. Facebook posts directly to the Page feed. Tokens are passed as bearer
 * headers, never in the URL, so they cannot leak through request logs.
 */
const GRAPH = "https://graph.facebook.com/v21.0";
const THREADS = "https://graph.threads.net/v1.0";

export interface SocialTarget {
  platform: string;
  externalId: string;
  accessToken: string;
}

export interface SocialPostInput {
  body: string;
  mediaUrl?: string | null;
}

async function call(url: string, token: string, payload: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const error = json?.error as { message?: string } | undefined;
    throw new Error(error?.message ?? `meta_${res.status}`);
  }
  return json ?? {};
}

async function publishInstagram(target: SocialTarget, post: SocialPostInput): Promise<string> {
  if (!post.mediaUrl) throw new Error("instagram_requires_image");
  const container = await call(`${GRAPH}/${target.externalId}/media`, target.accessToken, {
    image_url: post.mediaUrl,
    caption: post.body,
  });
  const creationId = String(container.id ?? "");
  if (!creationId) throw new Error("instagram_container_failed");
  const published = await call(`${GRAPH}/${target.externalId}/media_publish`, target.accessToken, {
    creation_id: creationId,
  });
  return String(published.id ?? creationId);
}

async function publishFacebook(target: SocialTarget, post: SocialPostInput): Promise<string> {
  if (post.mediaUrl) {
    const photo = await call(`${GRAPH}/${target.externalId}/photos`, target.accessToken, {
      url: post.mediaUrl,
      caption: post.body,
    });
    return String(photo.id ?? photo.post_id ?? "");
  }
  const feed = await call(`${GRAPH}/${target.externalId}/feed`, target.accessToken, {
    message: post.body,
  });
  return String(feed.id ?? "");
}

async function publishThreads(target: SocialTarget, post: SocialPostInput): Promise<string> {
  const container = await call(`${THREADS}/${target.externalId}/threads`, target.accessToken, {
    media_type: post.mediaUrl ? "IMAGE" : "TEXT",
    text: post.body,
    ...(post.mediaUrl ? { image_url: post.mediaUrl } : {}),
  });
  const creationId = String(container.id ?? "");
  if (!creationId) throw new Error("threads_container_failed");
  const published = await call(`${THREADS}/${creationId}/threads_publish`, target.accessToken, {});
  return String(published.id ?? creationId);
}

export async function publishTo(
  target: SocialTarget,
  post: SocialPostInput
): Promise<{ id: string }> {
  switch (target.platform) {
    case "instagram":
      return { id: await publishInstagram(target, post) };
    case "facebook":
      return { id: await publishFacebook(target, post) };
    case "threads":
      return { id: await publishThreads(target, post) };
    default:
      throw new Error("unsupported_platform");
  }
}
