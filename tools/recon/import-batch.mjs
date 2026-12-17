#!/usr/bin/env node
/**
 * Import a recon-worker batch (Recon Cards JSONL.GZ) into the MEDYSPACE API.
 *
 * Authenticates with CRON_SECRET (x-cron-key) and the intake workspace. Cards
 * are upserted by workspace + card id; existing Desk workflow status is kept.
 *
 * Usage:
 *   CRON_SECRET=... INTAKE_WORKSPACE_ID=... node tools/recon/import-batch.mjs --batch tools/recon/out/batches/recon-<ts>.jsonl.gz
 *   node tools/recon/import-batch.mjs --batch <file> --api https://api.medyspace.co.ke --dry-run
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";

const HELP = `Import Recon Cards into the MEDYSPACE API

Options:
  --batch PATH       Recon Card batch JSONL.GZ (required)
  --api URL          API base URL (default: $MEDYSPACE_API_URL or https://api.medyspace.co.ke)
  --workspace ID     workspace id (default: $INTAKE_WORKSPACE_ID)
  --chunk N          cards per request (default 25, max 200)
  --limit N          import only the first N cards of the batch
  --dry-run          parse and validate locally, make no network calls
  -h, --help         show this help

Environment:
  CRON_SECRET        required unless --dry-run
`;

function parseArgs(argv) {
  const args = {
    batch: null, api: process.env.MEDYSPACE_API_URL || "https://api.medyspace.co.ke",
    workspace: process.env.INTAKE_WORKSPACE_ID || "", chunk: 25, limit: 0, dryRun: false, help: false, queueFile: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value == null || value.startsWith("--")) throw new Error(`missing value for ${token}`);
      i += 1;
      return value;
    };
    if (token === "--help" || token === "-h") args.help = true;
    else if (token === "--batch") args.batch = resolve(next());
    else if (token === "--api") args.api = next().replace(/\/+$/, "");
    else if (token === "--workspace") args.workspace = next();
    else if (token === "--chunk") args.chunk = Math.max(1, Math.min(200, Number(next()) || 25));
    else if (token === "--limit") args.limit = Math.max(0, Number(next()) || 0);
    else if (token === "--queue-file") args.queueFile = resolve(next());
    else if (token === "--dry-run") args.dryRun = true;
    else throw new Error(`unknown argument: ${token}`);
  }
  return args;
}

async function readCards(path) {
  const raw = await readFile(path);
  const text = (path.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8");
  const cards = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const card = JSON.parse(line);
    if (!card || typeof card !== "object" || !/^rc_[a-z0-9]{8,}$/i.test(String(card.id ?? ""))) {
      throw new Error(`invalid card in ${path}: missing rc_ id`);
    }
    if (!card.identity?.name || !card.scores?.gap) throw new Error(`invalid card ${card.id}: missing identity/scores`);
    cards.push(card);
  }
  return cards;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(String(e.message || e));
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    console.log(HELP);
    return;
  }
  if (!args.batch) {
    console.error("--batch is required (or --help)");
    process.exitCode = 2;
    return;
  }
  let cards;
  try {
    cards = await readCards(args.batch);
  } catch (e) {
    console.error(`Could not read batch: ${e.message || e}`);
    process.exitCode = 1;
    return;
  }
  if (args.limit > 0) cards = cards.slice(0, args.limit);
  console.log(`Batch: ${args.batch} (${cards.length} cards)`);
  if (args.dryRun) {
    console.log(`Dry run: parsed ${cards.length} card(s). Top 3 by gap:`);
    for (const card of [...cards].sort((a, b) => Number(b.scores.gap.score ?? b.scores.gap) - Number(a.scores.gap.score ?? a.scores.gap)).slice(0, 3)) {
      console.log(`- ${card.id} ${card.identity.name}: gap ${card.scores.gap.score ?? card.scores.gap}`);
    }
    return;
  }
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("CRON_SECRET is required (set it in the environment).");
    process.exitCode = 2;
    return;
  }

  let imported = 0;
  let skipped = 0;
  for (let start = 0; start < cards.length; start += args.chunk) {
    const chunk = cards.slice(start, start + args.chunk);
    const res = await fetch(`${args.api}/v1/recon/import`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-cron-key": secret, accept: "application/json" },
      body: JSON.stringify({ ...(args.workspace ? { workspaceId: args.workspace } : {}), cards: chunk }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const detail = body?.error || body?.message || `HTTP ${res.status}`;
      console.error(`Import failed for cards ${start + 1}-${start + chunk.length}: ${detail}`);
      process.exitCode = 1;
      return;
    }
    imported += Number(body?.imported) || 0;
    skipped += Number(body?.skipped) || 0;
    console.log(`Imported chunk ${start + 1}-${start + chunk.length}: ${body?.imported ?? 0} imported, ${body?.skipped ?? 0} skipped${body?.workspaceId ? ` -> workspace ${body.workspaceId}` : ""}`);
    for (const err of body?.errors ?? []) console.error(`  card[${err.index}]: ${err.error}`);
  }
  console.log(`Done. Imported ${imported}/${cards.length}, skipped ${skipped}.`);
  if (args.queueFile) {
    try {
      const queue = JSON.parse(await readFile(args.queueFile, "utf8"));
      const qres = await fetch(`${args.api}/v1/recon/queue/report`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-cron-key": secret, accept: "application/json" },
        body: JSON.stringify({ ...(args.workspace ? { workspaceId: args.workspace } : {}), ...queue }),
      });
      const qbody = await qres.json().catch(() => null);
      console.log(qres.ok ? `Queue reported: ${qbody?.queue?.processed ?? "?"}/${qbody?.queue?.inventoryTotal ?? "?"} processed, ${qbody?.queue?.remaining ?? "?"} remaining.` : `Queue report failed: ${qbody?.error ?? qres.status}`);
    } catch (e) {
      console.error(`Queue report skipped: ${e?.message || e}`);
    }
  }
  if (skipped > 0 && imported === 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e?.stack || e);
  process.exitCode = 1;
});
