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
    maxTokens: 4200,
    delayMs: 3000,
    dryRun: false,
    out: join(ROOT, ".data", "concept-benchmark"),
    chrome: ENV.CHROME_PATH || "",
    lighthouse: true,
    visionJudge: true,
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
    else if (token === "--max-tokens") args.maxTokens = Math.max(300, Number(next()) || 4200);
    else if (token === "--delay-ms") args.delayMs = Math.max(0, Number(next()) || 0);
    else if (token === "--out") args.out = resolve(next());
    else if (token === "--chrome") args.chrome = next();
    else if (token === "--no-lighthouse") args.lighthouse = false;
    else if (token === "--no-vision-judge") args.visionJudge = false;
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
  mistral: compatibleProvider("https://api.mistral.ai/v1/chat/completions", ["MISTRAL_API_KEY"], "mistral"),
  cloudflare: compatibleProvider("cloudflare", ["CLOUDFLARE_API_TOKEN"], "cloudflare"),
  github: compatibleProvider("https://models.github.ai/inference/chat/completions", ["GITHUB_MODELS_TOKEN", "GITHUB_TOKEN"], "github"),
  cerebras: compatibleProvider("https://api.cerebras.ai/v1/chat/completions", ["CEREBRAS_API_KEY"], "cerebras"),
  sambanova: compatibleProvider("https://api.sambanova.ai/v1/chat/completions", ["SAMBANOVA_API_KEY"], "sambanova"),
  nebius: compatibleProvider("https://api.studio.nebius.ai/v1/chat/completions", ["NEBIUS_API_KEY"], "nebius"),
  together: compatibleProvider("https://api.together.xyz/v1/chat/completions", ["TOGETHER_API_KEY"], "together"),
  fireworks: compatibleProvider("https://api.fireworks.ai/inference/v1/chat/completions", ["FIREWORKS_API_KEY"], "fireworks"),
  deepinfra: compatibleProvider("https://api.deepinfra.com/v1/openai/chat/completions", ["DEEPINFRA_API_KEY"], "deepinfra"),
  novita: compatibleProvider("https://api.novita.ai/v3/openai/chat/completions", ["NOVITA_API_KEY"], "novita"),
  nvidia: compatibleProvider("https://integrate.api.nvidia.com/v1/chat/completions", ["NVIDIA_API_KEY", "NGC_API_KEY"], "nvidia"),
};

function compatibleProvider(urlOrCloudflare, envKeys, name) {
  return {
    async call(model, system, user, maxTokens, env) {
      const key = envKeys.map((k) => env[k] || "").find(Boolean) || "";
      if (!key) throw new Error(`${name}_not_configured`);
      const url = urlOrCloudflare === "cloudflare"
        ? `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`
        : urlOrCloudflare;
      const res = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ model, temperature: 0.72, max_tokens: maxTokens, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
        signal: AbortSignal.timeout(90_000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? `${name}_${res.status}`);
      const raw = body?.choices?.[0]?.message?.content;
      const text = Array.isArray(raw) ? raw.map((p) => (typeof p === "string" ? p : String(p?.text ?? ""))).join("") : String(raw ?? "");
      if (!text.trim()) throw new Error(`${name}_empty`);
      return text;
    },
  };
}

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
  const extraConfigured = [
    ["mistral", "MISTRAL_API_KEY", "MISTRAL_MODEL"],
    ["cloudflare", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_MODEL"],
    ["github", "GITHUB_MODELS_TOKEN", "GITHUB_MODEL"],
    ["cerebras", "CEREBRAS_API_KEY", "CEREBRAS_MODEL"],
    ["sambanova", "SAMBANOVA_API_KEY", "SAMBANOVA_MODEL"],
    ["nebius", "NEBIUS_API_KEY", "NEBIUS_MODEL"],
    ["together", "TOGETHER_API_KEY", "TOGETHER_MODEL"],
    ["fireworks", "FIREWORKS_API_KEY", "FIREWORKS_MODEL"],
    ["deepinfra", "DEEPINFRA_API_KEY", "DEEPINFRA_MODEL"],
    ["novita", "NOVITA_API_KEY", "NOVITA_MODEL"],
    ["nvidia", "NVIDIA_API_KEY", "NVIDIA_MODEL"],
  ];
  for (const [provider, keyEnv, modelEnv] of extraConfigured) {
    const model = env[modelEnv];
    if (env[keyEnv] && model) list.push(`${provider}:${model}`);
  }
  return [...new Set(list)];
}

