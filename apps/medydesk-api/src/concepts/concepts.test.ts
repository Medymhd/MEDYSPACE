import { test } from "node:test";
import assert from "node:assert/strict";
import { ART_DIRECTIONS, DIRECTION_KEYS, MOMENT_KEYS, SIGNATURE_MOMENTS, directionForCategory } from "./designSystem.js";
import { CONCEPT_TASKS, selectBestModel, type ConceptModelScoreRow } from "./modelRouter.js";
import { buildDifferentiationPlan, findSimilarProjects, chooseDirectionAndMoment, type MemoryProject } from "./memory.js";
import { buildConceptPreviewHtml, buildFallbackCopy, generativeHeroArt, inspectConceptPreview, validateConceptCopy } from "./previewBuilder.js";
import { SECTION_LIBRARY } from "./designSystem.js";
import { prepareUploadVideo, isVideoUpload } from "./videoAssets.js";
import { buildConceptCopyPrompts } from "./copy.js";

function score(overrides: Partial<ConceptModelScoreRow>): ConceptModelScoreRow {
  return {
    task: "concept.copy",
    provider: "groq",
    model: "model-a",
    uiUxScore: 80,
    reliabilityScore: 80,
    accessibilityScore: 80,
    performanceScore: 80,
    responsivenessScore: 80,
    sampleCount: 3,
    active: true,
    ...overrides,
  };
}

test("concept studio ships five art directions, five signature moments and category fit", () => {
  assert.equal(DIRECTION_KEYS.length, 5);
  assert.equal(MOMENT_KEYS.length, 5);
  assert.ok(ART_DIRECTIONS.monochrome_precision);
  assert.ok(ART_DIRECTIONS.editorial_luxury);
  assert.ok(ART_DIRECTIONS.bold_pioneer);
  assert.ok(ART_DIRECTIONS.cinematic_noir);
  assert.ok(ART_DIRECTIONS.organic_modern);
  assert.ok(SIGNATURE_MOMENTS.spatial_orbit);
  assert.ok(SIGNATURE_MOMENTS.editorial_collage);
  assert.ok(SIGNATURE_MOMENTS.cinematic_reveal);
  assert.ok(SIGNATURE_MOMENTS.bento_stage);
  assert.equal(directionForCategory("dental"), "monochrome_precision");
  assert.equal(directionForCategory("interior design"), "editorial_luxury");
  assert.equal(directionForCategory("school"), "bold_pioneer");
  assert.equal(directionForCategory("automotive"), "cinematic_noir");
  assert.equal(directionForCategory("restaurant"), "organic_modern");
  assert.ok(SECTION_LIBRARY.length >= 35, "section library should offer 35+ composable sections/variants");
});

test("generative art, video assets, flagship ambient sound and section composition are wired", () => {
  const art = generativeHeroArt({ seed: "Vimak Dental|dental|editorial_luxury", direction: "editorial_luxury", momentKey: "editorial_collage" });
  assert.match(art, /data-gen-art="true"/);
  assert.match(art, /<svg/);
  const copy = buildFallbackCopy({ business: "Vimak Dental Centre", category: "dental", city: "Westlands" });
  const html = buildConceptPreviewHtml({
    business: "Vimak Dental Centre", category: "dental", city: "Westlands", email: "hello@vimak.co.ke",
    direction: ART_DIRECTIONS.editorial_luxury!, momentKey: "editorial_collage", copy, tier: "flagship",
    assets: [{ kind: "video", filename: "clinic.mp4", dataUrl: "data:video/mp4;base64,AAAA" }],
  });
  assert.match(html, /<video[^>]+aria-label="[^"]+"/);
  assert.match(html, /data-gen-art="true"/);
  assert.match(html, /sound-toggle/);
  assert.match(html, /class="quick-actions"/);
  assert.match(html, /class="facts-strip"/);
  const qa = inspectConceptPreview(html, copy, "editorial_collage", { tier: "flagship", assetCount: 1 });
  assert.ok(qa.checks.find((c) => c.id === "assets")?.passed);
  assert.ok(qa.checks.find((c) => c.id === "flagship")?.passed);
  assert.ok(qa.checks.find((c) => c.id === "generative_art")?.passed);
});

test("video uploads validate MP4/WebM magic bytes and reject disguised content", () => {
  const mp4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
  const prepared = prepareUploadVideo(mp4.toString("base64"));
  assert.equal(prepared.mimeType, "video/mp4");
  assert.equal(prepared.format, "mp4");
  assert.equal(isVideoUpload({ filename: "clip.mp4" }), true);
  assert.equal(isVideoUpload({ filename: "logo.png" }), false);
  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
  assert.equal(prepareUploadVideo(webm.toString("base64")).mimeType, "video/webm");
  assert.throws(() => prepareUploadVideo(Buffer.from("<svg></svg>").toString("base64")), /invalid_video_format/);
});

