import { test } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { dueFollowUpStep, loadConversationState, type ConversationState } from "./lifecycle.js";
import { scoreLead } from "./pipeline.js";
import { followUpTemplate, shouldOfferFreeConcept, validateOutreach } from "./outreach.js";

const DAY = 86_400_000;

function state(overrides: Partial<ConversationState> = {}): ConversationState {
  return {
    lastOutboundAt: new Date("2026-12-10T09:00:00Z"),
    lastOutboundThreadId: "t1",
    lastOutboundSubject: "A quick idea for Vimak Dental Centre's website",
    lastOutboundBody: "Earlier note body",
    lastInboundAt: null,
    lastInboundThreadId: null,
    lastInboundSubject: null,
    outboundSinceInbound: 1,
    awaitingReply: true,
    needsReply: false,
    ...overrides,
  };
}

test("follow-up timing is 3, 7 then 14 days after the last outbound and stops after three", () => {
  const base = state();
  const sent = new Date("2026-12-10T09:00:00Z");
  assert.equal(dueFollowUpStep(base, new Date(sent.getTime() + 2 * DAY)), null);
  assert.deepEqual(dueFollowUpStep(base, new Date(sent.getTime() + 3 * DAY)), { step: 0, day: 3, ageDays: 3 });

  const afterFirst = state({ outboundSinceInbound: 2, lastOutboundAt: new Date(sent.getTime() + 3 * DAY) });
  assert.equal(dueFollowUpStep(afterFirst, new Date(sent.getTime() + 8 * DAY)), null);
  assert.deepEqual(dueFollowUpStep(afterFirst, new Date(sent.getTime() + 10 * DAY)), { step: 1, day: 7, ageDays: 7 });

  const afterSecond = state({ outboundSinceInbound: 3, lastOutboundAt: new Date(sent.getTime() + 10 * DAY) });
  assert.equal(dueFollowUpStep(afterSecond, new Date(sent.getTime() + 23 * DAY)), null);
  assert.deepEqual(dueFollowUpStep(afterSecond, new Date(sent.getTime() + 24 * DAY)), { step: 2, day: 14, ageDays: 14 });

  const afterThird = state({ outboundSinceInbound: 4, lastOutboundAt: new Date(sent.getTime() + 24 * DAY) });
  assert.equal(dueFollowUpStep(afterThird, new Date(sent.getTime() + 365 * DAY)), null);
});

test("replies and leads that have not been contacted do not get follow-ups", () => {
  assert.equal(dueFollowUpStep(state({ awaitingReply: false, needsReply: true }), new Date("2026-12-20T09:00:00Z")), null);
  assert.equal(
    dueFollowUpStep(state({ awaitingReply: false, needsReply: false, outboundSinceInbound: 0, lastOutboundAt: null }), new Date("2026-12-20T09:00:00Z")),
    null,
  );
});

test("promoted lead score equals opportunity so Approvals and Candidates agree", () => {
  const score = scoreLead({
    qualificationJson: {
      recon: { opportunity: 99, priority: 53, fit: 100 },
      need: "website",
      timeline: "soon",
    },
    email: "owner@example.com",
    phone: "+254700000000",
    website: "https://example.com",
    stage: "Contacted",
  });
  assert.equal(score, 99);
});

test("follow-up template reads as a follow-up to the prior email, not new outreach", () => {
  const draft = followUpTemplate({
    business: "Vimak Dental Centre",
    evidence: ["No live website found for Vimak Dental Centre: Overture records no website."],
    findings: [{ title: "No website found yet", plainImpact: "Customers searching for the business cannot find a website that turns interest into enquiries or sales." }],
    offer: "website",
    channel: "email",
    previousSubject: "Turn dental searches into bookings",
    previousBody: "Earlier email body",
    step: 0,
    company: {
      name: "MEDYSPACE",
      description: "A technology company that builds websites that turn visits into enquiries.",
      offers: ["Free homepage concept"],
      signature: "Medy\nMEDYSPACE\nmedyspace.co.ke",
    },
    facts: [],
  });
  assert.equal(draft.subject, "Re: Turn dental searches into bookings");
  assert.match(draft.body, /following up on my earlier note about Vimak Dental Centre/i);
  assert.doesNotMatch(draft.subject, /quick question/i);
  assert.doesNotMatch(draft.body, /A quick question/i);

  const last = followUpTemplate({
    business: "Vimak Dental Centre",
    evidence: ["No live website found for Vimak Dental Centre."],
    offer: "website",
    channel: "email",
    previousSubject: "Re: Turn dental searches into bookings",
    step: 2,
    company: { name: "MEDYSPACE", offers: ["Free homepage concept"], signature: "Medy" },
    facts: [],
  });
  assert.match(last.subject, /^Re: Turn dental searches into bookings$/);
  assert.match(last.body, /closing the loop/i);
});