function loadSharp() {
  try { return require("sharp"); } catch { /* resolve from ai-runtime */ }
  const resolved = require.resolve("sharp", { paths: [join(ROOT, "packages", "ai-runtime")] });
  return require(resolved);
}

function loadPlaywright() {
  try { return require("playwright-core"); } catch { /* resolve workspace package */ }
  const resolved = require.resolve("playwright-core", { paths: [join(ROOT, "verticals", "work-assistant")] });
  return require(resolved);
}

function loadAxe() {
  try { return require("axe-core"); } catch { /* optional */ }
  try { return require(require.resolve("axe-core", { paths: [ROOT] })); } catch { return null; }
}

/** Real axe-core WCAG A/AA audit injected into the rendered page. */
async function runAxeAudit(page) {
  const axe = loadAxe();
  if (!axe?.source) return { ok: false, error: "axe-core_not_installed", violations: [], seriousCount: 0, score: null };
  try {
    await page.evaluate(axe.source);
    const result = await page.evaluate(async () => {
      const run = await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      });
      return {
        violations: run.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length })),
        passes: run.passes.length,
      };
    });
    const seriousCount = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").reduce((n, v) => n + Math.max(1, v.nodes), 0);
    const score = Math.max(0, Math.round(100 - result.violations.length * 8 - seriousCount * 6));
    return { ok: true, violations: result.violations.slice(0, 12), violationCount: result.violations.length, seriousCount, passes: result.passes, score };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error).slice(0, 160), violations: [], seriousCount: 0, score: null };
  }
}

/** Real Lighthouse audit against a temporary local HTTP server, desktop form factor. */
async function runLighthouseAudit(chromePath, htmlPath) {
  let server = null;
  let launched = null;
  try {
    const lighthouseModule = await import("lighthouse");
    const lighthouse = lighthouseModule.default ?? lighthouseModule;
    const lhPath = require.resolve("lighthouse");
    const chromeLauncher = require(require.resolve("chrome-launcher", { paths: [dirname(lhPath), dirname(dirname(lhPath))] }));
    const html = readFileSync(htmlPath, "utf8");
    const http = await import("node:http");
    server = http.createServer((req, res) => {
      if (req.url === "/" || req.url?.startsWith("/?")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(html);
      } else {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("not found");
      }
    });
    await new Promise((resolveListen, rejectListen) => {
      server.once("error", rejectListen);
      server.listen(0, "127.0.0.1", resolveListen);
    });
    const port = server.address().port;
    process.env.CHROME_PATH = chromePath;
    launched = await chromeLauncher.launch({
      chromePath,
      chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars"],
    });
    const result = await lighthouse(`http://127.0.0.1:${port}/`, {
      port: launched.port,
      output: "json",
      logLevel: "error",
      onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
      formFactor: "desktop",
      screenEmulation: { mobile: false, width: 1440, height: 1000, deviceScaleFactor: 1, disabled: false },
      throttlingMethod: "provided",
    });
    const lhr = result.lhr ?? result;
    const cat = (id) => (lhr.categories?.[id]?.score != null ? Math.round(lhr.categories[id].score * 100) : null);
    const audits = lhr.audits ?? {};
    const num = (id) => (audits[id]?.numericValue != null ? Math.round(Number(audits[id].numericValue)) : null);
    const failures = Object.values(audits)
      .filter((a) => a && a.score !== null && a.score < 0.9 && a.scoreDisplayMode !== "informative" && a.scoreDisplayMode !== "notApplicable" && a.scoreDisplayMode !== "manual")
      .slice(0, 10)
      .map((a) => ({ id: a.id, score: a.score, title: a.title }));
    return {
      ok: true,
      scores: { performance: cat("performance"), accessibility: cat("accessibility"), bestPractices: cat("best-practices"), seo: cat("seo") },
      metrics: { fcpMs: num("first-contentful-paint"), lcpMs: num("largest-contentful-paint"), cls: audits["cumulative-layout-shift"]?.numericValue ?? null, tbtMs: num("total-blocking-time"), speedIndexMs: num("speed-index") },
      failures,
    };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error).slice(0, 200), scores: {}, metrics: {}, failures: [] };
  } finally {
    try { if (launched) await launched.kill(); } catch { /* ignore */ }
    try { if (server) await new Promise((r) => server.close(r)); } catch { /* ignore */ }
  }
}

