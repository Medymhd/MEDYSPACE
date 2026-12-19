/**
 * Deterministic detection of automated email acknowledgements, out-of-office
 * replies, bulk/newsletter mail and bounce/system senders.
 *
 * These messages are stored in the Inbox for transparency, but they are NOT
 * human replies: they must never change lead stage, qualification memory,
 * conversation state or trigger a draft/reply.
 */

export type AutomatedKind = "auto_reply" | "out_of_office" | "bounce" | "bulk" | "system_sender" | null;

export interface AutomatedEmailInput {
  fromEmail?: string | null;
  subject?: string | null;
  body?: string | null;
  headers?: unknown;
}

export interface AutomatedEmailResult {
  automated: boolean;
  kind: AutomatedKind;
  reason: string | null;
  signals: string[];
  score: number;
}

function headerMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (name: unknown, value: unknown) => {
    const key = String(name ?? "").trim().toLowerCase();
    if (!key) return;
    const val = Array.isArray(value) ? value.map((v) => String(v ?? "")).join(", ") : String(value ?? "");
    out[key] = val.trim();
  };
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (Array.isArray(item) && item.length >= 2) add(item[0], item[1]);
      else if (typeof item === "string") {
        const idx = item.indexOf(":");
        if (idx > 0) add(item.slice(0, idx), item.slice(idx + 1));
      } else if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        add(rec.name ?? rec.key, rec.value);
      }
    }
    return out;
  }
  if (typeof raw === "object") {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) add(key, value);
  }
  return out;
}

/** First part of the message only: strip quoted history and common reply headers. */
export function topOfEmailBody(raw: unknown): string {
  const lines = String(raw ?? "").replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue;
    if (/^\s*(on .+ wrote:\s*$|-----+\s*original message\s*-----+|_{5,}|from:\s+.+\s+sent:\s+)/i.test(line)) break;
    out.push(line);
    if (out.join("\n").length >= 2800) break;
  }
  return out.join("\n").trim();
}

