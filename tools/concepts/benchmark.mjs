#!/usr/bin/env node
/**
 * Concept Studio model benchmark + screenshot-based visual critic.
 *
 * Generates real concept previews across candidate text/design models for a
 * fixed set of benchmark briefs, renders desktop + mobile screenshots with
 * headless Chrome, scores the rendered output with a deterministic visual
 * critic, and uploads measured UI/UX scores to the Desk concept scoreboard.
 *
 * Usage:
 *   node tools/concepts/benchmark.mjs
 *   node tools/concepts/benchmark.mjs --models groq:qwen/qwen3.8-27b,bai:glm-5.3-flash --briefs 2 --dry-run
 *   node tools/concepts/benchmark.mjs --models bai:deepseek-v4-flash --no-upload
 *
 * Env: root `.env` for provider keys, `tools/concepts/.env` for DESK_API /
 * DESK_EMAIL / DESK_PASSWORD (ignored by git). Override with process env.
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const require = createRequire(import.meta.url);

function loadEnvFile(path, env) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (env[key] === undefined) env[key] = value;
  }
}
const ENV = { ...process.env };
loadEnvFile(join(ROOT, ".env"), ENV);
loadEnvFile(join(HERE, ".env"), ENV);
loadEnvFile(join(HERE, ".env.local"), ENV);
for (const [k, v] of Object.entries(ENV)) if (process.env[k] === undefined) process.env[k] = v;

function parseArgs(argv) {
  const args = {
    api: ENV.DESK_API || "https://api.medyspace.co.ke",
    email: ENV.DESK_EMAIL || "",
    password: ENV.DESK_PASSWORD || "",
    models: "",
    briefs: 3,
    maxTokens: 1800,
    delayMs: 3000,
    dryRun: false,
    out: join(ROOT, ".data", "concept-benchmark"),
    chrome: ENV.CHROME_PATH || "",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = () => {
      const v = argv[i + 1];
      if (v == null || v.startsWith("--")) throw new Error(`missing value for ${token}`);
      i += 1;
      return v;
    };
    if (token === "--api") args.api = next().replace(/\/+$/, "");
    else if (token === "--email") args.email = next();
    else if (token === "--password") args.password = next();
    else if (token === "--models") args.models = next();
    else if (token === "--briefs") args.briefs = Math.max(1, Number(next()) || 3);
    else if (token === "--max-tokens") args.maxTokens = Math.max(300, Number(next()) || 1800);
    else if (token === "--delay-ms") args.delayMs = Math.max(0, Number(next()) || 0);
    else if (token === "--out") args.out = resolve(next());
    else if (token === "--chrome") args.chrome = next();
    else if (token === "--dry-run" || token === "--no-upload") args.dryRun = true;
    else if (token === "--help" || token === "-h") {
      console.log(`Usage: node tools/concepts/benchmark.mjs [--models provider:model,...] [--briefs N] [--dry-run] [--api URL] [--out DIR]`);
      process.exit(0);
    } else throw new Error(`unknown argument: ${token}`);
  }
  return args;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function clamp(v, min = 0, max = 1) {
  return Math.max(min, Math.min(max, v));
}
function safeName(value) {
  return String(value).replace(/[^a-z0-9_.-]+/gi, "_").slice(0, 120);
}

const BRIEFS = [
  {
    id: "dental",
    business: "Amani Family Dental",
    category: "dental",
    city: "Nairobi",
    summary: "A modern family dental clinic focused on calm preventive care and straightforward booking.",
    findings: ["Patients want clear next steps and easy appointment booking without calling during work hours."],
    evidence: ["Public listing lists phone and email but no online booking path."],
    tags: ["family dental", "preventive care", "calm clinic"],
    direction: "monochrome_precision",
    moment: "spatial_orbit",
  },
  {
    id: "interiors",
    business: "Nia Studio Interiors",
    category: "interior design",
    city: "Mombasa",
    summary: "A boutique interior design studio creating warm coastal homes and hospitality spaces.",
    findings: ["The studio needs a portfolio-led first impression and a simple project enquiry route."],
    evidence: ["Instagram profile lists a Linktree rather than a portfolio website."],
    tags: ["interior design", "coastal homes", "hospitality interiors"],
    direction: "editorial_luxury",
    moment: "editorial_collage",
  },
  {
    id: "school",
    business: "Ubuntu Learning Centre",
    category: "school",
    city: "Kisumu",
    summary: "An independent school community focused on curiosity, confidence and supportive teachers.",
    findings: ["Parents need clear admissions information and an easy way to arrange a visit."],
    evidence: ["Directory listing has a phone number and no admissions page."],
    tags: ["independent school", "admissions", "curious learners"],
    direction: "bold_pioneer",
    moment: "kinetic_type",
  },
];

const providers = {
  groq: {
    async call(model, system, user, maxTokens, env) {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ model, temperature: 0.72, max_tokens: maxTokens, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
        signal: AbortSignal.timeout(45_000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? `groq_${res.status}`);
      return String(body?.choices?.[0]?.message?.content ?? "");
    },
  },
  gemini: {
    async call(model, system, user, maxTokens, env) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${env.GEMINI_API_KEY}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { temperature: 0.72, maxOutputTokens: maxTokens },
        }),
        signal: AbortSignal.timeout(45_000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? `gemini_${res.status}`);
      const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      if (!text.trim()) throw new Error("gemini_empty");
      return text;
    },
  },
  openrouter: {
    async call(model, system, user, maxTokens, env) {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json", "x-title": "MEDYSPACE Concept Benchmark" },
        body: JSON.stringify({ model, temperature: 0.72, max_tokens: maxTokens, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
        signal: AbortSignal.timeout(60_000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? `openrouter_${res.status}`);
      const text = String(body?.choices?.[0]?.message?.content ?? "");
      if (!text.trim()) throw new Error("openrouter_empty");
      return text;
    },
  },
  bai: {
    async call(model, system, user, maxTokens, env) {
      if (!env.OPENAI_COMPAT_BASE_URL || !env.OPENAI_COMPAT_API_KEY) throw new Error("bai_not_configured");
      const res = await fetch(`${env.OPENAI_COMPAT_BASE_URL.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${env.OPENAI_COMPAT_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ model, temperature: 0.72, max_tokens: maxTokens, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
        signal: AbortSignal.timeout(60_000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? `bai_${res.status}`);
      const raw = body?.choices?.[0]?.message?.content;
      const text = Array.isArray(raw) ? raw.map((p) => (typeof p === "string" ? p : String(p?.text ?? ""))).join("") : String(raw ?? "");
      if (!text.trim()) throw new Error("bai_empty");
      return text;
    },
  },
};

function defaultModels(env) {
  const list = [];
  if (env.GROQ_API_KEY) {
    list.push(`groq:${env.GROQ_MODEL || "qwen/qwen3.8-27b"}`);
    list.push("groq:openai/gpt-oss-120b");
  }
  if (env.GEMINI_API_KEY) list.push(`gemini:${env.GEMINI_MODEL || "gemini-3.8-flash"}`);
  if (env.OPENROUTER_API_KEY) {
    const models = (env.OPENROUTER_MODELS || env.OPENROUTER_MODEL || "openrouter/free").split(",").map((s) => s.trim()).filter(Boolean);
    for (const model of models.slice(0, 2)) list.push(`openrouter:${model}`);
  }
  if (env.OPENAI_COMPAT_API_KEY && env.OPENAI_COMPAT_BASE_URL) {
    const models = (env.OPENAI_COMPAT_MODELS || env.OPENAI_COMPAT_MODEL || "glm-5.3-flash").split(",").map((s) => s.trim()).filter(Boolean);
    for (const model of models.slice(0, 3)) list.push(`bai:${model}`);
  }
  return [...new Set(list)];
}

function loadSharp() {
  try { return require("sharp"); } catch { /* resolve from ai-runtime */ }
  const resolved = require.resolve("sharp", { paths: [join(ROOT, "packages", "ai-runtime")] });
  return require(resolved);
}