/**
 * Independent vision-model judge: a different vision model from the generator
 * scores the rendered desktop screenshot on a design rubric. Optional — never
 * blocks the deterministic browser lab.
 */
async function judgeWithVisionModel(sharp, screenshotPath, candidate, env) {
  if (!env.OPENROUTER_API_KEY) return { ok: false, error: "openrouter_key_missing" };
  const norm = (v) => String(v ?? "").toLowerCase().replace(/:free$/i, "").trim();
  const candidateNorm = norm(candidate.model);
  const judgeCandidates = [
    env.VISION_JUDGE_MODEL,
    "google/gemma-4-31b-it:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  ].filter(Boolean);
  const models = [...new Set(judgeCandidates)].filter((m) => norm(m) !== candidateNorm);
  if (!models.length) return { ok: false, error: "no_independent_vision_model" };
  let lastErr = null;
  let lastJudge = models[0];
  try {
    const buffer = await sharp(screenshotPath).resize({ width: 1024, withoutEnlargement: true }).jpeg({ quality: 76 }).toBuffer();
    const dataUrl = `data:image/jpeg;base64,${buffer.toString("base64")}`;
    const prompt = [
      "You are an independent senior web design critic reviewing a website concept preview screenshot.",
      "Score the desktop screenshot strictly on this rubric, each 0-100:",
      "- hierarchy: clear visual order, scannable headline/sections",
      "- typography: readable scale, spacing, consistent type system",
      "- colourContrast: palette harmony and readable contrast",
      "- imageryDetail: meaningful category-relevant visuals, not empty placeholder boxes",
      "- ctaClarity: obvious primary action and contact path",
      "- overall: holistic visual quality for a real business website",
      "Return ONLY valid JSON with keys hierarchy, typography, colourContrast, imageryDetail, ctaClarity, overall, notes (short string). No markdown.",
    ].join("\n");
    for (const judgeModel of models) {
      lastJudge = judgeModel;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json", "x-title": "MEDYSPACE Independent Vision Judge" },
            body: JSON.stringify({
              model: judgeModel,
              max_tokens: 1800,
              temperature: 0.2,
              messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: dataUrl } }] }],
            }),
            signal: AbortSignal.timeout(90_000),
          });
          const body = await res.json().catch(() => null);
          if (!res.ok) {
            lastErr = body?.error?.message ?? `judge_http_${res.status}`;
            if (res.status === 429 && attempt === 0) { await sleep(4000); continue; }
            break;
          }
          const raw = String(body?.choices?.[0]?.message?.content ?? "");
          const jsonText = raw.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
          const match = jsonText.match(/\{[\s\S]*\}/);
          if (!match) { lastErr = "judge_invalid_json"; break; }
          const parsed = JSON.parse(match[0]);
          const num = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
          const scores = {
            hierarchy: num(parsed.hierarchy),
            typography: num(parsed.typography),
            colourContrast: num(parsed.colourContrast),
            imageryDetail: num(parsed.imageryDetail),
            ctaClarity: num(parsed.ctaClarity),
          };
          const computed = Math.round(Object.values(scores).reduce((a, b) => a + b, 0) / Object.keys(scores).length);
          const overall = parsed.overall != null ? num(parsed.overall) : computed;
          return { ok: true, judgeModel, scores, overall, notes: String(parsed.notes ?? "").slice(0, 400) };
        } catch (error) {
          lastErr = String(error?.message ?? error);
          break;
        }
      }
    }
    return { ok: false, judgeModel: lastJudge, error: String(lastErr ?? "judge_failed").slice(0, 160) };
  } catch (error) {
    return { ok: false, judgeModel: lastJudge, error: String(error?.message ?? error).slice(0, 160) };
  }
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