const STRONG_BODY: Array<{ label: string; weight: number; re: RegExp }> = [
  { label: "automated_reply_statement", weight: 5, re: /\b(?:this is|this is an?)\s+(?:an?\s+)?(?:automat(?:ed|ic)|auto[- ]?generated)\s+(?:reply|response|message|email|acknowledg(?:e)?ment)\b/i },
  { label: "automated_response_statement", weight: 4, re: /\b(?:automat(?:ed|ic)|auto[- ]?generated)\s+(?:reply|response|acknowledg(?:e)?ment|confirmation|email|message)\b/i },
  { label: "do_not_reply", weight: 4, re: /\b(?:please\s+)?do not reply to this\s+(?:e-?mail|message)\b/i },
  { label: "mailbox_unmonitored", weight: 4, re: /\b(?:this|our)\s+(?:mailbox|inbox|e-?mail address|address)\s+is not monitored\b/i },
  { label: "reference_number_statement", weight: 5, re: /\breference\s+(?:number|no\.?|#)\s+for this\s+(?:matter|request|enquiry|inquiry|email|issue|case)\s+(?:is|:)?\s*[a-z0-9][a-z0-9-]{2,}/i },
  { label: "ticket_case_reference", weight: 4, re: /\b(?:your\s+)?(?:reference|ticket|case|request|matter)\s+(?:number|ref(?:erence)?|id|no\.?|#)\s*(?:is|:|#)?\s*[a-z0-9][a-z0-9-]{3,}\b/i },
  { label: "received_your_message", weight: 4, re: /\b(?:we|i)\s+(?:have\s+)?received\s+your\s+(?:email|message|enquiry|inquiry|request|application|ticket)\b/i },
  { label: "message_logged_received", weight: 4, re: /\byour\s+(?:email|message|enquiry|inquiry|request|ticket)\s+(?:has|have)\s+been\s+(?:received|logged|created|assigned|forwarded)\b/i },
  { label: "automated_ticket_created", weight: 4, re: /\b(?:a\s+)?(?:support\s+)?ticket\s+(?:has been|was)\s+(?:created|opened|generated)\b/i },
  { label: "out_of_office", weight: 4, re: /\b(?:out of (?:the )?office|on (?:annual |medical |parental |maternity |sick )?leave|limited access to e-?mail|returning on|auto-?reply while)\b/i },
  { label: "delivery_failure", weight: 5, re: /\b(?:delivery status notification|undeliverable|mail delivery failed|message not delivered|address not found|550\s+5\.1\.1)\b/i },
  { label: "unsubscribe_footer", weight: 2, re: /\b(?:unsubscribe (?:from|here|using)|manage (?:your )?(?:preferences|subscription)|you are receiving this because)\b/i },
  { label: "ticket_resolved", weight: 4, re: /\byour\s+(?:case|ticket|request|support\s+request|enquiry|inquiry|issue)\s+(?:has been|was)\s+(?:resolved|closed|completed)\b/i },
  { label: "satisfaction_survey", weight: 4, re: /\b(?:please\s+rate\s+(?:our|your)\s+service|rate\s+(?:your|our)\s+(?:experience|service|support|interaction|visit)|how\s+(?:satisfied|would you rate)|customer\s+satisfaction\s+survey|quick\s+rating\s+helps|satisfaction\s+survey|tell us how we did)\b/i },
  { label: "thank_you_for_contacting", weight: 2, re: /\bthank you for contacting\b|\bthanks for contacting\b/i },
  { label: "thank_you_for_message", weight: 2, re: /\b(?:thank you|thanks) for your (?:email|message|enquiry|inquiry|request)\b/i },
  { label: "team_will_respond", weight: 1, re: /\b(?:a member of (?:our|the) team|our team|we|i)\s+will\s+(?:get back|respond|reply|be in touch)\b/i },
];

const STRONG_SUBJECT: Array<{ label: string; weight: number; re: RegExp }> = [
  { label: "subject_auto_reply", weight: 3, re: /\b(?:auto(?:matic)?[ -]?(?:reply|response)|out of (?:the )?office|out-of-office|\booo\b|autoresponder)\b/i },
  { label: "subject_acknowledgement", weight: 3, re: /\b(?:we(?:'ve| have)? received|your (?:request|enquiry|inquiry|ticket|case|support request)|ticket (?:created|received|opened)|reference (?:number|#)|auto-?ack)\b/i },
  { label: "subject_case_resolved", weight: 3, re: /\byour\s+(?:case|ticket|request|issue)\s+(?:has been|was)\s+(?:resolved|closed|completed|updated)\b/i },
  { label: "subject_thank_you", weight: 1, re: /\b(?:thank you for contacting|thanks for contacting|thank you for your (?:email|message|enquiry|inquiry))/i },
];

export function detectAutomatedEmail(input: AutomatedEmailInput): AutomatedEmailResult {
  const headers = headerMap(input.headers);
  const signals: string[] = [];
  let score = 0;
  let kind: AutomatedKind = null;

  const bump = (label: string, weight: number, nextKind: AutomatedKind = null) => {
    signals.push(label);
    score += weight;
    if (nextKind && !kind) kind = nextKind;
  };

  const autoSubmitted = headers["auto-submitted"];
  if (autoSubmitted && !/^no$/i.test(autoSubmitted.trim())) bump(`header:auto-submitted=${autoSubmitted.slice(0, 40)}`, 5, "auto_reply");
  for (const key of ["x-autoreply", "x-autorespond", "x-auto-response", "x-autoresponder", "x-autoreply-from"]) {
    if (headers[key]) bump(`header:${key}`, 5, "auto_reply");
  }
  const precedence = headers["precedence"];
  if (precedence && /^(auto[_-]?reply|bulk|junk|list)$/i.test(precedence.trim())) {
    bump(`header:precedence=${precedence}`, 4, /auto[_-]?reply/i.test(precedence) ? "auto_reply" : "bulk");
  }
  if (headers["list-id"] || headers["list-unsubscribe"]) bump("header:mailing-list", 4, "bulk");
  if (headers["x-failed-recipients"]) bump("header:x-failed-recipients", 5, "bounce");

  const fromEmail = String(input.fromEmail ?? "").trim().toLowerCase();
  const localPart = fromEmail.includes("@") ? fromEmail.split("@")[0] ?? "" : "";
  if (localPart) {
    if (/^(?:mailer-daemon|postmaster|bounces?|return|dsn)(?:[+._-].*)?$/.test(localPart)) {
      bump(`sender:${localPart}`, 6, "bounce");
    } else if (/^(?:no-?reply|do-?not-?reply|auto-?reply|autoresponder|notifications?|alerts?|system|mailer)(?:[+._-].*)?$/.test(localPart) || /noreply|no-reply|donotreply|do-not-reply/.test(localPart)) {
      bump(`sender:${localPart}`, 5, "system_sender");
    }
  }

  const subject = String(input.subject ?? "").trim();
  if (subject) {
    for (const rule of STRONG_SUBJECT) {
      if (rule.re.test(subject)) bump(`subject:${rule.label}`, rule.weight, /auto|out of|ooo/i.test(rule.label) ? "auto_reply" : null);
    }
  }

  // Only inspect the top/unquoted part so a human reply quoting an old auto-ack
  // is not misclassified as automated.
  const top = topOfEmailBody(input.body);
  const compact = top.replace(/\s+/g, " ");
  if (compact && compact.length <= 120 && /^\s*(?:thank you|thanks|received|automatic reply)/i.test(compact)) {
    // Short canned acknowledgements still go through the body rules below.
  }
  for (const rule of STRONG_BODY) {
    if (!rule.re.test(compact)) continue;
    const ruleKind: AutomatedKind = rule.label === "out_of_office"
      ? "out_of_office"
      : rule.label === "delivery_failure"
        ? "bounce"
        : rule.label === "unsubscribe_footer"
          ? "bulk"
          : "auto_reply";
    bump(`body:${rule.label}`, rule.weight, ruleKind);
  }

  // Classic short out-of-office: "I'm away until ..." needs the explicit OOO
  // signal above or an auto-submitted/auto-reply header; do not guess from a
  // human saying they were away.
  if (signals.some((s) => s.includes("delivery_failure")) || signals.some((s) => s.startsWith("sender:mailer-daemon"))) kind = "bounce";
  else if (signals.includes("body:out_of_office")) kind = "out_of_office";
  else if (signals.includes("body:unsubscribe_footer") || /^header:(?:precedence=(?:bulk|junk|list)|mailing-list)/.test(signals[0] ?? "")) kind = kind ?? "bulk";
  else if (signals.some((s) => s.includes("satisfaction_survey") || s.includes("subject_case_resolved"))) kind = kind ?? "bulk";
  const automated = score >= 4;
  if (!automated) return { automated: false, kind: null, reason: null, signals, score };
  return {
    automated: true,
    kind: kind ?? "auto_reply",
    reason: signals[0] ?? "automated_message",
    signals: signals.slice(0, 8),
    score,
  };
}

/** Convenience boolean for storage/lifecycle guards. */
export function isAutomatedEmail(input: AutomatedEmailInput): boolean {
  return detectAutomatedEmail(input).automated;
}
