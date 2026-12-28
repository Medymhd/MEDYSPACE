import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWeeklyPlan, contentPillarsFor, detectBusinessKind } from "./planner.js";
import { conceptLaunchPosts } from "./conceptPosts.js";
import {
  buildMetaAuthUrl,
  exchangeMetaCode,
  exchangeTikTokCode,
  fetchMetaPages,
  fetchTikTokUser,
  oauthPlatformConfig,
  signOAuthState,
  verifyOAuthState,
} from "./oauth.js";
import { publishTikTok, tiktokTitle } from "./tiktok.js";
import {
  buildReviewRequestBody,
  checkAdBudget,
  defaultAdsState,
  deterministicInboxReply,
  deterministicReviewReply,
  normaliseSocialPolicy,
} from "./store.js";

test("social planner generates a grounded seven-day plan for a salon without inventing claims", () => {
  const plan = buildWeeklyPlan({
    startDate: "2027-01-04",
    platforms: ["instagram", "facebook", "tiktok"],
    profile: {
      companyName: "Tidy Touch Salon",
      description: "A calm salon in Westlands for hair and beauty.",
      whatWeSell: ["Haircut", "Colour"],
      proof: [],
      tone: ["warm"],
      bookingLink: "https://example.co.ke/book",
    },
    now: new Date("2027-01-01T10:00:00Z"),
  });
  assert.equal(plan.kind, "salon");
  assert.equal(plan.items.length, 7);
  assert.equal(plan.items[0]!.date, "2027-01-04");
  assert.equal(plan.items[6]!.date, "2027-01-10");
  assert.ok(plan.items.every((item) => item.platforms.length === 3));
  assert.ok(plan.items.some((item) => item.caption.includes("Tidy Touch Salon")));
  assert.ok(plan.items.every((item) => !/guarantee|100%|best in/i.test(item.caption)));
  assert.ok(contentPillarsFor(detectBusinessKind("laundromat and dry cleaning")).some((p) => p.id === "airbnb_hosts"));
});

test("weekly plan uses configured local services for spotlight ideas", () => {
  const plan = buildWeeklyPlan({
    startDate: "2027-01-04",
    profile: { companyName: "Fresh Fold", description: "Laundry pickup" },
    local: {
      kind: "laundromat",
      services: [{ name: "Wash & fold pickup", description: "Weekly household laundry", active: true }],
    },
  });
  assert.equal(plan.kind, "laundromat");
  assert.ok(plan.items.some((item) => item.idea.includes("Wash & fold pickup")));
  assert.ok(plan.items.some((item) => item.caption.includes("Wash & fold pickup")));
});

test("concept launch posts are deterministic and grounded in concept copy", () => {
  const bodies = conceptLaunchPosts({
    business: "Vimak Dental",
    city: "Westlands",
    copy: {
      headline: "Gentle dentistry,",
      headlineAccent: "clearly explained",
      subheadline: "A calm clinic for families and busy professionals.",
      primaryCta: "Book a visit",
      services: [{ title: "Check-ups" }, { title: "Whitening" }, { title: "Implants" }],
    },
    brief: {
      phone: "+254700000001",
      email: "hello@vimak.co.ke",
      highlights: ["12 years | caring for Westlands families"],
    },
  });
  assert.match(bodies.instagram, /Gentle dentistry/);
  assert.match(bodies.instagram, /Check-ups/);
  assert.match(bodies.instagram, /12 years/);
  assert.match(bodies.instagram, /\+254700000001/);
  assert.match(bodies.facebook, /Book a visit/);
  assert.match(bodies.tiktok, /HOOK:/);
  assert.match(bodies.tiktok, /SHOTS:/);
  assert.equal(bodies.threads.length > 0, true);
});

