import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filterNewLeads,
  leadDedupeKeys,
  mapRowsToLeads,
  normaliseImportRows,
  parseCsv,
  rowDedupeKeys,
  websiteKey,
} from "./csv.js";

test("CSV parser handles quotes, escaped quotes, commas and newlines", () => {
  const csv = 'Business,Area,Notes\r\n"Tidy, Touch",Westlands,"Line one\nLine two with ""quotes"""\r\nAurora Spa,Kilimani,Simple\r\n';
  const rows = parseCsv(csv);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ["Business", "Area", "Notes"]);
  assert.deepEqual(rows[1], ["Tidy, Touch", "Westlands", 'Line one\nLine two with "quotes"']);
  assert.deepEqual(rows[2], ["Aurora Spa", "Kilimani", "Simple"]);
  assert.deepEqual(parseCsv("a\tb\n1\t2", "\t"), [["a", "b"], ["1", "2"]]);
});

test("lead CSV mapping understands header aliases and drops invalid email fields safely", () => {
  const rows = parseCsv("Company Name,City,Phone Number,Email Address,Website,Contact Person,Source,Category\nTidy Touch,Westlands,0700 000 001,hello@tidytouch.co.ke,tidytouch.co.ke,Ann,Referral,Salon\n,Westlands,,,,,\nAurora Spa,Kilimani,+254711222333,not-an-email,https://aurora.example,Bea,,\n");
  const { leads, errors } = mapRowsToLeads(rows);
  assert.equal(leads.length, 2);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]!.reason, "missing_business");
  assert.equal(leads[0]!.business, "Tidy Touch");
  assert.equal(leads[0]!.area, "Westlands");
  assert.equal(leads[0]!.phone, "0700 000 001");
  assert.equal(leads[0]!.email, "hello@tidytouch.co.ke");
  assert.equal(leads[0]!.website, "https://tidytouch.co.ke");
  assert.equal(leads[0]!.contactName, "Ann");
  assert.equal(leads[0]!.category, "Salon");
  assert.equal(leads[1]!.email, null);
  assert.equal(websiteKey(leads[1]!.website), "aurora.example");
  const missingColumn = mapRowsToLeads([["Area", "Email"], ["Westlands", "a@b.co"]]);
  assert.equal(missingColumn.leads.length, 0);
  assert.equal(missingColumn.errors[0]!.reason, "missing_business_column");
});

test("lead import dedupe matches emails, phone suffixes, websites and name+area", () => {
  assert.deepEqual(rowDedupeKeys({ business: "Tidy Touch", area: "Westlands", email: "Hello@Tidy.co.ke", phone: "+254 700 000 001", website: "https://www.tidytouch.co.ke/" }), [
    "email:hello@tidy.co.ke",
    "phone:700000001",
    "web:tidytouch.co.ke",
    "name:tidy touch|westlands",
  ]);
  const parsed = mapRowsToLeads([
    ["Business", "Area", "Email", "Phone"],
    ["Tidy Touch", "Westlands", "hello@tidy.co.ke", ""],
    ["Tidy Touch", "Westlands", "other@tidy.co.ke", ""],
    ["Fresh Fold", "Kilimani", "", "0700 000 001"],
    ["New Salon", "Karen", "new@salon.co.ke", "0711222333"],
  ]);
  const existingKeys = new Set<string>(leadDedupeKeys({ business: "Old", area: "X", email: "hello@tidy.co.ke", phone: null, website: null }));
  const { fresh, duplicates } = filterNewLeads(parsed.leads, existingKeys);
  assert.equal(duplicates.length, 2);
  assert.deepEqual(fresh.map((l) => l.business), ["Fresh Fold", "New Salon"]);
  assert.equal(fresh[0]!.rowNumber, 4);
});

test("normaliseImportRows accepts object rows for JSON/Sheets-style imports", () => {
  const { leads } = normaliseImportRows([
    { "Company": "Vimak Dental", "Location": "Westlands", "Email": "info@vimak.co.ke", "Owner": "Dr. Kim" },
    { "Company": "", "Email": "x@y.co" },
  ]);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]!.business, "Vimak Dental");
  assert.equal(leads[0]!.contactName, "Dr. Kim");
  assert.equal(leads[0]!.area, "Westlands");
});
