import { test } from "node:test";
import assert from "node:assert/strict";
import { bounceGuardTriggered } from "./autopilot.js";

test("autopilot bounce guard pauses outreach only with enough sends and high bounce rate", () => {
  const row = (deliveryStatus: string) => ({ status: "sent", deliveryStatus });
  const tooSmall = Array.from({ length: 9 }, () => row("delivered")).concat([row("bounced")]);
  assert.equal(bounceGuardTriggered(tooSmall).paused, false);

  const atThreshold = Array.from({ length: 18 }, () => row("delivered")).concat([row("bounced"), row("bounced")]);
  const guarded = bounceGuardTriggered(atThreshold);
  assert.equal(guarded.sent, 20);
  assert.equal(guarded.bounced, 2);
  assert.equal(guarded.ratePct, 10);
  assert.equal(guarded.paused, true);

  const healthy = Array.from({ length: 20 }, () => row("delivered")).concat([row("bounced")]);
  assert.equal(bounceGuardTriggered(healthy).paused, false);
});
