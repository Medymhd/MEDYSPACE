#!/usr/bin/env node
/**
 * MEDYSPACE Model Benchmark Lab (task suites).
 *
 * Deterministic, executable task suites for Model Intelligence:
 *   - coding        JavaScript tasks executed against hidden assertions in a VM
 *   - reasoning     exact-answer arithmetic / logic / sequence problems
 *   - general_chat  instruction-following and JSON/format constraints
 *   - long_context  needle retrieval at multiple depths in long notes
 *   - vision        rendered images (text + shapes) checked for image understanding
 *
 * Quota-aware: 429s are retried with backoff and recorded as rate_limited
 * scheduling signals (never model-quality failures). Results are ingested as
 * ModelBenchmarkRun evidence for confidence-bounded rankings.
 *
 * Usage:
 *   node tools/benchmark/lab.mjs --models openrouter:z-ai/glm-5.3:free --tasks coding --dry-run
 *   node tools/benchmark/lab.mjs --models openrouter:z-ai/glm-5.3:free --tasks coding,reasoning
 *   node tools/benchmark/lab.mjs --only-due --max-models 3
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { randomUUID } from "node:crypto";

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
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (env[key] === undefined) env[key] = value;
  }
}
const ENV = { ...process.env };
loadEnvFile(join(ROOT, ".env"), ENV);
loadEnvFile(join(ROOT, "tools", "concepts", ".env"), ENV);
loadEnvFile(join(HERE, ".env"), ENV);
for (const [k, v] of Object.entries(ENV)) if (process.env[k] === undefined) process.env[k] = v;

const ALL_TASKS = ["coding", "reasoning", "general_chat", "long_context", "vision"];
const TASK_WEIGHTS = {
  coding: { correctness: 0.35, codeQuality: 0.20, tests: 0.20, reliability: 0.15, speed: 0.10 },
  reasoning: { accuracy: 0.35, problemSolving: 0.25, consistency: 0.20, reliability: 0.15, speed: 0.05 },
  general_chat: { instructionFollowing: 0.30, accuracy: 0.25, helpfulness: 0.20, reliability: 0.15, speed: 0.10 },
  long_context: { retrievalAccuracy: 0.35, contextRetention: 0.25, accuracy: 0.20, reliability: 0.15, speed: 0.05 },
  vision: { imageUnderstanding: 0.35, visualReasoning: 0.25, accuracy: 0.20, reliability: 0.15, speed: 0.05 },
};

function parseArgs(argv) {
  const args = {
    api: ENV.DESK_API || "https://api.medyspace.co.ke",
    email: ENV.DESK_EMAIL || "",
    password: ENV.DESK_PASSWORD || "",
    models: "",
    tasks: ALL_TASKS.join(","),
    maxTokens: 8000,
    retries: 4,
    retryDelayMs: 12000,
    delayMs: 1500,
    timeoutMs: 120000,
    dryRun: false,
    onlyDue: false,
    maxModels: 3,
    staleDays: 7,
    cooldownMinutes: 360,
    out: join(ROOT, ".data", "model-benchmark"),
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
    else if (token === "--tasks") args.tasks = next();
    else if (token === "--max-tokens") args.maxTokens = Math.max(400, Number(next()) || 8000);
    else if (token === "--retries") args.retries = Math.max(0, Number(next()) || 0);
    else if (token === "--retry-delay-ms") args.retryDelayMs = Math.max(0, Number(next()) || 0);
    else if (token === "--delay-ms") args.delayMs = Math.max(0, Number(next()) || 0);
    else if (token === "--timeout-ms") args.timeoutMs = Math.max(5000, Number(next()) || 120000);
    else if (token === "--out") args.out = resolve(next());
    else if (token === "--dry-run" || token === "--no-upload") args.dryRun = true;
    else if (token === "--only-due") args.onlyDue = true;
    else if (token === "--max-models") args.maxModels = Math.max(1, Number(next()) || 3);
    else if (token === "--stale-days") args.staleDays = Math.max(1, Number(next()) || 7);
    else if (token === "--cooldown-minutes") args.cooldownMinutes = Math.max(0, Number(next()) || 360);
    else if (token === "--help" || token === "-h") {
      console.log(`Usage: node tools/benchmark/lab.mjs [--models provider:model,...] [--tasks ${ALL_TASKS.join(",")}] [--only-due] [--max-models N] [--dry-run]`);
      process.exit(0);
    } else throw new Error(`unknown argument: ${token}`);
  }
  args.tasks = args.tasks.split(",").map((t) => t.trim()).filter(Boolean);
  for (const task of args.tasks) if (!ALL_TASKS.includes(task)) throw new Error(`unknown task: ${task}`);
  return args;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, min = 0, max = 100) => Math.max(min, Math.min(max, v));
const round1 = (v) => Math.round(v * 10) / 10;
function weightedOverall(task, scores) {
  const weights = TASK_WEIGHTS[task] ?? {};
  let total = 0;
  let used = 0;
  for (const [k, w] of Object.entries(weights)) {
    if (typeof scores[k] === "number") {
      total += scores[k] * w;
      used += w;
    }
  }
  return used > 0 ? round1(total / used) : 0;
}
function speedScore(latencyMs) {
  return Math.max(10, Math.min(100, Math.round(100 - latencyMs / 300)));
}

function loadSharp() {
  try { return require("sharp"); } catch { /* resolve from ai-runtime */ }
  return require(require.resolve("sharp", { paths: [join(ROOT, "packages", "ai-runtime")] }));
}

// ---------------------------------------------------------------------------
// Suites
// ---------------------------------------------------------------------------

