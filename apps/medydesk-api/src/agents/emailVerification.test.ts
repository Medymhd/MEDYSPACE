import { test } from "node:test";
import assert from "node:assert/strict";
import { emailVerificationInputForLead, screenOutreachEmail } from "./emailVerification.js";

test("email screen rejects typos, free mail, role inboxes and foreign domains without proof", () => {
  assert.equal(screenOutreachEmail({ email: "yvonneshiku200q@gail.com" }).reason, "typo_domain");
  assert.equal(screenOutreachEmail({ email: "alphasmiles@gmail.com", business: "Alpha Smiles Dental Care", country: "KE" }).reason, "unverified_free_mail");
  assert.equal(
    screenOutreachEmail({ email: "info@saretodentalclinic.co.ke", business: "Sareto Dental Clinic", country: "KE" }).reason,
    "unverified_role_inbox",
  );
  assert.equal(
    screenOutreachEmail({ email: "info@builders.co.za", business: "Builderske", area: "Karen", country: "KE", website: "" }).reason,
    "foreign_domain",
  );
  assert.equal(screenOutreachEmail({ email: "noreply@builders.co.za" }).reason, "automated_sender");
  assert.equal(screenOutreachEmail({ email: "not-an-email" }).reason, "syntax");
});

test("email screen accepts named business-domain contacts and observed role inboxes", () => {
  const named = screenOutreachEmail({
    email: "wanyama@dentoptions.co.ke",
    business: "Dent Options",
    website: "https://dentoptions.co.ke",
    country: "KE",
    source: "overture",
    verified: "single_source",
  });
  assert.equal(named.ok, true);

  const role = screenOutreachEmail({
    email: "info@saretodentalclinic.co.ke",
    business: "Sareto Dental Clinic",
    website: "https://saretodentalclinic.co.ke",
    country: "KE",
    source: "overture",
    verified: "single_source",
  });
  assert.equal(role.ok, true);

  const observed = screenOutreachEmail({
    email: "info@mandhari.co.ke",
    business: "Mandhari Plants and Designs",
    country: "KE",
    source: "site_fetch",
    verified: "observed",
  });
  assert.equal(observed.ok, true);
});

test("lead verification input reads recon contact source metadata", () => {
  const input = emailVerificationInputForLead({
    email: "owner@acme.co.ke",
    business: "Acme",
    website: "https://acme.co.ke",
    area: "Westlands",
    source: "recon",
    qualificationJson: { recon: { country: "KE", emailSource: "site_fetch", emailVerified: "observed" } },
  });
  assert.equal(input.source, "site_fetch");
  assert.equal(input.verified, "observed");
  assert.equal(input.country, "KE");
});
