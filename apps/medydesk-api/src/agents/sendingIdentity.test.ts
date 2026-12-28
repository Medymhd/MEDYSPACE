import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendComplianceFooter,
  buildFromHeader,
  defaultSendingIdentity,
  defaultWarmupSettings,
  identityForMailbox,
  mailboxDailyCap,
  mailboxStatuses,
  normaliseMailboxes,
  normaliseSendingConfig,
  normaliseSendingIdentity,
  normaliseWarmupSettings,
  selectSendingMailbox,
  warmupCap,
} from "./sendingIdentity.js";

test("sending identity normalises emails, domain and header", () => {
  const base = defaultSendingIdentity();
  const next = normaliseSendingIdentity({
    fromName: "  Tidy Touch Desk ",
    fromEmail: "HELLO@TidyTouch.co.ke",
    replyTo: "ops@tidytouch.co.ke",
    physicalAddress: "Westlands, Nairobi",
    sendingDomain: "https://www.tidytouch.co.ke/contact",
  }, base);
  assert.equal(next.fromName, "Tidy Touch Desk");
  assert.equal(next.fromEmail, "hello@tidytouch.co.ke");
  assert.equal(next.replyTo, "ops@tidytouch.co.ke");
  assert.equal(next.sendingDomain, "tidytouch.co.ke");
  assert.equal(buildFromHeader(next), "Tidy Touch Desk <hello@tidytouch.co.ke>");

  const fallback = normaliseSendingIdentity({ fromName: "", fromEmail: "not-an-email", replyTo: "nope", sendingDomain: "not a domain" }, next);
  assert.equal(fallback.fromName, "Tidy Touch Desk");
  assert.equal(fallback.fromEmail, "hello@tidytouch.co.ke");
  assert.equal(fallback.replyTo, "hello@tidytouch.co.ke");
  assert.equal(fallback.sendingDomain, "tidytouch.co.ke");
});

test("compliance footer appends the postal identity once", () => {
  const identity = { fromName: "Tidy Touch", fromEmail: "hello@tidytouch.co.ke", replyTo: "hello@tidytouch.co.ke", sendingDomain: "tidytouch.co.ke", physicalAddress: "Westlands, Nairobi" };
  const once = appendComplianceFooter("Hello\n\nIf this isn't relevant, reply \"no\".", identity);
  assert.match(once, /Tidy Touch · Westlands, Nairobi$/);
  assert.equal(appendComplianceFooter(once, identity), once);
  assert.equal(appendComplianceFooter("Hello", { ...identity, physicalAddress: "" }), "Hello");
});

test("mailboxes validate, warmup ramps daily caps and selection rotates with caps enforced", () => {
  const identity = { fromName: "Tidy Touch", fromEmail: "hello@tidytouch.co.ke", replyTo: "hello@tidytouch.co.ke", physicalAddress: "", sendingDomain: "tidytouch.co.ke" };
  const baseWarmup = defaultWarmupSettings(new Date("2026-12-01T00:00:00Z"));
  const warmup = normaliseWarmupSettings({ enabled: true, startDate: "2026-12-01", initialDailyCap: 5, incrementPerDay: 5, maxDailyCap: 20 }, baseWarmup);
  assert.equal(warmupCap(warmup, new Date("2026-12-01T09:00:00Z")), 5);
  assert.equal(warmupCap(warmup, new Date("2026-12-02T09:00:00Z")), 10);
  assert.equal(warmupCap(warmup, new Date("2026-12-20T09:00:00Z")), 20);
  assert.equal(mailboxDailyCap({ dailyCap: 12 }, warmup, new Date("2026-12-02T09:00:00Z")), 10);

  const mailboxes = normaliseMailboxes([
    { fromEmail: "HELLO@TidyTouch.co.ke", dailyCap: 30, name: "Tidy Touch" },
    { fromEmail: "hello@tidytouch.co.ke", dailyCap: 50 },
    { fromEmail: "bad-email", dailyCap: 10 },
    { fromEmail: "sales@tidytouch.co.ke", dailyCap: 1000, replyTo: "nope" },
  ], identity);
  assert.equal(mailboxes.length, 2);
  assert.equal(mailboxes[0]?.fromEmail, "hello@tidytouch.co.ke");
  assert.equal(mailboxes[1]?.dailyCap, 500);
  assert.equal(mailboxes[1]?.replyTo, "sales@tidytouch.co.ke");
  assert.equal(identityForMailbox(identity, mailboxes[1]!).fromEmail, "sales@tidytouch.co.ke");

  const now = new Date("2026-12-02T09:00:00Z");
  const config = normaliseSendingConfig({
    ...identity,
    mailboxes: [
      { id: "mb_a", name: "Sales", fromEmail: "sales@tidytouch.co.ke", replyTo: "sales@tidytouch.co.ke", dailyCap: 30, active: true },
      { id: "mb_b", name: "Hello", fromEmail: "hello@tidytouch.co.ke", replyTo: "hello@tidytouch.co.ke", dailyCap: 30, active: true },
    ],
    warmup,
    usage: { date: "2026-12-02", counts: { "sales@tidytouch.co.ke": 10 } },
  }, identity, now);
  const selection = selectSendingMailbox(config, now);
  assert.equal(selection.capped, false);
  assert.equal(selection.mailbox?.fromEmail, "hello@tidytouch.co.ke"); // hello has 0 used, sales at cap 10
  const statuses = mailboxStatuses(config, now);
  assert.equal(statuses.find((mailbox) => mailbox.fromEmail === "sales@tidytouch.co.ke")?.todayCap, 10);
  assert.equal(statuses.find((mailbox) => mailbox.fromEmail === "hello@tidytouch.co.ke")?.todayUsed, 0);

  const cappedConfig = normaliseSendingConfig({
    ...config,
    usage: { date: "2026-12-02", counts: { "sales@tidytouch.co.ke": 10, "hello@tidytouch.co.ke": 10 } },
  }, identity, now);
  assert.equal(selectSendingMailbox(cappedConfig, now).capped, true);
});
