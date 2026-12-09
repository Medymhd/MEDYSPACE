#!/usr/bin/env node
/**
 * Push a screened batch into the Desk.
 *
 * Reads `desk-import-<date>.json` and creates leads, then drafts linked to
 * those leads. Safe to re-run: a lead is skipped when the business already
 * exists in the workspace. Drafts are created as `pending`; nothing is sent.
 *
 * Env:
 *   DESK_API         base URL, default http://localhost:8787
 *   DESK_TOKEN       optional bearer (vertical routes are open in dev)
 *   DESK_WORKSPACE   workspace id from /v1/auth/session
 *
 * Usage: node tools/prospect/import.mjs [file]
 */
import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const api = (process.env.DESK_API ?? "http://localhost:8787").replace(/\/$/, "");
const email = process.env.DESK_EMAIL ?? "";
const password = process.env.DESK_PASSWORD ?? "";

async function authenticate() {
  if (process.env.DESK_TOKEN) {
    if (!process.env.DESK_WORKSPACE) throw new Error("DESK_WORKSPACE is required with DESK_TOKEN");
    return { token: process.env.DESK_TOKEN, workspaceId: process.env.DESK_WORKSPACE };
  }

  if (!email) throw new Error("DESK_EMAIL is required (or pass DESK_TOKEN + DESK_WORKSPACE)");

  const endpoint = password ? "/v1/auth/login" : "/v1/auth/session";
  const res = await fetch(`${api}${endpoint}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(password ? { email, password } : { email, workspaceName: "MEDYSPACE Desk" }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.token) {
    throw new Error(`sign-in failed (${res.status}). Set DESK_PASSWORD, or DEV_AUTH=true for the dev session.`);
  }
  return { token: body.token, workspaceId: process.env.DESK_WORKSPACE ?? body.workspaceId };
}

const { token, workspaceId: workspace } = await authenticate();

const fileArg = process.argv[2];
const batchFile =
  fileArg ??
  (await readdir(here))
    .filter((name) => /^desk-import-\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .sort()
    .pop();

if (!batchFile) {
  console.error("no desk-import-*.json found; run screen.mjs first");
  process.exit(1);
}

const batch = JSON.parse(await readFile(join(here, batchFile), "utf8"));

const headers = {
  "content-type": "application/json",
  authorization: `Bearer ${token}`,
};

async function call(path, init = {}) {
  const res = await fetch(`${api}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) throw new Error(`${res.status} ${path}: ${JSON.stringify(body)}`);
  return body;
}

const existing = await call(`/v1/verticals/desk/leads?workspaceId=${encodeURIComponent(workspace)}&limit=500`);
const byBusiness = new Map((existing.leads ?? []).map((lead) => [lead.business, lead.id]));

const draftRows = await call(`/v1/verticals/desk/drafts?workspaceId=${encodeURIComponent(workspace)}&limit=500`);
const draftKeys = new Set(
  (draftRows.drafts ?? []).map((draft) => `${draft.leadId ?? ""}|${draft.subject ?? ""}`)
);

let createdLeads = 0;
let createdDrafts = 0;
let skippedDrafts = 0;

for (const lead of batch.leads ?? []) {
  let id = byBusiness.get(lead.business);
  if (!id) {
    const res = await call("/v1/verticals/desk/leads", {
      method: "POST",
      body: JSON.stringify({ workspaceId: workspace, ...lead }),
    });
    id = res.lead.id;
    byBusiness.set(lead.business, id);
    createdLeads += 1;
  }

  const draft = (batch.drafts ?? []).find((item) => item.business === lead.business);
  if (!draft) continue;

  const key = `${id}|${draft.subject ?? ""}`;
  if (draftKeys.has(key)) {
    skippedDrafts += 1;
    continue;
  }

  const res = await call("/v1/verticals/desk/drafts", {
    method: "POST",
    body: JSON.stringify({
      workspaceId: workspace,
      leadId: id,
      channel: draft.channel,
      subject: draft.subject,
      body: draft.body,
      agentId: draft.agentId ?? "reach",
    }),
  });
  if (res.draft) {
    draftKeys.add(key);
    createdDrafts += 1;
  }
}

const after = await call(`/v1/verticals/desk/leads?workspaceId=${encodeURIComponent(workspace)}&limit=500`);
const pending = await call(`/v1/verticals/desk/drafts?workspaceId=${encodeURIComponent(workspace)}&status=pending`);

console.log(
  JSON.stringify(
    {
      batch: batchFile,
      newLeads: createdLeads,
      newDrafts: createdDrafts,
      totalLeads: (after.leads ?? []).length,
      pendingDrafts: (pending.drafts ?? []).length,
    },
    null,
    2
  )
);
