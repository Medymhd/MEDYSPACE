import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { deflateSync } from "node:zlib";
import Fastify from "fastify";
import type { PrismaClient } from "@prisma/client";


function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buffer) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}
function makePngBase64(): string {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.from([0, 200, 100, 50, 200, 100, 50, 0, 200, 100, 50, 200, 100, 50]);
  return Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0))]).toString("base64");
}

function fakeSocialDb() {
  const state = {
    policy: {
      local: {
        displayName: "Tidy Touch Salon",
        phone: "+254700000001",
        whatsapp: "0700000001",
        email: "hello@tidytouch.co.ke",
        address: "Westlands, Nairobi",
        reviewLink: "https://g.page/r/tidytouch/review",
        bookingToken: "booking_token_12345",
        services: [
          { id: "svc_1", name: "Haircut & styling", description: "Wash, cut, finish", price: "KES 1,500", durationMinutes: 45, kind: "service", active: true, cycleDays: 28, depositPct: 0 },
        ],
        faq: [{ id: "f1", q: "Do I need to book?", a: "Yes, booking online is fastest." }],
      },
    } as Record<string, any>,
    media: [] as Array<Record<string, any>>,
    posts: [] as Array<Record<string, any>>,
    accounts: [
      { id: "sa_1", workspaceId: "ws1", platform: "facebook", externalId: "page_1", handle: "Tidy Touch", status: "connected", accessToken: "sealed", updatedAt: new Date(), createdAt: new Date() },
    ] as Array<Record<string, any>>,
    leads: [] as Array<Record<string, any>>,
  };
  const concept = {
    id: "p1", workspaceId: "ws1", business: "Vimak Dental", category: "dental", city: "Westlands", title: "Vimak Dental - gentle care", status: "approved",
    copyJson: {
      eyebrow: "Dental care", headline: "Gentle dentistry", headlineAccent: "clearly explained",
      subheadline: "A calm clinic for families.", primaryCta: "Book a visit", secondaryCta: "Explore services",
      statementTitle: "About", statementBody: "Calm care.", servicesTitle: "Services", servicesIntro: "How we help",
      services: [{ title: "Check-ups", body: "Routine care" }, { title: "Whitening", body: "Gentle whitening" }, { title: "Implants", body: "Restorative care" }],
      approachTitle: "How it works", approachIntro: "Simple steps", approach: [{ title: "Talk", body: "Listen" }, { title: "Plan", body: "Clear plan" }, { title: "Care", body: "Treatment" }],
      closingTitle: "Book", closingBody: "Ready when you are.",
    },
    briefJson: { business: "Vimak Dental", email: "hello@vimak.co.ke", phone: "+254700000001", website: "https://vimak.co.ke", highlights: ["12 years | serving Westlands families"], services: ["Check-ups", "Whitening"] },
  };
  const workspace = { id: "ws1", name: "Tidy Touch", plan: "free", policyJson: state.policy, createdAt: new Date() };
  const db = {
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => where.id === "ws1" ? { ...workspace, policyJson: state.policy } : null,
      update: async ({ data }: { data: { policyJson?: Record<string, unknown> } }) => {
        if (data.policyJson) state.policy = JSON.parse(JSON.stringify(data.policyJson));
        return { ...workspace, policyJson: state.policy };
      },
    },
    workspaceProfile: { findUnique: async () => null },
    workspaceFact: { findMany: async () => [{ kind: "fact", title: "What we do", body: "Hair and beauty in Westlands." }] },
    socialAccount: {
      findMany: async ({ where }: { where: { externalId?: { in?: string[] } } }) =>
        state.accounts.filter((a) => !where.externalId?.in || where.externalId.in.includes(a.externalId)),
      findFirst: async ({ where }: { where: Record<string, any> }) =>
        state.accounts.find((a) => (!where.id || a.id === where.id) && (!where.workspaceId || a.workspaceId === where.workspaceId) && (!where.platform || a.platform === where.platform)) ?? null,
      create: async ({ data }: { data: Record<string, any> }) => {
        const row: Record<string, any> = { id: `sa_${state.accounts.length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.accounts.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, any> }) => {
        const row = state.accounts.find((a) => a.id === where.id)!;
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = state.accounts.findIndex((a) => a.id === where.id);
        if (idx >= 0) state.accounts.splice(idx, 1);
        return { id: where.id };
      },
    },
    conceptAsset: {
      create: async ({ data }: { data: Record<string, any> }) => {
        const row: Record<string, any> = { id: `media_${state.media.length + 1}`, createdAt: new Date(), ...data };
        state.media.push(row);
        return { id: row.id, filename: row.filename, mimeType: row.mimeType, sizeBytes: row.sizeBytes, width: row.width ?? null, height: row.height ?? null, createdAt: row.createdAt };
      },
      findMany: async () => state.media.map((m) => ({ id: m.id, kind: m.kind, filename: m.filename, mimeType: m.mimeType, sizeBytes: m.sizeBytes, width: m.width ?? null, height: m.height ?? null, validationJson: m.validationJson, createdAt: m.createdAt })),
      findFirst: async ({ where }: { where: Record<string, any> }) => {
        const row = state.media.find((m) => m.id === where.id && (!where.workspaceId || m.workspaceId === where.workspaceId) && (!where.kind || m.kind === where.kind));
        return row ? { data: row.data, mimeType: row.mimeType, sizeBytes: row.sizeBytes, filename: row.filename } : null;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        state.media = state.media.filter((m) => m.id !== where.id);
        return { id: where.id };
      },
    },
    socialPost: {
      create: async ({ data }: { data: Record<string, any> }) => {
        const row: Record<string, any> = { id: `post_${state.posts.length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.posts.push(row);
        return row;
      },
      findFirst: async ({ where }: { where: Record<string, any> }) => state.posts.find((p) => p.id === where.id && p.workspaceId === where.workspaceId) ?? null,
    },
    conceptProject: {
      findMany: async () => [concept],
      findFirst: async ({ where }: { where: Record<string, any> }) => (where.id === concept.id && where.workspaceId === concept.workspaceId ? concept : null),
    },
    deskLead: {
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, any> }) => {
        const row = { id: `lead_${state.leads.length + 1}`, ...data };
        state.leads.push(row);
        return row;
      },
    },
  };
  return { db: db as unknown as PrismaClient, state };
}