function findChrome(explicit) {
  const candidates = [
    explicit,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? null;
}

async function captureScreenshot(chrome, htmlPath, outPath, width, height) {
  if (existsSync(outPath)) rmSync(outPath, { force: true });
  const profileDir = join(dirname(outPath), "chrome-profile");
  const args = [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-sandbox", "--no-first-run",
    "--disable-extensions", "--disable-background-networking", "--disable-sync",
    `--user-data-dir=${profileDir}`, `--window-size=${width},${height}`, `--screenshot=${outPath}`,
    pathToFileURL(htmlPath).href,
  ];
  const result = spawnSync(chrome, args, { encoding: "utf8", timeout: 45_000, windowsHide: true });
  for (let i = 0; i < 30; i += 1) {
    if (existsSync(outPath)) {
      await sleep(120);
      return;
    }
    sleepSync(120);
  }
  throw new Error(`screenshot_not_written${result.error ? `:${result.error.message}` : ""}`);
}

/** Screenshot visual critic v1: composition/contrast/colour/detail/balance from rendered pixels. */
async function criticScreenshot(sharp, filePath, expectedWidth) {
  const meta = await sharp(filePath).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) throw new Error("empty_screenshot");
  const { data, info } = await sharp(filePath)
    .resize(180, null, { fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  const pixels = info.width * info.height;
  const lum = new Float32Array(pixels);
  const bins = new Map();
  let chromaSum = 0;
  for (let i = 0, p = 0; i + channels <= data.length && p < pixels; i += channels, p += 1) {
    const r = data[i] ?? 0, g = data[i + 1] ?? 0, b = data[i + 2] ?? 0;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lum[p] = l;
    const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    chromaSum += chroma;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    bins.set(key, (bins.get(key) ?? 0) + 1);
  }
  const sorted = Array.from(lum).sort((a, b) => a - b);
  const pick = (q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))] ?? 0;
  let mean = 0;
  for (const l of lum) mean += l;
  mean /= Math.max(1, pixels);
  let variance = 0;
  for (const l of lum) variance += (l - mean) ** 2;
  const std = Math.sqrt(variance / Math.max(1, pixels));
  const p5 = pick(0.05), p95 = pick(0.95);
  const chroma = chromaSum / Math.max(1, pixels);
  const w = info.width, h = info.height;
  let edge = 0, edgeN = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      if (x + 1 < w) { edge += Math.abs(lum[idx] - lum[idx + 1]) / 255; edgeN += 1; }
      if (y + 1 < h) { edge += Math.abs(lum[idx] - lum[idx + w]) / 255; edgeN += 1; }
    }
  }
  edge = edgeN ? edge / edgeN : 0;
  const dominant = Math.max(...bins.values()) / Math.max(1, pixels);
  const contrast = clamp((p95 - p5) / 155);
  const richness = clamp(std / 44);
  const colour = clamp(chroma / 0.11);
  const detail = clamp(edge / 0.075);
  const balance = dominant >= 0.12 && dominant <= 0.88 ? 1 : dominant > 0.95 ? 0.15 : 0.55;
  const dimensionsOk = width >= Math.min(expectedWidth, 300) && height >= 600;
  const blank = std < 2.5 ? 0 : 1;
  const score = Math.round(blank * (8 * (dimensionsOk ? 1 : 0.3) + 25 * contrast + 20 * richness + 12 * colour + 20 * detail + 15 * balance));
  return {
    score: Math.max(0, Math.min(100, score)),
    width, height, std: Math.round(std * 10) / 10, p5: Math.round(p5), p95: Math.round(p95),
    chroma: Math.round(chroma * 1000) / 1000, edge: Math.round(edge * 1000) / 1000, dominant: Math.round(dominant * 100) / 100,
    breakdown: { contrast: Math.round(contrast * 100), richness: Math.round(richness * 100), colour: Math.round(colour * 100), detail: Math.round(detail * 100), balance: Math.round(balance * 100) },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sharp = loadSharp();
  const chrome = findChrome(args.chrome);
  if (!chrome) throw new Error("Chrome/Edge not found. Pass --chrome PATH or CHROME_PATH.");
  const { ART_DIRECTIONS, SIGNATURE_MOMENTS } = await import(pathToFileURL(join(ROOT, "apps/api/dist/concepts/designSystem.js")).href);
  const { buildConceptPreviewHtml, buildFallbackCopy, inspectConceptPreview } = await import(pathToFileURL(join(ROOT, "apps/api/dist/concepts/previewBuilder.js")).href);
  const { buildConceptCopyPrompts, parseAndCleanConceptCopy } = await import(pathToFileURL(join(ROOT, "apps/api/dist/concepts/copy.js")).href);
  const { configuredProviders } = await import(pathToFileURL(join(ROOT, "apps/api/dist/agents/composer.js")).href);

  const providerCheck = new Set(configuredProviders().map((p) => p.provider));
  const rawModels = (args.models ? args.models.split(",").map((s) => s.trim()).filter(Boolean) : defaultModels(ENV));
  const models = rawModels.map((entry) => {
    const idx = entry.indexOf(":");
    if (idx === -1) throw new Error(`model must be provider:model — got ${entry}`);
    return { spec: entry, provider: entry.slice(0, idx).trim().toLowerCase(), model: entry.slice(idx + 1).trim() };
  });
  if (!models.length) throw new Error("No candidate models. Check provider keys in .env or pass --models.");
  const briefs = BRIEFS.slice(0, args.briefs);
  mkdirSync(args.out, { recursive: true });
  console.log(`[bench] ${models.length} model(s) × ${briefs.length} brief(s) -> ${args.out}`);
  console.log(`[bench] configured providers: ${[...providerCheck].join(", ") || "(none)"}; chrome: ${chrome}`);

  const results = [];
  for (const candidate of models) {
    const adapter = providers[candidate.provider];
    if (!adapter) { console.log(`- ${candidate.spec}: unknown provider, skipped`); continue; }
    const items = [];
    const startedAt = Date.now();
    for (const brief of briefs) {
      const direction = ART_DIRECTIONS[brief.direction];
      const fallback = buildFallbackCopy({ business: brief.business, category: brief.category, city: brief.city });
      const { system, user } = buildConceptCopyPrompts({
        business: brief.business, category: brief.category, city: brief.city, summary: brief.summary,
        findings: brief.findings, evidence: brief.evidence, tone: [], bannedClaims: [],
        directionLabel: direction.label, directionMood: direction.mood,
      });
      const itemStart = Date.now();
      try {
        let raw = "";
        let lastError = null;
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          try {
            raw = await adapter.call(candidate.model, system, user, args.maxTokens, ENV);
            lastError = null;
            break;
          } catch (error) {
            lastError = error;
            if (attempt < 2) {
              const rateLimited = /rate limit|429|too many requests/i.test(String(error?.message ?? error));
              await sleep(rateLimited ? 12_000 : 1500);
            }
          }
        }
        if (lastError) throw lastError;
        const copy = parseAndCleanConceptCopy(raw, fallback);
        if (!copy) throw new Error("copy_failed_validation");
        const html = buildConceptPreviewHtml({
          business: brief.business, category: brief.category, city: brief.city,
          email: `hello@${brief.id}.example`, website: `https://${brief.id}.example`,
          direction, momentKey: brief.moment, copy, conceptLabel: "Benchmark preview",
        });
        const qa = inspectConceptPreview(html, copy, brief.moment);
        const base = join(args.out, `${safeName(candidate.provider)}--${safeName(candidate.model)}--${brief.id}`);
        const htmlPath = `${base}.html`;
        const desktopPath = `${base}--desktop.png`;
        const mobilePath = `${base}--mobile.png`;
        writeFileSync(htmlPath, html, "utf8");
        await captureScreenshot(chrome, htmlPath, desktopPath, 1440, 1000);
        await captureScreenshot(chrome, htmlPath, mobilePath, 390, 844);
        const desktop = await criticScreenshot(sharp, desktopPath, 1440);
        const mobile = await criticScreenshot(sharp, mobilePath, 390);
        const visual = Math.round(desktop.score * 0.6 + mobile.score * 0.4);
        const qaScores = qa.scores;
        const qaAvg = (qaScores.accessibility + qaScores.structure + qaScores.performance + qaScores.grounding) / 4;
        const itemUiUx = Math.round(0.70 * visual + 0.18 * (qa.passed ? qaAvg : qaAvg * 0.6) + 0.12 * (qtSafe(mobile.score, desktop.score)));
        items.push({
          brief: brief.id, ok: true, uiUx: itemUiUx, visual, desktop: desktop.score, mobile: mobile.score,
          qaPassed: qa.passed, qaScores, desktopStats: desktop, mobileStats: mobile,
          latencyMs: Date.now() - itemStart, htmlPath, desktopPath, mobilePath,
        });
        console.log(`  ${candidate.spec} · ${brief.id}: UI/UX ${itemUiUx} (visual ${visual}; desktop ${desktop.score}, mobile ${mobile.score}; qa ${qa.passed})`);
      } catch (error) {
        items.push({ brief: brief.id, ok: false, error: String(error?.message ?? error).slice(0, 240), latencyMs: Date.now() - itemStart });
        console.log(`  ${candidate.spec} · ${brief.id}: FAILED (${String(error?.message ?? error).slice(0, 160)})`);
      }
      if (args.delayMs > 0) await sleep(args.delayMs);
    }
    const ok = items.filter((i) => i.ok);
    const successRate = ok.length / items.length;
    const avg = (fn) => ok.length ? ok.reduce((a, b) => a + fn(b), 0) / ok.length : 0;
    const uiUxScore = Math.round(avg((i) => i.uiUx) * (0.75 + 0.25 * successRate));
    const reliabilityScore = Math.round(100 * successRate);
    const accessibilityScore = Math.round(avg((i) => i.qaScores.accessibility));
    const performanceScore = Math.round(avg((i) => Number(i.qaScores.performance)));
    const responsivenessScore = Math.round(avg((i) => Math.round((i.mobile / Math.max(1, i.desktop)) * 100)));
    const notes = `Screenshot critic v1: visual avg ${Math.round(avg((i) => i.visual))} (desktop ${Math.round(avg((i) => i.desktop))}, mobile ${Math.round(avg((i) => i.mobile))}); QA avg ${Math.round(avg((i) => (i.qaScores.accessibility + i.qaScores.structure + i.qaScores.performance + i.qaScores.grounding) / 4))}; failures ${items.length - ok.length}/${items.length}; avg ${Math.round(avg((i) => i.latencyMs))}ms.`;
    results.push({
      task: "concept.copy", provider: candidate.provider, model: candidate.model,
      uiUxScore, reliabilityScore, accessibilityScore, performanceScore, responsivenessScore,
      sampleCount: briefs.length, latencyMs: Math.round(avg((i) => i.latencyMs)),
      evaluatorVersion: "concept-screenshot-bench-v1", notes, active: true,
      items, durationMs: Date.now() - startedAt,
    });
    console.log(`=> ${candidate.spec}: UI/UX ${uiUxScore}, reliability ${reliabilityScore}, a11y ${accessibilityScore}, perf ${performanceScore}, mobile ${responsivenessScore}`);
    await sleep(350);
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const artifact = { generatedAt: new Date().toISOString(), evaluatorVersion: "concept-screenshot-bench-v1", briefs: briefs.map((b) => b.id), results };
  const artifactPath = join(args.out, `benchmark-${timestamp}.json`);
  writeFileSync(artifactPath, JSON.stringify(artifact, null, 2), "utf8");
  console.log(`[bench] saved ${artifactPath}`);

  if (args.dryRun) {
    console.log("[bench] dry run — scores not uploaded.");
    return;
  }
  if (!ENV.DESK_EMAIL || !ENV.DESK_PASSWORD) throw new Error("DESK_EMAIL and DESK_PASSWORD are required to upload scores (put them in tools/concepts/.env)");
  const login = await fetch(`${args.api}/v1/auth/login`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: ENV.DESK_EMAIL, password: ENV.DESK_PASSWORD }),
  }).then((r) => r.json());
  if (!login?.token || !login?.workspaceId) throw new Error("Desk login failed");
  const scores = results.filter((r) => r.reliabilityScore > 0).map((r) => ({
    task: r.task, provider: r.provider, model: r.model, uiUxScore: r.uiUxScore,
    reliabilityScore: r.reliabilityScore, accessibilityScore: r.accessibilityScore,
    performanceScore: r.performanceScore, responsivenessScore: r.responsivenessScore,
    latencyMs: r.latencyMs, sampleCount: r.sampleCount, evaluatorVersion: r.evaluatorVersion,
    notes: r.notes, active: true,
  }));
  const put = await fetch(`${args.api}/v1/concepts/models`, {
    method: "PUT",
    headers: { authorization: `Bearer ${login.token}`, "content-type": "application/json" },
    body: JSON.stringify({ workspaceId: login.workspaceId, scores }),
  });
  const putBody = await put.json().catch(() => null);
  console.log(`[bench] uploaded ${putBody?.saved ?? 0}/${scores.length} score rows to ${args.api} (HTTP ${put.status})`);
  if (!put.ok) throw new Error(`upload_failed:${put.status}:${JSON.stringify(putBody).slice(0, 240)}`);
}

function qtSafe(a, b) {
  // mobile fidelity term: strong mobile score relative to desktop, never rewards a broken mobile view
  return clamp(Math.min(1, a / Math.max(1, b * 0.82))) * 100;
}

main().catch((error) => {
  console.error("[bench] failed:", error?.stack || error);
  process.exitCode = 1;
});
