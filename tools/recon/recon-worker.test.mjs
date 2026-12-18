import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePhone, normalizeEmail, parseRobotsTxt, robotsPolicyFor, isPathAllowed,
  analyzeHtml, socialProfileFromUrl, computeScores, computeValue, computePriority, computeOpportunity, computeAccountFit, accountTierFor, computeContactQuality, buildNarrative,
} from "./recon-lib.mjs";
import {
  parseHttpUrl, badWebsiteHostReason, buildCardIndex, evaluateCard, rankEligible,
  verifySiteMatch, searchProfileMatches, parseArgs, selectCandidates, serialiseCards,
} from "./recon-worker.mjs";
import { gunzipSync } from "node:zlib";

function baseCard(overrides = {}) {
  const identity = {
    name: "Acme Hair Studio", aliases: [], category: "hair_salon", taxonomy: "hair_salon",
    categoryGroup: "salon", area: "Kilimani", locality: "Nairobi", region: null, country: "KE",
    address: "Kilimani, Nairobi", geo: { lat: -1.29, lon: 36.78 }, phone: { e164: "+254712345678", raw: "0712345678" },
    website: null, websites: [], emails: [], socials: [], operatingStatus: null, confidence: 0.9,
    ...overrides.identity,
  };
  return {
    schemaVersion: "1.0", id: overrides.id ?? "rc_aaaaaaaaaaaaaaaa",
    generatedAt: "2026-12-17T00:00:00Z", updatedAt: "2026-12-17T00:00:00Z",
    identity,
    fingerprint: { domainKey: identity.website ? "example" : null, phoneKey: identity.phone?.e164?.replace(/\D/g, "") ?? null, nameGeoKey: "acme-hair-studio|kilimani|-1.29,36.78" },
    sources: [{ source: "overture", sourceId: "p1", url: "https://overturemaps.org", license: "ODbL", retrievedAt: "2026-12-17T00:00:00Z", fields: ["name"], snapshotPath: null }],
    recon: null, contacts: [], evidence: [], scores: {}, peerComparison: null, recommendation: null, summary: null, status: "new",
  };
}

test("phone and email normalisation", () => {
  assert.equal(normalizePhone("0712 345 678"), "+254712345678");
  assert.equal(normalizePhone("+254 712 345678"), "+254712345678");
  assert.equal(normalizePhone("254712345678"), "+254712345678");
  assert.equal(normalizePhone("712345678"), "+254712345678");
  assert.equal(normalizePhone("00254712345678"), "+254712345678");
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone(""), null);
  assert.equal(normalizeEmail("mailto:Hello@Acme.co.ke"), "hello@acme.co.ke");
  assert.equal(normalizeEmail("logo@2x.png"), null);
  assert.equal(normalizeEmail("test@example.com"), null);
  assert.equal(normalizeEmail("not-an-email"), null);
});

test("robots.txt: wildcard, specific agent, allow beats disallow, crawl-delay", () => {
  const robots = parseRobotsTxt(`
# comment
Sitemap: https://acme.co.ke/sitemap.xml
User-agent: *
Disallow: /admin
Disallow: /cart/
Allow: /cart/contact

User-agent: medyspace-recon
Disallow: /private
Crawl-delay: 2
`);
  assert.deepEqual(robots.sitemaps, ["https://acme.co.ke/sitemap.xml"]);
  const policy = robotsPolicyFor(robots, "medyspace-recon");
  assert.equal(policy.crawlDelayMs, 2000);
  assert.equal(isPathAllowed(policy, "/private/x"), false);
  assert.equal(isPathAllowed(policy, "/"), true);
  const wildcard = robotsPolicyFor(robots, "otherbot");
  assert.equal(wildcard.rules.length, 3);
  assert.equal(isPathAllowed(wildcard, "/admin/users"), false);
  assert.equal(isPathAllowed(wildcard, "/cart/contact"), true);
  assert.equal(isPathAllowed(wildcard, "/shop"), true);
});