const CODING_TASKS = [
  {
    id: "chunk_array",
    ask: "Write a JavaScript function `chunkArray(arr, size)` that splits an array into consecutive arrays of at most `size` items. If `size` is not a positive integer, throw a RangeError. Return ONLY a JavaScript code block with the function definition, no examples or explanation.",
    tests: [
      ["splits evenly", `JSON.stringify(chunkArray([1,2,3,4,5], 2)) === "[[1,2],[3,4],[5]]"`],
      ["empty array", `JSON.stringify(chunkArray([], 3)) === "[]"`],
      ["rejects size zero", `(() => { try { chunkArray([1], 0); return false; } catch (e) { return e instanceof RangeError; } })()`],
      ["rejects fractional size", `(() => { try { chunkArray([1,2], 1.5); return false; } catch (e) { return e instanceof RangeError; } })()`],
      ["single oversized chunk", `JSON.stringify(chunkArray(["a","b","c"], 10)) === '[["a","b","c"]]'`],
    ],
  },
  {
    id: "parse_query",
    ask: "Write a JavaScript function `parseQuery(url)` that takes a URL string and returns a plain object of its query parameters. Repeated keys must become arrays in order. Percent-encoding and `+` as space must be decoded. Missing/malformed percent sequences must not throw (leave the raw text for malformed escapes). If there is no query string return {}. Return ONLY a JavaScript code block with the function.",
    tests: [
      ["basic params", `JSON.stringify(parseQuery("https://x.test/p?a=1&b=hello+world")) === JSON.stringify({a:"1", b:"hello world"})`],
      ["repeated keys", `JSON.stringify(parseQuery("/?a=1&a=2&a=3")) === JSON.stringify({a:["1","2","3"]})`],
      ["percent decoding", `parseQuery("/?q=Kisumu%20dental").q === "Kisumu dental"`],
      ["no query", `JSON.stringify(parseQuery("https://x.test/about")) === "{}"`],
      ["malformed escape", `(() => { try { return parseQuery("/?x=%E0%A4%A").x.length >= 0; } catch { return false; } })()`],
    ],
  },
  {
    id: "allocate_cents",
    ask: "Write a JavaScript function `allocateCents(total, weights)` where `total` is a non-negative integer number of cents and `weights` is an array of non-negative numbers (not all zero). Return an array of integer cents proportional to `weights` that sums exactly to `total`. Use largest-remainder rounding and break ties by earlier index. Return ONLY a JavaScript code block with the function.",
    tests: [
      ["exact split", `JSON.stringify(allocateCents(100, [1,1])) === "[50,50]"`],
      ["largest remainder", `JSON.stringify(allocateCents(100, [1,2,3])) === "[17,33,50]"`],
      ["tie breaks earlier", `JSON.stringify(allocateCents(1, [1,1,1])) === "[1,0,0]"`],
      ["zero weight", `JSON.stringify(allocateCents(10, [0,1])) === "[0,10]"`],
      ["sums exactly", `(() => { const a = allocateCents(997, [3,5,7,9]); return a.reduce((x,y)=>x+y,0) === 997 && a.every((n)=>Number.isInteger(n)); })()`],
    ],
  },
  {
    id: "lru_cache",
    ask: "Write a JavaScript class `LRUCache` with constructor `LRUCache(capacity)` and methods `get(key)` and `put(key, value)`. `get` returns the value or -1 if absent. `put` inserts/updates and evicts the least recently used entry when over capacity. Capacity may be any non-negative integer; a zero capacity cache stores nothing. Return ONLY a JavaScript code block with the class.",
    tests: [
      ["basic get/put", `(() => { const c = new LRUCache(2); c.put("a",1); c.put("b",2); return c.get("a") === 1 && c.get("b") === 2 && c.get("z") === -1; })()`],
      ["evicts LRU", `(() => { const c = new LRUCache(2); c.put("a",1); c.put("b",2); c.get("a"); c.put("c",3); return c.get("b") === -1 && c.get("a") === 1 && c.get("c") === 3; })()`],
      ["updates recency", `(() => { const c = new LRUCache(2); c.put("a",1); c.put("b",2); c.put("a",9); c.put("c",3); return c.get("b") === -1 && c.get("a") === 9; })()`],
      ["zero capacity", `(() => { const c = new LRUCache(0); c.put("a",1); return c.get("a") === -1; })()`],
      ["update existing", `(() => { const c = new LRUCache(1); c.put("a",1); c.put("a",2); return c.get("a") === 2; })()`],
    ],
  },
];

function extractCodeBlocks(text) {
  const blocks = [];
  const re = /```(?:js|javascript|ts|typescript)?\s*([\s\S]*?)```/gi;
  let m;
  while ((m = re.exec(text))) if (m[1]?.trim()) blocks.push(m[1].trim());
  if (!blocks.length && text.trim()) blocks.push(text.trim());
  return blocks;
}

function runCodingSuite(text, onlyTaskId = null) {
  const blocks = extractCodeBlocks(text);
  const tasks = onlyTaskId ? CODING_TASKS.filter((t) => t.id === onlyTaskId) : CODING_TASKS;
  let best = { passed: 0, total: tasks.reduce((n, t) => n + t.tests.length, 0), details: [], parsed: false };
  for (const code of blocks) {
    let passed = 0;
    const details = [];
    let parsed = true;
    try { new vm.Script(code); } catch { parsed = false; }
    for (const task of tasks) {
      for (const [name, expr] of task.tests) {
        let ok = false;
        if (parsed) {
          try {
            const script = `(() => { ${code}\n; return Boolean(${expr}); })()`;
            ok = vm.runInNewContext(script, {}, { timeout: 1500 }) === true;
          } catch {
            ok = false;
          }
        }
        if (ok) passed += 1;
        details.push({ task: task.id, test: name, ok });
      }
    }
    if (passed > best.passed || (passed === best.passed && !best.parsed && parsed)) {
      best = { passed, total: best.total, details, parsed };
    }
  }
  const passPct = best.total ? (best.passed / best.total) * 100 : 0;
  return { passPct, passed: best.passed, total: best.total, parsed: best.parsed, details: best.details.filter((d) => !d.ok).slice(0, 4) };
}