test("concept revision prompts include the previous copy and owner instruction", () => {
  const previous = buildFallbackCopy({ business: "Vimak Dental Centre", category: "dental", city: "Westlands" });
  const prompts = buildConceptCopyPrompts({
    business: "Vimak Dental Centre", category: "dental", city: "Westlands",
    summary: "Family dental clinic", findings: [], evidence: [], tone: [], bannedClaims: [],
    directionLabel: ART_DIRECTIONS.monochrome_precision!.label,
    directionMood: ART_DIRECTIONS.monochrome_precision!.mood,
    previousCopy: previous,
    revisionInstruction: "Make the hero shorter and warmer; keep the paper palette.",
  });
  assert.match(prompts.system, /REVISION MODE/i);
  assert.match(prompts.system, /CURRENT COPY TO REVISE/i);
  assert.match(prompts.system, /"headline"/);
  assert.match(prompts.user, /Make the hero shorter and warmer/);
});

test("model routing chooses highest measured UI/UX score above quality floors and availability", () => {
  const available = [{ provider: "groq", defaultModel: "default-groq" }, { provider: "openrouter", defaultModel: "default-or" }];
  const scores = [
    score({ provider: "groq", model: "cheap-good", uiUxScore: 86, reliabilityScore: 75, accessibilityScore: 70 }),
    score({ provider: "openrouter", model: "design-star", uiUxScore: 94, reliabilityScore: 72, accessibilityScore: 78, costPerConcept: 0.12 }),
    score({ provider: "openrouter", model: "flaky-genius", uiUxScore: 99, reliabilityScore: 30, accessibilityScore: 90 }),
    score({ provider: "gemini", model: "not-configured", uiUxScore: 98, reliabilityScore: 90, accessibilityScore: 90 }),
    score({ provider: "groq", model: "unmeasured", uiUxScore: 100, reliabilityScore: 95, accessibilityScore: 95, sampleCount: 0 }),
  ];
  const pick = selectBestModel("concept.copy", scores, { available });
  assert.equal(pick.provider, "openrouter");
  assert.equal(pick.model, "design-star");
  assert.equal(pick.reason, "scoreboard");
  assert.equal(pick.uiUxScore, 94);

  const noGood = selectBestModel("concept.copy", [score({ provider: "openrouter", model: "flaky", reliabilityScore: 10 })], { available });
  assert.equal(noGood.reason, "fallback_unranked");
  assert.equal(noGood.provider, "groq");
  assert.equal(noGood.model, "default-groq");

  const none = selectBestModel("concept.copy", [], { available: [] });
  assert.equal(none.reason, "no_provider_configured");
  assert.equal(none.provider, null);
  assert.equal(CONCEPT_TASKS.includes("concept.critic"), true);
});

test("project memory finds similar work and forces a different direction/moment pair", () => {
  const projects: MemoryProject[] = [
    {
      id: "p1", business: "Bright Smile Dental", category: "dental", city: "Westlands",
      artDirection: "monochrome_precision", signatureMoment: "spatial_orbit", status: "approved",
      briefJson: { tags: ["dental", "family"], services: ["check-ups", "whitening"] },
      feedbackJson: { ownerNotes: ["Loved the calm pacing"], issues: ["Hero felt too tall"] },
    },
    {
      id: "p2", business: "Harbour Dental", category: "dental", city: "Mombasa",
      artDirection: "bold_pioneer", signatureMoment: "kinetic_type", status: "landed",
      briefJson: { tags: ["dental"], services: ["implants"] }, feedbackJson: {},
    },
  ];
  const brief = { category: "dental", city: "Westlands", tags: ["dental", "family"], services: ["check-ups"] };
  const neighbors = findSimilarProjects(projects, brief);
  assert.equal(neighbors[0]?.id, "p1");
  assert.ok((neighbors[0]?.similarity ?? 0) > 50);
  assert.ok(neighbors[0]?.shared.includes("category"));

  const plan = buildDifferentiationPlan("monochrome_precision", "spatial_orbit", neighbors);
  assert.equal(plan.needsSeparation, true);
  assert.equal(plan.nearestBusiness, "Bright Smile Dental");
  assert.ok(plan.guidance.some((g) => /Do not repeat/.test(g)));
  assert.ok(plan.guidance.some((g) => /Hero felt too tall/.test(g)));

  const auto = chooseDirectionAndMoment({ category: "dental", neighbors });
  assert.equal(auto.direction, "monochrome_precision");
  assert.notEqual(auto.moment, "spatial_orbit");
  assert.equal(auto.changedForDiversity, true);

  const requested = chooseDirectionAndMoment({ category: "dental", requestedDirection: "monochrome_precision", requestedMoment: "spatial_orbit", neighbors });
  assert.equal(requested.changedForDiversity, true);
  assert.notEqual(`${requested.direction}:${requested.moment}`, "monochrome_precision:spatial_orbit");
});

