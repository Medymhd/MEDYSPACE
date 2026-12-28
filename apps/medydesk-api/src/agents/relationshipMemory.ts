/**
 * Relationship memory for a single lead.
 *
 * Deterministic, tenant-scoped recollection of what has happened with a
 * prospect: known qualification facts, last real reply intent, conversation
 * timeline and the next best action. Automated acknowledgements are excluded
 * from "last real reply" intent. No model call, no invented facts.
 */
import { classifyReply } from "./conversation.js";
import { detectAutomatedEmail } from "./automatedEmail.js";

type Json = Record<string, unknown>;

export interface MemoryMessage {
  id?: string;
  threadId?: string;
  direction?: string | null;
  channel?: string | null;
  body?: string | null;
  sentAt?: Date | string | null;
  isAutomated?: boolean | null;
}

export interface MemoryThread {
  id: string;
  channel?: string | null;
  subject?: string | null;
  status?: string | null;
  lastActivityAt?: Date | string | null;
}

export interface MemoryDraft {
  id: string;
  channel?: string | null;
  subject?: string | null;
  body?: string | null;
  kind?: string | null;
  status?: string | null;
  deliveryStatus?: string | null;
  autoSent?: boolean | null;
  createdAt?: Date | string | null;
  reviewedAt?: Date | string | null;
}

export interface MemoryLead {
  id: string;
  business: string;
  stage?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  contactName?: string | null;
  category?: string | null;
  area?: string | null;
  optOut?: boolean | null;
  demoted?: boolean | null;
  escalated?: boolean | null;
  escalationReason?: string | null;
  emailStatus?: string | null;
  lastContactAt?: Date | string | null;
  createdAt?: Date | string | null;
  qualificationJson?: unknown;
}

export interface RelationshipTimelineEvent {
  at: string;
  kind: "sent" | "inbound" | "note" | "draft" | "stage" | "escalation";
  channel?: string;
  summary: string;
}

export interface RelationshipMemory {
  leadId: string;
  business: string;
  stage: string;
  known: Record<string, string>;
  timeline: RelationshipTimelineEvent[];
  counts: { outbound: number; inbound: number; notes: number; sentDrafts: number; openDrafts: number };
  lastIntent: { intent: string; reason: string | null; at: string | null } | null;
  openQuestions: string[];
  nextAction: string;
  summary: string;
}

const INTERNAL_KEYS = new Set([
  "recon",
  "persona",
  "lastMessage",
  "personaReply",
  "emailVerification",
  "stageHistory",
  "researchDossier",
  "linkedinUrl",
]);

const QUALIFICATION_FIELDS: Array<{ key: string; label: string; question: string }> = [
  { key: "need", label: "what they need", question: "What are you trying to fix or launch first?" },
  { key: "timeline", label: "timeline", question: "When do you need it live by?" },
  { key: "budgetBand", label: "budget range", question: "Do you have a range in mind? A rough band helps me scope properly; final pricing depends on scope." },
  { key: "decisionMaker", label: "who decides", question: "Who else will weigh in on the decision?" },
  { key: "location", label: "location", question: "Which town or area is the business in?" },
];