const REASONING_TASKS = [
  { id: "arith", ask: "Compute 37 * 19 - 144 / 12. Reply with only the final number.", expected: "691" },
  { id: "journey", ask: "A train leaves at 14:40 and arrives at 03:25 the next day. How many minutes is the journey? Reply with only the number of minutes.", expected: "765" },
  { id: "syllogism", ask: "All bloops are razzies. No razzies are lazzies. Are any bloops lazzies? Reply with only yes or no.", expected: "no" },
  { id: "sequence", ask: "What is the next number in this sequence: 2, 6, 12, 20, 30, ? Reply with only the number.", expected: "42" },
];

function cleanAnswer(text) {
  return String(text ?? "").replace(/\*\*/g, "").replace(/`/g, "").trim();
}
function lastNumberIn(text) {
  const matches = [...String(text ?? "").replace(/,/g, "").matchAll(/-?\d+(?:\.\d+)?/g)];
  return matches.length ? matches[matches.length - 1][0] : null;
}
function checkReasoning(task, text) {
  const clean = cleanAnswer(text).toLowerCase();
  if (task.expected === "no" || task.expected === "yes") {
    const words = [...clean.matchAll(/\b(yes|no)\b/g)].map((m) => m[1]);
    return words.length ? words[words.length - 1] === task.expected : false;
  }
  return lastNumberIn(clean) === task.expected;
}

const GENERAL_CHAT_TASKS = [
  {
    id: "clinic_json",
    ask: "Reply ONLY with a valid JSON object (no markdown, no explanation) with exactly two keys: `city` (string) and `count` (number). Set city to Kisumu and count to 3.",
    evaluate(text) {
      let parsed = null;
      try { parsed = JSON.parse(cleanAnswer(text).replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim()); } catch { parsed = null; }
      const obj = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
      const checks = [
        Boolean(obj && Object.keys(obj).sort().join(",") === "city,count"),
        Boolean(obj && typeof obj.city === "string" && /kisumu/i.test(obj.city)),
        Boolean(obj && obj.count === 3),
      ];
      return { checks, relevant: Boolean(obj && /kisumu/i.test(JSON.stringify(obj))) };
    },
  },
  {
    id: "two_sentences",
    ask: "Write exactly two sentences about booking a dental appointment online. Do not use exclamation marks. The second sentence must end with the word today.",
    evaluate(text) {
      const clean = cleanAnswer(text).replace(/^\[[^\]]*\]\s*/, "").trim();
      const sentences = clean.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
      const second = sentences[1] ?? "";
      const checks = [
        sentences.length === 2,
        !/!/.test(clean),
        /today[.!?]?$/i.test(second),
        clean.length >= 30 && clean.length <= 400,
      ];
      return { checks, relevant: /dent|appointment|book/i.test(clean) };
    },
  },
  {
    id: "uses_json_list",
    ask: "Return ONLY a JSON array of exactly 3 short strings naming uses for a business website. No markdown, no explanation.",
    evaluate(text) {
      let parsed = null;
      try { parsed = JSON.parse(cleanAnswer(text).replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim()); } catch { parsed = null; }
      const checks = [
        Array.isArray(parsed) && parsed.length === 3,
        Boolean(Array.isArray(parsed) && parsed.every((v) => typeof v === "string" && v.trim().length >= 2 && v.length <= 120)),
        Boolean(Array.isArray(parsed) && parsed.join(" ").length >= 18),
      ];
      return { checks, relevant: Array.isArray(parsed) };
    },
  },
];

const LONG_CONTEXT_CASES = [
  { id: "early", needleIndex: 4, question: "What is the direct extension for Dr. Amina Wanjiru in clinic record 5?", expectedKey: "extension", expectedValue: "8391", prompt: "What is Dr. Amina Wanjiru's direct extension?" },
  { id: "middle", needleIndex: 22, question: "What time does the Mombasa satellite pharmacy open?", expectedKey: "opening", expectedValue: "06:45", prompt: "At what time does the Mombasa satellite pharmacy open? Use HH:MM." },
  { id: "late", needleIndex: 41, question: "What is the account code for the Eldoret mobile screening unit?", expectedKey: "code", expectedValue: "KE-ELD-472", prompt: "What is the account code for the Eldoret mobile screening unit?" },
];

function buildLongNotes(c) {
  const lines = [];
  const total = 45;
  for (let i = 0; i < total; i += 1) {
    const record = i + 1;
    if (i === c.needleIndex) {
      if (c.id === "early") lines.push(`Clinic record ${record}: Dr. Amina Wanjiru leads the Kisumu outreach team; her direct extension is 8391 and her clinic room is B4.`);
      else if (c.id === "middle") lines.push(`Clinic record ${record}: The Mombasa satellite pharmacy opens at 06:45 on weekdays and 08:15 on Saturdays; cold-chain deliveries arrive before opening.`);
      else lines.push(`Clinic record ${record}: The Eldoret mobile screening unit uses account code KE-ELD-472 for all county equipment orders and reimbursements.`);
    } else {
      lines.push(`Clinic record ${record}: Routine note on supply restocking, staff rota handover and waiting-area cleaning for the regional clinic network. Reference batch ${1000 + record * 7} was checked and filed.`);
    }
  }
  return lines.join("\n");
}

function checkLongContext(c, text) {
  const clean = cleanAnswer(text).replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  let parsed = null;
  try { parsed = JSON.parse(clean); } catch { parsed = null; }
  const obj = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  const value = obj ? String(obj[c.expectedKey] ?? "") : clean;
  const check = (raw) => {
    const s = String(raw).toLowerCase().replace(/\s+/g, " ");
    if (c.id === "middle") return /(?:^|\b)0?6[:.]45\b/.test(s);
    return s.includes(c.expectedValue.toLowerCase());
  };
  const found = check(value);
  const hasKey = Boolean(obj && Object.prototype.hasOwnProperty.call(obj, c.expectedKey));
  return { found, hasKey, parsed: Boolean(obj) };
}

async function buildVisionImages() {
  const sharp = loadSharp();
  const svgToPng = async (svg) => `data:image/png;base64,${(await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64")}`;
  const word = await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="360"><rect width="900" height="360" fill="white"/><text x="450" y="230" font-family="Arial, sans-serif" font-size="190" font-weight="700" text-anchor="middle" fill="#111111">KILIFI</text></svg>`);
  const digits = await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="360"><rect width="900" height="360" fill="white"/><text x="450" y="235" font-family="Arial, sans-serif" font-size="200" font-weight="700" text-anchor="middle" fill="#1d4ed8">4821</text></svg>`);
  const shapes = await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="420"><rect width="900" height="420" fill="white"/><circle cx="190" cy="210" r="95" fill="#dc2626"/><rect x="400" y="115" width="190" height="190" fill="#2563eb"/><polygon points="740,115 840,320 640,320" fill="#16a34a"/></svg>`);
  return [
    {
      id: "word",
      ask: "What word is written in the image? Reply with only that word.",
      dataUrl: word,
      evaluate(text) {
        const found = /kilifi/i.test(cleanAnswer(text));
        return { checks: [found], parsed: true };
      },
    },
    {
      id: "digits",
      ask: "What four-digit number is shown in the image? Reply with only the digits.",
      dataUrl: digits,
      evaluate(text) {
        const found = lastNumberIn(cleanAnswer(text)) === "4821";
        return { checks: [found], parsed: true };
      },
    },
    {
      id: "shapes",
      ask: "The image contains a red circle, a blue square and a green triangle. Reply ONLY with JSON: {\"count\": <number of shapes>, \"circleColor\": \"<color>\"}.",
      dataUrl: shapes,
      evaluate(text) {
        let parsed = null;
        try { parsed = JSON.parse(cleanAnswer(text).replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim()); } catch { parsed = null; }
        const obj = parsed && typeof parsed === "object" ? parsed : null;
        const checks = [
          Boolean(obj && obj.count === 3),
          Boolean(obj && typeof obj.circleColor === "string" && /red/i.test(obj.circleColor)),
        ];
        return { checks, parsed: Boolean(obj) };
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// Provider calls
// ---------------------------------------------------------------------------

const PROVIDER_CONFIGS = {
  openrouter: { url: () => "https://openrouter.ai/api/v1/chat/completions", keys: ["OPENROUTER_API_KEY"], extra: { "x-title": "MEDYSPACE Model Benchmark Lab", "http-referer": "https://medyspace.co.ke" } },
  groq: { url: () => "https://api.groq.com/openai/v1/chat/completions", keys: ["GROQ_API_KEY"] },
  mistral: { url: () => "https://api.mistral.ai/v1/chat/completions", keys: ["MISTRAL_API_KEY"] },
  cloudflare: { url: () => `https://api.cloudflare.com/client/v4/accounts/${ENV.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`, keys: ["CLOUDFLARE_API_TOKEN"] },
  github: { url: () => "https://models.github.ai/inference/chat/completions", keys: ["GITHUB_MODELS_TOKEN", "GITHUB_TOKEN"] },
  cerebras: { url: () => "https://api.cerebras.ai/v1/chat/completions", keys: ["CEREBRAS_API_KEY"] },
  sambanova: { url: () => "https://api.sambanova.ai/v1/chat/completions", keys: ["SAMBANOVA_API_KEY"] },
  nebius: { url: () => "https://api.studio.nebius.ai/v1/chat/completions", keys: ["NEBIUS_API_KEY"] },
  together: { url: () => "https://api.together.xyz/v1/chat/completions", keys: ["TOGETHER_API_KEY"] },
  fireworks: { url: () => "https://api.fireworks.ai/inference/v1/chat/completions", keys: ["FIREWORKS_API_KEY"] },
  deepinfra: { url: () => "https://api.deepinfra.com/v1/openai/chat/completions", keys: ["DEEPINFRA_API_KEY"] },
  novita: { url: () => "https://api.novita.ai/v3/openai/chat/completions", keys: ["NOVITA_API_KEY"] },
  nvidia: { url: () => "https://integrate.api.nvidia.com/v1/chat/completions", keys: ["NVIDIA_API_KEY", "NGC_API_KEY"] },
};

function providerKey(provider) {
  if (provider === "gemini") return ENV.GEMINI_API_KEY || "";
  const cfg = PROVIDER_CONFIGS[provider];
  if (!cfg) return "";
  return (cfg.keys ?? []).map((k) => ENV[k] || "").find(Boolean) || "";
}

function geminiPayload(messages, maxTokens) {
  const systemParts = [];
  const contents = [];
  for (const m of messages) {
    const parts = Array.isArray(m.content)
      ? m.content.map((part) => {
        if (part.type === "text") return { text: String(part.text ?? "") };
        if (part.type === "image_url") {
          const url = String(part.image_url?.url ?? "");
          const match = /^data:([^;]+);base64,(.*)$/.exec(url);
          if (match) return { inlineData: { mimeType: match[1], data: match[2] } };
        }
        return null;
      }).filter(Boolean)
      : [{ text: String(m.content ?? "") }];
    if (m.role === "system") systemParts.push(...parts);
    else contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
  }
  return {
    ...(systemParts.length ? { systemInstruction: { parts: systemParts } } : {}),
    contents,
    generationConfig: { maxOutputTokens: maxTokens, temperature: 0 },
  };
}

async function callProviderModel(opts) {
  const { provider, model, messages, maxTokens, retries, retryDelayMs, timeoutMs } = opts;
  const cfg = provider === "gemini" ? null : PROVIDER_CONFIGS[provider];
  if (provider !== "gemini" && !cfg) throw Object.assign(new Error(`unsupported_provider:${provider}`), { rateLimited: false, httpStatus: 400 });
  const key = providerKey(provider);
  if (!key) throw Object.assign(new Error(`missing_provider_key:${provider}`), { rateLimited: false, httpStatus: 401 });
  const url = provider === "gemini"
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`
    : cfg.url();
  const headers = provider === "gemini"
    ? { "content-type": "application/json" }
    : { authorization: `Bearer ${key}`, "content-type": "application/json", ...(cfg.extra ?? {}) };
  const requestBody = provider === "gemini"
    ? geminiPayload(messages, maxTokens)
    : { model, messages, max_tokens: maxTokens, temperature: 0, ...(provider === "openrouter" ? { usage: { include: true } } : {}) };
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const started = Date.now();
    try {
      const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(requestBody), signal: AbortSignal.timeout(timeoutMs) });
      const body = await res.json().catch(() => null);
      const latencyMs = Date.now() - started;
      if (res.ok) {
        if (provider === "gemini") {
          const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p) => String(p?.text ?? "")).join("");
          return {
            text: text.trim(), reasoning: "", latencyMs, usage: body?.usageMetadata ?? null,
            finishReason: body?.candidates?.[0]?.finishReason ?? null, httpStatus: res.status,
          };
        }
        const message = body?.choices?.[0]?.message ?? {};
        const raw = message.content;
        const text = Array.isArray(raw)
          ? raw.map((p) => (typeof p === "string" ? p : String(p?.text ?? ""))).join("")
          : String(raw ?? "");
        return {
          text: text.trim(),
          reasoning: String(message.reasoning ?? ""),
          latencyMs,
          usage: body?.usage ?? null,
          finishReason: body?.choices?.[0]?.finish_reason ?? null,
          httpStatus: res.status,
        };
      }
      const rawErr = body?.error;
      const errMsg = String(typeof rawErr === "string" ? rawErr : rawErr?.message ?? rawErr ?? body?.message ?? `http_${res.status}`);
      const providerName = rawErr?.metadata?.provider_name ? ` [${rawErr.metadata.provider_name}]` : "";
      const rawErrDetail = rawErr?.metadata?.raw ? `: ${String(rawErr.metadata.raw).slice(0, 150)}` : "";
      const detailed = `${errMsg}${providerName}${rawErrDetail}`;
      const rateLimited = res.status === 429 || (res.status === 503 && /rate|capacity|overload|busy/i.test(errMsg)) || /rate.?limit|too many requests|temporarily rate-limited|overloaded/i.test(errMsg);
      lastError = Object.assign(new Error(detailed.slice(0, 240)), { httpStatus: res.status, rateLimited, latencyMs });
      if (!rateLimited || attempt === retries) break;
      const retryAfter = Number(res.headers.get("retry-after"));
      const hinted = Number(rawErr?.metadata?.retry_after);
      const wait = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(150_000, retryAfter * 1000)
        : Number.isFinite(hinted) && hinted > 0
          ? Math.min(150_000, hinted * 1000)
          : Math.min(150_000, retryDelayMs * 2 ** attempt);
      console.log(`    … ${provider}:${model} ${res.status} rate-limited; waiting ${Math.round(wait / 1000)}s (attempt ${attempt + 1}/${retries + 1})`);
      await sleep(wait);
    } catch (error) {
      lastError = Object.assign(error instanceof Error ? error : new Error(String(error)), { rateLimited: false, httpStatus: 0, latencyMs: Date.now() - started });
      if (attempt >= retries) break;
      await sleep(Math.min(60_000, 2000 * (attempt + 1)));
    }
  }
  throw lastError ?? new Error("provider_call_failed");
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

async function login(args) {
  const res = await fetch(`${args.api}/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: args.email, password: args.password }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.token) throw new Error(`login_failed:${res.status}:${JSON.stringify(body).slice(0, 160)}`);
  return { token: body.token, workspaceId: body.workspaceId };
}
async function apiGet(args, auth, path) {
  const res = await fetch(`${args.api}${path}`, { headers: { authorization: `Bearer ${auth.token}` } });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`api_get_${res.status}:${JSON.stringify(body).slice(0, 200)}`);
  return body;
}
function parseModelSpec(spec) {
  const idx = spec.indexOf(":");
  if (idx <= 0) throw new Error(`model spec must be provider:model — got ${spec}`);
  return { provider: spec.slice(0, idx), model: spec.slice(idx + 1) };
}

