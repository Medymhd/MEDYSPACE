import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifySvixSignature } from "./integrations/svix.js";
import { receptionReplyDraft } from "./agents/pipeline.js";

function sign(secret: string, id: string, timestamp: string, rawBody: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest("base64");
}

test("svix verification accepts a valid signature and rejects tampering or stale timestamps", () => {
  const secret = `whsec_${Buffer.from("medyspace-test-signing-key").toString("base64")}`;
  const id = "msg_123";
  const timestamp = "1700000000";
  const rawBody = JSON.stringify({ type: "email.received", data: { email_id: "abc" } });
  const signature = sign(secret, id, timestamp, rawBody);
  const verify = (overrides: Partial<Parameters<typeof verifySvixSignature>[0]> = {}) =>
    verifySvixSignature({ secret, id, timestamp, signature: `v1,${signature}`, rawBody, nowSeconds: 1700000000, ...overrides });

  assert.equal(verify(), true);
  assert.equal(verify({ signature: `v1,bogus v1,${signature}` }), true);
  assert.equal(verify({ rawBody: `${rawBody} ` }), false);
  assert.equal(verify({ nowSeconds: 1700001000 }), false);
  assert.equal(verify({ secret: `whsec_${Buffer.from("wrong-key").toString("base64")}` }), false);
  assert.equal(verify({ signature: "" }), false);
});

test("reception reply draft replies in-thread and asks the next missing question", () => {
  const draft = receptionReplyDraft({
    business: "Parklands Hardware",
    subject: "Website enquiry",
    field: { key: "need", label: "what they need", question: "What are you trying to fix or launch first?" },
  });
  assert.equal(draft.subject, "Re: Website enquiry");
  assert.match(draft.body, /Hi Parklands Hardware team/);
  assert.match(draft.body, /What are you trying to fix or launch first\?/);

  const alreadyRe = receptionReplyDraft({
    business: "Parklands Hardware",
    subject: "Re: Website enquiry",
    field: null,
  });
  assert.equal(alreadyRe.subject, "Re: Website enquiry");
});
