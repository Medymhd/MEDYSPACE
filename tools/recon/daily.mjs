#!/usr/bin/env node
/**
 * Daily screening run: enrich the next batch of Recon Cards, then import the
 * batch + queue progress into the Desk API.
 *
 * Local environment (e.g. Windows Task Scheduler / cron):
 *   node tools/recon/daily.mjs --limit 30
 *   node tools/recon/daily.mjs --status
 *
 * Secrets are read from the environment, or from the repo-root `.env.recon`
 * file (CRON_SECRET, INTAKE_WORKSPACE_ID, optionally MEDYSPACE_API_URL).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvFile(join(ROOT, ".env.recon"));
loadEnvFile(join(ROOT, ".env"));

function parseArgs(argv) {
  const args = { limit: 40, dailyCap: 160, outDir: join(HERE, "out"), status: false, api: process.env.MEDYSPACE_API_URL || "https://api.medyspace.co.ke", workerFlags: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value == null || value.startsWith("--")) throw new Error(`missing value for ${token}`);
      i += 1;
      return value;
    };
    if (token === "--limit") args.limit = Math.max(1, Number(next()) || 40);
    else if (token === "--daily-cap") args.dailyCap = Math.max(1, Number(next()) || 160);
    else if (token === "--out-dir") args.outDir = resolve(next());
    else if (token === "--api") args.api = next().replace(/\/+$/, "");
    else if (token === "--status") args.status = true;
    else if (["--no-search", "--no-wayback", "--no-psi"].includes(token)) args.workerFlags.push(token);
    else if (token === "--help" || token === "-h") {
      console.log(`Usage: node tools/recon/daily.mjs [--limit 40] [--daily-cap 160] [--out-dir PATH] [--api URL] [--no-search] [--no-wayback] [--no-psi] [--status]`);
      process.exit(0);
    } else throw new Error(`unknown argument: ${token}`);
  }
  return args;
}

function newestBatchAfter(dir, startMs) {
  const batchesDir = join(dir, "batches");
  if (!existsSync(batchesDir)) return null;
  const files = readdirSync(batchesDir)
    .filter((name) => /^recon-.*\.jsonl\.gz$/.test(name))
    .map((name) => ({ name, full: join(batchesDir, name), mtimeMs: statSync(join(batchesDir, name)).mtimeMs }))
    .filter((f) => f.mtimeMs >= startMs - 1000)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  return files[0]?.full ?? null;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(String(e.message || e));
    process.exitCode = 2;
    return;
  }
  const queueFile = join(args.outDir, "recon-queue.json");
  if (args.status) {
    if (!existsSync(queueFile)) {
      console.log("No queue state yet. Run: node tools/recon/daily.mjs --limit 30");
      return;
    }
    console.log(readFileSync(queueFile, "utf8"));
    return;
  }
  if (!process.env.CRON_SECRET) {
    console.error("CRON_SECRET is missing. Put it in .env.recon at the repo root or set it in the environment.");
    process.exitCode = 2;
    return;
  }
  const started = Date.now();
  console.log(`[daily] ${new Date().toISOString()} screening up to ${args.limit} card(s)...`);
  const worker = spawnSync(process.execPath, [
    join(HERE, "recon-worker.mjs"),
    "--out-dir", args.outDir,
    "--limit", String(args.limit),
    "--daily-cap", String(Math.max(args.dailyCap, args.limit)),
    ...args.workerFlags,
  ], { stdio: "inherit", env: process.env, cwd: ROOT });
  if (worker.status !== 0 && worker.status != null) {
    console.error(`[daily] worker exited with ${worker.status}`);
    // Still import whatever batch was written (partial run) if any.
  }
  const batch = newestBatchAfter(args.outDir, started);
  if (!batch) {
    console.error("[daily] No new batch produced; nothing to import.");
    process.exitCode = 1;
    return;
  }
  const importer = spawnSync(process.execPath, [
    join(HERE, "import-batch.mjs"),
    "--batch", batch,
    "--api", args.api,
    "--queue-file", queueFile,
    ...(process.env.INTAKE_WORKSPACE_ID ? ["--workspace", process.env.INTAKE_WORKSPACE_ID] : []),
  ], { stdio: "inherit", env: process.env, cwd: ROOT });
  if (importer.status !== 0) {
    console.error(`[daily] import exited with ${importer.status}`);
    process.exitCode = importer.status || 1;
    return;
  }
  console.log(`[daily] done at ${new Date().toISOString()}`);
}

main();
