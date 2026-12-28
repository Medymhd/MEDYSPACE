/**
 * Social Studio routes: OAuth connection, media library, weekly plan,
 * concept-to-posts, unified social inbox, reviews and ads planner.
 *
 * Free-tier first: everything works with no paid service. OAuth uses the
 * workspace owner's own Meta/TikTok developer apps when env credentials are
 * present; without them the UI is told exactly what is missing and can still
 * connect manually with a token or publish manually. No post, reply, review
 * response or ad is ever sent automatically without approval, and ad pushes
 * always create PAUSED campaign shells only.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { env } from "../env.js";
import { secretBox } from "../secrets.js";
import { prepareUploadImage } from "@app/ai-runtime";
import { completeWithChain, configuredProviders } from "../agents/composer.js";
import { loadProfile } from "../agents/profile.js";
import { isVideoUpload, prepareUploadVideo } from "../concepts/videoAssets.js";
import {
  buildMetaAuthUrl,
  buildTikTokAuthUrl,
  exchangeMetaCode,
  exchangeTikTokCode,
  fetchMetaPages,
  fetchTikTokUser,
  oauthCallbackUrl,
  oauthPlatformConfig,
  signOAuthState,
  socialReturnUrl,
  verifyOAuthState,
  type OAuthPlatform,
  type MetaPage,
} from "../social/oauth.js";
import {
  SOCIAL_PLAN_PLATFORMS,
  buildWeeklyPlan,
  contentPillarsFor,
  detectBusinessKind,
  normalizePlanItem,
  type SocialPlanItem,
} from "../social/planner.js";
import { conceptLaunchPosts } from "../social/conceptPosts.js";
import { launchHighlights } from "../social/conceptPosts.js";
import {
  AD_OBJECTIVES,
  buildReviewRequestBody,
  checkAdBudget,
  deterministicInboxReply,
  deterministicReviewReply,
  normaliseAdsState,
  normaliseSocialPolicy,
  type AdCampaign,
  type ReviewItem,
  type ReviewRequest,
  type SocialInboxItem,
} from "../social/store.js";
import {
  asJsonObject,
  cleanText,
  emailLooksValid,
  loadWorkspacePolicy,
  phoneDigits,
  pushWorkspaceNotification,
  savePolicySection,
  whatsappNumber,
  type Json,
} from "../workspaceState.js";
import { normaliseLocalConfig, defaultLocalConfig } from "../local/booking.js";

const MAX_MEDIA_BYTES = 8 * 1024 * 1024;

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Json) : {};
}

function queryOf(req: FastifyRequest): Json {
  const query = (req.query ?? {}) as unknown;
  return typeof query === "object" && query !== null ? (query as Json) : {};
}

function workspaceOf(req: FastifyRequest, body: Json = {}): string {
  const q = queryOf(req);
  if (typeof q.workspaceId === "string" && q.workspaceId.trim()) return q.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}

function userIdOf(req: FastifyRequest): string {
  return (req as unknown as { user?: { userId?: string } }).user?.userId ?? "";
}

function str(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function hashId(prefix: string, value: string): string {
  return `${prefix}_${createHash("sha256").update(value).digest("hex").slice(0, 20)}`;
}

// ---------------------------------------------------------------------------
// Workspace state helpers (policy.social)
// ---------------------------------------------------------------------------

async function readSocialState(db: PrismaClient, workspaceId: string) {
  const policy = await loadWorkspacePolicy(db, workspaceId);
  return {
    policy,
    social: normaliseSocialPolicy(policy.social),
    local: normaliseLocalConfig(policy.local, defaultLocalConfig()),
    notifications: Array.isArray(policy.notifications) ? (policy.notifications as unknown[]).slice(0, 20) : [],
  };
}

async function saveSocialState(db: PrismaClient, workspaceId: string, social: ReturnType<typeof normaliseSocialPolicy>) {
  social.updatedAt = new Date().toISOString();
  await savePolicySection(db, workspaceId, "social", social);
}

async function withSocialState<T>(
  db: PrismaClient,
  workspaceId: string,
  mutator: (social: ReturnType<typeof normaliseSocialPolicy>) => T | Promise<T>,
): Promise<T> {
  const { social } = await readSocialState(db, workspaceId);
  const result = await mutator(social);
  social.updatedAt = new Date().toISOString();
  await savePolicySection(db, workspaceId, "social", social);
  return result;
}

// ---------------------------------------------------------------------------
// Media library signatures and URLs
// ---------------------------------------------------------------------------

function mediaSignature(id: string): string {
  return createHmac("sha256", `${env.secretMasterKey}:social-media`).update(`social-media:${id}`).digest("base64url").slice(0, 22);
}

function safeMediaName(filename: string, fallbackExt: string): string {
  const base = filename.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^_+/, "").slice(0, 60);
  if (/\.[a-z0-9]{2,5}$/i.test(cleaned)) return cleaned;
  return `${cleaned || "media"}.${fallbackExt}`;
}

function mediaUrlFor(id: string, filename: string): string {
  const sig = mediaSignature(id);
  return `${env.publicUrl.replace(/\/$/, "")}/social-media/${id}/${sig}/${encodeURIComponent(filename)}`;
}

function validSignature(provided: string, id: string): boolean {
  const expected = mediaSignature(id);
  const a = Buffer.from(String(provided ?? ""));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function socialMediaRows(db: PrismaClient, workspaceId: string) {
  const rows = await db.conceptAsset.findMany({
    where: { workspaceId, kind: "social" },
    orderBy: { createdAt: "desc" },
    take: 60,
    select: { id: true, kind: true, filename: true, mimeType: true, sizeBytes: true, width: true, height: true, validationJson: true, createdAt: true },
  });
  return rows.map((row) => {
    const meta = asJsonObject(row.validationJson);
    return {
      id: row.id,
      filename: row.filename,
      mimeType: row.mimeType,
      mediaKind: meta.mediaKind === "video" ? "video" : "image",
      sizeBytes: row.sizeBytes,
      width: row.width,
      height: row.height,
      description: str(meta.description, 400),
      alt: str(meta.alt, 240),
      url: mediaUrlFor(row.id, safeMediaName(row.filename, row.mimeType.startsWith("video/") ? (row.mimeType === "video/webm" ? "webm" : "mp4") : row.mimeType === "image/png" ? "png" : "webp")),
      createdAt: row.createdAt.toISOString(),
      usableForPublish: Boolean(env.publicUrl && /^https:\/\//i.test(env.publicUrl)),
    };
  });
}

// ---------------------------------------------------------------------------
// OAuth callback helpers
// ---------------------------------------------------------------------------

async function upsertSocialAccount(
  db: PrismaClient,
  workspaceId: string,
  input: { platform: string; externalId: string; handle: string | null; accessToken: string; tokenExpiry?: Date | null },
) {
  const sealed = secretBox.seal(input.accessToken).sealed;
  const existing = await db.socialAccount.findFirst({
    where: {
      workspaceId,
      platform: input.platform,
      OR: [
        { externalId: input.externalId },
        ...(input.handle ? [{ handle: input.handle }] : []),
      ],
    },
  });
  if (existing) {
    return db.socialAccount.update({
      where: { id: existing.id },
      data: {
        externalId: input.externalId,
        handle: input.handle,
        accessToken: sealed,
        tokenExpiry: input.tokenExpiry ?? null,
        status: "connected",
      },
    });
  }
  return db.socialAccount.create({
    data: {
      workspaceId,
      platform: input.platform,
      externalId: input.externalId,
      handle: input.handle,
      accessToken: sealed,
      tokenExpiry: input.tokenExpiry ?? null,
      status: "connected",
    },
  });
}

// ---------------------------------------------------------------------------
// Grounded reply drafting
// ---------------------------------------------------------------------------

async function draftReplyText(input: {
  system: string;
  user: string;
  fallback: string;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ text: string; provider: string; model: string }> {
  if (configuredProviders().length === 0) {
    return { text: input.fallback, provider: "deterministic", model: "facts-template" };
  }
  try {
    const result = await completeWithChain({
      system: input.system,
      user: input.user,
      temperature: input.temperature ?? 0.5,
      maxTokens: input.maxTokens ?? 260,
    });
    const text = result.text.replace(/^```[a-z]*\s*/i, "").replace(/```$/i, "").replace(/^"(.*)"$/s, "$1").trim();
    if (!text) throw new Error("empty_reply");
    return { text, provider: result.provider, model: result.model };
  } catch {
    return { text: input.fallback, provider: "deterministic", model: "facts-template" };
  }
}

async function replyContext(db: PrismaClient, workspaceId: string) {
  const [{ local }, profile] = await Promise.all([
    readSocialState(db, workspaceId),
    loadProfile(db, workspaceId).catch(() => null),
  ]);
  const factRows = await db.workspaceFact.findMany({
    where: { workspaceId, active: true },
    select: { kind: true, title: true, body: true },
    take: 30,
  }).catch(() => []);
  const hoursSummary = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((day) => {
    const h = local.hours[day as keyof typeof local.hours];
    return h ? `${day}: ${h.closed ? "closed" : `${h.open}-${h.close}`}` : "";
  }).filter(Boolean).join(", ");
  const services = local.services.filter((s) => s.active);
  const bookingUrl = `${env.publicUrl.replace(/\/$/, "")}/book/${local.bookingToken}`;
  const business = local.displayName || profile?.companyName || "the business";
  return { local, profile, factRows, hoursSummary, services, bookingUrl, business };
}

// ---------------------------------------------------------------------------
// Webhook normalisation
// ---------------------------------------------------------------------------

interface NormalisedWebhookEvent {
  accountEntryId: string;
  recipientId?: string;
  platformHint?: string;
  kind: SocialInboxItem["kind"];
  fromId: string;
  fromName: string;
  handle?: string;
  text: string;
  postRef?: string;
  permalink?: string;
  eventId: string;
}

function normaliseMetaPayload(payload: Json): NormalisedWebhookEvent[] {
  const events: NormalisedWebhookEvent[] = [];
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  for (const rawEntry of entries) {
    const entry = asJsonObject(rawEntry);
    const entryId = str(entry.id, 120);
    if (!entryId) continue;
    const messaging = Array.isArray(entry.messaging) ? entry.messaging : [];
    for (const rawEvent of messaging) {
      const event = asJsonObject(rawEvent);
      const message = asJsonObject(event.message);
      if (message.is_echo === true) continue;
      const text = str(message.text, 2000);
      if (!text) continue;
      const sender = asJsonObject(event.sender);
      const recipient = asJsonObject(event.recipient);
      const fromId = str(sender.id, 120) || "unknown";
      events.push({
        accountEntryId: entryId,
        recipientId: str(recipient.id, 120),
        kind: "dm",
        fromId,
        fromName: str(sender.name, 120) || fromId,
        text,
        eventId: str(message.mid, 160) || hashId("meta", `${fromId}:${str(event.timestamp, 30)}:${text}`),
      });
    }
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const rawChange of changes) {
      const change = asJsonObject(rawChange);
      const field = str(change.field, 40).toLowerCase();
      const value = asJsonObject(change.value);
      if (field === "comments" || field === "mentions" || field === "feed") {
        if (field === "feed" && str(value.item, 30).toLowerCase() !== "comment" && str(value.verb, 30).toLowerCase() !== "add") continue;
        const from = asJsonObject(value.from);
        const text = str(value.message ?? value.text, 2000);
        if (!text) continue;
        const fromId = str(from.id ?? value.from_id, 120) || "unknown";
        const media = asJsonObject(value.media);
        const postRef = str(value.post_id ?? media.id ?? value.comment_id ?? value.id, 160);
        const eventId = str(value.comment_id ?? value.id, 160) || hashId("meta_comment", `${fromId}:${postRef}:${text}`);
        events.push({
          accountEntryId: entryId,
          recipientId: str(value.recipient_id, 120),
          kind: field === "mentions" ? "mention" : "comment",
          fromId,
          fromName: str(from.name, 120) || str(from.username, 120) || fromId,
          handle: str(from.username, 80) || undefined,
          text,
          postRef: postRef || undefined,
          permalink: str(value.permalink_url ?? value.link ?? media.permalink, 400) || undefined,
          eventId,
        });
      }
    }
  }
  return events;
}

async function resolveEventAccount(db: PrismaClient, event: NormalisedWebhookEvent) {
  const ids = [event.accountEntryId, event.recipientId].filter(Boolean) as string[];
  if (!ids.length) return null;
  const accounts = await db.socialAccount.findMany({
    where: { externalId: { in: ids }, platform: { in: ["facebook", "instagram", "threads"] } },
    select: { id: true, workspaceId: true, platform: true, handle: true, externalId: true },
    take: 10,
  }).catch(() => []);
  return accounts.find((a) => a.externalId === event.recipientId)
    ?? accounts.find((a) => a.externalId === event.accountEntryId)
    ?? null;
}

async function appendInboxItem(
  db: PrismaClient,
  workspaceId: string,
  item: SocialInboxItem,
): Promise<{ added: boolean }> {
  let added = false;
  await withSocialState(db, workspaceId, (social) => {
    if (social.inbox.some((existing) => existing.id === item.id)) return;
    social.inbox = [item, ...social.inbox].slice(0, 200);
    added = true;
  });
  if (added) {
    void pushWorkspaceNotification(db, workspaceId, {
      kind: "social_message",
      title: `New ${item.kind} on ${item.platform}`,
      detail: `${item.fromName}: ${item.text.slice(0, 140)}`,
      href: "social",
    });
  }
  return { added };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export function socialStudioRoutes(app: FastifyInstance, db: PrismaClient): void {
  // -------------------------------------------------------------------------
  // OAuth start + public callback
  // -------------------------------------------------------------------------

  app.get("/v1/social/oauth/:platform/start", async (req, reply) => {
    const platformRaw = String((req.params as { platform?: string })?.platform ?? "").toLowerCase();
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const config = oauthPlatformConfig(platformRaw);
    if (!config.platform) return reply.status(400).send({ error: "unsupported_platform", hint: "Use meta (Facebook + Instagram) or tiktok." });
    if (!config.configured) {
      return reply.status(503).send({
        error: "oauth_not_configured",
        missing: config.missing,
        hint: `Add ${config.missing.join(" and ")} to the API environment, then redeploy. You can still connect with a manual token or publish manually.`,
      });
    }
    const state = signOAuthState({ workspaceId, userId: userIdOf(req), platform: config.platform });
    const redirectUri = oauthCallbackUrl(config.platform);
    const url = config.platform === "meta" ? buildMetaAuthUrl(state, redirectUri) : buildTikTokAuthUrl(state, redirectUri);
    return reply.send({ url, platform: config.platform, redirectUri, configured: true, note: "Open the URL to authorise the business's own account. Tokens are stored encrypted server-side." });
  });

  app.get("/oauth/social/:platform/callback", async (req, reply) => {
    const platformParam = String((req.params as { platform?: string })?.platform ?? "").toLowerCase();
    const q = queryOf(req);
    const state = str(q.state, 2000);
    const code = str(q.code, 4000);
    const oauthError = str(q.error ?? q.error_description, 200);
    const verified = verifyOAuthState(state);
    if (!verified || verified.platform !== platformParam) {
      return reply.redirect(socialReturnUrl({ social: "error", platform: platformParam || "unknown", reason: "invalid_state" }));
    }
    if (oauthError || !code) {
      return reply.redirect(socialReturnUrl({ social: "error", platform: verified.platform, reason: oauthError ? "cancelled" : "missing_code" }));
    }
    try {
      const redirectUri = oauthCallbackUrl(verified.platform);
      if (verified.platform === "meta") {
        const exchange = await exchangeMetaCode({ code, redirectUri });
        const pages: MetaPage[] = await fetchMetaPages({ userToken: exchange.userToken });
        if (!pages.length) {
          return reply.redirect(socialReturnUrl({ social: "error", platform: "meta", reason: "no_pages" }));
        }
        let connected = 0;
        for (const page of pages) {
          await upsertSocialAccount(db, verified.workspaceId, {
            platform: "facebook", externalId: page.id, handle: page.name, accessToken: page.accessToken, tokenExpiry: null,
          });
          connected += 1;
          if (page.instagram) {
            await upsertSocialAccount(db, verified.workspaceId, {
              platform: "instagram", externalId: page.instagram.id, handle: page.instagram.username, accessToken: page.accessToken, tokenExpiry: null,
            });
            connected += 1;
          }
        }
        void pushWorkspaceNotification(db, verified.workspaceId, {
          kind: "social_connected",
          title: "Facebook / Instagram connected",
          detail: `${connected} account${connected === 1 ? "" : "s"} connected via OAuth.`,
          href: "social",
        });
        return reply.redirect(socialReturnUrl({ social: "connected", platform: "meta", accounts: String(connected) }));
      }
      const token = await exchangeTikTokCode({ code, redirectUri });
      const user = await fetchTikTokUser({ accessToken: token.accessToken });
      const expiry = token.expiresIn ? new Date(Date.now() + token.expiresIn * 1000) : null;
      await upsertSocialAccount(db, verified.workspaceId, {
        platform: "tiktok", externalId: token.openId, handle: user.username, accessToken: token.accessToken, tokenExpiry: expiry,
      });
      void pushWorkspaceNotification(db, verified.workspaceId, {
        kind: "social_connected",
        title: "TikTok connected",
        detail: `@${user.username} connected via OAuth.`,
        href: "social",
      });
      return reply.redirect(socialReturnUrl({ social: "connected", platform: "tiktok", accounts: "1" }));
    } catch {
      return reply.redirect(socialReturnUrl({ social: "error", platform: verified.platform, reason: "exchange_failed" }));
    }
  });

  // -------------------------------------------------------------------------
  // Studio bundle
  // -------------------------------------------------------------------------

  app.get("/v1/social/studio", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const [{ social, local }, profile, media, approvedConcepts] = await Promise.all([
      readSocialState(db, workspaceId),
      loadProfile(db, workspaceId).catch(() => null),
      socialMediaRows(db, workspaceId),
      db.conceptProject.findMany({
        where: { workspaceId },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, business: true, title: true, status: true, copyJson: true, briefJson: true, category: true, city: true },
      }).catch(() => []),
    ]);
    const profileText = [profile?.companyName, profile?.description, ...(profile?.whatWeSell ?? [])].filter(Boolean).join(" ");
    const detectedKind = detectBusinessKind(`${social.plan.kind} ${profileText} ${local.category}`);
    const planKind = social.plan.kind || detectedKind;
    const metaConfig = oauthPlatformConfig("meta");
    const tiktokConfig = oauthPlatformConfig("tiktok");
    return reply.send({
      plan: social.plan,
      planKind,
      pillars: contentPillarsFor(detectedKind),
      inbox: social.inbox,
      reviews: social.reviews,
      reviewRequests: social.reviewRequests,
      ads: social.ads,
      adObjectives: AD_OBJECTIVES,
      media,
      oauth: {
        meta: { configured: metaConfig.configured, missing: metaConfig.missing, redirectUri: oauthCallbackUrl("meta") },
        tiktok: { configured: tiktokConfig.configured, missing: tiktokConfig.missing, redirectUri: oauthCallbackUrl("tiktok") },
      },
      webhooks: {
        meta: `${env.publicUrl.replace(/\/$/, "")}/webhooks/social/meta`,
        metaVerifyConfigured: Boolean(env.metaWebhookVerifyToken),
        tiktok: `${env.publicUrl.replace(/\/$/, "")}/webhooks/social/tiktok`,
      },
      approvedConcepts: approvedConcepts.map((c) => ({
        id: c.id, business: c.business, title: c.title, status: c.status, category: c.category, city: c.city,
      })),
      businessName: local.displayName || profile?.companyName || "",
      localConfigured: Boolean(local.displayName || local.phone || local.services.length),
      reviewLink: local.reviewLink,
      goal: "Ground every post in your real services, proof and voice. Approval required before publishing.",
    });
  });

  // -------------------------------------------------------------------------
  // Media library
  // -------------------------------------------------------------------------

  app.post("/v1/social/media", { bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const filename = str(body.filename, 180) || "media";
    const rawBase64 = str(body.base64, 13_500_000).replace(/^data:(?:image|video)\/[a-z0-9.+-]+;base64,/i, "");
    if (!rawBase64) return reply.status(400).send({ error: "base64 required" });
    if (rawBase64.length > 12_500_000) return reply.status(413).send({ error: "media_too_large", hint: "Maximum ~8MB after decoding." });
    const description = str(body.description, 400);
    const alt = str(body.alt, 240);
    const kindRaw = str(body.kind, 20).toLowerCase();
    if (kindRaw === "video" || isVideoUpload({ kind: kindRaw, filename, base64: rawBase64 })) {
      try {
        const prepared = prepareUploadVideo(rawBase64);
        const ext = prepared.format;
        const cleanName = safeMediaName(filename.replace(/\.[a-z0-9]+$/i, "") + `.${ext}`, ext);
        const row = await db.conceptAsset.create({
          data: {
            workspaceId,
            kind: "social",
            filename: cleanName,
            mimeType: prepared.mimeType,
            sizeBytes: prepared.bytes,
            width: null,
            height: null,
            data: Buffer.from(prepared.base64, "base64"),
            validationJson: { library: "social", mediaKind: "video", format: prepared.format, description, alt } as never,
          },
          select: { id: true, filename: true, mimeType: true, sizeBytes: true, createdAt: true },
        });
        return reply.status(201).send({
          media: {
            id: row.id, filename: row.filename, mimeType: row.mimeType, mediaKind: "video",
            sizeBytes: row.sizeBytes, description, alt,
            url: mediaUrlFor(row.id, cleanName),
            usableForPublish: Boolean(env.publicUrl && /^https:\/\//i.test(env.publicUrl)),
            createdAt: row.createdAt.toISOString(),
          },
        });
      } catch (error) {
        const message = String((error as Error)?.message ?? error);
        return reply.status(400).send({ error: "invalid_video", detail: message.slice(0, 160), hint: "Upload an MP4 or WebM up to 8MB." });
      }
    }
    let prepared;
    try {
      prepared = await prepareUploadImage(rawBase64, { maxLongEdge: 1600, quality: 78 });
    } catch (error) {
      return reply.status(400).send({ error: "invalid_image", detail: String((error as Error)?.message ?? error).slice(0, 160), hint: "Upload a JPG, PNG, WebP or AVIF image." });
    }
    const cleanName = safeMediaName(filename.replace(/\.[a-z0-9]+$/i, "") + ".webp", "webp");
    const row = await db.conceptAsset.create({
      data: {
        workspaceId,
        kind: "social",
        filename: cleanName,
        mimeType: "image/webp",
        sizeBytes: prepared.bytes,
        width: prepared.width,
        height: prepared.height,
        data: Buffer.from(prepared.base64, "base64"),
        validationJson: { library: "social", mediaKind: "image", format: prepared.format, description, alt } as never,
      },
      select: { id: true, filename: true, mimeType: true, sizeBytes: true, width: true, height: true, createdAt: true },
    });
    return reply.status(201).send({
      media: {
        id: row.id, filename: row.filename, mimeType: row.mimeType, mediaKind: "image",
        sizeBytes: row.sizeBytes, width: row.width, height: row.height, description, alt,
        url: mediaUrlFor(row.id, cleanName),
        usableForPublish: Boolean(env.publicUrl && /^https:\/\//i.test(env.publicUrl)),
        createdAt: row.createdAt.toISOString(),
      },
    });
  });

  app.get("/v1/social/media", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    return reply.send({ media: await socialMediaRows(db, workspaceId) });
  });

  app.delete("/v1/social/media/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const row = await db.conceptAsset.findFirst({ where: { id, workspaceId, kind: "social" }, select: { id: true } });
    if (!row) return reply.status(404).send({ error: "media_not_found" });
    await db.conceptAsset.delete({ where: { id: row.id } });
    return reply.send({ ok: true });
  });

  /** Public capability URL for platform fetchers (Meta/TikTok must reach media without auth headers). */
  app.get("/social-media/:id/:sig/:name", async (req, reply) => {
    const id = String((req.params as { id?: string }).id ?? "");
    const sig = String((req.params as { sig?: string }).sig ?? "");
    if (!id || !validSignature(sig, id)) return reply.status(404).type("text/plain").send("Not found");
    const row = await db.conceptAsset.findFirst({
      where: { id, kind: "social" },
      select: { data: true, mimeType: true, sizeBytes: true, filename: true },
    }).catch(() => null);
    if (!row) return reply.status(404).type("text/plain").send("Not found");
    const buffer = Buffer.from(row.data);
    const mime = row.mimeType || "application/octet-stream";
    const baseHeaders: Record<string, string> = {
      "content-type": mime,
      "accept-ranges": "bytes",
      "cache-control": "public, max-age=86400, immutable",
      "content-disposition": `inline; filename="${safeMediaName(row.filename, "media")}"`,
      "x-content-type-options": "nosniff",
    };
    const range = String(req.headers.range ?? "");
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), buffer.length - 1) : buffer.length - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start && start < buffer.length) {
        const chunk = buffer.subarray(start, end + 1);
        return reply
          .code(206)
          .headers({
            ...baseHeaders,
            "content-range": `bytes ${start}-${end}/${buffer.length}`,
            "content-length": String(chunk.length),
          })
          .send(chunk);
      }
      return reply.code(416).header("content-range", `bytes */${buffer.length}`).send();
    }
    return reply.headers(baseHeaders).send(buffer);
  });

  // -------------------------------------------------------------------------
  // Weekly plan
  // -------------------------------------------------------------------------

  app.post("/v1/social/plan", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const [{ local }, profile] = await Promise.all([
      readSocialState(db, workspaceId),
      loadProfile(db, workspaceId).catch(() => null),
    ]);
    const platforms = Array.isArray(body.platforms)
      ? body.platforms.map((p) => str(p, 20)).filter((p) => (SOCIAL_PLAN_PLATFORMS as string[]).includes(p))
      : ["instagram", "facebook", "tiktok"];
    const built = buildWeeklyPlan({
      ...(typeof body.startDate === "string" ? { startDate: body.startDate } : {}),
      platforms,
      ...(profile ? {
        profile: {
          companyName: local.displayName || profile.companyName,
          description: profile.description,
          whatWeSell: profile.whatWeSell,
          valueProps: profile.valueProps,
          offers: profile.offers,
          proof: profile.proof,
          tone: profile.tone,
          targetCustomers: profile.targetCustomers,
          bookingLink: profile.bookingLink || `${env.publicUrl.replace(/\/$/, "")}/book/${local.bookingToken}`,
        },
      } : {}),
      local: { services: local.services, faq: local.faq, kind: local.category },
      focus: str(body.focus, 200),
    });
    const plan = {
      generatedAt: new Date().toISOString(),
      kind: built.kind,
      focus: str(body.focus, 200),
      items: built.items,
    };
    await withSocialState(db, workspaceId, (social) => {
      social.plan = plan;
    });
    return reply.send({
      plan,
      pillars: built.pillars,
      kind: built.kind,
      note: "Plan generated from your profile and services. Turn any idea into a draft, edit it, then approve before anything publishes.",
    });
  });

  app.patch("/v1/social/plan/:itemId", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const itemId = String((req.params as { itemId?: string }).itemId ?? "");
    let found: SocialPlanItem | null = null;
    const plan = await withSocialState(db, workspaceId, (social) => {
      const item = social.plan.items.find((i) => i.id === itemId);
      if (!item) return null;
      if (typeof body.status === "string" && ["planned", "drafted", "posted", "skipped"].includes(body.status)) {
        item.status = body.status as SocialPlanItem["status"];
      }
      if (typeof body.caption === "string") item.caption = cleanText(body.caption, 2400);
      if (typeof body.idea === "string") item.idea = cleanText(body.idea, 600);
      if (Array.isArray(body.platforms)) {
        const next = body.platforms.map((p) => str(p, 20)).filter((p) => (SOCIAL_PLAN_PLATFORMS as string[]).includes(p));
        if (next.length) item.platforms = next;
      }
      found = normalizePlanItem(item);
      return social.plan;
    });
    if (!found) return reply.status(404).send({ error: "plan_item_not_found" });
    return reply.send({ item: found, plan });
  });

  app.post("/v1/social/plan/:itemId/draft", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const itemId = String((req.params as { itemId?: string }).itemId ?? "");
    const social = (await readSocialState(db, workspaceId)).social;
    const item = social.plan.items.find((i) => i.id === itemId);
    if (!item) return reply.status(404).send({ error: "plan_item_not_found" });
    const platforms = item.platforms.length ? item.platforms : ["instagram"];
    const existingPost = item.postId
      ? await db.socialPost.findFirst({ where: { id: item.postId, workspaceId } })
      : null;
    if (existingPost) {
      return reply.send({
        post: existingPost,
        plan: social.plan,
        note: "This plan item already has a draft. Edit it in the post list before approval.",
      });
    }
    const caption = item.caption.trim() || item.idea.trim();
    if (!caption) return reply.status(409).send({ error: "empty_item", hint: "Add a caption or idea first." });
    const post = await db.socialPost.create({
      data: {
        workspaceId,
        body: caption,
        platforms,
        status: "draft",
        createdBy: "plan",
      },
    });
    const plan = await withSocialState(db, workspaceId, (next) => {
      const target = next.plan.items.find((i) => i.id === itemId);
      if (target) {
        target.status = "drafted";
        target.postId = post.id;
      }
      return next.plan;
    });
    return reply.status(201).send({ post, plan, note: "Draft created from the plan. Submit for approval, then approve before publishing." });
  });

  // -------------------------------------------------------------------------
  // Concept -> launch posts (deterministic, grounded, free)
  // -------------------------------------------------------------------------

  app.post("/v1/social/from-concept", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const projectId = str(body.conceptProjectId ?? body.projectId, 80);
    if (!projectId) return reply.status(400).send({ error: "conceptProjectId required" });
    const project = await db.conceptProject.findFirst({ where: { id: projectId, workspaceId } });
    if (!project) return reply.status(404).send({ error: "concept_not_found" });
    const requested = Array.isArray(body.platforms)
      ? body.platforms.map((p) => str(p, 20)).filter((p): p is "instagram" | "facebook" | "threads" | "tiktok" => ["instagram", "facebook", "threads", "tiktok"].includes(p))
      : (["instagram", "facebook", "tiktok"] as const);
    const platforms = [...new Set(requested)];
    const brief = asJsonObject(project.briefJson);
    const copy = asJsonObject(project.copyJson);
    const bodies = conceptLaunchPosts({
      business: project.business,
      category: project.category,
      city: project.city,
      copy: copy as never,
      brief: {
        email: brief.email as string | null | undefined,
        phone: brief.phone as string | null | undefined,
        website: brief.website as string | null | undefined,
        highlights: brief.highlights,
        services: brief.services,
        notes: brief.notes as string | null | undefined,
      },
    });
    const created = [];
    for (const platform of platforms) {
      const text = bodies[platform];
      if (!text) continue;
      const post = await db.socialPost.create({
        data: {
          workspaceId,
          body: text,
          platforms: [platform],
          status: "draft",
          createdBy: "concept",
          results: { sourceConceptId: project.id, sourceConceptBusiness: project.business, platforms: [platform] } as never,
        },
      });
      created.push(post);
    }
    return reply.status(201).send({
      posts: created,
      source: { id: project.id, business: project.business, highlights: launchHighlights(brief.highlights).length },
      note: "Launch posts drafted from the concept's approved copy only. Review, attach media, submit and approve before publishing.",
    });
  });

  // -------------------------------------------------------------------------
  // Social inbox (DMs, comments, manually logged messages)
  // -------------------------------------------------------------------------

  app.post("/v1/social/inbox", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const text = str(body.text, 2000);
    if (!text) return reply.status(400).send({ error: "text required" });
    const platform = str(body.platform, 30).toLowerCase() || "manual";
    const item: SocialInboxItem = {
      id: `in_${randomUUID().slice(0, 12)}`,
      platform,
      kind: body.kind === "comment" || body.kind === "dm" || body.kind === "mention" ? body.kind : "manual",
      fromName: str(body.fromName, 120) || "Someone",
      handle: str(body.handle, 80) || null,
      text,
      postRef: str(body.postRef, 160) || null,
      permalink: str(body.permalink, 400) || null,
      status: "new",
      replyDraft: null,
      leadId: null,
      source: "manual",
      createdAt: new Date().toISOString(),
    };
    await withSocialState(db, workspaceId, (social) => {
      social.inbox = [item, ...social.inbox].slice(0, 200);
    });
    return reply.status(201).send({ item });
  });

  app.post("/v1/social/inbox/:id/reply-draft", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { social } = await readSocialState(db, workspaceId);
    const item = social.inbox.find((i) => i.id === id);
    if (!item) return reply.status(404).send({ error: "message_not_found" });
    const ctx = await replyContext(db, workspaceId);
    const fallback = deterministicInboxReply({
      business: ctx.business,
      text: item.text,
      phone: ctx.local.phone || ctx.local.whatsapp,
      bookingLink: ctx.bookingUrl,
      services: ctx.services.map((s) => s.name),
      hours: ctx.hoursSummary,
    });
    const facts = ctx.factRows.map((f) => `[${f.kind}] ${f.title}: ${f.body}`).join("\n").slice(0, 3000);
    const system = [
      `You write short, warm replies to social messages for ${ctx.business}.`,
      "Use only the business facts below. Never invent prices, availability, guarantees or policies. If you do not know, invite the person to share details or contact the team.",
      "Under 80 words. No emoji unless the brand already uses them. No hashtags. Return only the reply text.",
      ctx.profile?.tone?.length ? `Brand voice: ${ctx.profile.tone.join(", ")}.` : "",
      ctx.local.phone || ctx.local.whatsapp ? `Phone/WhatsApp: ${ctx.local.whatsapp || ctx.local.phone}.` : "",
      `Online booking: ${ctx.bookingUrl}.`,
      ctx.hoursSummary ? `Hours: ${ctx.hoursSummary}.` : "",
      ctx.services.length ? `Services: ${ctx.services.map((s) => `${s.name}${s.price ? ` (${s.price})` : ""}`).join(", ")}.` : "",
      facts ? `Facts:\n${facts}` : "",
    ].filter(Boolean).join("\n");
    const user = `Platform: ${item.platform}\nMessage type: ${item.kind}\nFrom: ${item.fromName}${item.handle ? ` (@${item.handle})` : ""}\nMessage: ${item.text}`;
    const draft = await draftReplyText({ system, user, fallback });
    let updated: SocialInboxItem | null = null;
    await withSocialState(db, workspaceId, (next) => {
      const target = next.inbox.find((i) => i.id === id);
      if (target) {
        target.replyDraft = draft.text;
        target.status = "drafted";
        updated = target;
      }
    });
    return reply.send({
      item: updated,
      reply: draft.text,
      provider: draft.provider,
      model: draft.model,
      note: "Draft saved. Copy it into the platform or mark the message done after replying. Nothing is sent automatically.",
    });
  });

  app.patch("/v1/social/inbox/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    let updated: SocialInboxItem | null = null;
    await withSocialState(db, workspaceId, (social) => {
      const item = social.inbox.find((i) => i.id === id);
      if (!item) return;
      if (typeof body.status === "string" && ["new", "drafted", "done", "ignored"].includes(body.status)) {
        item.status = body.status as SocialInboxItem["status"];
      }
      if (typeof body.replyDraft === "string") item.replyDraft = cleanText(body.replyDraft, 3000);
      updated = { ...item };
    });
    if (!updated) return reply.status(404).send({ error: "message_not_found" });
    return reply.send({ item: updated });
  });

  app.post("/v1/social/inbox/:id/to-lead", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { social } = await readSocialState(db, workspaceId);
    const item = social.inbox.find((i) => i.id === id);
    if (!item) return reply.status(404).send({ error: "message_not_found" });
    if (item.leadId) {
      const existing = await db.deskLead.findFirst({ where: { id: item.leadId, workspaceId } });
      if (existing) return reply.send({ item, lead: existing, updatedExisting: true, note: "Already linked to a lead." });
    }
    const handle = item.handle ? `@${item.handle.replace(/^@/, "")}` : "";
    const lead = await db.deskLead.create({
      data: {
        workspaceId,
        business: item.fromName || handle || `Social lead (${item.platform})`,
        category: null,
        area: null,
        source: `Social: ${item.platform}`,
        stage: "Replied",
        contactName: item.fromName,
        notes: `Social ${item.kind} on ${item.platform}${handle ? ` from ${handle}` : ""}: ${item.text}${item.permalink ? `\n${item.permalink}` : ""}`,
        qualificationJson: { social: { inboxId: item.id, platform: item.platform, kind: item.kind, handle: item.handle ?? null } } as never,
      },
    });
    await withSocialState(db, workspaceId, (next) => {
      const target = next.inbox.find((i) => i.id === id);
      if (target) target.leadId = lead.id;
    });
    return reply.status(201).send({ item: { ...item, leadId: lead.id }, lead, updatedExisting: false, note: "Lead created in Leads with the conversation history in notes." });
  });

  // -------------------------------------------------------------------------
  // Reviews assistant
  // -------------------------------------------------------------------------

  app.post("/v1/social/reviews", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const text = str(body.text, 3000);
    if (!text) return reply.status(400).send({ error: "text required" });
    const review: ReviewItem = {
      id: `rev_${randomUUID().slice(0, 12)}`,
      platform: str(body.platform, 30).toLowerCase() || "google",
      author: str(body.author, 120) || "Customer",
      rating: Math.max(1, Math.min(5, Math.round(Number(body.rating) || 5))),
      text,
      reviewedAt: /^\d{4}-\d{2}-\d{2}$/.test(str(body.reviewedAt, 10)) ? str(body.reviewedAt, 10) : new Date().toISOString().slice(0, 10),
      status: "new",
      replyDraft: null,
      createdAt: new Date().toISOString(),
    };
    await withSocialState(db, workspaceId, (social) => {
      social.reviews = [review, ...social.reviews].slice(0, 200);
    });
    return reply.status(201).send({ review });
  });

  app.patch("/v1/social/reviews/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    let updated: ReviewItem | null = null;
    await withSocialState(db, workspaceId, (social) => {
      const review = social.reviews.find((r) => r.id === id);
      if (!review) return;
      if (typeof body.status === "string" && ["new", "drafted", "replied", "ignored"].includes(body.status)) {
        review.status = body.status as ReviewItem["status"];
      }
      if (typeof body.replyDraft === "string") review.replyDraft = cleanText(body.replyDraft, 2000);
      updated = { ...review };
    });
    if (!updated) return reply.status(404).send({ error: "review_not_found" });
    return reply.send({ review: updated });
  });

  app.post("/v1/social/reviews/:id/reply-draft", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { social } = await readSocialState(db, workspaceId);
    const review = social.reviews.find((r) => r.id === id);
    if (!review) return reply.status(404).send({ error: "review_not_found" });
    const ctx = await replyContext(db, workspaceId);
    const fallback = deterministicReviewReply({
      business: ctx.business,
      author: review.author,
      rating: review.rating,
      text: review.text,
      phone: ctx.local.whatsapp || ctx.local.phone,
      email: ctx.local.email,
    });
    const system = [
      `You write a short public reply to a customer review for ${ctx.business}.`,
      "Be human, specific and calm. Never invent facts, compensation, discounts or policies. Never argue or blame the customer.",
      review.rating >= 4 ? "Thank them warmly and mention one specific thing from their review." : "Acknowledge the experience, apologise briefly, and invite them to contact the business privately to put it right.",
      "Under 80 words. No emoji unless the business voice uses them. Return only the reply text.",
      ctx.local.whatsapp || ctx.local.phone ? `Contact: ${ctx.local.whatsapp || ctx.local.phone}.` : "",
      ctx.local.email ? `Email: ${ctx.local.email}.` : "",
    ].filter(Boolean).join("\n");
    const user = `Platform: ${review.platform}\nRating: ${review.rating}/5\nReviewer: ${review.author}\nReview: ${review.text}`;
    const draft = await draftReplyText({ system, user, fallback, maxTokens: 220 });
    let updated: ReviewItem | null = null;
    await withSocialState(db, workspaceId, (next) => {
      const target = next.reviews.find((r) => r.id === id);
      if (target) {
        target.replyDraft = draft.text;
        target.status = "drafted";
        updated = { ...target };
      }
    });
    return reply.send({ review: updated, reply: draft.text, provider: draft.provider, model: draft.model, note: "Draft saved. Post it yourself on the review platform, then mark it replied." });
  });

  app.post("/v1/social/review-requests", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const customerName = str(body.customerName ?? body.name, 120);
    const contact = str(body.contact, 160);
    if (!customerName) return reply.status(400).send({ error: "customerName required" });
    const { local } = await readSocialState(db, workspaceId);
    const business = local.displayName || "us";
    const message = buildReviewRequestBody({
      customerName,
      business,
      service: str(body.service, 120) || null,
      reviewLink: local.reviewLink,
      template: str(body.template, 1200) || null,
    });
    const channel = body.channel === "email" ? "email" : "whatsapp";
    const request: ReviewRequest = {
      id: `rr_${randomUUID().slice(0, 12)}`,
      customerName,
      contact,
      channel,
      service: str(body.service, 120) || null,
      message,
      status: "draft",
      createdAt: new Date().toISOString(),
      sentAt: null,
    };
    await withSocialState(db, workspaceId, (social) => {
      social.reviewRequests = [request, ...social.reviewRequests].slice(0, 200);
    });
    const links: Array<{ label: string; href: string }> = [];
    if (channel === "email" && contact && emailLooksValid(contact)) {
      links.push({ label: "Email", href: `mailto:${contact}?subject=${encodeURIComponent(`How was your visit to ${business}?`)}&body=${encodeURIComponent(message)}` });
    }
    const wa = whatsappNumber(contact);
    if (wa) links.push({ label: "WhatsApp", href: `https://wa.me/${wa}?text=${encodeURIComponent(message)}` });
    const sms = phoneDigits(contact);
    if (sms) links.push({ label: "SMS", href: `sms:${sms}?body=${encodeURIComponent(message)}` });
    return reply.status(201).send({
      request,
      links,
      warning: local.reviewLink ? null : "Add your Google or Facebook review link in Front Desk so the message includes the real link.",
      note: "Nothing was sent. Send it yourself with the links above, then mark it sent.",
    });
  });

  app.patch("/v1/social/review-requests/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    let updated: ReviewRequest | null = null;
    await withSocialState(db, workspaceId, (social) => {
      const request = social.reviewRequests.find((r) => r.id === id);
      if (!request) return;
      if (typeof body.status === "string" && ["draft", "sent", "done"].includes(body.status)) {
        request.status = body.status as ReviewRequest["status"];
        if (body.status === "sent" && !request.sentAt) request.sentAt = new Date().toISOString();
      }
      updated = { ...request };
    });
    if (!updated) return reply.status(404).send({ error: "review_request_not_found" });
    return reply.send({ request: updated });
  });

  // -------------------------------------------------------------------------
  // Ads planner (budget guardrails, paused Meta shell)
  // -------------------------------------------------------------------------

  app.patch("/v1/social/ads/settings", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const ads = await withSocialState(db, workspaceId, (social) => {
      const next = { ...social.ads };
      if (typeof body.currency === "string" && body.currency.trim()) next.currency = cleanText(body.currency, 8).toUpperCase();
      if (Number.isFinite(Number(body.maxDailyBudget))) next.maxDailyBudget = Math.max(0, Math.round(Number(body.maxDailyBudget)));
      if (Number.isFinite(Number(body.maxMonthlyBudget))) next.maxMonthlyBudget = Math.max(0, Math.round(Number(body.maxMonthlyBudget)));
      if (typeof body.metaAdAccountId === "string") next.metaAdAccountId = cleanText(body.metaAdAccountId, 80);
      social.ads = normaliseAdsState(next);
      return social.ads;
    });
    return reply.send({ ads, note: "Guardrail saved. Active campaigns must fit inside these caps before they can be marked ready or pushed." });
  });

  app.post("/v1/social/ads", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const { social } = await readSocialState(db, workspaceId);
    const state = social.ads;
    const audienceRaw = asJsonObject(body.audience);
    const creativeRaw = asJsonObject(body.creative);
    let creativeBody = cleanText(creativeRaw.body ?? body.creativeBody, 1200);
    let mediaUrl = cleanText(creativeRaw.mediaUrl ?? body.mediaUrl, 800) || null;
    const postId = cleanText(creativeRaw.postId ?? body.postId, 80) || null;
    if (postId) {
      const post = await db.socialPost.findFirst({ where: { id: postId, workspaceId } });
      if (post) {
        creativeBody = creativeBody || post.body.slice(0, 600);
        mediaUrl = mediaUrl || post.mediaUrl || null;
      }
    }
    const name = cleanText(body.name, 140) || `${state.currency} campaign`;
    const dailyBudget = Math.round(Number(body.dailyBudget ?? body.budget) || 0);
    if (dailyBudget <= 0) return reply.status(400).send({ error: "daily_budget_required", hint: "Enter a daily budget greater than zero." });
    const durationDays = Math.max(1, Math.min(365, Math.round(Number(body.durationDays ?? 7) || 7)));
    const currency = cleanText(body.currency, 8).toUpperCase() || state.currency;
    const platformRaw = cleanText(body.platform, 20).toLowerCase();
    const platform = (["facebook", "instagram", "meta", "tiktok"].includes(platformRaw) ? platformRaw : "meta") as AdCampaign["platform"];
    const objectiveRaw = cleanText(body.objective, 40).toLowerCase();
    const objective = AD_OBJECTIVES.some((o) => o.key === objectiveRaw) ? objectiveRaw : "awareness";
    const check = checkAdBudget(state, { dailyBudget, durationDays, currency });
    if (!check.ok) return reply.status(422).send({ error: check.error, hint: check.hint });
    const now = new Date().toISOString();
    const campaign: AdCampaign = {
      id: `ad_${randomUUID().slice(0, 12)}`,
      name,
      platform,
      objective,
      dailyBudget,
      currency,
      durationDays,
      audience: {
        location: cleanText(audienceRaw.location ?? body.location, 140),
        ageMin: Math.max(13, Math.min(65, Math.round(Number(audienceRaw.ageMin ?? body.ageMin) || 21))),
        ageMax: Math.max(13, Math.min(65, Math.round(Number(audienceRaw.ageMax ?? body.ageMax) || 55))),
        interests: Array.isArray(audienceRaw.interests)
          ? audienceRaw.interests.map((i) => cleanText(i, 80)).filter(Boolean).slice(0, 12)
          : cleanText(body.interests, 300).split(",").map((i) => i.trim()).filter(Boolean).slice(0, 12),
        radiusKm: audienceRaw.radiusKm != null || body.radiusKm != null ? Math.max(1, Math.min(80, Math.round(Number(audienceRaw.radiusKm ?? body.radiusKm) || 10))) : null,
      },
      creative: { postId, body: creativeBody, mediaUrl },
      status: "draft",
      createdAt: now,
      updatedAt: now,
      externalId: null,
      notes: null,
    };
    await withSocialState(db, workspaceId, (next) => {
      next.ads.campaigns = [campaign, ...next.ads.campaigns].slice(0, 80);
    });
    return reply.status(201).send({
      campaign,
      ads: (await readSocialState(db, workspaceId)).social.ads,
      note: "Saved as a draft. Mark it ready only when the creative, audience and budget are final. It will still be pushed PAUSED - never live.",
    });
  });

  app.patch("/v1/social/ads/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { social } = await readSocialState(db, workspaceId);
    const current = social.ads.campaigns.find((c) => c.id === id);
    if (!current) return reply.status(404).send({ error: "campaign_not_found" });
    const candidate: AdCampaign = {
      ...current,
      ...(typeof body.name === "string" && body.name.trim() ? { name: cleanText(body.name, 140) } : {}),
      ...(typeof body.objective === "string" && AD_OBJECTIVES.some((o) => o.key === body.objective) ? { objective: body.objective } : {}),
      ...(Number.isFinite(Number(body.dailyBudget)) ? { dailyBudget: Math.max(0, Math.round(Number(body.dailyBudget))) } : {}),
      ...(Number.isFinite(Number(body.durationDays)) ? { durationDays: Math.max(1, Math.min(365, Math.round(Number(body.durationDays)))) } : {}),
      ...(typeof body.notes === "string" ? { notes: cleanText(body.notes, 600) } : {}),
      updatedAt: new Date().toISOString(),
    };
    const nextStatus = typeof body.status === "string" && ["draft", "ready", "pushed_paused", "archived"].includes(body.status)
      ? (body.status as AdCampaign["status"])
      : candidate.status;
    if (nextStatus === "ready" || nextStatus === "pushed_paused") {
      const check = checkAdBudget(social.ads, candidate, { excludeId: candidate.id });
      if (!check.ok) return reply.status(422).send({ error: check.error, hint: check.hint });
    }
    candidate.status = nextStatus;
    let updated = candidate;
    await withSocialState(db, workspaceId, (next) => {
      next.ads.campaigns = next.ads.campaigns.map((c) => (c.id === id ? candidate : c));
      updated = candidate;
    });
    return reply.send({ campaign: updated, ads: (await readSocialState(db, workspaceId)).social.ads });
  });

  app.post("/v1/social/ads/:id/push", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { social } = await readSocialState(db, workspaceId);
    const campaign = social.ads.campaigns.find((c) => c.id === id);
    if (!campaign) return reply.status(404).send({ error: "campaign_not_found" });
    if (campaign.status !== "ready") {
      return reply.status(409).send({ error: "campaign_not_ready", hint: "Mark the campaign ready after checking its budget and creative." });
    }
    const check = checkAdBudget(social.ads, campaign, { excludeId: campaign.id });
    if (!check.ok) return reply.status(422).send({ error: check.error, hint: check.hint });
    if (campaign.platform === "tiktok") {
      return reply.status(409).send({
        error: "tiktok_push_not_supported",
        hint: "Use the plan in TikTok Ads Manager. TikTok Ads API needs its own developer app and ad account access; nothing was pushed and nothing is spending.",
      });
    }
    const accountIdRaw = social.ads.metaAdAccountId.trim();
    if (!accountIdRaw) {
      return reply.status(409).send({ error: "meta_ad_account_missing", hint: "Add your Meta ad account ID (act_...) in Ads Guardrails. Use your own ad account and payment method." });
    }
    const accountId = /^act_\d+$/.test(accountIdRaw) ? accountIdRaw : `act_${accountIdRaw.replace(/[^\d]/g, "")}`;
    const fb = await db.socialAccount.findFirst({ where: { workspaceId, platform: "facebook", status: "connected" }, orderBy: { updatedAt: "desc" } });
    if (!fb?.accessToken) {
      return reply.status(409).send({ error: "facebook_not_connected", hint: "Connect a Facebook Page first so Desk can use a business token." });
    }
    let token = "";
    try {
      token = secretBox.open(fb.accessToken);
    } catch {
      return reply.status(409).send({ error: "facebook_token_unreadable", hint: "Reconnect the Facebook account." });
    }
    const objectiveMap: Record<string, string> = {
      awareness: "OUTCOME_AWARENESS",
      traffic: "OUTCOME_TRAFFIC",
      engagement: "OUTCOME_ENGAGEMENT",
      leads: "OUTCOME_LEADS",
    };
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${accountId}/campaigns`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          name: campaign.name.slice(0, 120),
          objective: objectiveMap[campaign.objective] ?? "OUTCOME_AWARENESS",
          status: "PAUSED",
          special_ad_categories: [],
        }),
        signal: AbortSignal.timeout(20000),
      });
      const json = (await res.json().catch(() => null)) as { id?: string; error?: { message?: string } } | null;
      if (!res.ok || !json?.id) {
        throw new Error(json?.error?.message || `meta_ads_${res.status}`);
      }
      const updatedCampaign: AdCampaign = {
        ...campaign,
        status: "pushed_paused",
        externalId: json.id,
        updatedAt: new Date().toISOString(),
        notes: [
          campaign.notes,
          "Campaign shell created PAUSED in Meta Ads Manager. Add ad set, creative and budget caps there, review, then activate yourself. Desk never activates ads or stores ad payment details.",
        ].filter(Boolean).join(" ").slice(0, 600),
      };
      await withSocialState(db, workspaceId, (next) => {
        next.ads.campaigns = next.ads.campaigns.map((c) => (c.id === id ? updatedCampaign : c));
      });
      return reply.send({
        campaign: updatedCampaign,
        note: "Paused campaign shell created in your own Meta ad account. Nothing is spending; activate only after reviewing in Ads Manager.",
      });
    } catch (error) {
      return reply.status(502).send({
        error: "meta_push_failed",
        message: String((error as Error)?.message ?? error).slice(0, 240),
        hint: "Check the ad account ID, token permissions (ads_management) and that the app has access to the ad account.",
      });
    }
  });

  // -------------------------------------------------------------------------
  // Webhooks: Meta (comments + DMs) and TikTok
  // -------------------------------------------------------------------------

  app.get("/webhooks/social/meta", async (req, reply) => {
    const q = queryOf(req);
    const mode = String(q["hub.mode"] ?? "");
    const token = String(q["hub.verify_token"] ?? "");
    const challenge = String(q["hub.challenge"] ?? "");
    if (mode === "subscribe" && env.metaWebhookVerifyToken && token === env.metaWebhookVerifyToken) {
      return reply.type("text/plain").send(challenge);
    }
    return reply.status(403).type("text/plain").send("Forbidden");
  });

  app.post("/webhooks/social/meta", async (req, reply) => {
    const rawBody = String((req as unknown as { rawBody?: string }).rawBody ?? "");
    const signature = String(req.headers["x-hub-signature-256"] ?? "");
    if (!env.metaAppSecret || !signature.startsWith("sha256=")) {
      return reply.status(401).send({ error: "invalid_signature" });
    }
    const expected = `sha256=${createHmac("sha256", env.metaAppSecret).update(rawBody).digest("hex")}`;
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return reply.status(401).send({ error: "invalid_signature" });
    let payload: Json = {};
    try {
      payload = asJsonObject(JSON.parse(rawBody || "{}"));
    } catch {
      return reply.status(400).send({ error: "invalid_json" });
    }
    const events = normaliseMetaPayload(payload);
    let stored = 0;
    for (const event of events) {
      const account = await resolveEventAccount(db, event);
      if (!account) continue;
      const item: SocialInboxItem = {
        id: hashId("meta_evt", `${account.platform}:${event.eventId}`),
        platform: account.platform,
        kind: event.kind,
        fromName: event.fromName,
        handle: event.handle ?? null,
        text: event.text,
        postRef: event.postRef ?? null,
        permalink: event.permalink ?? null,
        status: "new",
        replyDraft: null,
        leadId: null,
        source: "webhook",
        createdAt: new Date().toISOString(),
      };
      const result = await appendInboxItem(db, account.workspaceId, item);
      if (result.added) stored += 1;
    }
    return reply.send({ received: true, stored });
  });

  app.post("/webhooks/social/tiktok", async (req, reply) => {
    const rawBody = String((req as unknown as { rawBody?: string }).rawBody ?? "");
    const header = String(req.headers["tiktok-signature"] ?? "");
    if (!env.tiktokClientSecret) return reply.status(503).send({ error: "webhook_not_configured" });
    const parts = Object.fromEntries(header.split(",").map((part) => part.split("=") as [string, string]));
    const timestamp = parts.t ?? "";
    const sig = parts.s ?? "";
    if (!timestamp || !sig) return reply.status(401).send({ error: "invalid_signature" });
    const expected = createHmac("sha256", env.tiktokClientSecret).update(`${timestamp}.${rawBody}`).digest("hex");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return reply.status(401).send({ error: "invalid_signature" });
    let payload: Json = {};
    try {
      payload = asJsonObject(JSON.parse(rawBody || "{}"));
    } catch {
      return reply.status(400).send({ error: "invalid_json" });
    }
    const events = Array.isArray(payload.events) ? payload.events.map(asJsonObject) : [payload];
    let stored = 0;
    for (const event of events) {
      const openId = cleanText(event.user_openid ?? event.open_id ?? event.from_user_openid, 120);
      const text = cleanText(event.text ?? event.comment ?? event.message ?? asJsonObject(event.content).text, 2000);
      if (!openId || !text) continue;
      const account = await db.socialAccount.findFirst({ where: { platform: "tiktok", externalId: openId }, select: { workspaceId: true, platform: true } }).catch(() => null);
      if (!account) continue;
      const eventKey = cleanText(event.event_id ?? event.comment_id ?? event.id, 160) || hashId("tiktok", `${openId}:${text}:${cleanText(event.create_time, 40)}`);
      const item: SocialInboxItem = {
        id: hashId("tiktok_evt", eventKey),
        platform: "tiktok",
        kind: /comment/i.test(cleanText(event.event, 80)) ? "comment" : "dm",
        fromName: cleanText(event.username ?? event.from_username, 120) || openId,
        handle: cleanText(event.username, 80) || null,
        text,
        postRef: cleanText(event.video_id ?? event.item_id, 160) || null,
        permalink: null,
        status: "new",
        replyDraft: null,
        leadId: null,
        source: "webhook",
        createdAt: new Date().toISOString(),
      };
      const result = await appendInboxItem(db, account.workspaceId, item);
      if (result.added) stored += 1;
    }
    return reply.send({ received: true, stored });
  });
}

export type { OAuthPlatform };