/**
 * Browser lab: renders one preview in Chromium, captures desktop + reduced-motion
 * mobile screenshots, runs real interaction/accessibility/responsiveness checks.
 */
async function runBrowserLab(browser, sharp, htmlPath, desktopPath, mobilePath, opts = {}) {
  const url = pathToFileURL(htmlPath).href;
  const errors = [];
  const collectErrors = (page) => {
    page.on("pageerror", (err) => errors.push(`pageerror:${String(err?.message ?? err).slice(0, 180)}`));
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      if (/fonts\.(googleapis|gstatic)\.com|net::ERR|Failed to load resource/i.test(text)) return;
      errors.push(`console:${text.slice(0, 180)}`);
    });
  };
  const evaluatePage = async (page) => page.evaluate(() => {
    const visible = (el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    const nameOf = (el) => (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || "").trim();
    const anchors = [...document.querySelectorAll("a[href]")];
    const internal = anchors.filter((a) => (a.getAttribute("href") || "").startsWith("#") && (a.getAttribute("href") || "").length > 1);
    const missingTargets = internal.map((a) => a.getAttribute("href")).filter((href) => href && !document.getElementById(href.slice(1)));
    const images = [...document.images];
    const interactive = [...document.querySelectorAll("a[href],button,summary")].filter(visible);
    const unnamed = interactive.filter((el) => !nameOf(el)).length;
    const reveals = [...document.querySelectorAll(".reveal")];
    const revealHidden = reveals.filter((el) => Number(getComputedStyle(el).opacity) < 0.95).length;
    return {
      title: document.title || "",
      lang: document.documentElement.lang || "",
      h1: document.querySelectorAll("h1").length,
      headings: document.querySelectorAll("h1,h2,h3").length,
      skipLink: Boolean(document.querySelector(".skip-link")),
      externalScripts: document.querySelectorAll("script[src]").length,
      images: images.length,
      imagesWithoutAlt: images.filter((img) => !img.hasAttribute("alt") || !img.getAttribute("alt")?.trim()).length,
      internalAnchorCount: internal.length,
      missingTargets,
      overflow: Math.round(Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth),
      interactiveCount: interactive.length,
      unnamedInteractive: unnamed,
      textLength: (document.body.innerText || "").trim().length,
      faqCount: document.querySelectorAll(".faq-item").length,
      detailedCount: document.querySelectorAll("details").length,
      themeToggle: Boolean(document.querySelector(".theme-toggle")),
      themeBefore: document.documentElement.getAttribute("data-theme") || "paper",
      bgBefore: getComputedStyle(document.body).backgroundColor,
      hasCta: anchors.some((a) => /^(mailto:|tel:)/.test(a.getAttribute("href") || "") || a.getAttribute("href") === "#contact"),
      revealHidden,
    };
  });

  const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const desktopPage = await desktopCtx.newPage();
  collectErrors(desktopPage);
  await desktopPage.goto(url, { waitUntil: "load", timeout: 30_000 });
  await desktopPage.waitForTimeout(500);
  await desktopPage.screenshot({ path: desktopPath, fullPage: false });
  const desktop = await evaluatePage(desktopPage);

  let themeToggleOk = false;
  let themeChanged = false;
  if (desktop.themeToggle) {
    await desktopPage.locator(".theme-toggle").first().click();
    await desktopPage.waitForTimeout(120);
    const after = await desktopPage.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-theme"),
      bg: getComputedStyle(document.body).backgroundColor,
      pressed: document.querySelector(".theme-toggle")?.getAttribute("aria-pressed"),
    }));
    themeChanged = Boolean(after.theme === "dark" && after.pressed === "true" && after.bg !== desktop.bgBefore);
    await desktopPage.locator(".theme-toggle").first().click();
    await desktopPage.waitForTimeout(80);
    const restored = await desktopPage.evaluate(() => document.documentElement.getAttribute("data-theme"));
    themeToggleOk = themeChanged && restored === desktop.themeBefore;
  }
  let faqToggleOk = false;
  if (desktop.faqCount > 0) {
    const first = desktopPage.locator(".faq-item").first();
    const before = await first.evaluate((el) => el.open);
    await desktopPage.locator(".faq-item summary").first().click();
    await desktopPage.waitForTimeout(80);
    const after = await first.evaluate((el) => el.open);
    faqToggleOk = after !== before;
  }
  const axe = await runAxeAudit(desktopPage);
  await desktopCtx.close();

  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  const mobilePage = await mobileCtx.newPage();
  collectErrors(mobilePage);
  await mobilePage.goto(url, { waitUntil: "load", timeout: 30_000 });
  await mobilePage.waitForTimeout(500);
  await mobilePage.screenshot({ path: mobilePath, fullPage: false });
  const mobile = await evaluatePage(mobilePage);
  await mobileCtx.close();

  const desktopCritic = await criticScreenshot(sharp, desktopPath, 1440);
  const mobileCritic = await criticScreenshot(sharp, mobilePath, 390);
  const lighthouse = opts.lighthouse !== false
    ? await runLighthouseAudit(opts.chromePath, htmlPath)
    : { ok: false, error: "disabled", scores: {}, metrics: {}, failures: [] };
  const functionalChecks = [
    desktop.title.trim().length >= 8,
    desktop.h1 === 1,
    desktop.headings >= 4,
    desktop.textLength > 400,
    desktop.hasCta,
    desktop.internalAnchorCount > 0 && desktop.missingTargets.length === 0,
    desktop.externalScripts === 0,
    !desktop.themeToggle || themeToggleOk,
    desktop.faqCount === 0 || faqToggleOk,
    errors.length === 0,
  ];
  const accessibilityChecks = [
    desktop.lang.toLowerCase().startsWith("en"),
    desktop.title.trim().length >= 8,
    desktop.h1 === 1,
    desktop.skipLink,
    desktop.imagesWithoutAlt === 0,
    desktop.unnamedInteractive === 0,
    desktop.themeToggle ? themeToggleOk : true,
    desktop.textLength > 400,
    mobile.imagesWithoutAlt === 0,
  ];
  const usabilityChecks = [
    desktop.overflow <= 2,
    mobile.overflow <= 2,
    desktop.missingTargets.length === 0,
    desktop.themeToggle ? themeToggleOk : true,
    desktop.faqCount === 0 || faqToggleOk,
    mobile.revealHidden === 0,
    errCount(errors) === 0,
  ];
  const scoreOf = (checks) => Math.round((checks.filter(Boolean).length / Math.max(1, checks.length)) * 100);
  const functionalScore = scoreOf(functionalChecks);
  const checkAccessibilityScore = scoreOf(accessibilityChecks);
  const a11yParts = [
    { value: checkAccessibilityScore, weight: 0.4 },
    ...(axe?.ok ? [{ value: axe.score, weight: 0.3 }] : []),
    ...(lighthouse?.ok && lighthouse.scores?.accessibility != null ? [{ value: lighthouse.scores.accessibility, weight: 0.3 }] : []),
  ];
  const a11yWeight = a11yParts.reduce((n, p) => n + p.weight, 0);
  const accessibilityScore = Math.round(a11yParts.reduce((n, p) => n + p.value * p.weight, 0) / Math.max(1, a11yWeight));
  const usabilityScore = scoreOf(usabilityChecks);
  const mobileOk = mobile.overflow <= 2 && mobile.h1 === 1 && mobile.imagesWithoutAlt === 0 && mobile.revealHidden === 0;
  const responsivenessScore = Math.round(0.6 * (mobileOk ? 100 : 45) + 0.4 * clamp(mobileCritic.score / Math.max(1, desktopCritic.score * 0.85)) * 100);
  return {
    desktop: desktopCritic,
    mobile: mobileCritic,
    metrics: { desktop, mobile },
    errors,
    axe,
    lighthouse,
    functionalChecks,
    accessibilityChecks,
    usabilityChecks,
    themeToggleOk,
    themeChanged,
    faqToggleOk,
    functionalScore,
    checkAccessibilityScore,
    accessibilityScore,
    usabilityScore,
    responsivenessScore,
  };
}

