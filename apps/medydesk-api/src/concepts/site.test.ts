import { test } from "node:test";
import assert from "node:assert/strict";
import { ART_DIRECTIONS } from "./designSystem.js";
import { buildConceptPreviewHtml, buildFallbackCopy, inspectConceptPreview } from "./previewBuilder.js";
import { parseConceptCopy, readSiteState, parseEnquiryContact, enquiryReference, sitePublicUrl } from "./site.js";

test("preview inline script compiles for links and published-site form modes", () => {
  const copy = buildFallbackCopy({ business: "Vimak Dental", category: "dental", city: "Westlands" });
  for (const mode of ["links", "form"] as const) {
    const html = buildConceptPreviewHtml({
      business: "Vimak Dental",
      category: "dental",
      city: "Westlands",
      email: "hello@vimak.co.ke",
      phone: "+254700000001",
      direction: ART_DIRECTIONS.cinematic_noir!,
      momentKey: "cinematic_reveal",
      copy,
      tier: "flagship",
      ...(mode === "form" ? { formEndpoint: "/sites/s_demo/enquiry" } : {}),
    });
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    assert.ok(scripts.length >= 1);
    for (const script of scripts) {
      assert.doesNotThrow(() => new Function(script), `inline script must compile (${mode})`);
    }
    const qa = inspectConceptPreview(html, copy, "cinematic_reveal", { tier: "flagship" });
    assert.equal(qa.passed, true, `${mode}: ${JSON.stringify(qa.checks.filter((c) => !c.passed))}`);
    const enquiry = qa.checks.find((c) => c.id === "enquiry_builder");
    assert.equal(enquiry?.passed, true);
    if (mode === "form") {
      assert.match(html, /data-endpoint="\/sites\/s_demo\/enquiry"/);
      assert.match(html, /fetch\(formEndpoint/);
      assert.match(html, /name="_hp"/);
      assert.match(html, /Nothing is sent until you press the button/);
    } else {
      assert.ok(!html.includes("data-endpoint="));
      assert.match(html, /wa\.me/);
    }
  }
});

test("a form-only published concept works without an email or phone number", () => {
  const copy = buildFallbackCopy({ business: "Fresh Fold", category: "laundry", city: "Nairobi" });
  const html = buildConceptPreviewHtml({
    business: "Fresh Fold",
    category: "laundry",
    city: "Nairobi",
    direction: ART_DIRECTIONS.organic_modern!,
    momentKey: "spatial_orbit",
    copy,
    formEndpoint: "/sites/s_fresh/enquiry",
  });
  assert.match(html, /id="enquiry-form"/);
  const qa = inspectConceptPreview(html, copy, "spatial_orbit", {});
  const enquiry = qa.checks.find((c) => c.id === "enquiry_builder");
  assert.equal(enquiry?.passed, true);
});

test("site state and enquiry helpers are bounded and safe", () => {
  assert.equal(readSiteState({}), null);
  const site = readSiteState({ site: { slug: "s_abc", status: "live", publishedAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z" } });
  assert.equal(site?.status, "live");
  assert.equal(readSiteState({ site: { slug: "s_abc", status: "weird" } })?.status, "unpublished");
  assert.deepEqual(parseEnquiryContact("Hello@Example.co.ke"), { email: "hello@example.co.ke", phone: "" });
  assert.deepEqual(parseEnquiryContact("+254 700 000 001"), { email: "", phone: "+254700000001" });
  assert.match(enquiryReference(), /^ENQ-[A-F0-9]{6}$/);
  assert.equal(sitePublicUrl("s_abc", "https://api.medyspace.co.ke/"), "https://api.medyspace.co.ke/sites/s_abc");
  const copy = parseConceptCopy({
    headline: "Gentle dentistry", headlineAccent: "clearly explained",
    subheadline: "A calm clinic", primaryCta: "Book", secondaryCta: "Services",
    services: [{ title: "A", body: "a" }, { title: "B", body: "b" }, { title: "C", body: "c" }],
    approach: [{ title: "1", body: "a" }, { title: "2", body: "b" }, { title: "3", body: "c" }],
  });
  assert.ok(copy);
  assert.equal(copy!.services.length, 3);
});
