import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewDraft } from "./critic.js";
import { buildResearchDossier } from "./dossier.js";
import { buildRelationshipMemory } from "./relationshipMemory.js";
import { runAgentEvals } from "./evals.js";
import { rankMemoryItems } from "../memory/retrieval.js";
import { followUpTemplate, channelMessageTemplate, type OutreachInput } from "./outreach.js";
import { channelActionLink, normaliseWhatsAppPhone } from "./channels.js";

const input: OutreachInput = {
  business: "Vimak Dental Centre",
  contactName: "Dr. Wanjiku",
  category: "Dental",
  area: "Westlands",
  website: null,
  evidence: ["No live website found for Vimak Dental Centre."],
  findings: [{ code: "no_website", title: "No website found yet", plainImpact: "Customers searching for the business cannot find a website that turns interest into enquiries or sales." }],
  offer: "website",
  channel: "email",
  persona: { type: "non_technical", confidence: 0.8, signals: [], label: "Owner / operator" },
  company: { name: "MEDYSPACE", description: "We build websites that turn visits into enquiries.", offers: ["Free homepage concept"], signature: "Medy\nMEDYSPACE" },
  facts: [{ kind: "fact", title: "What we do", body: "We build websites that turn visits into enquiries." }],
  opportunityScore: 92,
  accountTier: "core",
};

test("critic blocks risky/price/ungrounded copy and passes grounded templates", () => {
  const good = followUpTemplate({ ...input, step: 0 });
  const goodReview = reviewDraft({ subject: good.subject, body: good.body, channel: "email", kind: "follow_up", input });
  assert.equal(goodReview.ok, true, JSON.stringify(goodReview.issues));
  assert.ok(goodReview.score >= 80);

  const badReview = reviewDraft({
    subject: "Guaranteed patients",
    body: "We guarantee 100% more patients for Vimak Dental Centre from KES 20,000. Act now!",
    channel: "email",
    kind: "new",
    input,
  });
  assert.equal(badReview.ok, false);
  assert.ok(badReview.issues.some((issue) => issue.severity === "block"));
});

test("manual channel templates use truth checks and build safe WhatsApp/LinkedIn links", () => {
  assert.equal(normaliseWhatsAppPhone("0700 123 456"), "254700123456");
  assert.equal(normaliseWhatsAppPhone("+254 700 123456"), "254700123456");
  const wa = channelMessageTemplate({ ...input, channel: "whatsapp" }, "whatsapp");
  const review = reviewDraft({ subject: wa.subject, body: wa.body, channel: "whatsapp", kind: "new", input });
  assert.equal(review.ok, true, JSON.stringify(review.issues));
  const link = channelActionLink({ channel: "whatsapp", phone: "0700 123 456", body: wa.body });
  assert.match(link ?? "", /^https:\/\/wa\.me\/254700123456\?text=/);
  const li = channelActionLink({ channel: "linkedin", business: "Vimak Dental Centre", body: wa.body });
  assert.match(li ?? "", /linkedin\.com\/search\/results\/all/);
});

test("relationship memory keeps qualification, human replies and stage history but skips automated intent", () => {
  const memory = buildRelationshipMemory({
    lead: {
      id: "lead_1",
      business: "Vimak Dental Centre",
      stage: "Replied",
      qualificationJson: { need: "more patient bookings", timeline: "next month", stageHistory: [{ from: "Contacted", to: "Replied", at: "2026-12-20T10:00:00.000Z" }] },
    },
    messages: [
      { direction: "outbound", channel: "email", body: "A quick idea for Vimak Dental Centre.", sentAt: "2026-12-19T09:00:00.000Z" },
      { direction: "inbound", channel: "email", body: "Thank you for contacting us. Your reference number for this matter is 44127.", sentAt: "2026-12-19T09:01:00.000Z", isAutomated: true },
      { direction: "inbound", channel: "email", body: "Yes, interested — can you share more details?", sentAt: "2026-12-20T09:00:00.000Z" },
    ],
  });
  assert.equal(memory.counts.inbound, 1);
  assert.equal(memory.lastIntent?.intent, "positive");
  assert.equal(memory.known.need, "more patient bookings");
  assert.ok(memory.timeline.some((event) => event.kind === "stage" && event.summary.includes("Replied")));
  assert.match(memory.summary, /Vimak Dental Centre/);
});

test("research dossier attaches citations and explicit gaps without inventing claims", () => {
  const dossier = buildResearchDossier({
    lead: {
      id: "lead_1",
      business: "Vimak Dental Centre",
      category: "Dental",
      area: "Westlands",
      website: "https://vimakdental.co.ke",
      email: "hello@vimakdental.co.ke",
      stage: "New",
      qualificationJson: {
        recon: {
          opportunity: 91,
          gap: 70,
          confidence: 60,
          contactQuality: 70,
          accountTier: "core",
          evidenceClaims: ["No mobile viewport meta tag found on the homepage."],
          findings: [{ code: "not_mobile_friendly", title: "Hard to use on phones", plainImpact: "The site is hard to use on a phone.", sourceUrl: "https://vimakdental.co.ke" }],
        },
      },
    },
  });
  assert.ok(dossier.citations.length >= 2);
  assert.ok(dossier.citations.some((citation) => citation.kind === "recon_finding" && (citation.url ?? "").includes("vimakdental.co.ke")));
  assert.ok(dossier.gaps.length >= 3);
  assert.ok(dossier.gaps.some((gap) => /range in mind|need it live/i.test(gap)));
  assert.equal(dossier.identity.opportunity, 91);
});

test("hybrid memory retrieval ranks the relevant fact first", () => {
  const items = [
    { id: "1", kind: "fact", title: "Tone", text: "Direct, warm and specific. Sound like a competent person, not a brochure." },
    { id: "2", kind: "fact", title: "Payment terms", text: "50% deposit to start, 50% on delivery. Bank transfer or M-PESA only, never card payments." },
    { id: "3", kind: "note", title: "Daily note", text: "Leads: 12 total, 3 replied." },
  ];
  const results = rankMemoryItems("deposit bank transfer M-PESA payment", items, { limit: 2 });
  assert.equal(results[0]?.id, "2");
  assert.ok(results.length >= 1);
  if (results.length > 1) assert.ok(results[0]!.score >= results[1]!.score);
  assert.ok(results[0]!.matchedTerms.includes("deposit"));
});

test("deterministic eval harness passes every built-in scenario", () => {
  const evals = runAgentEvals();
  assert.equal(evals.failed, 0, JSON.stringify(evals.cases.filter((item) => !item.passed)));
  assert.equal(evals.passRate, 100);
  assert.ok(evals.cases.some((item) => item.id === "dossier_citations" && item.passed));
  assert.ok(evals.cases.some((item) => item.id === "relationship_memory" && item.passed));
});