test("robots.txt: empty rules allow everything", () => {
  const policy = robotsPolicyFor(parseRobotsTxt(""), "medyspace-recon");
  assert.equal(policy.rules.length, 0);
  assert.equal(isPathAllowed(policy, "/anything"), true);
});

test("HTML analysis extracts measured facts and a second-page link", () => {
  const html = `<!doctype html><html><head><title>Acme Hair Studio | Kilimani</title>
  <meta name="viewport" content="width=device-width, initial-scale=1"></head>
  <body><h1>Welcome to Acme Hair Studio</h1>
  <p>Book an appointment or call us on 0712 345 678.</p>
  <p>Email <a href="mailto:hello@acme.co.ke">hello@acme.co.ke</a></p>
  <a href="https://wa.me/254712345678">Chat on WhatsApp</a>
  <a href="https://www.instagram.com/acmehairstudio?utm_source=ig">Instagram</a>
  <a href="https://facebook.com/sharer.php?u=x">Share</a>
  <a href="/contact-us">Contact us</a>
  <script>var e="secret@wp-content.example";</script>
  </body></html>`;
  const result = analyzeHtml(html, "https://acme.co.ke/", { server: "nginx" });
  assert.equal(result.title, "Acme Hair Studio | Kilimani");
  assert.equal(result.viewport, true);
  assert.equal(result.h1, 1);
  assert.equal(result.booking, true);
  assert.equal(result.whatsapp, true);
  assert.deepEqual(result.emails, ["hello@acme.co.ke"]);
  assert.ok(result.phones.includes("+254712345678"));
  assert.deepEqual(result.socialLinks, ["https://wa.me/254712345678", "https://instagram.com/acmehairstudio"]);
  assert.equal(result.contactUrl, "https://acme.co.ke/contact-us");
});

test("HTML analysis flags missing viewport, no title, no H1 and no booking action", () => {
  const result = analyzeHtml("<html><body><p>Welcome to our shop. Call 0712 345 678</p></body></html>", "http://acme.co.ke/");
  assert.equal(result.title, "");
  assert.equal(result.viewport, false);
  assert.equal(result.h1, 0);
  assert.equal(result.booking, false);
  assert.equal(result.whatsapp, false);
});

test("social profile parsing skips share links and handles platforms", () => {
  assert.equal(socialProfileFromUrl("https://www.instagram.com/acme_ke/", "https://x.com", "2026-12-17T00:00:00Z").handle, "acme_ke");
  assert.equal(socialProfileFromUrl("https://www.facebook.com/sharer.php?u=http://acme.co.ke", "https://acme.co.ke"), null);
  assert.equal(socialProfileFromUrl("https://www.facebook.com/profile.php?id=12345", "https://acme.co.ke").handle, "12345");
  const wa = socialProfileFromUrl("https://api.whatsapp.com/send?phone=254712345678", "https://acme.co.ke");
  assert.equal(wa.platform, "whatsapp");
  assert.equal(wa.handle, "254712345678");
  assert.equal(socialProfileFromUrl("https://twitter.com/intent/tweet?text=hi", "https://acme.co.ke"), null);
  assert.equal(socialProfileFromUrl("https://www.tiktok.com/", "https://acme.co.ke"), null);
  assert.equal(socialProfileFromUrl("https://www.tiktok.com/@acme/video/123", "https://acme.co.ke").handle, "acme");
  assert.equal(socialProfileFromUrl("https://www.tiktok.com/@acme", "https://acme.co.ke").handle, "acme");
});

test("bad website hosts are not credited as owned websites", () => {
  assert.equal(badWebsiteHostReason("facebook.com"), "social platform host");
  assert.equal(badWebsiteHostReason("linktr.ee"), "link-in-bio, shortener or booking-link host");
  assert.equal(badWebsiteHostReason("bit.ly"), "link-in-bio, shortener or booking-link host");
  assert.equal(badWebsiteHostReason("gmail.com"), "free email host");
  assert.equal(badWebsiteHostReason("yellow.co.ke"), "directory or listing host");
  assert.equal(badWebsiteHostReason("acme.co.ke"), null);
  assert.equal(badWebsiteHostReason("acme.wixsite.com"), null);
  assert.equal(parseHttpUrl("javascript:alert(1)"), null);
});

