import { test } from "node:test";
import assert from "node:assert/strict";
import { attributionFromRequest, friendlySource, withUtm } from "./events.js";
import { VISIBILITY_CHECKLIST, buildGoogleVisibilityAuthUrl, fetchGoogleBusinessData, fetchSearchConsoleData, signVisibilityState, verifyVisibilityState } from "./visibility.js";
import { truthHoursSummary, deriveBusinessTruth } from "./truth.js";
import { buildFallbackCopy, buildConceptPreviewHtml, inspectConceptPreview } from "../concepts/previewBuilder.js";
import { ART_DIRECTIONS } from "../concepts/designSystem.js";
import { buildBookingPageHtml } from "../local/publicPage.js";
import { defaultLocalConfig } from "../local/booking.js";

test("UTM helper preserves existing params and attribution reads utm/source/referrer safely", () => {
  const url = withUtm("https://desk.medyspace.co.ke/book/tok?x=1#top", { source: "instagram", medium: "social", campaign: "spring" });
  assert.equal(url, "https://desk.medyspace.co.ke/book/tok?x=1&utm_source=instagram&utm_medium=social&utm_campaign=spring#top");
  const fromUtm = attributionFromRequest({
    body: { utm_source: "instagram", utm_medium: "bio", utm_campaign: "launch", utm_content: "story" },
    referrer: "https://www.instagram.com/",
    path: "/sites/s_abc",
    fallbackSource: "website",
  });
  assert.equal(fromUtm.source, "instagram");
  assert.equal(fromUtm.medium, "bio");
  assert.equal(fromUtm.campaign, "launch");
  assert.equal(fromUtm.content, "story");
  assert.equal(fromUtm.referrer, "instagram.com");
  const fromRef = attributionFromRequest({ body: {}, referrer: "https://www.google.com/search?q=x", fallbackSource: "website" });
  assert.equal(fromRef.source, "google.com");
  assert.equal(fromRef.medium, "referral");
  const fallback = attributionFromRequest({ body: {}, referrer: null, fallbackSource: "booking_page" });
  assert.equal(fallback.source, "booking_page");
  assert.equal(fallback.medium, "owned");
  assert.equal(friendlySource("social_instagram"), "Instagram");
  assert.equal(friendlySource("website_form"), "Website form");
});

test("Business Truth derives from profile + local config and preserves existing truth", () => {
  const local = { ...defaultLocalConfig(), displayName: "Tidy Touch Salon", category: "Salon & beauty", tagline: "Calm care", about: "A calm salon in Westlands.", phone: "+254700000001", email: "hello@tidytouch.co.ke", address: "Westlands", reviewLink: "https://g.page/r/tidytouch/review", services: [{ id: "svc_1", name: "Haircut", description: "Cut and finish", price: "KES 1,500", durationMinutes: 45, kind: "service" as const, active: true, cycleDays: 28, depositPct: null }] };
  const profile = {
    companyName: "Tidy Touch Profile", website: "https://tidytouch.example", description: "Profile description", whatWeSell: ["Haircut", "Colour"],
    valueProps: ["Calm space"], offers: ["Free consultation"], proof: ["6 days open"], bannedClaims: ["guaranteed"], tone: ["warm", "calm"],
    signature: "Tidy Touch", senderEmail: "hello@tidytouch.co.ke", bookingLink: "https://tidytouch.example/book", targetCustomers: ["Westlands professionals"],
  };
  const truth = deriveBusinessTruth({ profile, local, existing: null });
  assert.equal(truth.companyName, "Tidy Touch Salon");
  assert.equal(truth.description, "A calm salon in Westlands.");
  assert.equal(truth.website, "https://tidytouch.example");
  assert.equal(truth.services[0]!.name, "Haircut");
  assert.equal(truth.whatWeSell.includes("Colour"), true);
  assert.equal(truth.tone.includes("warm"), true);
  assert.equal(truth.bookingUrl, "https://tidytouch.example/book");
  assert.match(truthHoursSummary(truth), /Mon 09:00/);
  const existing = deriveBusinessTruth({ profile: null, local: null, existing: { ...truth, tagline: "Owner edited tagline", whatWeSell: ["Only this"] } });
  assert.equal(existing.tagline, "Owner edited tagline");
  assert.deepEqual(existing.whatWeSell, ["Only this"]);
  assert.equal(existing.companyName, "Tidy Touch Salon");
  // Checklist covers Google Business, Search Console and presence steps.
  assert.ok(VISIBILITY_CHECKLIST.some((item) => item.id === "gbp_claim" && item.area === "google_business"));
  assert.ok(VISIBILITY_CHECKLIST.some((item) => item.id === "gsc_sitemap" && item.area === "search_console"));
  assert.ok(VISIBILITY_CHECKLIST.some((item) => item.id === "presence_utm" && item.area === "presence"));
});