function errCount(errors) {
  return Array.isArray(errors) ? errors.length : 0;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sharp = loadSharp();
  const chrome = findChrome(args.chrome);
  if (!chrome) throw new Error("Chrome/Edge not found. Pass --chrome PATH or CHROME_PATH.");
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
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
        const lab = await runBrowserLab(browser, sharp, htmlPath, desktopPath, mobilePath, { chromePath: chrome, lighthouse: args.lighthouse });
        const desktop = lab.desktop.score;
        const mobile = lab.mobile.score;
        const visualBase = Math.round(desktop * 0.6 + mobile * 0.4);
        const visionJudge = args.visionJudge ? await judgeWithVisionModel(sharp, desktopPath, candidate, ENV) : { ok: false, error: "disabled" };
        const visual = visionJudge.ok ? Math.round(visualBase * 0.75 + visionJudge.overall * 0.25) : visualBase;
        const qaScores = qa.scores;
        const lhPerf = lab.lighthouse?.ok ? lab.lighthouse.scores?.performance : null;
        const performanceScore = Math.round(lhPerf != null ? 0.4 * Number(qaScores.performance) + 0.6 * lhPerf : Number(qaScores.performance));
        const reliabilityScore = lab.errors.length === 0 && qa.passed && lab.functionalScore >= 70 ? 100 : qa.passed ? 80 : 40;
        const itemUiUx = Math.round(
          0.58 * visual +
          0.17 * lab.functionalScore +
          0.10 * lab.usabilityScore +
          0.10 * lab.accessibilityScore +
          0.05 * performanceScore,
        );
        items.push({
          brief: brief.id, ok: true, uiUx: itemUiUx, visual, visualBase, desktop, mobile,
          qaPassed: qa.passed, qaScores, performanceScore,
          functionalScore: lab.functionalScore, accessibilityScore: lab.accessibilityScore,
          checkAccessibilityScore: lab.checkAccessibilityScore,
          usabilityScore: lab.usabilityScore, responsivenessScore: lab.responsivenessScore,
          reliabilityScore, themeToggleOk: lab.themeToggleOk, faqToggleOk: lab.faqToggleOk,
          browserErrors: lab.errors, browserMetrics: lab.metrics,
          axe: lab.axe, lighthouse: lab.lighthouse, visionJudge,
          desktopStats: lab.desktop, mobileStats: lab.mobile,
          latencyMs: Date.now() - itemStart, htmlPath, desktopPath, mobilePath,
        });
        console.log(`  ${candidate.spec} · ${brief.id}: UI/UX ${itemUiUx} (visual ${visual}${visionJudge.ok ? ` incl judge ${visionJudge.overall} by ${visionJudge.judgeModel}` : ""}; function ${lab.functionalScore}; a11y ${lab.accessibilityScore}; usability ${lab.usabilityScore}; perf ${performanceScore}; axe ${lab.axe?.ok ? `${lab.axe.violationCount} issue(s)` : "n/a"}; LH ${lab.lighthouse?.ok ? `perf ${lab.lighthouse.scores.performance} a11y ${lab.lighthouse.scores.accessibility}` : "n/a"}; qa ${qa.passed})`);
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
    const accessibilityScore = Math.round(avg((i) => i.accessibilityScore));
    const performanceScore = Math.round(avg((i) => i.performanceScore));
    const responsivenessScore = Math.round(avg((i) => i.responsivenessScore));
    const functionalScore = Math.round(avg((i) => i.functionalScore));
    const usabilityScore = Math.round(avg((i) => i.usabilityScore));
    const notes = `Browser lab v3: visual avg ${Math.round(avg((i) => i.visual))} (pixel ${Math.round(avg((i) => i.visualBase))}; desktop ${Math.round(avg((i) => i.desktop))}, mobile ${Math.round(avg((i) => i.mobile))}); functional ${functionalScore}; usability ${usabilityScore}; a11y ${accessibilityScore}; perf ${performanceScore}; responsive ${responsivenessScore}; QA failures ${items.length - ok.length}/${items.length}; axe issues ${ok.reduce((n, i) => n + Number(i.axe?.violationCount ?? 0), 0)}; vision judge ${ok.filter((i) => i.visionJudge?.ok).length}/${items.length}${ok.find((i) => i.visionJudge?.ok)?.visionJudge?.judgeModel ? ` (${ok.find((i) => i.visionJudge?.ok).visionJudge.judgeModel})` : ""}; avg ${Math.round(avg((i) => i.latencyMs))}ms.`;
    results.push({
      task: "concept.copy", provider: candidate.provider, model: candidate.model,
      uiUxScore, reliabilityScore, accessibilityScore, performanceScore, responsivenessScore,
      functionalScore, usabilityScore,
      sampleCount: briefs.length, latencyMs: Math.round(avg((i) => i.latencyMs)),
      evaluatorVersion: "concept-lab-v3", notes, active: true,
      items, durationMs: Date.now() - startedAt,
    });
    console.log(`=> ${candidate.spec}: UI/UX ${uiUxScore}, reliability ${reliabilityScore}, functional ${functionalScore}, a11y ${accessibilityScore}, usability ${usabilityScore}, mobile ${responsivenessScore}`);
    await sleep(350);
  }
  await browser.close();

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const artifact = { generatedAt: new Date().toISOString(), evaluatorVersion: "concept-lab-v3", briefs: briefs.map((b) => b.id), results };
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

  // Also ingest task-level UI/UX benchmark evidence for transparent ranking/confidence bounds.
  const runs = results.filter((r) => r.reliabilityScore > 0).flatMap((r) => r.items.filter((i) => i.ok).map((i) => ({
    task: "ui_ux", providerKey: r.provider, modelId: r.model, suiteVersion: "concept-lab-v3", status: "completed",
    scores: {
      visualDesign: i.visual,
      codeQuality: i.qaScores.structure,
      functionality: i.functionalScore,
      usability: i.usabilityScore,
      responsiveness: i.responsivenessScore,
      accessibility: i.accessibilityScore,
      reliability: i.reliabilityScore,
      speed: Math.max(20, Math.min(100, Math.round(100 - i.latencyMs / 80))),
    },
    overallScore: i.uiUx,
    latencyMs: i.latencyMs,
    criticalFailure: !i.qaPassed || i.functionalScore < 50,
    metadata: {
      brief: i.brief, themeToggleOk: i.themeToggleOk, faqToggleOk: i.faqToggleOk, browserErrors: i.browserErrors,
      evaluatorVersion: "concept-lab-v3",
      axe: i.axe ? { ok: i.axe.ok, violationCount: i.axe.violationCount ?? 0, seriousCount: i.axe.seriousCount ?? 0, violations: i.axe.violations ?? [] } : null,
      lighthouse: i.lighthouse ? { ok: i.lighthouse.ok, scores: i.lighthouse.scores ?? {}, metrics: i.lighthouse.metrics ?? {}, failures: i.lighthouse.failures ?? [], error: i.lighthouse.error } : null,
      visionJudge: i.visionJudge ? { ok: i.visionJudge.ok, judgeModel: i.visionJudge.judgeModel ?? null, overall: i.visionJudge.overall ?? null, scores: i.visionJudge.scores ?? null, notes: i.visionJudge.notes ?? null, error: i.visionJudge.error ?? null } : null,
    },
    completedAt: new Date().toISOString(),
  })));
  if (runs.length) {
    const post = await fetch(`${args.api}/v1/model-intelligence/benchmark-runs`, {
      method: "POST",
      headers: { authorization: `Bearer ${login.token}`, "content-type": "application/json" },
      body: JSON.stringify({ workspaceId: login.workspaceId, runs }),
    });
    const postBody = await post.json().catch(() => null);
    console.log(`[bench] ingested ${postBody?.saved ?? 0}/${runs.length} UI/UX benchmark runs (HTTP ${post.status})`);
    if (!post.ok) console.warn(`[bench] benchmark-run ingest failed: ${JSON.stringify(postBody).slice(0, 220)}`);
  }
}

function qtSafe(a, b) {
  // mobile fidelity term: strong mobile score relative to desktop, never rewards a broken mobile view
  return clamp(Math.min(1, a / Math.max(1, b * 0.82))) * 100;
}

main().catch((error) => {
  console.error("[bench] failed:", error?.stack || error);
  process.exitCode = 1;
});
