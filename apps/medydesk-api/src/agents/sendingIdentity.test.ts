import { test } from "node:test";
import assert from "node:assert/strict";
import { appendComplianceFooter, buildFromHeader, defaultSendingIdentity, normaliseSendingIdentity } from "./sendingIdentity.js";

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
