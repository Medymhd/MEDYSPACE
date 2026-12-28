import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { constantTimeEqual } from "@app/security";
import { env } from "../env.js";
import { secretBox } from "../secrets.js";
import { publishTo } from "../social/meta.js";
import { draftSocialPost } from "../social/draft.js";
import { loadProfile } from "../agents/profile.js";
import { recordGrowthEvent } from "../growth/events.js";

const PLATFORMS = new Set(["instagram", "facebook", "threads", "tiktok"]);
const EDITABLE = new Set(["draft", "pending_approval", "scheduled", "failed"]);

/** Simple in-process cap: 30 drafts per workspace per hour. */
const draftUsage = new Map<string, { count: number; resetAt: number }>();
function draftsLimited(workspaceId: string): boolean {
  const now = Date.now();
  const entry = draftUsage.get(workspaceId);
  if (!entry || entry.resetAt < now) {
    draftUsage.set(workspaceId, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return false;
  }
  entry.count += 1;
  return entry.count > 30;
}

function bodyOf(req: FastifyRequest): Record<string, unknown> {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}

function workspaceOf(req: FastifyRequest, body: Record<string, unknown>): string {
  const query = (req.query ?? {}) as Record<string, unknown>;
  if (typeof query.workspaceId === "string") return query.workspaceId;
  if (typeof body.workspaceId === "string") return body.workspaceId;
  return "";
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function platformsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string" && PLATFORMS.has(item)))];
}

function accountView(row: Record<string, unknown>) {
  const { accessToken, ...rest } = row;
  return { ...rest, connected: Boolean(accessToken) };
}

/** Publishes one post to every requested platform and records per-platform outcomes. */
async function publishPost(db: PrismaClient, post: Record<string, any>): Promise<Record<string, any>> {
  const results: Record<string, { ok: boolean; id?: string; error?: string }> = {};
  const platforms: string[] = Array.isArray(post.platforms) ? post.platforms : [];

  for (const platform of platforms) {
    const account = await db.socialAccount.findFirst({
      where: { workspaceId: post.workspaceId, platform, status: "connected" },
      orderBy: { updatedAt: "desc" },
    });
    if (!account?.accessToken) {
      results[platform] = { ok: false, error: "channel_not_connected" };
      continue;
    }
    const token = (() => {
      try {
        return secretBox.open(account.accessToken);
      } catch {
        return null;
      }
    })();
    if (!token || !account.externalId) {
      results[platform] = { ok: false, error: "token_unreadable" };
      continue;
    }
    try {
      const sent = await publishTo(
        { platform, externalId: account.externalId, accessToken: token },
        { body: post.body, mediaUrl: post.mediaUrl }
      );
      results[platform] = { ok: true, id: sent.id };
    } catch (error) {
      results[platform] = { ok: false, error: String((error as Error).message ?? error) };
    }
  }

  const anyOk = Object.values(results).some((entry) => entry.ok);
  const updated = await db.socialPost.update({
    where: { id: post.id },
    data: {
      results,
      status: anyOk ? "published" : "failed",
      ...(anyOk ? { publishedAt: new Date() } : {}),
    },
  });
  if (anyOk && post.workspaceId) {
    const succeeded = Object.entries(results).filter(([, value]) => value.ok).map(([platform]) => platform);
    void recordGrowthEvent(db, String(post.workspaceId), {
      type: "post_published",
      source: succeeded.join(",") || "social",
      medium: "social",
      path: "/social",
      metadata: { postId: post.id, platforms: succeeded },
    });
  }
  return updated;
}

export function socialRoutes(app: FastifyInstance, db: PrismaClient): void {
  // ── drafting ──────────────────────────────────────────────────────────
  /** Writes one post from workspace memory. The model never sees the internet. */
  app.post("/v1/social/draft", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const brief = text(body.brief);
    const platform = text(body.platform) || "instagram";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!brief) return reply.status(400).send({ error: "brief required" });
    if (!PLATFORMS.has(platform)) return reply.status(400).send({ error: "unsupported_platform" });
    if (draftsLimited(workspaceId)) return reply.status(429).send({ error: "draft_limit", hint: "30 drafts per hour" });

    const facts = await db.workspaceFact.findMany({
      where: { workspaceId, active: true },
      select: { kind: true, title: true, body: true },
    });
    const profile = await loadProfile(db, workspaceId).catch(() => null);
    const hasProfileContext = Boolean(
      profile && (profile.description.trim() || profile.whatWeSell.length || profile.offers.length || profile.proof.length || profile.tone.length || (profile.companyName && profile.companyName !== "Your company")),
    );
    if (facts.length === 0 && !hasProfileContext) {
      return reply.status(409).send({
        error: "context_empty",
        hint: "Add your business profile in Brand (or load Memory facts) so drafts are grounded in your own services and voice.",
      });
    }

    try {
      const draft = await draftSocialPost({
        facts,
        brief,
        platform,
        ...(profile
          ? {
              profile: {
                companyName: profile.companyName,
                description: profile.description,
                whatWeSell: profile.whatWeSell,
                valueProps: profile.valueProps,
                offers: profile.offers,
                proof: profile.proof,
                bannedClaims: profile.bannedClaims,
                tone: profile.tone,
                targetCustomers: profile.targetCustomers,
                bookingLink: profile.bookingLink,
              },
            }
          : {}),
        ...(text(body.mediaDescription) ? { mediaDescription: text(body.mediaDescription) } : {}),
        ...(text(body.cta) ? { cta: text(body.cta) } : {}),
      });
      return reply.send(draft);
    } catch (error) {
      const message = String((error as Error).message ?? error);
      if (message === "no_llm_configured") {
        return reply.status(503).send({ error: "no_llm_configured", hint: "Add a free Groq, Gemini or OpenRouter key in Settings (BYOK) or on the API." });
      }
      return reply.status(502).send({ error: "draft_failed", message });
    }
  });

  app.get("/v1/social/accounts", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.socialAccount.findMany({ where: { workspaceId }, orderBy: { platform: "asc" } });
    return reply.send({ accounts: rows.map((row) => accountView(row as unknown as Record<string, unknown>)) });
  });

  app.post("/v1/social/accounts", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const platform = text(body.platform);
    const externalId = text(body.externalId);
    const accessToken = text(body.accessToken);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!PLATFORMS.has(platform)) return reply.status(400).send({ error: "unsupported_platform" });
    if (!externalId || !accessToken) return reply.status(400).send({ error: "externalId and accessToken required" });

    const handle = text(body.handle) || null;
    const sealed = secretBox.seal(accessToken).sealed;
    const existing = await db.socialAccount.findFirst({ where: { workspaceId, platform, handle } });
    const row = existing
      ? await db.socialAccount.update({
          where: { id: existing.id },
          data: { externalId, accessToken: sealed, status: "connected" },
        })
      : await db.socialAccount.create({
          data: {
            workspaceId,
            platform,
            handle,
            externalId,
            accessToken: sealed,
            status: "connected",
          },
        });
    return reply.status(201).send({ account: accountView(row as unknown as Record<string, unknown>) });
  });

  app.patch("/v1/social/accounts/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const id = (req.params as { id?: string }).id ?? "";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const row = await db.socialAccount.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "account not found" });

    const data: Record<string, unknown> = {};
    if (typeof body.accessToken === "string" && body.accessToken) {
      data.accessToken = secretBox.seal(body.accessToken).sealed;
      data.status = "connected";
    }
    if (typeof body.externalId === "string") data.externalId = body.externalId;
    if (typeof body.handle === "string") data.handle = body.handle;
    if (body.status === "disconnected" || body.status === "connected" || body.status === "expired") {
      data.status = body.status;
    }
    if (Object.keys(data).length === 0) return reply.status(400).send({ error: "nothing to update" });

    const updated = await db.socialAccount.update({ where: { id }, data });
    return reply.send({ account: accountView(updated as unknown as Record<string, unknown>) });
  });

  // ── posts ─────────────────────────────────────────────────────────────
  app.delete("/v1/social/accounts/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const id = String((req.params as { id?: string }).id ?? "");
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const row = await db.socialAccount.findFirst({ where: { id, workspaceId }, select: { id: true } });
    if (!row) return reply.status(404).send({ error: "account not found" });
    await db.socialAccount.delete({ where: { id: row.id } });
    return reply.send({ ok: true });
  });

  app.get("/v1/social/posts", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.socialPost.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return reply.send({ posts: rows });
  });

  app.post("/v1/social/posts", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const text_ = text(body.body);
    const platforms = platformsOf(body.platforms);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!text_) return reply.status(400).send({ error: "body required" });
    if (platforms.length === 0) return reply.status(400).send({ error: "select at least one platform" });

    const scheduledAt = typeof body.scheduledAt === "string" ? new Date(body.scheduledAt) : null;
    const post = await db.socialPost.create({
      data: {
        workspaceId,
        body: text_,
        mediaUrl: text(body.mediaUrl) || null,
        platforms,
        scheduledAt: scheduledAt && !Number.isNaN(scheduledAt.getTime()) ? scheduledAt : null,
        createdBy: "human",
      },
    });
    return reply.status(201).send({ post });
  });

  app.patch("/v1/social/posts/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const id = (req.params as { id?: string }).id ?? "";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const row = await db.socialPost.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "post not found" });
    if (!EDITABLE.has(row.status)) return reply.status(409).send({ error: "post_locked", status: row.status });

    const data: Record<string, unknown> = {};
    if (typeof body.body === "string" && body.body.trim()) data.body = body.body.trim();
    if (Array.isArray(body.platforms)) {
      const platforms = platformsOf(body.platforms);
      if (platforms.length) data.platforms = platforms;
    }
    if ("mediaUrl" in body) data.mediaUrl = text(body.mediaUrl) || null;
    if ("scheduledAt" in body) {
      const when = typeof body.scheduledAt === "string" ? new Date(body.scheduledAt) : null;
      data.scheduledAt = when && !Number.isNaN(when.getTime()) ? when : null;
    }
    if (Object.keys(data).length === 0) return reply.status(400).send({ error: "nothing to update" });

    const updated = await db.socialPost.update({ where: { id }, data });
    return reply.send({ post: updated });
  });

  app.post("/v1/social/posts/:id/submit", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const id = (req.params as { id?: string }).id ?? "";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const row = await db.socialPost.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "post not found" });
    if (row.status !== "draft") return reply.status(409).send({ error: "not_draft", status: row.status });
    const updated = await db.socialPost.update({ where: { id }, data: { status: "pending_approval" } });
    return reply.send({ post: updated });
  });

  app.post("/v1/social/posts/:id/approve", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const id = (req.params as { id?: string }).id ?? "";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const row = await db.socialPost.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "post not found" });
    if (row.status === "published") return reply.status(409).send({ error: "already_published" });

    const scheduled = row.scheduledAt && row.scheduledAt.getTime() > Date.now();
    const updated = await db.socialPost.update({
      where: { id },
      data: {
        status: scheduled ? "scheduled" : "approved",
        approvedAt: new Date(),
        approvedBy: "human",
      },
    });
    return reply.send({ post: updated });
  });

  app.post("/v1/social/posts/:id/publish", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const id = (req.params as { id?: string }).id ?? "";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const row = await db.socialPost.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "post not found" });
    if (!["approved", "scheduled", "failed"].includes(row.status)) {
      return reply.status(409).send({ error: "not_approved", status: row.status });
    }
    const published = await publishPost(db, row as unknown as Record<string, any>);
    return reply.send({ post: published });
  });

  // ── scheduler ─────────────────────────────────────────────────────────
  /** Called by the Cloudflare Worker cron with a shared secret. Not user-facing. */
  app.post("/v1/social/publish-due", async (req, reply) => {
    if (!env.cronSecret) return reply.status(404).send({ error: "not_found" });
    const provided = req.headers["x-cron-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.cronSecret)) {
      return reply.status(401).send({ error: "unauthorized" });
    }

    const due = await db.socialPost.findMany({
      where: { status: "scheduled", scheduledAt: { lte: new Date() } },
      orderBy: { scheduledAt: "asc" },
      take: 25,
    });

    const outcomes: Array<{ id: string; status: string }> = [];
    for (const post of due) {
      const result = await publishPost(db, post as unknown as Record<string, any>);
      outcomes.push({ id: result.id, status: result.status });
    }
    return reply.send({ due: due.length, published: outcomes.filter((o) => o.status === "published").length, outcomes });
  });
}