test("fallback concept copy passes grounded checks and preview is responsive, accessible and interactive", () => {
  const copy = buildFallbackCopy({ business: "Vimak Dental Centre", category: "dental", city: "Westlands" });
  assert.equal(validateConceptCopy(copy).ok, true);
  const direction = ART_DIRECTIONS.monochrome_precision!;
  const html = buildConceptPreviewHtml({
    business: "Vimak Dental Centre",
    category: "dental",
    city: "Westlands",
    email: "hello@vimak.co.ke",
    phone: "+254700000000",
    website: "https://vimak.co.ke",
    direction,
    momentKey: "spatial_orbit",
    copy,
  });
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1"/);
  assert.match(html, /prefers-reduced-motion:reduce/);
  assert.match(html, /skip-link/);
  assert.match(html, /<h1[^>]*>A calmer kind of/);
  assert.match(html, /id="orbit-canvas"/);
  assert.match(html, /mailto:hello@vimak\.co\.ke/);
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.match(html, /data-theme="paper"/);
  assert.match(html, /class="theme-toggle"/);
  assert.match(html, /html\[data-theme="dark"\]/);
  assert.match(html, /id="experience"/);
  assert.match(html, /id="gallery"/);
  assert.match(html, /id="faq"/);
  assert.match(html, /Dental care · in detail/);
  assert.match(html, /What a visit should feel like/);
  assert.match(html, /How do I book an appointment\?/);
  const qa = inspectConceptPreview(html, copy, "spatial_orbit");
  assert.ok(qa.checks.some((c) => c.id === "theme_switch" && c.passed));
  assert.equal(qa.passed, true, JSON.stringify(qa.checks.filter((c) => !c.passed)));
  assert.ok(qa.scores.performance >= 90);
});

test("asset-aware and flagship previews embed validated images safely and add premium effects", () => {
  const copy = buildFallbackCopy({ business: "Nia Studio Interiors", category: "interior design", city: "Mombasa" });
  const pixel = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vuUAAA=";
  const html = buildConceptPreviewHtml({
    business: "Nia Studio Interiors",
    category: "interior design",
    city: "Mombasa",
    direction: ART_DIRECTIONS.editorial_luxury!,
    momentKey: "editorial_collage",
    copy,
    tier: "flagship",
    assets: [
      { id: "a1", kind: "logo", filename: "nia-logo.png", dataUrl: pixel },
      { id: "a2", kind: "photo", filename: "coastal-living.jpg", dataUrl: pixel },
      { id: "a3", kind: "photo", filename: "warm-kitchen.jpg", dataUrl: pixel },
      { id: "evil", kind: "photo", filename: "x", dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" },
    ],
  });
  assert.match(html, /tier-flagship/);
  assert.match(html, /cursor-glow/);
  assert.match(html, /brand-mark--asset/);
  assert.match(html, /class="hero-photo"/);
  assert.match(html, /id="gallery"/);
  assert.match(html, /alt="Nia Studio Interiors — coastal living"/);
  assert.doesNotMatch(html, /data:image\/svg\+xml;base64/);
  assert.doesNotMatch(html, /PHN2Zz4/);
  const qa = inspectConceptPreview(html, copy, "editorial_collage", { tier: "flagship", assetCount: 2 });
  assert.equal(qa.passed, true, JSON.stringify(qa.checks.filter((c) => !c.passed)));
  assert.ok(qa.checks.some((c) => c.id === "assets" && c.passed));
  assert.ok(qa.checks.some((c) => c.id === "flagship" && c.passed));
});

test("concept copy validation rejects invented claims/prices and builder escapes client text", () => {
  const copy = buildFallbackCopy({ business: "Test <script>alert(1)</script> Dental", category: "dental", city: "Nairobi" });
  copy.subheadline = "Award-winning dental clinic with 99% success rate and KES 20,000 whitening.";
  const bad = validateConceptCopy(copy);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.reason, /risky_claim/);

  const safeCopy = buildFallbackCopy({ business: "Test <script>alert(1)</script> Dental", category: "dental", city: "Nairobi" });
  const html = buildConceptPreviewHtml({
    business: "Test <script>alert(1)</script> Dental",
    direction: ART_DIRECTIONS.bold_pioneer!,
    momentKey: "kinetic_type",
    copy: safeCopy,
  });
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  const qa = inspectConceptPreview(html, safeCopy, "kinetic_type");
  assert.equal(qa.passed, true, JSON.stringify(qa.checks.filter((c) => !c.passed)));
});


