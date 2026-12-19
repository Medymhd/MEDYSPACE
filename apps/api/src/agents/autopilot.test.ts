import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_AUTOPILOT_POLICY,
  autoDraftGuard,
  autopilotSendWindowOpen,
  normaliseAutopilotPolicy,
  policyDayBounds,
  policyLocalParts,
} from "./autopilot.js";
import { classifyReply, conversationFallback } from "./conversation.js";
import type { ConversationState } from "./lifecycle.js";

function state(overrides: Partial<ConversationState> = {}): ConversationState {
  return {
    lastOutboundAt: null,
    lastOutboundThreadId: null,
    lastOutboundSubject: null,
    lastOutboundBody: null,
    lastInboundAt: null,
    lastInboundThreadId: null,
    lastInboundSubject: null,
    outboundSinceInbound: 0,
    awaitingReply: false,
    needsReply: false,
    ...overrides,
  };
}

test("autopilot defaults to manual and clamps/validates policy input", () => {
  assert.equal(DEFAULT_AUTOPILOT_POLICY.mode, "manual");
  assert.equal(DEFAULT_AUTOPILOT_POLICY.autoFollowUps, true);
  assert.deepEqual(DEFAULT_AUTOPILOT_POLICY.allowedTiers, ["core", "high_ticket_local"]);
  assert.deepEqual(DEFAULT_AUTOPILOT_POLICY.allowedCountries, ["KE"]);

  const next = normaliseAutopilotPolicy({
    mode: "AUTOPILOT",
    dailyOutreachCap: 500,
    dailyReplyCap: -3,
    minOpportunity: 120,
    minConfidence: 20,
    minContactQuality: 60,
    allowedTiers: ["Core", "bogus", "high_ticket_local", "core"],
    allowedCountries: ["ke", "US", "x"],
    autoFollowUps: false,
    quietStartHour: 30,
    quietEndHour: 6,
    timezoneOffsetMinutes: -9999,
    weekdaysOnly: true,
  });
  assert.equal(next.mode, "autopilot");
  assert.equal(next.dailyOutreachCap, 100);
  assert.equal(next.dailyReplyCap, 0);
  assert.equal(next.minOpportunity, 100);
  assert.equal(next.minConfidence, 20);
  assert.equal(next.minContactQuality, 60);
  assert.deepEqual(next.allowedTiers, ["core", "high_ticket_local"]);
  assert.deepEqual(next.allowedCountries, ["KE", "US"]);
  assert.equal(next.autoFollowUps, false);
  assert.equal(next.quietStartHour, 23);
  assert.equal(next.quietEndHour, 6);
  assert.equal(next.timezoneOffsetMinutes, -720);
  assert.equal(next.weekdaysOnly, true);

  const explicitEmpty = normaliseAutopilotPolicy({ allowedTiers: [], allowedCountries: [] }, DEFAULT_AUTOPILOT_POLICY);
  assert.deepEqual(explicitEmpty.allowedTiers, []);
  assert.deepEqual(explicitEmpty.allowedCountries, []);
});

test("autopilot day bounds use the workspace timezone offset", () => {
  const policy = { ...DEFAULT_AUTOPILOT_POLICY, timezoneOffsetMinutes: 180 };
  const now = new Date("2026-12-18T22:30:00Z"); // 01:30 on 19 Dec in EAT
  const parts = policyLocalParts(policy, now);
  assert.equal(parts.hour, 1);
  assert.equal(parts.date, 19);
  const bounds = policyDayBounds(policy, now);
  assert.equal(bounds.localDay, "2026-12-19");
  assert.equal(bounds.start.toISOString(), "2026-12-18T21:00:00.000Z");
  assert.equal(bounds.end.toISOString(), "2026-12-19T21:00:00.000Z");
});

