/**
 * CSV lead import helpers (pure, testable). Accepts pasted text or parsed
 * rows from the Desk Leads screen. No external spreadsheet library needed.
 */

export interface ImportedLeadRow {
  business: string;
  category: string | null;
  area: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  source: string | null;
  notes: string | null;
}

export interface ImportSkip {
  row: number;
  reason: string;
  business?: string;
}

/** RFC-4180-ish CSV parser: quoted fields, escaped quotes, CRLF/LF, commas. */
export function parseCsv(input: string, delimiter = ","): string[][] {
  const text = String(input ?? "").replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    if (row.some((cell) => cell.trim().length > 0)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.length === 0) {
      inQuotes = true;
      continue;
    }
    if (char === delimiter) {
      pushField();
      continue;
    }
    if (char === "\n") {
      pushRow();
      continue;
    }
    if (char === "\r") {
      if (text[i + 1] === "\n") i += 1;
      pushRow();
      continue;
    }
    field += char;
  }
  if (field.length > 0 || row.length > 0) pushRow();
  return rows;
}

function normaliseHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

const HEADER_ALIASES: Record<string, string[]> = {
  business: ["business", "businessname", "company", "companyname", "organisation", "organization", "account", "name", "client", "prospect", "shop"],
  category: ["category", "industry", "type", "niche", "segment", "sector"],
  area: ["area", "city", "location", "town", "region", "county", "neighbourhood", "neighborhood"],
  contactName: ["contactname", "contactperson", "contact", "fullname", "owner", "ownerName", "ownername", "decisionmaker"],
  email: ["email", "emailaddress", "mail", "workemail", "businessemail"],
  phone: ["phone", "phonenumber", "phoneNumber", "mobile", "mobilephone", "tel", "telephone", "whatsapp", "whatsappnumber", "cell"],
  website: ["website", "url", "site", "web", "webaddress", "domain"],
  source: ["source", "leadSource", "leadsource", "origin"],
  notes: ["notes", "note", "description", "comment", "comments", "remarks", "about"],
};

const ALIAS_TO_FIELD = new Map<string, keyof typeof HEADER_ALIASES>();
for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
  for (const alias of aliases) ALIAS_TO_FIELD.set(normaliseHeader(alias), field as keyof typeof HEADER_ALIASES);
}

function clean(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" ? String(value).slice(0, max) : "";
}

function normaliseWebsite(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value.slice(0, 300);
  if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?$/i.test(value)) return `https://${value}`.slice(0, 300);
  return value.slice(0, 300);
}

export function websiteKey(value: string | null | undefined): string {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return "";
  try {
    const url = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    return url.hostname.replace(/^www\./, "");
  } catch {
    return raw.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ?? "";
  }
}

export function emailKey(value: string | null | undefined): string {
  const email = String(value ?? "").trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : "";
}

export function phoneKey(value: string | null | undefined): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length < 7) return "";
  // Compare the last 9 digits so +254 712 345 678 and 0712 345 678 match.
  return digits.slice(-9);
}

export function rowDedupeKeys(row: Pick<ImportedLeadRow, "business" | "area" | "email" | "phone" | "website">): string[] {
  const keys: string[] = [];
  const e = emailKey(row.email);
  if (e) keys.push(`email:${e}`);
  const p = phoneKey(row.phone);
  if (p) keys.push(`phone:${p}`);
  const w = websiteKey(row.website);
  if (w) keys.push(`web:${w}`);
  const name = row.business.trim().toLowerCase().replace(/\s+/g, " ");
  if (name) keys.push(`name:${name}|${String(row.area ?? "").trim().toLowerCase()}`);
  return keys;
}

export function leadDedupeKeys(lead: { business?: string | null; area?: string | null; email?: string | null; phone?: string | null; website?: string | null }): string[] {
  return rowDedupeKeys({
    business: String(lead.business ?? ""),
    area: lead.area ?? null,
    email: lead.email ?? null,
    phone: lead.phone ?? null,
    website: lead.website ?? null,
  });
}

