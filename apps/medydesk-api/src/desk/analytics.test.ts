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