test("autopilot send window honours wrapping quiet hours and optional weekdays", () => {
  const policy = { ...DEFAULT_AUTOPILOT_POLICY, quietStartHour: 21, quietEndHour: 7, weekdaysOnly: false };
  assert.equal(autopilotSendWindowOpen(policy, new Date("2026-12-18T22:00:00Z")), false); // 01:00 EAT
  assert.equal(autopilotSendWindowOpen(policy, new Date("2026-12-18T03:30:00Z")), false); // 06:30 EAT
  assert.equal(autopilotSendWindowOpen(policy, new Date("2026-12-18T04:00:00Z")), true); // 07:00 EAT
  assert.equal(autopilotSendWindowOpen(policy, new Date("2026-12-18T12:00:00Z")), true); // 15:00 EAT
  assert.equal(autopilotSendWindowOpen(policy, new Date("2026-12-18T18:00:00Z")), false); // 21:00 EAT exactly -> quiet
  assert.equal(autopilotSendWindowOpen(policy, new Date("2026-12-18T17:59:00Z")), true);

  const weekdays = { ...policy, weekdaysOnly: true, quietStartHour: 0, quietEndHour: 0 };
  assert.equal(autopilotSendWindowOpen(weekdays, new Date("2026-12-19T09:00:00Z")), false); // Saturday EAT
  assert.equal(autopilotSendWindowOpen(weekdays, new Date("2026-12-18T09:00:00Z")), true); // Friday EAT
});

test("reply classification catches opt-out, risk escalation, closing and negative replies deterministically", () => {
  assert.equal(classifyReply("Please unsubscribe me from this list").intent, "opt_out");
  assert.equal(classifyReply("Remove me from your mailing list").suppress, true);
  assert.equal(classifyReply("Our lawyer will review any contract").reason, "legal");
  assert.equal(classifyReply("This is spam and I have reported you").reason, "angry_or_complaint");
  assert.equal(classifyReply("Are you a bot or a real person?").reason, "ai_question");
  assert.equal(classifyReply("Can you do a discount? That is too expensive").reason, "negotiation");
  assert.equal(classifyReply("Please redline the contract liability clause").reason, "contract_terms");
  assert.equal(classifyReply("Send us the RFP tender documents").reason, "enterprise_procurement");
  assert.equal(classifyReply("Not interested, thanks").stop, true);
  assert.equal(classifyReply("Let's proceed. Send me the quote and contract").intent, "commit");
  assert.equal(classifyReply("Let's proceed. Send me the quote and contract").closing, true);
  assert.equal(classifyReply("Can we book a call next week?").reason, "booking");
  assert.equal(classifyReply("I will send the logo and photos tomorrow").intent, "commit");
  assert.equal(classifyReply("Can you share more details about the package?").intent, "positive");
  assert.equal(classifyReply("Not now, maybe next quarter").intent, "later");
  assert.equal(classifyReply("Thanks").intent, "neutral");
  assert.equal(classifyReply("Thank you for contacting Builders. Your reference number for this matter is 44127").automated, true);
  assert.equal(classifyReply("Thank you for contacting Builders. Your reference number for this matter is 44127").closing, false);
});

test("safe reply fallbacks ask for assets on commit and stay honest on AI identity", () => {
  const base = {
    business: "Vimak Dental Centre",
    contactName: "Dr. Wanjiku",
    inboundSubject: "Re: Turn searches into bookings",
    inboundBody: "Let's proceed",
    profile: { companyName: "MEDYSPACE", signature: "Medy\nMEDYSPACE\nmedyspace.co.ke", offers: ["Free homepage concept"] },
    facts: [],
    evidence: ["No live website found."],
    findings: [],
  };
  const commit = conversationFallback(base, classifyReply(base.inboundBody));
  assert.equal(commit.subject, "Re: Turn searches into bookings");
  assert.match(commit.body, /logo/i);
  assert.match(commit.body, /photos|video/i);
  assert.match(commit.body, /quotation and contract/i);
  assert.match(commit.body, /Medy/);

  const ai = conversationFallback({ ...base, inboundBody: "Are you an AI?" }, classifyReply("Are you an AI?"));
  assert.match(ai.body, /AI assistant/i);

  const later = conversationFallback({ ...base, inboundBody: "Not now, next quarter" }, classifyReply("Not now, next quarter"));
  assert.match(later.body, /when would be a better time/i);

  // Memory/history guard: never repeat a question already asked in the thread.
  const repeated = conversationFallback(
    {
      ...base,
      inboundBody: "Thanks",
      nextQuestion: "What are you trying to fix or launch first?",
      history: [
        { direction: "outbound", body: "Hi, what are you trying to fix or launch first?", sentAt: "2026-12-18T09:00:00.000Z", automated: false },
        { direction: "inbound", body: "Thanks", sentAt: "2026-12-19T09:00:00.000Z", automated: false },
      ],
    },
    classifyReply("Thanks"),
  );
  assert.doesNotMatch(repeated.body, /trying to fix or launch first/i);
  assert.match(repeated.body, /come back to you shortly/i);
});

