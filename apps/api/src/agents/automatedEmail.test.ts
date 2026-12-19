import { test } from "node:test";
import assert from "node:assert/strict";
import { detectAutomatedEmail, topOfEmailBody } from "./automatedEmail.js";

test("support-desk auto acknowledgement screenshot is detected and never treated as a human reply", () => {
  const result = detectAutomatedEmail({
    fromEmail: "support@builders.example",
    subject: "Re: Website enquiry for Builders",
    body: "Hello MEDYSPACE,\n\nThank you for contacting Builders. Your reference number for this matter is 44127\n\n\n\nTel: 0860 284 533\n\nThe Builders Team,",
  });
  assert.equal(result.automated, true);
  assert.equal(result.kind, "auto_reply");
  assert.ok(result.signals.some((s) => s.includes("reference_number") || s.includes("thank_you_for_contacting")));
});

test("human replies that quote an old auto acknowledgement are not misclassified", () => {
  const result = detectAutomatedEmail({
    fromEmail: "owner@builders.example",
    subject: "Re: Website enquiry for Builders",
    body: "Hi Medy, yes we are interested. Could you send the package details?\n\nOn Fri, 19 Dec 2026 at 08:52, Builders wrote:\n> Thank you for contacting Builders. Your reference number for this matter is 44127\n> This is an automated message, do not reply.",
  });
  assert.equal(result.automated, false);
  assert.equal(topOfEmailBody("Hi there\n\n> automated quoted text\n> your reference number for this matter is 12345").includes("automated"), false);
});

test("headers, system senders, out-of-office and bounces are detected", () => {
  const header = detectAutomatedEmail({
    fromEmail: "frontdesk@clinic.example",
    subject: "Re: Your appointment website",
    body: "Thanks, we will look at it.",
    headers: { "Auto-Submitted": "auto-replied", "X-Autoreply": "yes" },
  });
  assert.equal(header.automated, true);
  assert.equal(header.kind, "auto_reply");

  const sender = detectAutomatedEmail({ fromEmail: "noreply@tickets.example", subject: "Received", body: "We got it." });
  assert.equal(sender.automated, true);
  assert.equal(sender.kind, "system_sender");

  const survey = detectAutomatedEmail({
    fromEmail: "noreply@builders.example",
    subject: "Your case has been resolved",
    body: "PLEASE RATE OUR SERVICE\nYour quick rating helps us understand how to keep delighting you. 1 2 3 4 5",
  });
  assert.equal(survey.automated, true);

  const ooo = detectAutomatedEmail({ fromEmail: "owner@shop.example", subject: "Automatic reply: Website idea", body: "Thank you for your email. I am out of the office until Monday and have limited access to email." });
  assert.equal(ooo.automated, true);
  assert.equal(ooo.kind, "out_of_office");

  const bounce = detectAutomatedEmail({ fromEmail: "mailer-daemon@example.com", subject: "Delivery Status Notification (Failure)", body: "Your message was undeliverable. 550 5.1.1 User unknown." });
  assert.equal(bounce.automated, true);
  assert.equal(bounce.kind, "bounce");
});

test("normal human interest replies are left for the conversation agent", () => {
  const result = detectAutomatedEmail({
    fromEmail: "owner@salon.example",
    subject: "Re: A clearer website for your salon",
    body: "Hi Medy, thanks for the note. We would like to launch a simple landing page first. What would that cost?",
  });
  assert.equal(result.automated, false);
});