test("evaluateCard separates social/linktree listings from owned websites", () => {
  const card = baseCard({
    identity: {
      website: "https://linktr.ee/acme", websites: ["https://linktr.ee/acme", "https://facebook.com/acme"],
      emails: ["hello@acme.co.ke"], socials: [{ platform: "facebook", url: "https://facebook.com/acme", handle: "acme", followers: null, observedAt: null }],
    },
  });
  card.contacts = [{ type: "email", value: "hello@acme.co.ke", source: "overture", verified: "single_source", confidence: 0.45 }];
  const profile = evaluateCard(card);
  assert.deepEqual(profile.ownedWebsites, []);
  assert.equal(profile.rejectedWebsites.length, 2);
  assert.deepEqual(profile.emailDomains, ["acme.co.ke"]);
  assert.equal(profile.contactable, true);
});

test("index detects chains and shared phones; ranking excludes them", () => {
  const chainCards = Array.from({ length: 4 }, (_, i) => baseCard({
    id: `rc_chain00000000000${i}`,
    identity: { name: `Chain Cafe ${i}`, website: "https://chain.co.ke", websites: ["https://chain.co.ke"], emails: [], phone: { e164: "+254700111222", raw: null } },
  }));
  const sharedCards = Array.from({ length: 4 }, (_, i) => baseCard({
    id: `rc_shared000000000${i}`,
    identity: { name: `Shared Salon ${i}`, phone: { e164: "+254700323323", raw: null }, emails: [] },
  }));
  const good = baseCard({ id: "rc_good000000000001", identity: { name: "Good Salon", emails: ["hi@goodsalon.co.ke"] } });
  good.contacts = [{ type: "email", value: "hi@goodsalon.co.ke", source: "overture", verified: "single_source", confidence: 0.45 }];
  const closed = baseCard({ id: "rc_closed000000001", identity: { name: "Closed Salon", operatingStatus: "permanently_closed", emails: ["hi@closed.co.ke"] } });
  const noContact = baseCard({ id: "rc_nocontact000001", identity: { name: "Ghost Salon", phone: null, emails: [], socials: [] } });
  const all = [...chainCards, ...sharedCards, good, closed, noContact];
  const index = buildCardIndex(all);
  assert.equal(index.domainCounts.get("chain.co.ke"), 4);
  assert.equal(index.phoneCounts.get("254700323323"), 4);

  const ranked = rankEligible(all, index);
  assert.deepEqual(ranked.map((r) => r.card.id), ["rc_good000000000001"]);
  assert.equal(evaluateCard(chainCards[0], index).chainDomains.includes("chain.co.ke"), true);
  assert.deepEqual(evaluateCard(sharedCards[0], index).usablePhones, []);
});

test("site verification requires name, phone or email evidence", () => {
  const card = baseCard();
  const match = verifySiteMatch("<html><head><title>Acme Hair Studio</title></head><body>Welcome</body></html>", card);
  assert.equal(match.matched, true);
  assert.ok(match.via.includes("name"));
  const phoneMatch = verifySiteMatch("<html><body>Call us: 0712 345 678</body></html>", card);
  assert.equal(phoneMatch.matched, true);
  assert.ok(phoneMatch.via.includes("phone"));
  const unrelated = verifySiteMatch("<html><head><title>Nairobi Hardware Ltd</title></head><body>We sell cement and paint.</body></html>", card);
  assert.equal(unrelated.matched, false);
  assert.deepEqual(unrelated.via, []);
});

test("search social profile must match the business name", () => {
  const card = baseCard();
  const profile = socialProfileFromUrl("https://instagram.com/acmehairstudio", "https://instagram.com", null);
  assert.equal(searchProfileMatches(profile, { title: "Acme Hair Studio (@acmehairstudio) • Instagram" }, card), true);
  const other = socialProfileFromUrl("https://instagram.com/randomperson", "https://instagram.com", null);
  assert.equal(searchProfileMatches(other, { title: "Random Person (@randomperson) • Instagram" }, card), false);
  const handleMatch = socialProfileFromUrl("https://instagram.com/acme_ke", "https://instagram.com", null);
  assert.equal(searchProfileMatches(handleMatch, { title: "Acme Ke (@acme_ke) • Instagram" }, card), true);
});