export function mapRowsToLeads(
  rows: string[][],
  opts: { defaultSource?: string; maxRows?: number } = {},
): { leads: Array<ImportedLeadRow & { rowNumber: number }>; errors: ImportSkip[] } {
  if (!rows.length) return { leads: [], errors: [{ row: 0, reason: "empty_file" }] };
  const header = rows[0]!.map((cell) => ALIAS_TO_FIELD.get(normaliseHeader(cell)) ?? null);
  if (!header.some((field) => field === "business")) {
    return { leads: [], errors: [{ row: 1, reason: "missing_business_column" }] };
  }
  const maxRows = Math.max(1, Math.min(2000, opts.maxRows ?? 1000));
  const leads: Array<ImportedLeadRow & { rowNumber: number }> = [];
  const errors: ImportSkip[] = [];
  for (let i = 1; i < rows.length && leads.length + errors.length < maxRows; i += 1) {
    const cells = rows[i]!;
    const record: Record<string, string> = {};
    header.forEach((field, index) => {
      if (!field) return;
      const value = clean(cells[index]);
      if (!record[field] || field === "business") record[field] = value;
    });
    const business = clean(record.business, 160);
    if (!business) {
      errors.push({ row: i + 1, reason: "missing_business" });
      continue;
    }
    const rawEmail = clean(record.email, 160).toLowerCase();
    const email = rawEmail ? emailKey(rawEmail) || null : null;
    const rawPhone = clean(record.phone, 60);
    const website = record.website ? normaliseWebsite(record.website) : null;
    leads.push({
      rowNumber: i + 1,
      business,
      category: clean(record.category, 100) || null,
      area: clean(record.area, 100) || null,
      contactName: clean(record.contactName, 140) || null,
      email,
      phone: rawPhone || null,
      website,
      source: clean(record.source, 80) || null,
      notes: clean(record.notes, 1500) || null,
    });
  }
  return { leads, errors };
}

export function normaliseImportRows(
  inputRows: Array<Record<string, unknown>>,
  opts: { defaultSource?: string; maxRows?: number } = {},
): { leads: Array<ImportedLeadRow & { rowNumber: number }>; errors: ImportSkip[] } {
  const maxRows = Math.max(1, Math.min(2000, opts.maxRows ?? 1000));
  const leads: Array<ImportedLeadRow & { rowNumber: number }> = [];
  const errors: ImportSkip[] = [];
  inputRows.slice(0, maxRows).forEach((raw, index) => {
    const record: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      const field = ALIAS_TO_FIELD.get(normaliseHeader(key));
      if (!field) continue;
      const cleanVal = clean(value);
      if (!record[field] || field === "business") record[field] = cleanVal;
    }
    const business = clean(record.business, 160);
    if (!business) {
      errors.push({ row: index + 2, reason: "missing_business" });
      return;
    }
    const rawEmail = clean(record.email, 160).toLowerCase();
    leads.push({
      rowNumber: index + 2,
      business,
      category: clean(record.category, 100) || null,
      area: clean(record.area, 100) || null,
      contactName: clean(record.contactName, 140) || null,
      email: rawEmail ? emailKey(rawEmail) || null : null,
      phone: clean(record.phone, 60) || null,
      website: record.website ? normaliseWebsite(record.website) : null,
      source: clean(record.source, 80) || opts.defaultSource || null,
      notes: clean(record.notes, 1500) || null,
    });
  });
  return { leads, errors };
}

export function filterNewLeads(
  leads: Array<ImportedLeadRow & { rowNumber: number }>,
  existingKeys: Iterable<string>,
): { fresh: Array<ImportedLeadRow & { rowNumber: number }>; duplicates: ImportSkip[] } {
  const seen = new Set<string>(existingKeys);
  const fresh: Array<ImportedLeadRow & { rowNumber: number }> = [];
  const duplicates: ImportSkip[] = [];
  for (const lead of leads) {
    const keys = rowDedupeKeys(lead);
    if (keys.some((key) => seen.has(key))) {
      for (const key of keys) seen.add(key);
      duplicates.push({ row: lead.rowNumber, reason: "duplicate", business: lead.business });
      continue;
    }
    for (const key of keys) seen.add(key);
    fresh.push(lead);
  }
  return { fresh, duplicates };
}