test("auto draft guard enforces lifecycle, escalation and email-block states", () => {
  const policy = { autoFollowUps: true };
  const now = new Date("2026-12-20T09:00:00Z");
  const lead = { stage: "New", email: "owner@example.co.ke", optOut: false, demoted: false, escalated: false, emailStatus: null };

  // Fresh cold outreach is allowed only before any conversation.
  assert.equal(autoDraftGuard(policy, { kind: "new", createdAt: "2026-12-20T08:00:00Z" }, lead, state(), now), null);
  assert.equal(
    autoDraftGuard(policy, { kind: "new", createdAt: "2026-12-20T08:00:00Z" }, lead, state({ lastOutboundAt: new Date("2026-12-19T10:00:00Z"), awaitingReply: true }), now),
    "conversation_already_started",
  );
  assert.equal(autoDraftGuard(policy, { kind: "new", createdAt: "2026-12-20T08:00:00Z" }, { ...lead, escalated: true }, state(), now), "escalated_waiting_human");
  assert.equal(autoDraftGuard(policy, { kind: "new", createdAt: "2026-12-20T08:00:00Z" }, { ...lead, optOut: true }, state(), now), "lead_opted_out");
  assert.equal(autoDraftGuard(policy, { kind: "new", createdAt: "2026-12-20T08:00:00Z" }, { ...lead, emailStatus: "bounced" }, state(), now), "email_blocked");

  // Replies require a fresh inbound and reject drafts older than a newer reply.
  const inboundAt = new Date("2026-12-20T07:00:00Z");
  const replyState = state({ lastOutboundAt: new Date("2026-12-18T07:00:00Z"), lastInboundAt: inboundAt, needsReply: true, awaitingReply: false, outboundSinceInbound: 1 });
  assert.equal(autoDraftGuard(policy, { kind: "reply", createdAt: "2026-12-20T07:05:00Z" }, leaf(lead), replyState, now), null);
  assert.equal(autoDraftGuard(policy, { kind: "reply", createdAt: "2026-12-20T06:55:00Z" }, leaf(lead), replyState, now), "stale_reply");
  assert.equal(autoDraftGuard(policy, { kind: "follow_up", createdAt: "2026-12-20T08:00:00Z" }, leaf(lead), state({ awaitingReply: false }), now), "not_awaiting_reply");

  // Follow-up due at day 3, disabled by policy when autoFollowUps is false.
  const sentAt = new Date("2026-12-17T08:00:00Z");
  const followState = state({ lastOutboundAt: sentAt, awaitingReply: true, outboundSinceInbound: 1 });
  assert.equal(autoDraftGuard(policy, { kind: "follow_up", createdAt: "2026-12-20T08:00:00Z" }, leaf(lead), followState, now), null);
  assert.equal(autoDraftGuard({ autoFollowUps: false }, { kind: "follow_up", createdAt: "2026-12-20T08:00:00Z" }, leaf(lead), followState, now), "followups_disabled");
  assert.equal(autoDraftGuard(policy, { kind: "follow_up", createdAt: "2026-12-18T08:00:00Z" }, leaf(lead), followState, new Date("2026-12-18T09:00:00Z")), "followup_not_due");
});

function leaf(lead: { stage: string; email: string; optOut: boolean; demoted: boolean; escalated: boolean; emailStatus: string | null }) {
  return lead;
}