test("scores: robots-disallowed is not scored as site gaps", () => {
  const site = { reachable: false, robots: "disallowed", status: null, error: "robots_disallowed" };
  const result = computeScores({ group: "salon", site, hasSiteRecord: true, hasEmail: false, hasPhone: true, hasSocial: false, socialPlatformCount: 0, domainChecked: true });
  assert.equal(result.robotsDisallowed, true);
  assert.equal(result.gapComponents.noMobileViewport, 0);
  assert.equal(result.gapComponents.websiteUnreachable, 0);
  assert.equal(result.gapComponents.noEmailRoute, 0);
  assert.equal(result.gapComponents.noTitle, 0);
  assert.equal(result.scores.confidence, 45);
  assert.ok(result.scores.gap.notes.some((n) => /robots\.txt disallows/.test(n)));
});

test("scores: 403 bot protection is not scored as a site gap", () => {
  const site = { reachable: false, robots: "allowed", status: 403, error: "http_403" };
  const result = computeScores({ group: "salon", site, hasSiteRecord: true, hasPhone: true });
  assert.equal(result.gapComponents.websiteUnreachable, 0);
  assert.equal(result.gapComponents.noEmailRoute, 0);
  assert.ok(result.scores.gap.notes.some((n) => /HTTP 403/.test(n)));
});

test("scores: measured gaps for a live website add up to the score", () => {
  const site = { reachable: true, matchesBusiness: true, robots: "allowed", status: 200, https: false, viewport: false, booking: false, whatsapp: false, title: "", h1: 0 };
  const result = computeScores({
    group: "salon", site, hasSiteRecord: true, hasEmail: false, hasPhone: true, hasSocial: false, socialPlatformCount: 0,
    domainChecked: true, rdapOk: true, archiveChecked: true, archiveFirstSnapshotAt: "2015-01-01T00:00:00Z", searchChecked: true, searchResultCount: 3, directoryHitCount: 1,
  });
  assert.equal(result.liveWebsite, true);
  assert.equal(result.gapComponents.noHttps, 15);
  assert.equal(result.gapComponents.noMobileViewport, 25);
  assert.equal(result.gapComponents.noBookingOrWhatsApp, 15);
  assert.equal(result.gapComponents.noTitle, 5);
  assert.equal(result.gapComponents.noH1, 5);
  assert.equal(result.gapComponents.noEmailRoute, 10);
  assert.equal(result.gapComponents.noSocialProfile, 10);
  assert.equal(result.scores.gap.score, 85);
  assert.equal(result.scores.gap.score, Object.values(result.gapComponents).reduce((a, b) => a + b, 0));
  assert.equal(result.scores.presence.score, 35 + 10 + 0 + 0);
  assert.equal(result.scores.reach.score, 15 + 20 + 5 + 10 + 10);
  assert.equal(result.scores.confidence, 85);
  assert.equal(computeScores({ group: "salon", site, hasSiteRecord: true, hasPhone: true, emailObservedOnSite: true }).scores.confidence, 60);
  assert.equal(result.scores.reach.metrics, undefined);
});

test("scores: no-website gap depends on checks actually run", () => {
  const base = { group: "salon", hasSiteRecord: false, hasEmail: true, hasPhone: true, hasSocial: true, socialPlatformCount: 1 };
  const none = computeScores({ ...base });
  assert.equal(none.gapComponents.noWebsiteFound, 25);
  const emailCandidate = computeScores({ ...base, candidateAttempted: true });
  assert.equal(emailCandidate.gapComponents.noWebsiteFound, 30);
  const withSearch = computeScores({ ...base, candidateAttempted: true, searchChecked: true });
  assert.equal(withSearch.gapComponents.noWebsiteFound, 40);
  const blocked = computeScores({ ...base, candidateAttempted: true, candidateBlockedRobots: true });
  assert.equal(blocked.gapComponents.noWebsiteFound, 15);
  assert.ok(blocked.scores.gap.notes.some((n) => /robots\.txt disallows access/.test(n)));
});

