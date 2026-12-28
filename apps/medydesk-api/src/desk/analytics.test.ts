import { test } from "node:test";
import assert from "node:assert/strict";
import { computeDeskAnalytics } from "./analytics.js";

test("desk analytics computes funnel, bounce and deliverability health", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const analytics = computeDeskAnalytics({
    now,
    leads: [
      { stage: "New" },
      { stage: "Contacted" },
      { stage: "Replied" },
      { stage: "Call booked" },
      { stage: "Won" },
      { stage: "Lost", emailStatus: "bounced", optOut: true },
    ],
    drafts: [
      { status: "pending", kind: "new" },
      { status: "approved", kind: "new" },
      { status: "sent", deliveryStatus: "delivered", kind: "new", autoSent: true, reviewedAt: "2026-12-19T10:00:00Z" },
      { status: "sent", deliveryStatus: "delivered", kind: "new", autoSent: true, reviewedAt: "2026-12-19T11:00:00Z" },
      { status: "sent", deliveryStatus: "bounced", kind: "follow_up", autoSent: true, reviewedAt: "2026-12-20T09:00:00Z" },
      { status: "rejected", kind: "new" },
    ],
    threads: [{ status: "needs_reply" }, { status: "open" }],
  });
  assert.equal(analytics.leads.total, 6);
  assert.equal(analytics.leads.contacted, 4);
  assert.equal(analytics.leads.meetings, 2);
  assert.equal(analytics.drafts.sent, 3);
  assert.equal(analytics.drafts.delivered, 2);
  assert.equal(analytics.drafts.bounced, 1);
  assert.equal(analytics.drafts.byKind.new, 2);
  assert.equal(analytics.drafts.byKind.follow_up, 1);
  assert.equal(analytics.inbox.needsReply, 1);
  assert.equal(analytics.rates.bounceRatePct, 33.3);
  assert.equal(analytics.deliverability.status, "critical");
  assert.equal(analytics.daily.length, 14);
  assert.equal(analytics.daily.find((d) => d.date === "2026-12-19")?.sent, 2);
});

test("desk analytics reports not_started when nothing has sent", () => {
  const analytics = computeDeskAnalytics({ leads: [], drafts: [{ status: "pending" }], threads: [] });
  assert.equal(analytics.deliverability.status, "not_started");
  assert.equal(analytics.rates.bounceRatePct, 0);
});

test("desk analytics computes reply-to-meeting conversion, reply intents and velocity", () => {
  const analytics = computeDeskAnalytics({
    now: new Date("2026-12-28T12:00:00Z"),
    leads: [
      {
        id: "l1",
        stage: "Call booked",
        qualificationJson: { stageHistory: [{ from: "Replied", to: "Call booked", at: "2026-12-21T12:00:00Z" }] },
      },
      { id: "l2", stage: "New" },
    ],
    drafts: [
      { leadId: "l1", status: "sent", channel: "email", kind: "new", reviewedAt: "2026-12-20T12:00:00Z", deliveryStatus: "delivered" },
      { leadId: "l1", status: "sent", channel: "whatsapp", kind: "follow_up", reviewedAt: "2026-12-20T15:00:00Z" },
    ],
    threads: [{ id: "t1", leadId: "l1", status: "replied" }],
    messages: [
      { threadId: "t1", body: "Auto acknowledgement: thank you for contacting us. Your reference number for this matter is 123.", isAutomated: true, sentAt: "2026-12-20T12:01:00Z" },
      { threadId: "t1", body: "Yes interested — can we book a call?", isAutomated: false, sentAt: "2026-12-20T18:00:00Z" },
    ],
  });
  assert.equal(analytics.replyIntents?.total, 1);
  assert.equal(analytics.replyIntents?.commit, 1);
  assert.equal(analytics.conversion?.contactToReplyPct, 100);
  assert.equal(analytics.conversion?.replyToMeetingPct, 100);
  assert.equal(analytics.velocity?.medianHoursToFirstReply, 6);
  assert.equal(analytics.velocity?.medianDaysToMeeting, 1);
  assert.equal(analytics.drafts.byChannel?.email, 1);
  assert.equal(analytics.drafts.byChannel?.whatsapp, 1);
});