test("cinematic noir defaults dark with engineered light toggle, highlights band and enquiry builder", () => {
  const copy = buildFallbackCopy({ business: "Otodrive Autogas", category: "automotive", city: "Nairobi" });
  const html = buildConceptPreviewHtml({
    business: "Otodrive Autogas",
    category: "automotive",
    city: "Nairobi",
    email: "hello@otodrive.co.ke",
    phone: "+254704644909",
    direction: ART_DIRECTIONS.cinematic_noir!,
    momentKey: "cinematic_reveal",
    copy,
    tier: "flagship",
    highlights: ["40%+ | Fuel saving versus petrol", "KEBS | Licensed conversion centre"],
    defaultTheme: "dark",
  });
  assert.match(html, /<html lang="en" data-theme="dark">/);
  assert.match(html, /html\[data-theme="dark"\]/);
  assert.match(html, /class="theme-toggle"/);
  assert.match(html, /hero-cinema/);
  assert.match(html, /letterbox/);
  assert.match(html, /hero-scrim/);
  assert.match(html, /cinema-proof/);
  assert.match(html, /40%\+/);
  assert.match(html, /id="enquiry-form"/);
  assert.match(html, /enquiry-mail/);
  assert.match(html, /wa\.me/);
  assert.match(html, /scroll-progress/);
  assert.match(html, /:root\{/);
  const qa = inspectConceptPreview(html, copy, "cinematic_reveal", { tier: "flagship" });
  assert.equal(qa.passed, true, JSON.stringify(qa.checks.filter((c) => !c.passed)));
  assert.ok(qa.checks.some((c) => c.id === "cinematic_hero" && c.passed));
  assert.ok(qa.checks.some((c) => c.id === "enquiry_builder" && c.passed));
});

test("bento stage and organic direction build a tactile product-led preview", () => {
  const copy = buildFallbackCopy({ business: "Tidy Touch", category: "wellness", city: "Nairobi" });
  const pixel = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vuUAAA=";
  const html = buildConceptPreviewHtml({
    business: "Tidy Touch",
    category: "wellness",
    city: "Nairobi",
    email: "hello@tidytouch.co.ke",
    direction: ART_DIRECTIONS.organic_modern!,
    momentKey: "bento_stage",
    copy,
    assets: [{ id: "a1", kind: "photo", filename: "team.jpg", dataUrl: pixel, role: "hero", description: "The Tidy Touch team preparing a calm studio" }],
  });
  assert.match(html, /direction-organic_modern/);
  assert.match(html, /moment-bento_stage/);
  assert.match(html, /bento-stage/);
  assert.match(html, /bento-grid/);
  assert.match(html, /The Tidy Touch team preparing a calm studio/);
  assert.match(html, /data-theme="paper"/);
  const qa = inspectConceptPreview(html, copy, "bento_stage", { assetCount: 1 });
  assert.equal(qa.passed, true, JSON.stringify(qa.checks.filter((c) => !c.passed)));
  assert.ok(qa.checks.some((c) => c.id === "bento_stage" && c.passed));
});

test("copy prompts include brief details, assets, conversation and quality benchmarks", () => {
  const prompts = buildConceptCopyPrompts({
    business: "Tidy Touch",
    category: "wellness",
    city: "Nairobi",
    summary: "Calm cleaning for studios",
    findings: [],
    evidence: [],
    tone: [],
    bannedClaims: [],
    directionLabel: "Organic Modern",
    directionMood: "warm",
    briefNotes: "Emphasise gentle products and same-week booking",
    mood: "calm and premium",
    audience: ["wellness studios"],
    services: ["Deep studio clean"],
    tags: ["wellness", "calm"],
    highlights: ["500+ | studios cared for"],
    assets: [{ kind: "photo", filename: "studio.jpg", description: "Sunlit yoga studio after cleaning", role: "hero" }],
    conversationContext: [{ role: "user", content: "Make it warmer" }, { role: "assistant", content: "Updated the direction." }],
  });
  assert.match(prompts.system, /MEDYSPACE/);
  assert.match(prompts.system, /OTODRIVE/);
  assert.match(prompts.user, /Emphasise gentle products/);
  assert.match(prompts.user, /Sunlit yoga studio after cleaning/);
  assert.match(prompts.user, /Make it warmer/);
  assert.match(prompts.user, /500\+ \| studios cared for/);
});