function isoOf(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function asRecord(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

function truncate(text: string, max = 240): string {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function buildRelationshipMemory(input: {
  lead: MemoryLead;
  threads?: MemoryThread[];
  messages?: MemoryMessage[];
  drafts?: MemoryDraft[];
  now?: Date;
}): RelationshipMemory {
  const { lead } = input;
  const qualification = asRecord(lead.qualificationJson);
  const known: Record<string, string> = {};
  for (const [key, value] of Object.entries(qualification)) {
    if (INTERNAL_KEYS.has(key) || key.startsWith("_")) continue;
    if (typeof value === "string" && value.trim()) known[key] = value.trim().slice(0, 400);
  }

  const timeline: RelationshipTimelineEvent[] = [];
  const promotedAt = isoOf(asRecord(qualification.recon).promotedAt as string | null | undefined);
  if (promotedAt) {
    timeline.push({ at: promotedAt, kind: "stage", summary: "Promoted from screened candidate to pipeline lead." });
  }
  const history = Array.isArray(qualification.stageHistory) ? qualification.stageHistory : [];
  for (const raw of history) {
    const row = asRecord(raw);
    const at = isoOf(row.at as string | Date | null | undefined);
    if (!at) continue;
    const from = typeof row.from === "string" ? row.from : "?";
    const to = typeof row.to === "string" ? row.to : "?";
    timeline.push({ at, kind: "stage", summary: `Stage changed from ${from} to ${to}.` });
  }
  if (lead.createdAt) {
    const created = isoOf(lead.createdAt);
    if (created) timeline.push({ at: created, kind: "stage", summary: "Lead created." });
  }
  if (lead.escalated) {
    const at = isoOf(lead.lastContactAt) ?? isoOf(lead.createdAt) ?? (input.now ?? new Date()).toISOString();
    timeline.push({ at, kind: "escalation", summary: `Paused for human review: ${lead.escalationReason ?? "needs human"}.` });
  }

  const messageRows = input.messages ?? [];
  const counts = { outbound: 0, inbound: 0, notes: 0, sentDrafts: 0, openDrafts: 0 };
  const sortedMessages = messageRows
    .map((message) => ({ message, at: isoOf(message.sentAt) }))
    .filter((row): row is { message: MemoryMessage; at: string } => Boolean(row.at))
    .sort((a, b) => a.at.localeCompare(b.at));
  let lastIntent: RelationshipMemory["lastIntent"] = null;
  for (const { message, at } of sortedMessages) {
    const direction = String(message.direction ?? "").toLowerCase();
    const body = String(message.body ?? "");
    if (direction === "inbound") {
      const automated = message.isAutomated === true || detectAutomatedEmail({ body }).automated;
      if (automated) {
        timeline.push({ at, kind: "inbound", channel: message.channel ?? undefined, summary: `Automated/acknowledgement message filed (not a human reply): ${truncate(body, 140)}` });
        continue;
      }
      counts.inbound += 1;
      const classification = classifyReply(body);
      lastIntent = { intent: classification.intent, reason: classification.reason, at };
      timeline.push({ at, kind: "inbound", channel: message.channel ?? undefined, summary: `Prospect replied (${classification.intent}${classification.reason ? ` · ${classification.reason}` : ""}): ${truncate(body)}` });
    } else if (direction === "outbound") {
      counts.outbound += 1;
      timeline.push({ at, kind: "sent", channel: message.channel ?? undefined, summary: `Sent: ${truncate(body)}` });
    } else if (direction === "note") {
      counts.notes += 1;
      timeline.push({ at, kind: "note", summary: `Note: ${truncate(body)}` });
    }
  }

  for (const draft of input.drafts ?? []) {
    const at = isoOf(draft.reviewedAt) ?? isoOf(draft.createdAt);
    if (!at) continue;
    const status = String(draft.status ?? "pending");
    if (status === "sent") {
      counts.sentDrafts += 1;
    } else if (status === "pending" || status === "approved") {
      counts.openDrafts += 1;
    }
    if (status === "rejected") continue;
    const channel = draft.channel ? ` on ${draft.channel}` : "";
    timeline.push({
      at,
      kind: "draft",
      channel: draft.channel ?? undefined,
      summary: `${status === "sent" ? "Sent" : status === "approved" ? "Approved (not sent)" : "Drafted"} ${draft.kind ?? "message"}${channel}: ${truncate(draft.subject || draft.body || "", 140)}`,
    });
  }

  timeline.sort((a, b) => a.at.localeCompare(b.at));
  const recentTimeline = timeline.slice(-40);

  const openQuestions = QUALIFICATION_FIELDS
    .filter((field) => !known[field.key])
    .map((field) => field.question);

  let nextAction: string;
  if (lead.optOut) nextAction = "Do not contact: the lead opted out.";
  else if (lead.demoted) nextAction = "Demoted from target accounts; no automatic drafting until restored.";
  else if (lead.escalated) nextAction = `Human follow-up needed (${lead.escalationReason ?? "needs human"}).`;
  else if (counts.openDrafts > 0) nextAction = "Review the open draft in Approvals before any send.";
  else if (lastIntent && ["opt_out"].includes(lastIntent.intent)) nextAction = "Do not contact: opt-out request received.";
  else if (lastIntent && ["commit"].includes(lastIntent.intent)) nextAction = "Reply with the next practical step / quote preparation.";
  else if (lastIntent && lastIntent.intent === "escalate") nextAction = `Human should handle this reply (${lastIntent.reason ?? "sensitive"}).`;
  else if (lastIntent && ["positive", "question"].includes(lastIntent.intent)) nextAction = "Reply in the thread and answer the prospect's question.";
  else if (counts.outbound > counts.inbound) nextAction = "Awaiting reply; follow up at day 3, 7 and 14 if unanswered.";
  else if (counts.inbound > 0) nextAction = "Read the latest reply and draft the next response.";
  else if (lead.stage && ["Call booked", "Won"].includes(lead.stage)) nextAction = lead.stage === "Won" ? "Client won; move to delivery." : "Prepare scope, quotation and meeting notes.";
  else nextAction = "Draft grounded first-touch outreach for approval.";

  const knownBits = Object.entries(known).slice(0, 6).map(([key, value]) => `${key}: ${truncate(value, 60)}`).join("; ");
  const summary = [
    `${lead.business} is at stage ${lead.stage ?? "New"}.`,
    `Contact events: ${counts.outbound} outbound, ${counts.inbound} human inbound, ${counts.sentDrafts} sent drafts.`,
    knownBits ? `Known: ${knownBits}.` : "",
    lastIntent ? `Last human reply classified as ${lastIntent.intent}${lastIntent.reason ? ` (${lastIntent.reason})` : ""}.` : "",
    `Next: ${nextAction}`,
  ].filter(Boolean).join(" ");

  return {
    leadId: lead.id,
    business: lead.business,
    stage: String(lead.stage ?? "New"),
    known,
    timeline: recentTimeline,
    counts,
    lastIntent,
    openQuestions,
    nextAction,
    summary,
  };
}
