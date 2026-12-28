import { test } from "node:test";
import assert from "node:assert/strict";
import { matchDiscoveryCategory } from "./catalog.js";
import { buildOverpassQuery, resolveGazetteerArea, runProviderWaterfall, type DiscoveryCandidate, type DiscoveryProvider } from "./providers.js";
import { parseWebsiteHtml, screenWebsite } from "./screen.js";
import { buildDiscoveryCard, screenDiscoveryCandidates } from "./cards.js";

function candidate(overrides: Partial<DiscoveryCandidate> = {}): DiscoveryCandidate {
  return {
    provider: "osm_overpass",
    sourceId: "osm:node/1",
    name: "Vimak Dental Centre",
    categoryKey: "dental",
    categoryGroup: "dental",
    categoryLabel: "Dental clinics",
    area: "Westlands",
    country: "KE",
    website: "https://vimakdental.co.ke",
    phone: "+254700000001",
    email: null,
    address: "Westlands, Nairobi",
    lat: -1.26,
    lng: 36.8,
    socials: [],
    sourceUrl: "https://www.openstreetmap.org/node/1",
    observedAt: "2026-12-28T08:00:00.000Z",
    ...overrides,
  };
}

test("discovery categories, gazetteer areas and Overpass query stay safe and target the area", () => {
  assert.equal(matchDiscoveryCategory("dentists")?.key, "dental");
  assert.equal(matchDiscoveryCategory("garage")?.key, "automotive");
  assert.equal(matchDiscoveryCategory("unknown trade"), null);
  const area = resolveGazetteerArea("Westlands");
  assert.ok(area);
  assert.equal(area?.country, "KE");
  assert.ok(area!.radiusKm >= 3);
  const query = buildOverpassQuery(matchDiscoveryCategory("dental")!, area!, 6);
  assert.match(query, /\[out:json\]\[timeout:20\]/);
  assert.match(query, /nwr\["amenity"="dentist"\]\(around:\d+,-1\.26730,36\.80650\);/);
  assert.match(query, /out center tags 12;/);
  // Unknown areas resolve to null offline instead of guessing a wrong location.
  assert.equal(resolveGazetteerArea("Atlantis"), null);
});

test("provider waterfall falls through failures and deduplicates candidates", async () => {
  const first: DiscoveryProvider = {
    id: "broken",
    label: "Broken Provider",
    available: () => true,
    async search() { throw new Error("boom"); },
  };
  const second: DiscoveryProvider = {
    id: "working",
    label: "Working Provider",
    available: () => true,
    async search() {
      return [candidate(), candidate({ sourceId: "osm:node/2", name: "Vimak Dental Centre Westlands" })];
    },
  };
  const area = resolveGazetteerArea("Westlands")!;
  const result = await runProviderWaterfall([first, second], { category: "dental", area: "Westlands", limit: 5 }, area, { limit: 5, env: {} });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.attempts.length, 2);
  assert.equal(result.attempts[0]?.ok, false);
  assert.match(result.attempts[0]?.error ?? "", /boom/);
  assert.equal(result.attempts[1]?.ok, true);
  assert.equal(result.attempts[1]?.candidates, 1);
});

test("website screening derives measured findings from public HTML only", async () => {
  const html = `<!doctype html><html><head><title>Vimak Dental</title></head><body><h1>Welcome</h1><a href="mailto:hello@vimakdental.co.ke">Email</a><a href="tel:+254700000001">Call</a><p>Book an appointment today</p></body></html>`;
  const parsed = parseWebsiteHtml({ html, url: "http://vimakdental.co.ke", finalUrl: "http://vimakdental.co.ke", status: 200, observedAt: "2026-12-28T08:00:00.000Z" });
  assert.equal(parsed.reachable, true);
  assert.equal(parsed.https, false);
  assert.equal(parsed.viewport, false);
  assert.equal(parsed.bookingOrWhatsApp, true);
  assert.deepEqual(parsed.emails, ["hello@vimakdental.co.ke"]);
  assert.ok(parsed.findings.some((finding) => finding.code === "site_not_secure"));
  assert.ok(parsed.findings.some((finding) => finding.code === "not_mobile_friendly"));
  assert.ok(parsed.findings.some((finding) => finding.code === "missing_seo_description"));
  assert.ok(parsed.websiteScore < 100);

  const unreachable = await screenWebsite("https://dead.example.co.ke", {
    fetchImpl: (async () => new Response("not found", { status: 404, headers: { "content-type": "text/html" } })) as typeof fetch,
    observedAt: "2026-12-28T08:00:00.000Z",
  });
  assert.equal(unreachable.reachable, false);
  assert.equal(unreachable.findings[0]?.code, "website_unreachable");
});

test("discovered candidates become grounded Recon Cards with citations and honest scores", async () => {
  const fetchImpl = (async () => new Response(
    `<!doctype html><html><head><title>Vimak Dental</title><meta name="description" content="Family dental clinic in Westlands"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>Gentle dental care</h1><form action="/book"><button>Book</button></form><a href="mailto:hello@vimakdental.co.ke">Email</a></body></html>`,
    { status: 200, headers: { "content-type": "text/html" } },
  )) as typeof fetch;
  const screened = await screenDiscoveryCandidates([candidate()], { fetchImpl, observedAt: "2026-12-28T08:00:00.000Z" });
  assert.equal(screened.length, 1);
  const built = buildDiscoveryCard(screened[0]!.candidate, screened[0]!.screening, { now: new Date("2026-12-28T08:00:00.000Z") });
  assert.match(built.cardId, /^rc_[a-f0-9]{16}$/);
  const card = built.card as Record<string, any>;
  assert.equal(card.identity.website, "https://vimakdental.co.ke");
  assert.ok(card.evidence.some((entry: any) => entry.method === "overture_attr" && entry.sourceUrl));
  assert.ok(card.evidence.some((entry: any) => entry.method === "site_fetch"));
  assert.ok(built.row.contactQuality >= 60);
  assert.equal(built.row.observedAt.toISOString(), "2026-12-28T08:00:00.000Z");
  assert.ok(built.row.opportunity >= 0 && built.row.opportunity <= 100);
  assert.equal(built.row.status, "screened");
});