test("scores: closed business gets zero fit; unreachable sites are scored by status", () => {
  const closed = computeScores({ group: "dental", closed: true, hasEmail: true, hasPhone: true });
  assert.equal(closed.scores.fit.score, 0);
  assert.ok(closed.scores.fit.signals[0].includes("do not contact"));

  const notFound = computeScores({ group: "hardware", site: { reachable: false, robots: "allowed", status: 404, error: "http_404" }, hasSiteRecord: true, hasPhone: true });
  assert.equal(notFound.gapComponents.websiteUnreachable, 15);
  const timeout = computeScores({ group: "hardware", site: { reachable: false, robots: "allowed", status: null, error: "timeout" }, hasSiteRecord: true, hasPhone: true });
  assert.equal(timeout.gapComponents.websiteUnreachable, 10);
  const mismatch = computeScores({ group: "hardware", site: { reachable: true, matchesBusiness: false, robots: "allowed", status: 200 }, hasSiteRecord: true, hasPhone: true });
  assert.equal(mismatch.liveWebsite, false);
  assert.equal(mismatch.gapComponents.websiteUnreachable, 0);
});

test("narrative: offers and rationale stay grounded", () => {
  const noSite = buildNarrative({
    name: "Acme Salon", group: "salon", area: "Kilimani", hasSiteRecord: false, liveWebsite: false,
    gapComponents: { noWebsiteFound: 40, noEmailRoute: 0 }, gapScore: 40, hasEmail: true, hasPhone: true,
    socialPlatforms: ["instagram"], candidateAttempted: true, searchChecked: true,
  });
  assert.equal(noSite.recommendation.offer, "website");
  assert.equal(noSite.recommendation.channel, "email");
  assert.match(noSite.recommendation.rationale, /No live website was found/);
  assert.match(noSite.summary, /Acme Salon \(salon in Kilimani\): no live website found/);

  const plain = buildNarrative({
    name: "Acme Salon", group: "salon", hasSiteRecord: true, liveWebsite: true,
    site: { reachable: true, matchesBusiness: true, https: false, viewport: true, booking: true, whatsapp: false, title: "Acme", h1: 1, status: 200, finalUrl: "http://acme.co.ke", url: "http://acme.co.ke" },
    gapComponents: { noHttps: 15 }, gapScore: 15, hasEmail: true, hasPhone: true, socialPlatforms: [],
  });
  assert.equal(plain.recommendation.offer, "care");
  assert.match(plain.summary, /plain HTTP/);

  const booking = buildNarrative({
    name: "Acme Salon", group: "salon", hasSiteRecord: true, liveWebsite: true,
    site: { reachable: true, matchesBusiness: true, https: true, viewport: true, booking: false, whatsapp: false, title: "Acme", h1: 1, status: 200, finalUrl: "https://acme.co.ke", url: "https://acme.co.ke" },
    gapComponents: { noBookingOrWhatsApp: 15 }, gapScore: 15, hasPhone: true, socialPlatforms: [],
  });
  assert.equal(booking.recommendation.offer, "booking");
  assert.equal(booking.recommendation.channel, "phone");

  const mismatch = buildNarrative({
    name: "Acme Salon", group: "salon", hasSiteRecord: true, liveWebsite: false,
    site: { reachable: true, matchesBusiness: false, status: 200, url: "https://acme.co.ke", title: "Other" },
    gapComponents: {}, gapScore: 0, hasPhone: true, socialPlatforms: [],
  });
  assert.equal(mismatch.recommendation.offer, "other");
  assert.match(mismatch.recommendation.rationale, /does not mention the business/);

  const closed = buildNarrative({ name: "Gone Salon", group: "salon", closed: true, hasSiteRecord: false });
  assert.equal(closed.recommendation.offer, "other");
  assert.match(closed.summary, /do not contact/);
});