async function runTaskPrompt(ctx, { task, promptId, taskDef, messages, checksScore }) {
  const { args, provider, model } = ctx;
  const started = Date.now();
  try {
    const result = await callProviderModel({ provider, model, messages, maxTokens: args.maxTokens, retries: args.retries, retryDelayMs: args.retryDelayMs, timeoutMs: args.timeoutMs });
    return { ...result, wallMs: Date.now() - started };
  } catch (error) {
    return {
      error: String(error?.message ?? error).slice(0, 240),
      rateLimited: Boolean(error?.rateLimited),
      latencyMs: Date.now() - started,
      wallMs: Date.now() - started,
      task, promptId,
    };
  }
}

function makeRun({ task, provider, model, promptId, status, scores, latencyMs, criticalFailure = false, error = null, metadata = {} }) {
  const overall = status === "completed" ? weightedOverall(task, scores) : null;
  return {
    task, providerKey: provider, modelId: model, suiteVersion: "medyspace-lab-v1", status,
    scores, overallScore: overall, latencyMs: Math.round(latencyMs ?? 0),
    criticalFailure, error,
    metadata: { suite: task, promptId, ...metadata, evaluatorVersion: "medyspace-lab-v1" },
    completedAt: new Date().toISOString(),
  };
}

async function benchmarkModel(ctx, modelSpec, tasks, visionImages, endpointInfo) {
  const { args } = ctx;
  const { provider, model } = modelSpec;
  const runs = [];
  const summaries = [];
  for (const task of tasks) {
    if (task === "vision" && endpointInfo && !(endpointInfo.capabilities ?? []).includes("vision")) {
      summaries.push({ task, skipped: "no vision capability" });
      continue;
    }
    let rows = [];
    if (task === "coding") {
      for (const item of CODING_TASKS) {
        const messages = [{ role: "user", content: item.ask }];
        const res = await runTaskPrompt(ctx, { task, promptId: item.id, messages });
        if (res.error) {
          rows.push(makeRun({ task, provider, model, promptId: item.id, status: res.rateLimited ? "rate_limited" : "failed", scores: {}, latencyMs: res.latencyMs, error: res.error, metadata: { rateLimited: res.rateLimited } }));
          console.log(`  ${provider}:${model} · coding/${item.id}: ${res.rateLimited ? "RATE LIMITED" : `FAILED (${res.error.slice(0, 80)})`}`);
        } else if (!res.text.trim()) {
          rows.push(makeRun({ task, provider, model, promptId: item.id, status: "failed", scores: {}, latencyMs: res.latencyMs, error: "empty_response", metadata: { finishReason: res.finishReason } }));
          console.log(`  ${provider}:${model} · coding/${item.id}: EMPTY`);
        } else {
          const c = runCodingSuite(res.text, item.id);
          const scores = {
            correctness: round1(c.passPct),
            codeQuality: round1(c.parsed ? 60 + 40 * (c.passPct / 100) : 0),
            tests: round1(c.passPct),
            reliability: round1(c.parsed ? 100 : 0),
            speed: speedScore(res.latencyMs),
          };
          rows.push(makeRun({ task, provider, model, promptId: item.id, status: "completed", scores, latencyMs: res.latencyMs, metadata: { passed: c.passed, total: c.total, failedChecks: c.details, finishReason: res.finishReason } }));
          console.log(`  ${provider}:${model} · coding/${item.id}: ${c.passed}/${c.total} (${Math.round(res.latencyMs / 100) / 10}s)`);
        }
        await sleep(args.delayMs);
      }
    } else if (task === "reasoning") {
      for (const item of REASONING_TASKS) {
        const messages = [{ role: "user", content: item.ask }];
        const res = await runTaskPrompt(ctx, { task, promptId: item.id, messages });
        if (res.error || !res.text.trim()) {
          const status = res.error ? (res.rateLimited ? "rate_limited" : "failed") : "failed";
          rows.push(makeRun({ task, provider, model, promptId: item.id, status, scores: {}, latencyMs: res.latencyMs, error: res.error ?? "empty_response", metadata: { rateLimited: res.rateLimited } }));
          console.log(`  ${provider}:${model} · reasoning/${item.id}: ${status.toUpperCase()}`);
        } else {
          const ok = checkReasoning(item, res.text);
          const v = ok ? 100 : 0;
          const scores = { accuracy: v, problemSolving: v, consistency: v, reliability: 100, speed: speedScore(res.latencyMs) };
          rows.push(makeRun({ task, provider, model, promptId: item.id, status: "completed", scores, latencyMs: res.latencyMs, metadata: { expected: item.expected, answer: res.text.slice(0, 120), finishReason: res.finishReason } }));
          console.log(`  ${provider}:${model} · reasoning/${item.id}: ${ok ? "PASS" : "FAIL"} (${Math.round(res.latencyMs / 100) / 10}s)`);
        }
        await sleep(args.delayMs);
      }
    } else if (task === "general_chat") {
      for (const item of GENERAL_CHAT_TASKS) {
        const messages = [{ role: "user", content: item.ask }];
        const res = await runTaskPrompt(ctx, { task, promptId: item.id, messages });
        if (res.error || !res.text.trim()) {
          const status = res.error ? (res.rateLimited ? "rate_limited" : "failed") : "failed";
          rows.push(makeRun({ task, provider, model, promptId: item.id, status, scores: {}, latencyMs: res.latencyMs, error: res.error ?? "empty_response", metadata: { rateLimited: res.rateLimited } }));
          console.log(`  ${provider}:${model} · general_chat/${item.id}: ${status.toUpperCase()}`);
        } else {
          const evaluation = item.evaluate(res.text);
          const ratio = evaluation.checks.filter(Boolean).length / Math.max(1, evaluation.checks.length) * 100;
          const scores = {
            instructionFollowing: round1(ratio),
            accuracy: round1(evaluation.parsed === false ? 0 : ratio),
            helpfulness: round1(clamp((evaluation.relevant ? 75 : 30) + Math.min(25, res.text.length / 8))),
            reliability: 100,
            speed: speedScore(res.latencyMs),
          };
          rows.push(makeRun({ task, provider, model, promptId: item.id, status: "completed", scores, latencyMs: res.latencyMs, metadata: { checks: evaluation.checks, finishReason: res.finishReason } }));
          console.log(`  ${provider}:${model} · general_chat/${item.id}: ${evaluation.checks.filter(Boolean).length}/${evaluation.checks.length} checks (${Math.round(res.latencyMs / 100) / 10}s)`);
        }
        await sleep(args.delayMs);
      }
    } else if (task === "long_context") {
      for (const c of LONG_CONTEXT_CASES) {
        const notes = buildLongNotes(c);
        const needle = c.id === "early" ? "direct extension is 8391" : c.id === "middle" ? "opens at 06:45" : "account code KE-ELD-472";
        const ask = [
          "You are given clinic notes. Answer ONLY from the notes.",
          "",
          notes,
          "",
          `Question: ${c.question}`,
          `Reply with JSON only, exactly like this: {"${c.expectedKey}": "<answer>"}.`,
        ].join("\n");
        const messages = [{ role: "user", content: ask }];
        const res = await runTaskPrompt(ctx, { task, promptId: c.id, messages });
        if (res.error || !res.text.trim()) {
          const status = res.error ? (res.rateLimited ? "rate_limited" : "failed") : "failed";
          rows.push(makeRun({ task, provider, model, promptId: c.id, status, scores: {}, latencyMs: res.latencyMs, error: res.error ?? "empty_response", metadata: { rateLimited: res.rateLimited, needleDepth: /record (\d+)/i.test(notes) ? undefined : 0 } }));
          console.log(`  ${provider}:${model} · long_context/${c.id}: ${status.toUpperCase()}`);
        } else {
          const check = checkLongContext(c, res.text);
          const v = check.found ? 100 : 0;
          const scores = {
            retrievalAccuracy: v,
            contextRetention: round1(check.found && check.parsed ? 100 : check.found ? 60 : 0),
            accuracy: round1(check.parsed ? (check.found ? 100 : 0) : 0),
            reliability: 100,
            speed: speedScore(res.latencyMs),
          };
          rows.push(makeRun({ task, provider, model, promptId: c.id, status: "completed", scores, latencyMs: res.latencyMs, metadata: { expected: c.expectedValue, needle: needle.slice(0, 24), parsed: check.parsed, finishReason: res.finishReason } }));
          console.log(`  ${provider}:${model} · long_context/${c.id}: ${check.found ? "PASS" : "FAIL"} (${Math.round(res.latencyMs / 100) / 10}s)`);
        }
        await sleep(args.delayMs);
      }
    } else if (task === "vision") {
      for (const item of visionImages) {
        const messages = [{ role: "user", content: [{ type: "text", text: item.ask }, { type: "image_url", image_url: { url: item.dataUrl } }] }];
        const res = await runTaskPrompt(ctx, { task, promptId: item.id, messages });
        if (res.error || !res.text.trim()) {
          const status = res.error ? (res.rateLimited ? "rate_limited" : "failed") : "failed";
          rows.push(makeRun({ task, provider, model, promptId: item.id, status, scores: {}, latencyMs: res.latencyMs, error: res.error ?? "empty_response", metadata: { rateLimited: res.rateLimited } }));
          console.log(`  ${provider}:${model} · vision/${item.id}: ${status.toUpperCase()}`);
        } else {
          const evaluation = item.evaluate(res.text);
          const ratio = evaluation.checks.filter(Boolean).length / Math.max(1, evaluation.checks.length) * 100;
          const scores = {
            imageUnderstanding: round1(ratio),
            visualReasoning: round1(ratio),
            accuracy: round1(ratio),
            reliability: 100,
            speed: speedScore(res.latencyMs),
          };
          rows.push(makeRun({ task, provider, model, promptId: item.id, status: "completed", scores, latencyMs: res.latencyMs, metadata: { checks: evaluation.checks, finishReason: res.finishReason } }));
          console.log(`  ${provider}:${model} · vision/${item.id}: ${evaluation.checks.filter(Boolean).length}/${evaluation.checks.length} (${Math.round(res.latencyMs / 100) / 10}s)`);
        }
        await sleep(args.delayMs);
      }
    }
    runs.push(...rows);
    const completed = rows.filter((r) => r.status === "completed");
    const blocked = rows.filter((r) => r.status === "rate_limited");
    const avg = completed.length
      ? Object.fromEntries(Object.keys(TASK_WEIGHTS[task] ?? {}).map((k) => [k, round1(completed.reduce((s, r) => s + Number(r.scores[k] ?? 0), 0) / completed.length)]))
      : {};
    summaries.push({ task, completed: completed.length, failed: rows.filter((r) => r.status === "failed").length, rateLimited: blocked.length, scores: avg, overall: completed.length ? round1(completed.reduce((s, r) => s + Number(r.overallScore ?? 0), 0) / completed.length) : null });
  }
  return { runs, summaries };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let auth = null;
  let plan = null;
  let freeEndpoints = [];
  if (!args.dryRun || args.onlyDue) {
    if (!args.email || !args.password) throw new Error("DESK_EMAIL and DESK_PASSWORD required for API upload/plan");
    auth = await login(args);
    const overview = await apiGet(args, auth, `/v1/model-intelligence/overview?workspaceId=${encodeURIComponent(auth.workspaceId)}&freeOnly=1&limit=100`);
    freeEndpoints = overview?.models?.items ?? [];
    if (args.onlyDue) {
      plan = await apiGet(args, auth, `/v1/model-intelligence/benchmark-plan?workspaceId=${encodeURIComponent(auth.workspaceId)}&staleDays=${args.staleDays}&cooldownMinutes=${args.cooldownMinutes}`);
    }
  }

  let modelSpecs = args.models
    ? args.models.split(",").map((s) => s.trim()).filter(Boolean).map(parseModelSpec)
    : args.onlyDue
      ? (plan?.due ?? []).slice(0, args.maxModels).map((item) => ({ provider: item.providerKey, model: item.modelId }))
      : ["openrouter:z-ai/glm-5.3:free"].map(parseModelSpec);

  if (args.onlyDue) {
    // Restrict each model to its due tasks from the quota-aware plan.
    const perModelTasks = new Map();
    for (const item of plan?.due ?? []) perModelTasks.set(`${item.providerKey}::${item.modelId}`, item.dueTasks);
    modelSpecs = modelSpecs.filter((spec) => {
      const due = perModelTasks.get(`${spec.provider}::${spec.model}`) ?? [];
      return due.some((t) => args.tasks.includes(t));
    });
    if (!modelSpecs.length) {
      console.log(`[lab] nothing due — plan checked ${plan?.candidates ?? 0} free candidates (stale=${args.staleDays}d, cooldown=${args.cooldownMinutes}m).`);
      return;
    }
    console.log(`[lab] plan due models: ${modelSpecs.map((s) => `${s.provider}:${s.model} (${(perModelTasks.get(`${s.provider}::${s.model}`) ?? []).join(",")})`).join(" | ")}`);
    args.perModelTasks = perModelTasks;
  }

  if (!modelSpecs.length) throw new Error("no models selected");

  console.log(`[lab] ${modelSpecs.length} model(s) · tasks ${args.tasks.join(",")} · dryRun=${args.dryRun}`);
  const configuredList = Object.keys(PROVIDER_CONFIGS).filter((p) => providerKey(p));
  if (providerKey("gemini")) configuredList.push("gemini");
  console.log(`[lab] configured providers: ${configuredList.join(", ") || "none"}`);
  const visionImages = args.tasks.includes("vision") ? await buildVisionImages() : [];
  const startedAt = Date.now();
  const results = [];
  for (const spec of modelSpecs) {
    const key = `${spec.provider}::${spec.model}`;
    const allowed = args.perModelTasks ? (args.perModelTasks.get(key) ?? []) : args.tasks;
    const tasks = args.tasks.filter((t) => allowed.includes(t));
    if (!tasks.length) continue;
    const endpointInfo = freeEndpoints.find((ep) => ep.providerKey === spec.provider && ep.modelId === spec.model) ?? null;
    console.log(`\n== ${spec.provider}:${spec.model} ==`);
    const { runs, summaries } = await benchmarkModel({ args, provider: spec.provider, model: spec.model }, spec, tasks, visionImages, endpointInfo);
    results.push({ provider: spec.provider, model: spec.model, tasks, summaries, runs });
  }

  const artifact = { generatedAt: new Date().toISOString(), runner: "medyspace-lab-v1", args: { tasks: args.tasks, dryRun: args.dryRun, onlyDue: args.onlyDue }, results, durationMs: Date.now() - startedAt };
  if (!existsSync(args.out)) mkdirSync(args.out, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const artifactPath = join(args.out, `lab-${timestamp}-${randomUUID().slice(0, 8)}.json`);
  writeFileSync(artifactPath, JSON.stringify(artifact, null, 2), "utf8");
  console.log(`\n[lab] saved ${artifactPath}`);

  const allRuns = results.flatMap((r) => r.runs);
  if (args.dryRun) {
    console.log(`[lab] dry run — ${allRuns.length} run rows not uploaded.`);
    printSummary(results);
    return;
  }
  if (!allRuns.length) {
    console.log("[lab] no runs to upload.");
    return;
  }
  let saved = 0;
  for (let i = 0; i < allRuns.length; i += 100) {
    const chunk = allRuns.slice(i, i + 100);
    const res = await fetch(`${args.api}/v1/model-intelligence/benchmark-runs`, {
      method: "POST",
      headers: { authorization: `Bearer ${auth.token}`, "content-type": "application/json" },
      body: JSON.stringify({ workspaceId: auth.workspaceId, runs: chunk }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`upload_failed:${res.status}:${JSON.stringify(body).slice(0, 240)}`);
    saved += Number(body?.saved ?? 0);
  }
  console.log(`[lab] uploaded ${saved}/${allRuns.length} benchmark runs to ${args.api}`);
  printSummary(results);
}

function printSummary(results) {
  for (const result of results) {
    for (const summary of result.summaries) {
      if (summary.skipped) { console.log(`=> ${result.provider}:${result.model} [${summary.task}] skipped: ${summary.skipped}`); continue; }
      console.log(`=> ${result.provider}:${result.model} [${summary.task}] overall ${summary.overall ?? "—"} · completed ${summary.completed} · failed ${summary.failed} · rate-limited ${summary.rateLimited} · ${JSON.stringify(summary.scores)}`);
    }
  }
}

main().catch((error) => {
  console.error(String(error?.stack ?? error));
  process.exit(1);
});
