import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFallbackAnalysis, htmlToPlainText, inferBusinessNameFromUrl, isBotChallengeHtml, playbookConfigFromAnalysis } from "./analyze.js";

test("onboarding HTML reader keeps content and drops scripts/styles", () => {
  const text = htmlToPlainText("<html><head><style>.x{color:red}</style><script>alert(1)</script><title>Acme Clinic</title></head><body><h1>Dental care in Nairobi</h1><p>Book a check-up &amp; cleaning.</p></body></html>");
  assert.match(text, /Dental care in Nairobi/);
  assert.match(text, /Book a check-up & cleaning/);
  assert.doesNotMatch(text, /alert/);
  assert.doesNotMatch(text, /color:red/);
});

test("onboarding fallback analysis is grounded and includes tailored email examples", () => {
  const analysis = buildFallbackAnalysis({
    description: "A dental clinic in Westlands, Nairobi offering check-ups, cleaning and braces for families and professionals.",
    sources: [
      { kind: "website", label: "https://acmedental.co.ke", text: "TITLE: Acme Dental\nPAGE TEXT: Dental care in Nairobi. Check-ups, cleaning and braces." },
      { kind: "description", label: "Business description", text: "A dental clinic in Westlands, Nairobi offering check-ups, cleaning and braces." },
    ],
  });
  assert.equal(analysis.profile.companyName, "Acme Dental");
  assert.equal(analysis.profile.website, "https://acmedental.co.ke");
  assert.ok(analysis.icp.segments.length >= 1);
  assert.ok(analysis.icp.geographies.some((g) => /Kenya/i.test(g)));
  assert.ok(analysis.sampleEmails.length >= 1);
  assert.match(analysis.sampleEmails[0]!.subject, /prospect|quick idea/i);
  assert.match(analysis.sampleEmails[0]!.body, /Acme Dental/);
  assert.equal(analysis.provider, "template");

  const playbook = playbookConfigFromAnalysis(analysis.profile, analysis.icp);
  assert.equal(playbook.template, "onboarding");
  assert.ok(playbook.segments.length >= 1);
  assert.ok(playbook.offerRules.length >= 1);
});

test("onboarding detects bot checkpoints and infers a business name from the URL", () => {
  assert.equal(inferBusinessNameFromUrl("https://www.tidytouch.co.ke/"), "Tidytouch");
  assert.equal(inferBusinessNameFromUrl("acme-dental.co.ke"), "Acme Dental");
  assert.equal(isBotChallengeHtml("<html><head><title>Vercel Security Checkpoint</title></head></html>"), true);
  assert.equal(isBotChallengeHtml("<html><head><title>Just a moment...</title></head></html>"), true);
  assert.equal(isBotChallengeHtml("<html><head><title>Acme Dental</title></head><body>Book a visit</body></html>"), false);
});
