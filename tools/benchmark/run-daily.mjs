#!/usr/bin/env node
/**
 * Daily quota-aware benchmark runner.
 *
 * Asks Model Intelligence which free endpoints are stale/due, then runs the
 * lab for the highest-priority due models. Can be scheduled with Windows Task
 * Scheduler via tools/benchmark/run-daily.cmd.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");

function loadEnvFile(path, env) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (env[key] === undefined) env[key] = value;
  }
}
const env = { ...process.env };
loadEnvFile(join(ROOT, ".env"), env);
loadEnvFile(join(ROOT, "tools", "concepts", ".env"), env);
loadEnvFile(join(HERE, ".env"), env);

const logsDir = join(ROOT, ".data", "model-benchmark");
if (!existsSync(logsDir)) mkdirSync(logsDir, { recursive: true });
const logPath = join(logsDir, "daily.log");
const log = (line) => {
  const entry = `[${new Date().toISOString()}] ${line}\n`;
  appendFileSync(logPath, entry, "utf8");
  process.stdout.write(entry);
};

const maxModels = String(env.BENCH_MAX_MODELS || "3");
const args = [join(HERE, "lab.mjs"), "--only-due", "--max-models", maxModels, ...process.argv.slice(2)];
log(`starting: node ${args.join(" ")}`);
const result = spawnSync(process.execPath, args, { cwd: ROOT, env, encoding: "utf8", timeout: 30 * 60_000 });
if (result.stdout) appendFileSync(logPath, result.stdout, "utf8");
if (result.stderr) appendFileSync(logPath, result.stderr, "utf8");
process.stdout.write(result.stdout ?? "");
process.stderr.write(result.stderr ?? "");
const summary = { finishedAt: new Date().toISOString(), exitCode: result.status, maxModels };
try { writeFileSync(join(logsDir, "last-daily.json"), JSON.stringify(summary, null, 2), "utf8"); } catch { /* best effort */ }
log(`finished with exit code ${result.status}`);
process.exit(result.status ?? 1);