test("parseArgs handles flags and rejects unknown arguments", () => {
  const args = parseArgs(["--limit", "3", "--category", "dental,salon", "--no-search", "--only", "rc_1,rc_2", "--refresh"]);
  assert.equal(args.limit, 3);
  assert.deepEqual(args.categories, ["dental", "salon"]);
  assert.equal(args.search, false);
  assert.deepEqual(args.only, ["rc_1", "rc_2"]);
  assert.equal(args.refresh, true);
  assert.equal(args.wayback, true);
  assert.throws(() => parseArgs(["--bogus"]), /unknown argument/);
  assert.throws(() => parseArgs(["--limit"]), /missing value/);
});

test("selectCandidates skips state-processed cards unless refresh", () => {
  const cards = [baseCard({ id: "rc_one000000000001", identity: { name: "One Salon", emails: ["a@one.co.ke"] } }), baseCard({ id: "rc_two000000000002", identity: { name: "Two Salon", emails: ["a@two.co.ke"] } })];
  const index = buildCardIndex(cards);
  cards[0].contacts = [{ type: "email", value: "a@one.co.ke", source: "overture", verified: "single_source", confidence: 0.45 }];
  cards[1].contacts = [{ type: "email", value: "a@two.co.ke", source: "overture", verified: "single_source", confidence: 0.45 }];
  const state = { cards: { "rc_one000000000001": { lastRunAt: "2026-12-17T00:00:00Z" } } };
  const args = { only: [], categories: [], refresh: false };
  assert.deepEqual(selectCandidates(cards, { args, index, state }).map((c) => c.card.id), ["rc_two000000000002"]);
  assert.equal(selectCandidates(cards, { args: { ...args, refresh: true }, index, state }).length, 2);
  assert.deepEqual(selectCandidates(cards, { args: { ...args, only: ["rc_one000000000001"] }, index, state }).map((c) => c.card.id), ["rc_one000000000001"]);
});

test("value score rewards ability/willingness to invest and stays explainable", () => {
  const premium = computeValue({
    group: "dental", area: "Kilimani", liveWebsite: true, bookingOrWhatsApp: true,
    customDomainEmail: true, emails: ["dr.otieno@lakedental.co.ke"], observedEmailOnSite: true,
    hasPhone: true, socialPlatformCount: 3,
    rdapRegisteredAt: "2019-01-01T00:00:00Z", archiveFirstSnapshotAt: "2020-01-01T00:00:00Z",
  });
  assert.equal(premium.score, 100);
  assert.deepEqual(premium.components, {
    categoryPotential: 25, digitalInvestment: 25, businessMaturity: 20, decisionAccess: 15, locationPremium: 15,
  });
  assert.equal(premium.components.categoryPotential, 25);
  assert.ok(premium.signals.includes("named inbox"));
  assert.ok(premium.notes[0].includes("not a verified budget"));

  const lean = computeValue({
    group: "restaurant", area: "Mlolongo", liveWebsite: false, bookingOrWhatsApp: false,
    customDomainEmail: false, emails: ["thebarcode2023@gmail.com"], observedEmailOnSite: false,
    hasPhone: true, socialPlatformCount: 1, rdapRegisteredAt: null, archiveFirstSnapshotAt: null,
  });
  assert.ok(lean.score < premium.score);
  assert.equal(lean.components.categoryPotential, 12);
  assert.equal(lean.components.businessMaturity, 0);
  assert.equal(lean.components.locationPremium, 8);
  assert.equal(lean.score, lean.components.categoryPotential + lean.components.digitalInvestment + lean.components.decisionAccess + lean.components.locationPremium);

  const generic = computeValue({ group: "salon", area: "Westlands", emails: ["info@salon.co.ke"], hasPhone: true, liveWebsite: true });
  assert.ok(!generic.signals.includes("named inbox"));

  const closed = computeValue({ group: "dental", closed: true, liveWebsite: true, hasPhone: true });
  assert.equal(closed.score, 0);
  assert.ok(closed.signals[0].includes("permanently closed"));
});