test("published concept carries grounded LocalBusiness schema, indexable robots meta and UTM form fields", () => {
  const copy = buildFallbackCopy({ business: "Tidy Touch Salon", category: "salon", city: "Westlands" });
  const html = buildConceptPreviewHtml({
    business: "Tidy Touch Salon", category: "salon", city: "Westlands", email: "hello@tidytouch.co.ke", phone: "+254700000001",
    website: "https://tidytouch.example", direction: ART_DIRECTIONS.organic_modern!, momentKey: "spatial_orbit", copy,
    formEndpoint: "/sites/s_demo/enquiry",
  });
  assert.match(html, /"@type":"HairSalon"/);
  assert.match(html, /"name":"Tidy Touch Salon"/);
  assert.match(html, /"telephone":"\+254700000001"/);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /<meta name="robots" content="index,follow">/);
  assert.match(html, /utm_source/);
  assert.match(html, /document\.referrer/);
  const qa = inspectConceptPreview(html, copy, "spatial_orbit", { tier: "signature" });
  assert.equal(qa.passed, true, JSON.stringify(qa.checks.filter((c) => !c.passed)));
  assert.ok(qa.checks.some((c) => c.id === "structured_data" && c.passed));
  const draft = buildConceptPreviewHtml({
    business: "Tidy Touch Salon", category: "salon", city: "Westlands", email: "hello@tidytouch.co.ke", phone: "+254700000001",
    direction: ART_DIRECTIONS.organic_modern!, momentKey: "spatial_orbit", copy,
  });
  assert.match(draft, /<meta name="robots" content="noindex,nofollow">/);
  const booking = buildBookingPageHtml({ ...defaultLocalConfig(), displayName: "Tidy Touch", services: [{ id: "s1", name: "Cut", description: "Cut", price: "KES 1,500", durationMinutes: 30, kind: "service", active: true, cycleDays: null, depositPct: null }] }, "booktoken_123");
  assert.match(booking, /utm_source/);
  const scripts = [...booking.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  for (const script of scripts) assert.doesNotThrow(() => new Function(script));
});

test("visibility OAuth state and Google Search Console / Business Profile fetchers parse provider responses", async () => {
  const state = signVisibilityState({ workspaceId: "ws1", userId: "u1", provider: "search_console" }, 1_000_000);
  assert.deepEqual(verifyVisibilityState(state, 1_000_050), { workspaceId: "ws1", userId: "u1", provider: "search_console" });
  assert.equal(verifyVisibilityState(state + "x", 1_000_050), null);
  assert.equal(verifyVisibilityState(state, 1_000_000 + 16 * 60 * 1000), null);
  const authUrl = buildGoogleVisibilityAuthUrl("google_business", "st4te");
  assert.match(authUrl, /accounts\.google\.com\/o\/oauth2\/v2\/auth/);
  assert.match(authUrl, /business\.manage/);
  assert.match(authUrl, /access_type=offline/);

  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    if (url === "https://www.googleapis.com/webmasters/v3/sites") {
      return new Response(JSON.stringify({ siteEntry: [{ siteUrl: "https://tidytouch.example/" }, { siteUrl: "sc-domain:tidytouch.co.ke" }] }), { status: 200 });
    }
    if (url.includes("/searchAnalytics/query")) {
      assert.equal(init?.method, "POST");
      assert.match(String(init?.body), /"dimensions":\["query"\]/);
      return new Response(JSON.stringify({ rows: [{ keys: ["hair salon westlands"], clicks: 12, impressions: 340, ctr: 0.035, position: 4.2 }, { keys: ["braids near me"], clicks: 4, impressions: 90, ctr: 0.044, position: 6.1 }] }), { status: 200 });
    }
    if (url.startsWith("https://mybusinessaccountmanagement.googleapis.com/v1/accounts")) {
      return new Response(JSON.stringify({ accounts: [{ name: "accounts/123" }] }), { status: 200 });
    }
    if (url.includes("mybusinessbusinessinformation.googleapis.com/v1/accounts/123/locations")) {
      return new Response(JSON.stringify({ locations: [{ name: "accounts/123/locations/456", title: "Tidy Touch Salon", storefrontAddress: { addressLines: ["Mpaka Road"], locality: "Nairobi", administrativeArea: "Nairobi" }, phoneNumbers: { primaryPhone: "+254700000001" }, websiteUri: "https://tidytouch.example", metadata: { mapsUri: "https://maps.google.com/?cid=1" } }] }), { status: 200 });
    }
    if (url.includes("mybusiness.googleapis.com/v4/accounts/123/locations/456/reviews")) {
      return new Response(JSON.stringify({ averageRating: 4.8, totalReviewCount: 24, reviews: [{ reviewer: { displayName: "Grace" }, starRating: "FIVE", comment: "Lovely calm salon", createTime: "2027-01-01T00:00:00Z" }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: { message: "not mocked" } }), { status: 404 });
  }) as typeof fetch;

  const sc = await fetchSearchConsoleData("token", { preferredWebsite: "https://tidytouch.example", fetchImpl, now: new Date("2027-02-01T00:00:00Z") });
  assert.equal(sc.siteUrl, "https://tidytouch.example/");
  assert.equal(sc.topQueries.length, 2);
  assert.equal(sc.topQueries[0]!.query, "hair salon westlands");
  assert.equal(sc.totals.clicks, 16);
  assert.equal(sc.totals.impressions, 430);
  assert.equal(sc.error, null);

  const gb = await fetchGoogleBusinessData("token", { fetchImpl });
  assert.equal(gb.title, "Tidy Touch Salon");
  assert.equal(gb.address, "Mpaka Road, Nairobi, Nairobi");
  assert.equal(gb.phone, "+254700000001");
  assert.equal(gb.averageRating, 4.8);
  assert.equal(gb.reviewCount, 24);
  assert.equal(gb.recentReviews[0]!.author, "Grace");
  assert.equal(gb.recentReviews[0]!.rating, 5);
  assert.equal(gb.mapsUri, "https://maps.google.com/?cid=1");
});