test("outreach rejects prices in first touch and requires an opt-out line", () => {
  const input = {
    business: "Vimak Dental Centre",
    evidence: ["No live website found for Vimak Dental Centre."],
    findings: [{ title: "No website found yet", plainImpact: "Customers searching for the business cannot find a website that turns interest into enquiries or sales." }],
    offer: "website",
    channel: "email",
    persona: { type: "non_technical" as const, confidence: 0.55, signals: [], label: "Owner / operator" },
    company: {
      name: "MEDYSPACE",
      description: "We build websites that turn visits into enquiries.",
      offers: ["Free homepage concept"],
      signature: "Medy\nMEDYSPACE",
    },
    facts: [
      {
        kind: "fact",
        title: "Website packages & guide rates",
        body: "Landing Page from KES 30,000; Presence Starter from KES 45,000; Business Growth from KES 75,000. Final pricing depends on scope and is confirmed in a written quote.",
      },
    ],
  };

  const body =
    "Hi Vimak Dental Centre team,\n\nI could not find a live website for Vimak Dental Centre, so customers searching for you may not see what you offer. We can build a Landing Page and this is a guide rate; final pricing depends on scope and your needs. Would a short outline be useful?\n\nIf this isn't relevant, reply \"no\" and I won't follow up.\n\nMedy";
  assert.equal(validateOutreach("A website for Vimak Dental Centre", body, input), null);

  const withPrice =
    "Hi Vimak Dental Centre team,\n\nI could not find a live website for Vimak Dental Centre, so customers searching for you may not see what you offer. We can build a Landing Page from KES 30,000; this is a guide rate and final pricing depends on scope and your needs. Would a short outline be useful?\n\nIf this isn't relevant, reply \"no\" and I won't follow up.\n\nMedy";
  assert.equal(validateOutreach("A website for Vimak Dental Centre", withPrice, input), "price_in_first_touch");

  const noOptOut =
    "Hi Vimak Dental Centre team,\n\nI could not find a live website for Vimak Dental Centre, so customers searching for you may not see what you offer. We can build a Landing Page. Would a short outline be useful?\n\nMedy";
  assert.equal(validateOutreach("A website for Vimak Dental Centre", noOptOut, input), "missing_opt_out");
});

test("outreach templates strip prices, sanitize long greetings and include opt-out", () => {
  const draft = followUpTemplate({
    business: "Openmaps Consulting |Land Surveyors Nairobi | Drone Survey Companies",
    evidence: ["No live website found for Openmaps Consulting."],
    findings: [{ title: "No website found yet", plainImpact: "Customers cannot find a website that turns interest into enquiries." }],
    offer: "website",
    channel: "email",
    previousSubject: "Website idea for Openmaps Consulting",
    previousBody: "Earlier note",
    step: 0,
    company: { name: "MEDYSPACE", description: "We build websites.", offers: ["Landing Page from KES 30,000"], signature: "Medy\nMEDYSPACE" },
    facts: [],
  });
  assert.doesNotMatch(draft.body, /KES|30,000/);
  assert.match(draft.body, /^Hi there,/);
  assert.match(draft.body, /reply "no"/i);
});

test("free homepage concept is gated by score, account tier and website need", () => {
  const base = {
    business: "Vimak Dental Centre",
    evidence: ["No live website found for Vimak Dental Centre."],
    findings: [{ code: "no_website", title: "No website found yet", plainImpact: "Customers cannot find a website that turns interest into enquiries." }],
    offer: "website",
    channel: "email",
    facts: [],
  };
  assert.equal(shouldOfferFreeConcept({ ...base, opportunityScore: 92, accountTier: "core" }), true);
  assert.equal(shouldOfferFreeConcept({ ...base, opportunityScore: 92, accountTier: "high_ticket_local" }), true);
  assert.equal(shouldOfferFreeConcept({ ...base, opportunityScore: 84, accountTier: "core" }), false);
  assert.equal(shouldOfferFreeConcept({ ...base, opportunityScore: 95, accountTier: "small" }), false);
  assert.equal(shouldOfferFreeConcept({ ...base, opportunityScore: 95, accountTier: "enterprise" }), false);
  assert.equal(shouldOfferFreeConcept({ ...base, opportunityScore: 95, accountTier: "core", findings: [{ code: "missing_h1" }] }), false);
  assert.equal(
    shouldOfferFreeConcept({ ...base, opportunityScore: 91, accountTier: "core", findings: [{ code: "missing_h1" }], websiteScore: 62, offer: "seo" }),
    true,
  );
  assert.equal(shouldOfferFreeConcept({ ...base, opportunityScore: null, accountTier: null }), false);
});