test("OAuth state is signed, scoped to workspace/user/platform and expires", () => {
  const state = signOAuthState({ workspaceId: "ws_1", userId: "user_1", platform: "meta" }, 1_000_000);
  const verified = verifyOAuthState(state, 1_000_100);
  assert.deepEqual(verified, { workspaceId: "ws_1", userId: "user_1", platform: "meta" });
  assert.equal(verifyOAuthState(`${state}x`, 1_001_000), null);
  assert.equal(verifyOAuthState(state, 1_000_000 + 16 * 60 * 1000), null);
  const tiktok = signOAuthState({ workspaceId: "ws_1", userId: "user_1", platform: "tiktok" }, 1_000_000);
  assert.equal(verifyOAuthState(tiktok, 1_000_100)?.platform, "tiktok");
});

test("OAuth config reports missing env names instead of pretending to connect", () => {
  const meta = oauthPlatformConfig("facebook");
  assert.equal(meta.platform, "meta");
  assert.equal(meta.configured, false);
  assert.ok(meta.missing.includes("META_APP_ID"));
  assert.match(buildMetaAuthUrl("state123"), /response_type=code/);
  assert.match(buildMetaAuthUrl("state123"), /instagram_content_publish/);
});

test("Meta and TikTok OAuth exchanges parse platform responses with injectable fetch", async () => {
  const calls: string[] = [];
  const fakeFetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/oauth/access_token")) return new Response(JSON.stringify({ access_token: "user-token" }), { status: 200 });
    if (url.includes("/me/accounts")) {
      return new Response(JSON.stringify({
        data: [{
          id: "page_1", name: "Vimak Dental", access_token: "page-token",
          instagram_business_account: { id: "ig_1", username: "vimakdental" },
        }],
      }), { status: 200 });
    }
    if (url.includes("open.tiktokapis.com/v2/oauth/token")) {
      return new Response(JSON.stringify({ access_token: "tt-token", open_id: "open_1", expires_in: 3600 }), { status: 200 });
    }
    if (url.includes("/user/info/")) {
      return new Response(JSON.stringify({ data: { user: { username: "vimak", display_name: "Vimak" } } }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  const meta = await exchangeMetaCode({ code: "abc", redirectUri: "https://api.example/oauth/social/meta/callback", appId: "app", appSecret: "secret", fetchImpl: fakeFetch });
  assert.equal(meta.userToken, "user-token");
  const pages = await fetchMetaPages({ userToken: meta.userToken, fetchImpl: fakeFetch });
  assert.equal(pages.length, 1);
  assert.equal(pages[0]!.accessToken, "page-token");
  assert.equal(pages[0]!.instagram?.username, "vimakdental");

  const tt = await exchangeTikTokCode({ code: "tt", redirectUri: "https://api.example/oauth/social/tiktok/callback", clientKey: "key", clientSecret: "secret", fetchImpl: fakeFetch });
  assert.equal(tt.openId, "open_1");
  assert.equal(tt.accessToken, "tt-token");
  const user = await fetchTikTokUser({ accessToken: tt.accessToken, fetchImpl: fakeFetch });
  assert.equal(user.username, "vimak");
  assert.ok(calls.length >= 4);
});

test("TikTok publisher posts PULL_FROM_URL with safe private default and requires public video", async () => {
  let seenBody: Record<string, unknown> | null = null;
  let seenAuth = "";
  const fakeFetch = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    seenBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    seenAuth = String((init?.headers as Record<string, string>)?.authorization ?? "");
    return new Response(JSON.stringify({ data: { publish_id: "pub_123" }, error: { code: "ok" } }), { status: 200 });
  }) as typeof fetch;
  const id = await publishTikTok(
    { platform: "tiktok", externalId: "open_1", accessToken: "tt-token" },
    { body: "  Fresh laundry, folded and delivered.  ", mediaUrl: "https://api.medyspace.co.ke/social-media/abc/sig/clip.mp4" },
    { fetchImpl: fakeFetch },
  );
  assert.equal(id, "pub_123");
  assert.equal(seenAuth, "Bearer tt-token");
  const postInfo = seenBody!.post_info as Record<string, unknown>;
  const sourceInfo = seenBody!.source_info as Record<string, unknown>;
  assert.equal(postInfo.privacy_level, "SELF_ONLY");
  assert.equal(sourceInfo.source, "PULL_FROM_URL");
  assert.equal(postInfo.title, "Fresh laundry, folded and delivered.");
  await assert.rejects(() => publishTikTok({ platform: "tiktok", externalId: "x", accessToken: "t" }, { body: "No media" }), /tiktok_requires_video_url/);
  await assert.rejects(() => publishTikTok({ platform: "tiktok", externalId: "x", accessToken: "t" }, { body: "x", mediaUrl: "http://insecure/video.mp4" }), /tiktok_requires_public_https_video/);
  assert.equal(tiktokTitle("  a   b  "), "a b");
});

test("ads budget guardrails enforce daily and monthly caps; review/inbox drafts stay grounded", () => {
  const ads = defaultAdsState();
  ads.currency = "KES";
  ads.maxDailyBudget = 3000;
  ads.maxMonthlyBudget = 20000;
  assert.equal(checkAdBudget(ads, { dailyBudget: 2500, durationDays: 5, currency: "KES" }).ok, true);
  assert.equal(checkAdBudget(ads, { dailyBudget: 2500, durationDays: 10, currency: "KES" }).ok, false);
  ads.campaigns = [{
    id: "ad_1", name: "Test", platform: "meta", objective: "leads", dailyBudget: 2000, currency: "KES", durationDays: 7,
    audience: { location: "Nairobi", ageMin: 21, ageMax: 50, interests: [] }, creative: { postId: null, body: "x", mediaUrl: null },
    status: "ready", createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z",
  }];
  const overDaily = checkAdBudget(ads, { dailyBudget: 1500, durationDays: 3, currency: "KES" });
  assert.equal(overDaily.ok, false);
  if (!overDaily.ok) assert.equal(overDaily.error, "daily_budget_guardrail");
  const state = normaliseSocialPolicy({
    plan: { kind: "salon", items: [{ id: "p1", date: "2027-01-04", caption: "Hello" }] },
    inbox: [{ id: "in1", text: "How much is a haircut?", platform: "instagram", fromName: "Ann" }],
    ads: { ...ads, maxDailyBudget: 5000, campaigns: [] },
  });
  assert.equal(state.plan.items.length, 1);
  assert.equal(state.inbox[0]!.status, "new");
  assert.equal(state.ads.maxDailyBudget, 5000);

  const priceReply = deterministicInboxReply({
    business: "Tidy Touch", text: "How much for braids?", phone: "+254700000001",
    services: ["Braids"], bookingLink: "https://example.co.ke/book/tok", hours: "Mon-Fri 9-6",
  });
  assert.match(priceReply, /Pricing depends/);
  assert.match(priceReply, /Tidy Touch/);
  const hoursReply = deterministicInboxReply({ business: "Tidy Touch", text: "What time are you open?", hours: "Mon-Fri 9-6" });
  assert.match(hoursReply, /Mon-Fri 9-6/);
  const reviewReply = deterministicReviewReply({ business: "Tidy Touch", author: "Ann", rating: 1, text: "Waited too long", phone: "+254700000001" });
  assert.match(reviewReply, /sorry/);
  assert.match(reviewReply, /\+254700000001/);
  const friendly = deterministicReviewReply({ business: "Tidy Touch", author: "Ann", rating: 5, text: "Lovely team" });
  assert.match(friendly, /Thank you/);
  const request = buildReviewRequestBody({ customerName: "Ann", business: "Tidy Touch", service: "Haircut", reviewLink: "https://g.page/r/x" });
  assert.match(request, /Hi Ann/);
  assert.match(request, /https:\/\/g\.page\/r\/x/);
});