test("social studio routes: bundle, plan, media, concept posts, inbox, reviews, ads and webhooks", async () => {
  process.env.META_APP_ID = "meta_app_test";
  process.env.META_APP_SECRET = "meta_secret_test";
  process.env.META_WEBHOOK_VERIFY_TOKEN = "verify_me";
  process.env.PUBLIC_URL = "https://api.example.test";
  process.env.TIKTOK_CLIENT_KEY = "";
  process.env.TIKTOK_CLIENT_SECRET = "";
  const { socialStudioRoutes } = await import("./socialStudio.js");

  const app = Fastify({ logger: false });
  app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
    (req as unknown as { rawBody?: string }).rawBody = typeof body === "string" ? body : "";
    if (!body) return done(null, {});
    try {
      done(null, JSON.parse(String(body)));
    } catch (error) {
      done(error as Error);
    }
  });
  const { db, state } = fakeSocialDb();
  socialStudioRoutes(app, db);
  try {
    const studio = await app.inject({ method: "GET", url: "/v1/social/studio?workspaceId=ws1" });
    assert.equal(studio.statusCode, 200, studio.body);
    const info = studio.json();
    assert.equal(info.businessName, "Tidy Touch Salon");
    assert.equal(info.oauth.meta.configured, true);
    assert.equal(info.oauth.tiktok.configured, false);
    assert.deepEqual(info.oauth.tiktok.missing, ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]);
    assert.ok(info.approvedConcepts.some((c: { id: string }) => c.id === "p1"));
    assert.ok(Array.isArray(info.pillars));

    const oauthStart = await app.inject({ method: "GET", url: "/v1/social/oauth/tiktok/start?workspaceId=ws1" });
    assert.equal(oauthStart.statusCode, 503);
    const oauthMeta = await app.inject({ method: "GET", url: "/v1/social/oauth/meta/start?workspaceId=ws1" });
    assert.equal(oauthMeta.statusCode, 200);
    assert.match(oauthMeta.json().url, /facebook\.com/);

    const plan = await app.inject({ method: "POST", url: "/v1/social/plan", payload: { workspaceId: "ws1", startDate: "2027-01-04", focus: "weekend bookings", platforms: ["instagram", "facebook"] } });
    assert.equal(plan.statusCode, 200, plan.body);
    assert.equal(plan.json().plan.items.length, 7);
    assert.equal(plan.json().plan.kind, "salon");
    const itemId = plan.json().plan.items[0].id as string;
    const planDraft = await app.inject({ method: "POST", url: `/v1/social/plan/${itemId}/draft`, payload: { workspaceId: "ws1" } });
    assert.equal(planDraft.statusCode, 201, planDraft.body);
    assert.equal(state.posts.length, 1);
    assert.equal(state.posts[0]!.platforms[0], "instagram");
    assert.equal(state.posts[0]!.status, "draft");
    const again = await app.inject({ method: "POST", url: `/v1/social/plan/${itemId}/draft`, payload: { workspaceId: "ws1" } });
    assert.equal(again.statusCode, 200);
    assert.equal(state.posts.length, 1);

    const fromConcept = await app.inject({ method: "POST", url: "/v1/social/from-concept", payload: { workspaceId: "ws1", conceptProjectId: "p1", platforms: ["instagram", "tiktok"] } });
    assert.equal(fromConcept.statusCode, 201, fromConcept.body);
    assert.equal(fromConcept.json().posts.length, 2);
    assert.match(fromConcept.json().posts[0].body, /Vimak Dental/);
    assert.equal(state.posts.length, 3);

    const tinyPng = makePngBase64();
    const upload = await app.inject({ method: "POST", url: "/v1/social/media", payload: { workspaceId: "ws1", kind: "image", filename: "studio.png", base64: tinyPng, description: "Sunlit salon chair" } });
    assert.equal(upload.statusCode, 201, upload.body);
    const media = upload.json().media;
    assert.equal(media.mediaKind, "image");
    assert.match(media.url, /^https:\/\/api\.example\.test\/social-media\//);
    const mediaPath = new URL(media.url).pathname;
    const served = await app.inject({ method: "GET", url: mediaPath });
    assert.equal(served.statusCode, 200);
    assert.equal(served.headers["content-type"], "image/webp");
    const ranged = await app.inject({ method: "GET", url: mediaPath, headers: { range: "bytes=0-9" } });
    assert.equal(ranged.statusCode, 206);
    assert.match(ranged.headers["content-range"] as string, /^bytes 0-9\//);
    const badSig = await app.inject({ method: "GET", url: mediaPath.replace(/\/[^/]+\/[^/]+$/, "/wrongsig/studio.png") });
    assert.equal(badSig.statusCode, 404);
    const mediaList = await app.inject({ method: "GET", url: "/v1/social/media?workspaceId=ws1" });
    assert.equal(mediaList.json().media.length, 1);

    const inboxAdd = await app.inject({
      method: "POST", url: "/v1/social/inbox",
      payload: { workspaceId: "ws1", platform: "instagram", kind: "dm", fromName: "Ann", handle: "ann_w", text: "How much is a haircut and are you open on Saturday?" },
    });
    assert.equal(inboxAdd.statusCode, 201);
    const inboxId = inboxAdd.json().item.id as string;
    const reply = await app.inject({ method: "POST", url: `/v1/social/inbox/${inboxId}/reply-draft`, payload: { workspaceId: "ws1" } });
    assert.equal(reply.statusCode, 200, reply.body);
    assert.match(reply.json().reply, /Tidy Touch Salon|KES 1,500|Prices depend/);
    assert.equal(reply.json().item.status, "drafted");
    const toLead = await app.inject({ method: "POST", url: `/v1/social/inbox/${inboxId}/to-lead`, payload: { workspaceId: "ws1" } });
    assert.equal(toLead.statusCode, 201, toLead.body);
    assert.equal(state.leads.length, 1);
    assert.equal(state.leads[0]!.source, "Social: instagram");
    assert.equal(state.leads[0]!.stage, "Replied");
    assert.equal(state.policy.social.inbox[0].leadId, "lead_1");

    const review = await app.inject({ method: "POST", url: "/v1/social/reviews", payload: { workspaceId: "ws1", platform: "google", author: "Bea", rating: 2, text: "Waited past my appointment time." } });
    assert.equal(review.statusCode, 201);
    const reviewId = review.json().review.id as string;
    const reviewReply = await app.inject({ method: "POST", url: `/v1/social/reviews/${reviewId}/reply-draft`, payload: { workspaceId: "ws1" } });
    assert.equal(reviewReply.statusCode, 200, reviewReply.body);
    assert.match(reviewReply.json().reply, /sorry/i);
    const reviewDone = await app.inject({ method: "PATCH", url: `/v1/social/reviews/${reviewId}`, payload: { workspaceId: "ws1", status: "replied" } });
    assert.equal(reviewDone.json().review.status, "replied");

    const reqRes = await app.inject({ method: "POST", url: "/v1/social/review-requests", payload: { workspaceId: "ws1", customerName: "Ann", contact: "0700000001", channel: "whatsapp", service: "Haircut" } });
    assert.equal(reqRes.statusCode, 201, reqRes.body);
    assert.match(reqRes.json().request.message, /Hi Ann/);
    assert.match(reqRes.json().request.message, /https:\/\/g\.page\/r\/tidytouch\/review/);
    assert.ok(reqRes.json().links.some((l: { label: string }) => l.label === "WhatsApp"));

    const settings = await app.inject({ method: "PATCH", url: "/v1/social/ads/settings", payload: { workspaceId: "ws1", currency: "KES", maxDailyBudget: 2000, maxMonthlyBudget: 10000, metaAdAccountId: "" } });
    assert.equal(settings.statusCode, 200);
    const overBudget = await app.inject({ method: "POST", url: "/v1/social/ads", payload: { workspaceId: "ws1", name: "Too big", platform: "meta", objective: "leads", dailyBudget: 5000, durationDays: 5, creativeBody: "Book now" } });
    assert.equal(overBudget.statusCode, 422);
    assert.equal(overBudget.json().error, "daily_budget_guardrail");
    const ad = await app.inject({ method: "POST", url: "/v1/social/ads", payload: { workspaceId: "ws1", name: "Weekend salon", platform: "meta", objective: "leads", dailyBudget: 1500, durationDays: 5, location: "Westlands", ageMin: 21, ageMax: 50, interests: "beauty, hair", creativeBody: "Book your weekend appointment." } });
    assert.equal(ad.statusCode, 201, ad.body);
    const adId = ad.json().campaign.id as string;
    const ready = await app.inject({ method: "PATCH", url: `/v1/social/ads/${adId}`, payload: { workspaceId: "ws1", status: "ready" } });
    assert.equal(ready.statusCode, 200);
    const pushNoAccount = await app.inject({ method: "POST", url: `/v1/social/ads/${adId}/push`, payload: { workspaceId: "ws1" } });
    assert.equal(pushNoAccount.statusCode, 409);
    assert.equal(pushNoAccount.json().error, "meta_ad_account_missing");

    // Webhook verification + signed Meta DM ingestion.
    const verify = await app.inject({ method: "GET", url: "/webhooks/social/meta?hub.mode=subscribe&hub.verify_token=verify_me&hub.challenge=challenge_123" });
    assert.equal(verify.statusCode, 200);
    assert.equal(verify.body, "challenge_123");
    const payload = JSON.stringify({
      object: "page",
      entry: [{ id: "page_1", messaging: [{ sender: { id: "user_9", name: "Kevin" }, recipient: { id: "page_1" }, timestamp: 1700000000000, message: { mid: "m_1", text: "Do you have a slot on Friday?" } }] }],
    });
    const signature = "sha256=" + createHmac("sha256", "meta_secret_test").update(payload).digest("hex");
    const hook = await app.inject({ method: "POST", url: "/webhooks/social/meta", payload, headers: { "content-type": "application/json", "x-hub-signature-256": signature } });
    assert.equal(hook.statusCode, 200, hook.body);
    assert.equal(hook.json().stored, 1);
    assert.ok(state.policy.social.inbox.some((item: { fromName: string; platform: string }) => item.fromName === "Kevin" && item.platform === "facebook"));
    const duplicate = await app.inject({ method: "POST", url: "/webhooks/social/meta", payload, headers: { "content-type": "application/json", "x-hub-signature-256": signature } });
    assert.equal(duplicate.json().stored, 0, "duplicate webhooks are deduped");
    const badHook = await app.inject({ method: "POST", url: "/webhooks/social/meta", payload, headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=deadbeef" } });
    assert.equal(badHook.statusCode, 401);
  } finally {
    await app.close();
  }
});