test("conversation state distinguishes awaiting reply from needs reply and falls back to legacy sent drafts", async () => {
  const sentAt = new Date("2026-12-18T09:00:00Z");
  const inboundAt = new Date("2026-12-18T10:00:00Z");
  const fakeDb = (messages: Array<Record<string, unknown>>, sentDrafts: Array<Record<string, unknown>> = []) => ({
    deskLead: { findFirst: async () => ({ id: "l1", stage: "Contacted", lastContactAt: sentAt, createdAt: sentAt }) },
    deskThread: {
      findMany: async () => [
        { id: "t1", subject: "Earlier subject", channel: "email", status: "open", lastActivityAt: sentAt },
      ],
    },
    deskDraft: { findMany: async () => sentDrafts },
    deskMessage: { findMany: async () => messages },
  }) as unknown as PrismaClient;

  const awaiting = await loadConversationState(
    fakeDb([{ id: "m1", threadId: "t1", direction: "outbound", body: "Hello", sentAt }]),
    "ws",
    "l1",
  );
  assert.equal(awaiting.awaitingReply, true);
  assert.equal(awaiting.needsReply, false);
  assert.equal(awaiting.outboundSinceInbound, 1);
  assert.equal(awaiting.lastOutboundSubject, "Earlier subject");
  assert.equal(awaiting.lastOutboundBody, "Hello");

  const replied = await loadConversationState(
    fakeDb([
      { id: "m2", threadId: "t1", direction: "inbound", body: "Interested", sentAt: inboundAt },
      { id: "m1", threadId: "t1", direction: "outbound", body: "Hello", sentAt },
    ]),
    "ws",
    "l1",
  );
  assert.equal(replied.needsReply, true);
  assert.equal(replied.awaitingReply, false);
  assert.equal(replied.lastInboundThreadId, "t1");

  const afterReply = await loadConversationState(
    fakeDb([
      { id: "m2", threadId: "t1", direction: "inbound", body: "Interested", sentAt: inboundAt },
      { id: "m3", threadId: "t1", direction: "outbound", body: "Thanks for getting back", sentAt: new Date(inboundAt.getTime() + 1000) },
      { id: "m1", threadId: "t1", direction: "outbound", body: "Hello", sentAt },
    ]),
    "ws",
    "l1",
  );
  assert.equal(afterReply.awaitingReply, true);
  assert.equal(afterReply.needsReply, false);
  assert.equal(afterReply.outboundSinceInbound, 1);

  const legacy = await loadConversationState(
    fakeDb([], [{ id: "d1", threadId: "t1", subject: "Legacy subject", body: "Legacy body", createdAt: sentAt, updatedAt: sentAt }]),
    "ws",
    "l1",
  );
  assert.equal(legacy.awaitingReply, true);
  assert.equal(legacy.outboundSinceInbound, 1);
  assert.equal(legacy.lastOutboundSubject, "Legacy subject");

  // Automated acknowledgement after outbound email must NOT count as a reply:
  // the lead is still awaiting a human response and no reply draft is due.
  const autoAck = await loadConversationState(
    fakeDb([
      { id: "m2", threadId: "t1", direction: "inbound", isAutomated: true, body: "Thank you for contacting Builders. Your reference number for this matter is 44127", sentAt: inboundAt },
      { id: "m1", threadId: "t1", direction: "outbound", body: "Hello", sentAt },
    ]),
    "ws",
    "l1",
  );
  assert.equal(autoAck.needsReply, false);
  assert.equal(autoAck.awaitingReply, true);
  assert.equal(autoAck.lastInboundAt, null);
  assert.equal(autoAck.outboundSinceInbound, 1);
  assert.equal(autoAck.lastAutomatedInboundAt?.getTime(), inboundAt.getTime());
});