test("priority multiplies deal value by win probability", () => {
  const p = computePriority({ valueScore: 80, fitScore: 100, gapScore: 50, confidence: 90 });
  assert.equal(p.dealValue, 80);
  assert.equal(p.winProbability, 81);
  assert.equal(p.score, 65);
  assert.ok(p.notes[0].includes("deal value"));

  const closed = computePriority({ valueScore: 100, fitScore: 100, gapScore: 100, confidence: 100, closed: true });
  assert.equal(closed.score, 0);

  const highValue = computePriority({ valueScore: 90, fitScore: 85, gapScore: 40, confidence: 60 });
  const lowValue = computePriority({ valueScore: 30, fitScore: 85, gapScore: 40, confidence: 60 });
  assert.ok(highValue.score > lowValue.score);
});

test("opportunity puts need first and uses value only as a tie-breaker", () => {
  const polished = computeOpportunity({
    valueScore: 100, fitScore: 100, gapScore: 5, confidence: 95,
    websiteQuality: 99, liveWebsite: true, hasEmail: true, hasPhone: true, hasSocial: true,
  });
  const noSite = computeOpportunity({
    valueScore: 60, fitScore: 80, gapScore: 40, confidence: 70,
    websiteQuality: null, liveWebsite: false, hasEmail: true, hasPhone: true, hasSocial: true,
  });
  const brokenSite = computeOpportunity({
    valueScore: 55, fitScore: 80, gapScore: 25, confidence: 80,
    websiteQuality: 70, liveWebsite: true, hasEmail: true, hasPhone: true, hasSocial: false,
  });
  assert.ok(noSite.score > polished.score, `expected no-site ${noSite.score} > polished ${polished.score}`);
  assert.ok(brokenSite.score > polished.score, `expected broken-site ${brokenSite.score} > polished ${polished.score}`);
  assert.equal(noSite.need, 100);
  assert.equal(polished.need, 5);
  assert.ok(polished.components.valueNudge <= 5);

  const noRoute = computeOpportunity({
    valueScore: 90, fitScore: 90, gapScore: 80, confidence: 90,
    websiteQuality: null, liveWebsite: false, hasEmail: false, hasPhone: false, hasSocial: false,
  });
  assert.ok(noRoute.score <= 40);
  assert.ok(noRoute.notes.some((n) => n.includes("capped")));

  const closed = computeOpportunity({ closed: true, valueScore: 100, fitScore: 100, gapScore: 100 });
  assert.equal(closed.score, 0);
});

test("ranking prefers high-value leads when need and contactability are similar", () => {
  const dental = baseCard({ id: "rc_valuedental0001", identity: { name: "Valued Dental", categoryGroup: "dental", area: "Westlands", emails: ["care@valuedental.co.ke"] } });
  const cafe = baseCard({ id: "rc_valuecafe000001", identity: { name: "Value Cafe", categoryGroup: "restaurant", area: "Mlolongo", emails: ["valuecafe@gmail.com"] } });
  for (const c of [dental, cafe]) {
    c.contacts = [{ type: "email", value: c.identity.emails[0], source: "overture", verified: "single_source", confidence: 0.45 }];
  }
  const ranked = rankEligible([cafe, dental], buildCardIndex([cafe, dental]));
  assert.deepEqual(ranked.map((r) => r.card.id), ["rc_valuedental0001", "rc_valuecafe000001"]);
  assert.ok(ranked[0].provisionalValue > ranked[1].provisionalValue);
});

test("account fit separates mid-market targets from micro local businesses", () => {
  const accounting = computeAccountFit({
    group: "professional", area: "Westlands", hasWebsite: true, liveWebsite: true,
    bookingOrWhatsApp: false, customDomainEmail: true,
    emails: ["jane@accountingfirm.co.ke", "info@accountingfirm.co.ke"],
    hasPhone: true, phoneCount: 2, emailCount: 2, socialPlatformCount: 2,
    rdapRegisteredAt: "2018-01-01T00:00:00Z", archiveFirstSnapshotAt: "2019-01-01T00:00:00Z",
  });
  const cafe = computeAccountFit({
    group: "restaurant", area: "Mlolongo", hasWebsite: false, emails: ["cafe@gmail.com"],
    hasPhone: true, phoneCount: 1, emailCount: 1, socialPlatformCount: 1,
  });
  assert.ok(accounting.score >= 85, `expected enterprise accounting score, got ${accounting.score}`);
  assert.equal(accounting.tier, "enterprise");
  assert.ok(cafe.score < 55, `expected local cafe below high-ticket tier, got ${cafe.score}`);
  assert.ok(["small", "micro"].includes(cafe.tier));
  assert.ok(accounting.signals.includes("custom-domain email"));
  assert.ok(accounting.notes[0].includes("not verified revenue"));
  assert.equal(accountTierFor(70), "core");
  assert.equal(accountTierFor(55), "high_ticket_local");
  assert.equal(accountTierFor(35), "small");
  assert.equal(accountTierFor(34), "micro");
  assert.equal(accountFitForClosed(), "closed");
});

