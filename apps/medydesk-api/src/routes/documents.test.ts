import { test } from "node:test";
import assert from "node:assert/strict";
import { renderContractHtml, renderQuotationHtml } from "./documents.js";

const profile = {
  companyName: "MEDYSPACE",
  website: "https://medyspace.co.ke",
  description: "Technology company",
  whatWeSell: [],
  valueProps: [],
  offers: [],
  proof: [],
  bannedClaims: [],
  tone: [],
  signature: "Medy\nMEDYSPACE\nmedyspace.co.ke",
  senderEmail: "hello@medyspace.co.ke",
  bookingLink: "",
  targetCustomers: [],
};

const lead = {
  business: "Acme Dental Centre",
  contactName: "Jane Wanjiku",
  email: "jane@acmedental.co.ke",
  phone: "+254700000000",
  area: "Westlands",
};

test("quotation renderer fills package, care, payment and rate disclaimer", () => {
  const html = renderQuotationHtml({
    lead,
    profile,
    packageKey: "growth",
    quoteNumber: "MEDY-QUO-2026-101",
    date: "19 December 2026",
    validDays: 30,
  });
  assert.match(html, /Business Growth/);
  assert.match(html, /KES 75,000/);
  assert.match(html, /Essential Care/);
  assert.match(html, /KES 10,000/);
  assert.match(html, /Acme Dental Centre/);
  assert.match(html, /indicative and subjective to scope/);
  assert.match(html, /50% deposit to start/);
  assert.match(html, /50% balance on delivery/);
  assert.match(html, /bank transfer or M-PESA/);
  assert.match(html, /\[37,500\]/g);
  assert.match(html, /\[10,000\]/);
  assert.doesNotMatch(html, /\[30,000\]/);
  assert.doesNotMatch(html, /\[7,500\]/);
  assert.match(html, /Save \/ print PDF/);
});

test("landing page quotation defaults to Landing Care Lite and 50/50 payment", () => {
  const html = renderQuotationHtml({
    lead,
    profile,
    packageKey: "landing",
    quoteNumber: "MEDY-QUO-2026-102",
  });
  assert.match(html, /Landing Page/);
  assert.match(html, /KES 30,000/);
  assert.match(html, /Landing Care Lite/);
  assert.match(html, /KES 5,000/);
  assert.match(html, /50% deposit to start/);
  assert.match(html, /50% balance on delivery/);
  assert.match(html, /\[15,000\]/);
  assert.doesNotMatch(html, /After handover/);
});

test("contract renderer fills client, package, fee and keeps signature fields", () => {
  const html = renderContractHtml({
    lead,
    profile,
    packageKey: "starter",
    agreementNumber: "MEDY-AGR-2026-202",
    quotationNumber: "MEDY-QUO-2026-203",
    date: "19 December 2026",
    fee: 45000,
  });
  assert.match(html, /MEDY-AGR-2026-202/);
  assert.match(html, /Acme Dental Centre/);
  assert.match(html, /Jane Wanjiku/);
  assert.match(html, /Presence Starter/);
  assert.match(html, /KES 45,000/);
  assert.match(html, /Save \/ print PDF/);
  assert.match(html, /Signature: ______________________________/);
});
