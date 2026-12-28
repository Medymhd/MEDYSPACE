/**
 * Deterministic critic / QA gate for outbound copy.
 *
 * Acts as the supervisor role: checks truthfulness, banned claims, price
 * rules, opt-out, length, one clear ask, grounding, channel fit and duplicate
 * copy. It is intentionally deterministic and model-free so the gate cannot be
 * talked around by a prompt injection or a creative model. It never sends.
 */
import { validateOutreach, validateReply, type OutreachInput } from "./outreach.js";

export type CriticSeverity = "block" | "warn" | "info";

export interface DraftReviewIssue {
  code: string;
  severity: CriticSeverity;
  message: string;
}

export interface DraftReviewCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface DraftReview {
  ok: boolean;
  score: number;
  issues: DraftReviewIssue[];
  checks: DraftReviewCheck[];
  summary: string;
  wordCount: number;
  channel: string;
}

export interface ReviewDraftInput {
  subject: string;
  body: string;
  channel?: string | null;
  kind?: string | null;
  input: OutreachInput;
  /** Earlier outbound bodies for duplicate/near-duplicate detection. */
  previousBodies?: string[];
}

const OPT_OUT_RE = /\b(reply\s+["']?no|not relevant|unsubscribe|opt[- ]?out|won['’]?t follow up|leave it with you|no reply is needed|do not follow up)\b/i;
const HYPE_RE = /\b(revolutionary|game[- ]?changing|unlock|supercharge|guaranteed|100%|act now|limited time|risk[- ]free)\b/i;
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function words(text: string): string[] {
  return String(text ?? "").trim().split(/\s+/).filter(Boolean);
}

function normalizeForDuplicate(text: string): string {
  return String(text ?? "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function similarity(a: string, b: string): number {
  const ta = new Set(normalizeForDuplicate(a).split(" ").filter((t) => t.length > 2));
  const tb = new Set(normalizeForDuplicate(b).split(" ").filter((t) => t.length > 2));
  if (!ta.size || !tb.size) return 0;
  let overlap = 0;
  for (const token of ta) if (tb.has(token)) overlap += 1;
  return overlap / Math.max(ta.size, tb.size);
}

export function reviewDraft(raw: ReviewDraftInput): DraftReview {
  const subject = String(raw.subject ?? "").trim();
  const body = String(raw.body ?? "").trim();
  const channel = String(raw.channel ?? "email").toLowerCase() || "email";
  const kind = String(raw.kind ?? "new").toLowerCase() === "reply" ? "reply" : String(raw.kind ?? "new").toLowerCase() === "follow_up" ? "follow_up" : "new";
  const issues: DraftReviewIssue[] = [];
  const checks: DraftReviewCheck[] = [];
  const addCheck = (id: string, label: string, passed: boolean, detail: string) => {
    checks.push({ id, label, passed, detail });
  };
  const addIssue = (code: string, severity: CriticSeverity, message: string) => {
    issues.push({ code, severity, message });
  };

  const subjectOk = subject.length >= 4 && subject.length <= 140 && !/[\r\n]/.test(subject);
  addCheck("subject", "Subject is short and single-line", subjectOk, subjectOk ? `${subject.length} chars` : "Subject must be 4–140 chars on one line.");
  if (!subjectOk) addIssue("bad_subject", "block", "Subject must be 4–140 characters on one line.");

  const wordCount = words(body).length;
  const minChars = kind === "reply" ? 20 : 40;
  const maxChars = ["whatsapp", "linkedin", "phone"].includes(channel) ? 1600 : 2400;
  const lengthOk = body.length >= minChars && body.length <= maxChars;
  addCheck("length", "Body length is within channel limits", lengthOk, `${body.length} chars · ${wordCount} words`);
  if (!lengthOk) addIssue("bad_body_length", "block", `Body must be ${minChars}–${maxChars} characters.`);

  const wordBandsOk = kind === "reply" ? wordCount >= 18 && wordCount <= 140 : wordCount >= 30 && wordCount <= 190;
  addCheck("word_band", "Message is concise", wordBandsOk, `${wordCount} words`);
  if (!wordBandsOk) addIssue("word_band", "warn", typeWordBand(kind));

  const validationProblem = kind === "reply"
    ? validateReply(subject, body, raw.input)
    : validateOutreach(subject, body, raw.input);
  addCheck("truth_and_rules", "Grounded, no risky claims or invented prices", !validationProblem, validationProblem ? `Rejected: ${validationProblem}` : "Passed deterministic outreach rules.");
  if (validationProblem) addIssue(`validation:${validationProblem}`, "block", `Rule check failed: ${validationProblem}.`);

  const questions = (body.match(/\?/g) ?? []).length;
  const askOk = questions >= 1 && questions <= 2;
  addCheck("one_ask", "One clear question / ask", askOk, `${questions} question mark${questions === 1 ? "" : "s"}`);
  if (!askOk) addIssue("ask_count", "warn", questions === 0 ? "No question found — add one clear ask." : "More than one question — keep one clear ask.");

  const hasOptOut = OPT_OUT_RE.test(body);
  addCheck("opt_out", "Opt-out line present", kind === "reply" ? true : hasOptOut, hasOptOut ? "Opt-out found." : "No opt-out line found.");
  if (kind !== "reply" && !hasOptOut) addIssue("missing_opt_out", "block", "Cold/follow-up copy needs an opt-out line.");

  const hypeHits = body.match(HYPE_RE) ?? [];
  const hypeOk = hypeHits.length === 0;
  addCheck("hype", "No hype or pressure language", hypeOk, hypeOk ? "Plain, calm tone." : `Hype words: ${[...new Set(hypeHits)].join(", ")}`);
  if (!hypeOk) addIssue("hype_language", "warn", `Soften hype words: ${[...new Set(hypeHits)].join(", ")}.`);

  const exclamations = (body.match(/!/g) ?? []).length;
  const capsWords = body.split(/\s+/).filter((word) => word.length >= 5 && /^[A-Z]{4,}[!.,?]?$/.test(word) && !["MEDYSPACE"].includes(word.replace(/[!.,?]/g, "")));
  const toneOk = exclamations <= 1 && capsWords.length === 0 && !EMOJI_RE.test(body);
  addCheck("tone", "No excessive exclamation, ALL CAPS or emoji", toneOk, toneOk ? "Calm formatting." : `Exclamations ${exclamations}, caps words ${capsWords.length}.`);
  if (!toneOk) addIssue("tone_formatting", "warn", "Reduce exclamation marks, ALL CAPS words or emoji.");

  const links = (body.match(/https?:\/\//gi) ?? []).length;
  const linksOk = links <= 2;
  addCheck("links", "Few or no links", linksOk, `${links} link${links === 1 ? "" : "s"}`);
  if (!linksOk) addIssue("too_many_links", "warn", "Keep links minimal in first touch.");

  const previous = (raw.previousBodies ?? []).filter((text) => normalizeForDuplicate(text).length > 20);
  const duplicate = previous.map((text) => similarity(body, text)).find((score) => score >= 0.82);
  addCheck("not_duplicate", "Not a repeat of an earlier message", duplicate == null, duplicate == null ? "Fresh copy." : `Similar to an earlier message (${Math.round((duplicate ?? 0) * 100)}%).`);
  if (duplicate != null) addIssue("duplicate_copy", "warn", "Message is very similar to an earlier outbound message.");

  const blocks = issues.filter((issue) => issue.severity === "block").length;
  const warns = issues.filter((issue) => issue.severity === "warn").length;
  const infos = issues.filter((issue) => issue.severity === "info").length;
  const score = Math.max(0, Math.min(100, 100 - blocks * 30 - warns * 7 - infos * 2));
  const ok = blocks === 0;
  const summary = ok
    ? `QA passed (score ${score})${warns ? ` with ${warns} note${warns === 1 ? "" : "s"}` : ""}.`
    : `QA blocked ${blocks} issue${blocks === 1 ? "" : "s"} (score ${score}).`;

  return { ok, score, issues, checks, summary, wordCount, channel };
}

function typeWordBand(kind: string): string {
  return kind === "reply"
    ? "Replies read best between 18 and 140 words."
    : "First touches and follow-ups read best between 30 and 190 words.";
}