function accountFitForClosed() {
  return computeAccountFit({ group: "professional", closed: true, hasWebsite: true }).tier;
}

test("contact quality prefers website-observed, custom-domain named inboxes over free generic ones", () => {
  const observed = computeContactQuality({
    emails: ["jane@accountingfirm.co.ke"], emailObservedOnSite: true, hasPhone: true, hasSocial: true,
  });
  const customNamed = computeContactQuality({ emails: ["jane@accountingfirm.co.ke"], hasPhone: true });
  const customGeneric = computeContactQuality({ emails: ["info@accountingfirm.co.ke"], emailObservedOnSite: true });
  const freeNamed = computeContactQuality({ emails: ["janewanjiku@gmail.com"] });
  const freeGeneric = computeContactQuality({ emails: ["info@gmail.com"] });
  assert.ok(observed.score > customNamed.score);
  assert.ok(customNamed.score > freeNamed.score);
  assert.ok(customGeneric.score > freeGeneric.score);
  assert.match(observed.label, /website-observed/);
  assert.match(customNamed.label, /custom domain · named inbox/);
  assert.match(freeGeneric.label, /free webmail · role inbox/);
  assert.ok(computeContactQuality({ hasWhatsApp: true }).score > computeContactQuality({ hasSocial: true }).score);
});

test("opportunity rewards stronger contact route quality when provided", () => {
  const base = { valueScore: 60, fitScore: 80, gapScore: 50, confidence: 80, liveWebsite: false, hasEmail: true, hasPhone: true, hasSocial: true };
  const custom = computeOpportunity({ ...base, contactQuality: 95 });
  const freeGeneric = computeOpportunity({ ...base, contactQuality: 35 });
  assert.ok(custom.score > freeGeneric.score);
  assert.equal(custom.reachability, 95);
  assert.equal(freeGeneric.reachability, 35);
});

test("queue ranking puts a mid-market professional lead ahead of a local restaurant", () => {
  const firm = baseCard({ id: "rc_targetfirm000001", identity: { name: "Target Law Firm", categoryGroup: "professional", area: "Upper Hill", emails: ["care@targetlaw.co.ke"] } });
  const cafe = baseCard({ id: "rc_localtreat000001", identity: { name: "Local Treats", categoryGroup: "restaurant", area: "Mlolongo", emails: ["localtreats@gmail.com"] } });
  for (const c of [firm, cafe]) {
    c.contacts = [{ type: "email", value: c.identity.emails[0], source: "overture", verified: "single_source", confidence: 0.45 }];
  }
  const ranked = rankEligible([cafe, firm], buildCardIndex([cafe, firm]));
  assert.equal(ranked[0].card.id, "rc_targetfirm000001");
  assert.ok(["enterprise", "core", "high_ticket_local"].includes(ranked[0].accountFit.tier));
  assert.ok(ranked[0].accountFit.score > ranked[1].accountFit.score);
});

test("serialiseCards round-trips gzip JSONL", () => {
  const cards = [baseCard({ id: "rc_one000000000001" }), baseCard({ id: "rc_two000000000002" })];
  const buf = serialiseCards(cards);
  const lines = gunzipSync(buf).toString("utf8").trim().split("\n");
  assert.equal(lines.length, 2);
  assert.equal(JSON.parse(lines[0]).id, "rc_one000000000001");
});
