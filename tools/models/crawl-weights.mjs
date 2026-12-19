#!/usr/bin/env node
/**
 * Crawl public model-weight metadata (Hugging Face) through Model Intelligence
 * and print a weight + coding-evidence comparison table.
 *
 * Usage:
 *   node tools/models/crawl-weights.mjs [--api https://api.medyspace.co.ke]
 *   node tools/models/crawl-weights.mjs --dry-run   # crawl HF locally, no API write
 *
 * Env: tools/concepts/.env, tools/models/.env, root .env or process env.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
const ENV = { ...process.env };
loadEnvFile(join(ROOT, ".env"), ENV);
loadEnvFile(join(ROOT, "tools", "concepts", ".env"), ENV);
loadEnvFile(join(HERE, ".env"), ENV);

const args = {
  api: ENV.DESK_API || "https://api.medyspace.co.ke",
  email: ENV.DESK_EMAIL || "",
  password: ENV.DESK_PASSWORD || "",
  dryRun: false,
};
for (let i = 2; i < process.argv.length; i += 1) {
  const token = process.argv[i];
  if (token === "--api") args.api = String(process.argv[++i] ?? "").replace(/\/+$/, "");
  else if (token === "--email") args.email = String(process.argv[++i] ?? "");
  else if (token === "--password") args.password = String(process.argv[++i] ?? "");
  else if (token === "--dry-run") args.dryRun = true;
  else if (token === "--help" || token === "-h") {
    console.log("Usage: node tools/models/crawl-weights.mjs [--api URL] [--dry-run]");
    process.exit(0);
  } else throw new Error(`unknown argument: ${token}`);
}

async function login() {
  const res = await fetch(`${args.api}/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: args.email, password: args.password }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.token) throw new Error(`login_failed:${res.status}:${JSON.stringify(body).slice(0, 160)}`);
  return { token: body.token, workspaceId: body.workspaceId };
}

const fmt = (n) => (n == null ? "—" : `${Number(n).toLocaleString("en-US", { maximumFractionDigits: 1 })}B`);

async function main() {
  if (args.dryRun) {
    console.log("[weights] dry-run: curate local specs + crawl public HF metadata (no API write)");
    const { KNOWN_MODEL_SPECS } = await import(pathToFileURL(join(ROOT, "apps", "api", "dist", "modelIntelligence", "modelSpecs.js")).href);
    const specs = KNOWN_MODEL_SPECS;
    if (!specs?.length) throw new Error("local specs unavailable — build @app/api first");
    for (const spec of specs) {
      if (!spec.hfRepo) continue;
      try {
        const r = await fetch(`https://huggingface.co/api/models/${spec.hfRepo}`, { signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const info = await r.json();
        const hfB = info.safetensors?.total ? Math.round((info.safetensors.total / 1e9) * 100) / 100 : null;
        console.log(`${spec.displayName.padEnd(28)} official ${fmt(spec.parametersTotal)} (active ${fmt(spec.parametersActive)}) | HF ${fmt(hfB)} | license ${info.cardData?.license ?? spec.license ?? "—"}`);
      } catch (error) {
        console.log(`${spec.displayName.padEnd(28)} HF crawl failed: ${String(error?.message ?? error)}`);
      }
    }
    return;
  }

  const auth = await login();
  const res = await fetch(`${args.api}/v1/model-intelligence/weights/crawl`, {
    method: "POST",
    headers: { authorization: `Bearer ${auth.token}`, "content-type": "application/json" },
    body: JSON.stringify({ workspaceId: auth.workspaceId }),
    signal: AbortSignal.timeout(90_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`crawl_failed:${res.status}:${JSON.stringify(body).slice(0, 240)}`);
  const crawl = body.weights;
  console.log(`[weights] crawled ${crawl.hfChecked}/${crawl.results.length} Hugging Face repos; updated ${crawl.endpointsUpdated} endpoints at ${crawl.crawledAt}`);
  const rows = [...crawl.results].sort((a, b) => (b.officialTotal ?? 0) - (a.officialTotal ?? 0));
  for (const row of rows) {
    const hf = row.ok ? `HF ${fmt(row.hfParametersTotal)}` : `HF error: ${row.error}`;
    console.log(`${row.spec.padEnd(36)} official ${fmt(row.officialTotal)} (active ${fmt(row.officialActive)}) | ${hf} | ${row.license ?? "—"} | ${row.pipelineTag ?? "—"}`);
  }
  const weighted = body.weightedModels ?? [];
  console.log("\nCoding evidence (vendor-reported unless marked independent):");
  for (const model of weighted.filter((m) => m.freeAccessType === "limited_free_tier" || m.freeAccessType === "permanent_free_quota")) {
    const spec = (model.weightSpecJson ?? {});
    const evidence = (spec.codingEvidence ?? []).filter((e) => e.score != null).slice(0, 3)
      .map((e) => `${e.benchmark} ${e.score}${e.unit ?? ""}${e.status === "independent" ? "*" : ""}`).join("; ");
    if (!evidence) continue;
    console.log(`- ${model.canonicalId}: ${fmt(model.parametersTotal)} total / ${fmt(model.parametersActive)} active — ${evidence}`);
  }
}

main().catch((error) => {
  console.error(String(error?.stack ?? error));
  process.exit(1);
});
