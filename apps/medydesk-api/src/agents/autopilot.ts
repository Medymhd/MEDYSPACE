/**
 * Desk autopilot: policy-governed outreach, replies and follow-ups.
 *
 * Manual mode keeps the existing approval gate. Canary mode auto-sends only a
 * small daily batch of the highest-fit leads/replies; autopilot mode uses the
 * workspace daily caps. Every send passes the same deterministic checks:
 * target tier and country, opportunity/confidence/contact thresholds, no
 * opt-out/demotion/suppression/blocked email, fresh conversation state, send
 * window, caps, grounded content validation and one open draft per lead.
 *
 * Concepts and non-standard contracts never auto-send from this module.
 */
import type { PrismaClient } from "@prisma/client";
import type { EmailSender } from "../integrations/resend.js";
import { logger } from "@app/observability";
import { loadProfile, loadActivePlaybook, type BusinessProfile, type PlaybookConfig } from "./profile.js";
import { detectPersona, type Persona } from "./persona.js";
import { dueFollowUpStep, loadConversationHistory, loadConversationState, loadLatestHumanInbound, rejectOpenEmailDrafts, type ConversationHistoryMessage, type ConversationState } from "./lifecycle.js";
import { draftFollowUp, draftOutreach, type OutreachFact, type OutreachFinding, type OutreachInput } from "./outreach.js";
import { classifyReply, draftConversationReply, type ConversationReplyInput } from "./conversation.js";
import { isEmailSuppressed } from "./suppression.js";
import { emailVerificationInputForLead, screenOutreachEmail, verifyOutreachEmail } from "./emailVerification.js";
import { appendComplianceFooter, buildFromHeader, recordSendingUse, selectSendingSender } from "./sendingIdentity.js";
import { reviewDraft } from "./critic.js";

const log = logger({ svc: "desk-autopilot" });

const MODES = new Set(["manual", "canary", "autopilot"]);
const TIERS = new Set(["enterprise", "core", "high_ticket_local", "small", "micro"]);

export interface AutopilotPolicy {
  mode: "manual" | "canary" | "autopilot";
  dailyOutreachCap: number;
  dailyFollowupCap: number;
  dailyReplyCap: number;
  canaryOutreachCap: number;
  canaryFollowupCap: number;
  canaryReplyCap: number;
  minOpportunity: number;
  minConfidence: number;
  minContactQuality: number;
  allowedTiers: string[];
  allowedCountries: string[];
  autoFollowUps: boolean;
  quietStartHour: number;
  quietEndHour: number;
  timezoneOffsetMinutes: number;
  weekdaysOnly: boolean;
}

export interface AutopilotPolicyView extends AutopilotPolicy {
  persisted: boolean;
}

export const DEFAULT_AUTOPILOT_POLICY: AutopilotPolicy = {
  mode: "manual",
  dailyOutreachCap: 3,
  dailyFollowupCap: 2,
  dailyReplyCap: 10,
  canaryOutreachCap: 2,
  canaryFollowupCap: 1,
  canaryReplyCap: 5,
  minOpportunity: 85,
  minConfidence: 50,
  minContactQuality: 55,
  allowedTiers: ["core", "high_ticket_local"],
  allowedCountries: ["KE"],
  autoFollowUps: true,
  quietStartHour: 17,
  quietEndHour: 9,
  timezoneOffsetMinutes: 180,
  weekdaysOnly: true,
};

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function boolOf(raw: unknown, fallback: boolean): boolean {
  return typeof raw === "boolean" ? raw : fallback;
}

function stringList(raw: unknown, fallback: string[], transform: (v: string) => string): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  return [...new Set(raw.map((v) => transform(String(v ?? "").trim())).filter(Boolean))];
}

/** Validate/merge policy input over a base policy. */
export function normaliseAutopilotPolicy(input: Record<string, unknown>, base: AutopilotPolicy = DEFAULT_AUTOPILOT_POLICY): AutopilotPolicy {
  const modeRaw = String(input.mode ?? base.mode).toLowerCase();
  const mode = MODES.has(modeRaw) ? (modeRaw as AutopilotPolicy["mode"]) : base.mode;
  const tiers = stringList(input.allowedTiers, base.allowedTiers, (v) => v.toLowerCase()).filter((t) => TIERS.has(t));
  const countries = stringList(input.allowedCountries, base.allowedCountries, (v) => v.toUpperCase()).filter((c) => /^[A-Z]{2,3}$/.test(c));
  return {
    mode,
    dailyOutreachCap: clampInt(input.dailyOutreachCap, 0, 100, base.dailyOutreachCap),
    dailyFollowupCap: clampInt(input.dailyFollowupCap, 0, 100, base.dailyFollowupCap),
    dailyReplyCap: clampInt(input.dailyReplyCap, 0, 100, base.dailyReplyCap),
    canaryOutreachCap: clampInt(input.canaryOutreachCap, 0, 50, base.canaryOutreachCap),
    canaryFollowupCap: clampInt(input.canaryFollowupCap, 0, 50, base.canaryFollowupCap),
    canaryReplyCap: clampInt(input.canaryReplyCap, 0, 50, base.canaryReplyCap),
    minOpportunity: clampInt(input.minOpportunity, 0, 100, base.minOpportunity),
    minConfidence: clampInt(input.minConfidence, 0, 100, base.minConfidence),
    minContactQuality: clampInt(input.minContactQuality, 0, 100, base.minContactQuality),
    allowedTiers: Array.isArray(input.allowedTiers) ? tiers : [...base.allowedTiers],
    allowedCountries: Array.isArray(input.allowedCountries) ? countries : [...base.allowedCountries],
    autoFollowUps: boolOf(input.autoFollowUps, base.autoFollowUps),
    quietStartHour: clampInt(input.quietStartHour, 0, 23, base.quietStartHour),
    quietEndHour: clampInt(input.quietEndHour, 0, 23, base.quietEndHour),
    timezoneOffsetMinutes: clampInt(input.timezoneOffsetMinutes, -720, 840, base.timezoneOffsetMinutes),
    weekdaysOnly: boolOf(input.weekdaysOnly, base.weekdaysOnly),
  };
}

export async function loadAutopilotPolicy(db: PrismaClient, workspaceId: string): Promise<AutopilotPolicyView> {
  const row = await db.deskAutopilotPolicy.findUnique({ where: { workspaceId } });
  if (!row) return { ...DEFAULT_AUTOPILOT_POLICY, persisted: false };
  return { ...normaliseAutopilotPolicy(row as unknown as Record<string, unknown>, DEFAULT_AUTOPILOT_POLICY), persisted: true };
}

export async function saveAutopilotPolicy(db: PrismaClient, workspaceId: string, input: Record<string, unknown>): Promise<AutopilotPolicyView> {
  const current = await loadAutopilotPolicy(db, workspaceId);
  const next = normaliseAutopilotPolicy(input, current);
  const data = {
    mode: next.mode,
    dailyOutreachCap: next.dailyOutreachCap,
    dailyFollowupCap: next.dailyFollowupCap,
    dailyReplyCap: next.dailyReplyCap,
    canaryOutreachCap: next.canaryOutreachCap,
    canaryFollowupCap: next.canaryFollowupCap,
    canaryReplyCap: next.canaryReplyCap,
    minOpportunity: next.minOpportunity,
    minConfidence: next.minConfidence,
    minContactQuality: next.minContactQuality,
    allowedTiers: next.allowedTiers,
    allowedCountries: next.allowedCountries,
    autoFollowUps: next.autoFollowUps,
    quietStartHour: next.quietStartHour,
    quietEndHour: next.quietEndHour,
    timezoneOffsetMinutes: next.timezoneOffsetMinutes,
    weekdaysOnly: next.weekdaysOnly,
  };
  const row = await db.deskAutopilotPolicy.upsert({
    where: { workspaceId },
    create: { workspaceId, ...data },
    update: data,
  });
  return { ...normaliseAutopilotPolicy(row as unknown as Record<string, unknown>, next), persisted: true };
}

/** Local date/time in the policy timezone (fixed offset, no DST library needed). */
export function policyLocalParts(policy: Pick<AutopilotPolicy, "timezoneOffsetMinutes">, now: Date) {
  const shifted = new Date(now.getTime() + policy.timezoneOffsetMinutes * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    date: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    day: shifted.getUTCDay(),
  };
}

/** UTC bounds for the local calendar day used by daily caps. */
export function policyDayBounds(policy: Pick<AutopilotPolicy, "timezoneOffsetMinutes">, now: Date): { start: Date; end: Date; localDay: string } {
  const p = policyLocalParts(policy, now);
  const startMs = Date.UTC(p.year, p.month, p.date, 0, 0, 0, 0) - policy.timezoneOffsetMinutes * 60_000;
  const endMs = startMs + 86_400_000;
  const localDay = `${p.year}-${String(p.month + 1).padStart(2, "0")}-${String(p.date).padStart(2, "0")}`;
  return { start: new Date(startMs), end: new Date(endMs), localDay };
}

/** True when policy allows sending at this local time. */
export function autopilotSendWindowOpen(policy: Pick<AutopilotPolicy, "quietStartHour" | "quietEndHour" | "timezoneOffsetMinutes" | "weekdaysOnly">, now: Date): boolean {
  const p = policyLocalParts(policy, now);
  if (policy.weekdaysOnly && (p.day === 0 || p.day === 6)) return false;
  const start = policy.quietStartHour;
  const end = policy.quietEndHour;
  if (start === end) return true;
  const quiet = start < end ? p.hour >= start && p.hour < end : p.hour >= start || p.hour < end;
  return !quiet;
}

function activeCaps(policy: AutopilotPolicy): { newCap: number; followupCap: number; replyCap: number } {
  if (policy.mode === "canary") {
    return {
      newCap: Math.min(policy.dailyOutreachCap, policy.canaryOutreachCap),
      followupCap: Math.min(policy.dailyFollowupCap, policy.canaryFollowupCap),
      replyCap: Math.min(policy.dailyReplyCap, policy.canaryReplyCap),
    };
  }
  return { newCap: policy.dailyOutreachCap, followupCap: policy.dailyFollowupCap, replyCap: policy.dailyReplyCap };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function numOrNull(value: unknown): number | null {
  const n = Number(value);
  return value != null && Number.isFinite(n) ? n : null;
}

function personalInfo(lead: { qualificationJson?: unknown }): { qualification: Record<string, unknown>; recon: Record<string, unknown> } {
  const qualification = asRecord(lead.qualificationJson);
  return { qualification, recon: asRecord(qualification.recon) };
}

function evidenceFrom(lead: { business: string; notes?: string | null; qualificationJson?: unknown }, recon: Record<string, unknown>): string[] {
  if (Array.isArray(recon.evidenceClaims)) {
    return recon.evidenceClaims.filter((c): c is string => typeof c === "string" && c.trim().length > 0).slice(0, 8);
  }
  return String(lead.notes ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•]\s*/, "").trim())
    .filter((line) => line.length > 24)
    .slice(0, 5);
}

function findingsFrom(recon: Record<string, unknown>): OutreachFinding[] {
  if (!Array.isArray(recon.findings)) return [];
  return recon.findings
    .filter((f): f is Record<string, unknown> => typeof f === "object" && f !== null)
    .map((f) => ({
      code: str(f.code) || undefined,
      title: str(f.title) || undefined,
      category: str(f.category) || undefined,
      severity: str(f.severity) || undefined,
      plainImpact: str(f.plainImpact) || undefined,
      claim: str(f.claim) || undefined,
    }));
}

function offerFor(recon: Record<string, unknown>, findings: OutreachFinding[], playbook: PlaybookConfig | null): { offer: string | null; rationale: string | null } {
  let offer = str(recon.offer) || null;
  let rationale = str(recon.rationale) || null;
  if (!offer && playbook?.offerRules && findings.length) {
    const codes = findings.map((f) => f.code).filter((c): c is string => Boolean(c));
    const rule = playbook.offerRules.find((r) => r.when?.some((code) => codes.includes(code)));
    if (rule) {
      offer = rule.offer;
      rationale = rationale ?? rule.pitch;
    }
  }
  return { offer, rationale };
}

function companyOf(profile: BusinessProfile) {
  return {
    name: profile.companyName,
    description: profile.description,
    offers: profile.offers,
    website: profile.website,
    signature: profile.signature,
  };
}

async function loadFacts(db: PrismaClient, workspaceId: string): Promise<OutreachFact[]> {
  const rows = await db.workspaceFact.findMany({
    where: { workspaceId, active: true },
    orderBy: [{ kind: "asc" }, { title: "asc" }],
    take: 40,
  });
  return rows.map((f) => ({ kind: f.kind, title: f.title, body: f.body }));
}

interface LeadRow {
  id: string;
  workspaceId: string;
  business: string;
  contactName?: string | null;
  category?: string | null;
  area?: string | null;
  source?: string | null;
  stage: string;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  notes?: string | null;
  optOut?: boolean;
  demoted?: boolean;
  emailStatus?: string | null;
  escalated?: boolean;
  escalationReason?: string | null;
  score?: number;
  qualificationJson?: unknown;
  lastContactAt?: Date | null;
}

interface ReconLookup {
  country: string;
  tier: string;
  opportunity: number | null;
  confidence: number | null;
  contactQuality: number | null;
}

async function reconLookup(db: PrismaClient, workspaceId: string, lead: LeadRow): Promise<ReconLookup> {
  const { recon } = personalInfo(lead);
  const cardId = str(recon.cardId);
  const rowId = str(recon.rowId);
  let card: { cardJson: unknown; accountTier: string | null; opportunity: number; confidence: number; contactQuality: number } | null = null;
  if (cardId || rowId) {
    const ors: Array<Record<string, string>> = [];
    if (cardId) ors.push({ cardId });
    if (rowId) ors.push({ id: rowId });
    card = await db.reconCard.findFirst({
      where: { workspaceId, OR: ors },
      select: { cardJson: true, accountTier: true, opportunity: true, confidence: true, contactQuality: true },
    });
  }
  const cardIdentity = asRecord(asRecord(card?.cardJson).identity);
  return {
    country: (str(recon.country) || str(cardIdentity.country)).toUpperCase(),
    tier: str(recon.accountTier) || str(card?.accountTier),
    opportunity: numOrNull(recon.opportunity) ?? (lead.score != null && Number.isFinite(Number(lead.score)) ? Number(lead.score) : null),
    confidence: numOrNull(recon.confidence) ?? (card ? Number(card.confidence) : null),
    contactQuality: numOrNull(recon.contactQuality) ?? (card ? Number(card.contactQuality) : null),
  };
}

function autoEligibleTierAndCountry(policy: AutopilotPolicy, info: ReconLookup): string | null {
  if (!info.tier || !policy.allowedTiers.includes(info.tier)) return "tier_not_allowed";
  if (policy.allowedCountries.length && !policy.allowedCountries.includes(info.country)) return "country_not_allowed";
  return null;
}

function autoEligibleCold(policy: AutopilotPolicy, info: ReconLookup): string | null {
  const tc = autoEligibleTierAndCountry(policy, info);
  if (tc) return tc;
  if (info.opportunity == null || info.opportunity < policy.minOpportunity) return "opportunity_below_threshold";
  if (info.confidence == null || info.confidence < policy.minConfidence) return "confidence_below_threshold";
  if (info.contactQuality == null || info.contactQuality < policy.minContactQuality) return "contact_quality_below_threshold";
  return null;
}

function outreachInputFor(
  lead: LeadRow,
  profile: BusinessProfile,
  facts: OutreachFact[],
  playbook: PlaybookConfig | null,
  persona: Persona | null,
): OutreachInput {
  const { qualification, recon } = personalInfo(lead);
  const evidence = evidenceFrom(lead, recon);
  const findings = findingsFrom(recon);
  const { offer, rationale } = offerFor(recon, findings, playbook);
  return {
    business: lead.business,
    contactName: lead.contactName ?? null,
    category: lead.category ?? null,
    area: lead.area ?? null,
    website: lead.website ?? null,
    evidence,
    findings,
    offer,
    channel: "email",
    rationale,
    summary: str(recon.summary) || null,
    persona,
    company: companyOf(profile),
    facts,
    opportunityScore: numOrNull(recon.opportunity) ?? (lead.score ?? null),
    websiteScore: numOrNull(recon.websiteScore),
    accountTier: str(recon.accountTier) || null,
  };
}

function conversationReplyInputFor(
  lead: LeadRow,
  profile: BusinessProfile,
  facts: OutreachFact[],
  playbook: PlaybookConfig | null,
  persona: Persona,
  inbound: { subject?: string | null; body: string } | null,
  nextQuestion: string | null,
  history: ConversationHistoryMessage[] = [],
): ConversationReplyInput {
  const { recon, qualification } = personalInfo(lead);
  const base = outreachInputFor(lead, profile, facts, playbook, persona);
  return {
    business: lead.business,
    contactName: lead.contactName ?? null,
    category: lead.category ?? null,
    area: lead.area ?? null,
    website: lead.website ?? null,
    inboundSubject: inbound?.subject ?? null,
    inboundBody: inbound?.body ?? "",
    nextQuestion,
    profile: { companyName: profile.companyName, description: profile.description, offers: profile.offers, website: profile.website, signature: profile.signature, bookingLink: profile.bookingLink },
    facts: base.facts,
    evidence: base.evidence,
    findings: base.findings ?? [],
    offer: base.offer,
    rationale: base.rationale,
    summary: base.summary,
    persona,
    opportunityScore: base.opportunityScore,
    websiteScore: base.websiteScore,
    accountTier: base.accountTier,
    history,
    knownQualification: qualification,
  };
}

function missingQuestion(lead: { qualificationJson?: unknown }): string | null {
  const q = asRecord(lead.qualificationJson);
  const fields: Array<[string, string]> = [
    ["need", "What are you trying to fix or launch first?"],
    ["timeline", "When do you need it live by?"],
    ["budgetBand", "Do you have a budget range in mind? A rough band helps me scope properly; final pricing depends on scope and your needs."],
    ["decisionMaker", "Who else will weigh in on the decision?"],
    ["location", "Which town or area is the business in?"],
  ];
  const missing = fields.find(([key]) => !str(q[key]));
  return missing?.[1] ?? null;
}

async function latestInboundMessage(db: PrismaClient, workspaceId: string, leadId: string): Promise<{ subject: string | null; body: string } | null> {
  // Automated acks/OOO/bounces are excluded: replies must answer a real human.
  const inbound = await loadLatestHumanInbound(db, workspaceId, leadId);
  return inbound ? { subject: inbound.subject, body: inbound.body } : null;
}

/** Deterministic server-side send guard for autopilot drafts. */
export function autoDraftGuard(
  policy: Pick<AutopilotPolicy, "autoFollowUps">,
  draft: { kind?: string | null; createdAt?: Date | string | null },
  lead: { stage?: string | null; email?: string | null; optOut?: boolean; demoted?: boolean; escalated?: boolean; emailStatus?: string | null },
  state: ConversationState,
  now: Date,
): string | null {
  if (lead.optOut) return "lead_opted_out";
  if (lead.demoted) return "lead_demoted";
  if (lead.escalated) return "escalated_waiting_human";
  if (!str(lead.email)) return "missing_recipient";
  if (["bounced", "complained", "failed", "suppressed"].includes(String(lead.emailStatus ?? "").toLowerCase())) return "email_blocked";
  const created = draft.createdAt instanceof Date ? draft.createdAt : new Date(String(draft.createdAt ?? ""));
  const createdMs = Number.isFinite(created.getTime()) ? created.getTime() : 0;
  const kind = str(draft.kind) || "new";
  if (kind === "reply") {
    if (!state.needsReply) return "no_reply_needed";
    if (state.lastInboundAt && createdMs && state.lastInboundAt.getTime() > createdMs) return "stale_reply";
    return null;
  }
  if (kind === "follow_up") {
    if (!policy.autoFollowUps) return "followups_disabled";
    if (!state.awaitingReply || state.needsReply) return "not_awaiting_reply";
    if (state.lastOutboundAt && createdMs && state.lastOutboundAt.getTime() > createdMs) return "stale_followup";
    const due = dueFollowUpStep(state, now);
    if (!due) return "followup_not_due";
    return null;
  }
  if (kind === "new") {
    if (state.lastOutboundAt || state.lastInboundAt || state.needsReply || state.awaitingReply) return "conversation_already_started";
    return null;
  }
  return "unsupported_kind";
}

async function deliverDraft(
  db: PrismaClient,
  sender: EmailSender,
  workspaceId: string,
  lead: LeadRow,
  draft: { id: string; subject?: string | null; body: string; threadId?: string | null; agentId?: string | null },
  now: Date,
): Promise<{ ok: true; providerId: string } | { ok: false; error: string }> {
  let providerId = "";
  let senderEmail = "";
  try {
    const selected = await selectSendingSender(db, workspaceId, now);
    if (selected.capped) return { ok: false, error: "mailbox_daily_cap" };
    const identity = selected.identity;
    const sent = await sender.send({
      to: String(lead.email ?? ""),
      subject: draft.subject ?? "",
      text: appendComplianceFooter(draft.body, identity),
      from: buildFromHeader(identity),
      replyTo: identity.replyTo,
    });
    providerId = sent.id;
    senderEmail = identity.fromEmail;
  } catch (error) {
    return { ok: false, error: String((error as Error)?.message ?? error).slice(0, 300) };
  }
  if (senderEmail) await recordSendingUse(db, workspaceId, senderEmail, now);

  let thread = draft.threadId
    ? await db.deskThread.findFirst({ where: { id: draft.threadId, workspaceId } })
    : null;
  let createdNewThread = false;
  if (!thread) {
    const existingThread = await db.deskThread.findFirst({
      where: { workspaceId, leadId: lead.id, channel: "email" },
      orderBy: { lastActivityAt: "desc" },
    });
    if (existingThread) {
      thread = existingThread;
    } else {
      thread = await db.deskThread.create({
        data: { workspaceId, leadId: lead.id, channel: "email", subject: draft.subject ?? null, status: "open" },
      });
      createdNewThread = true;
    }
  }

  const updated = await db.deskDraft.update({
    where: { id: draft.id },
    data: {
      status: "sent",
      reviewedAt: now,
      reviewedBy: "autopilot",
      providerMessageId: providerId,
      deliveryStatus: "sent",
      autoSent: true,
      ...(thread ? { threadId: thread.id } : {}),
    },
  });
  if (thread) {
    await db.deskMessage.create({
      data: {
        threadId: thread.id,
        direction: "outbound",
        channel: "email",
        body: String(draft.body ?? ""),
        agentId: draft.agentId ?? "autopilot",
        sentAt: now,
      },
    });
    await db.deskThread.update({
      where: { id: thread.id },
      data: {
        lastActivityAt: now,
        status: !createdNewThread && thread.status === "needs_reply" ? "replied" : "open",
        ...(thread.subject ? {} : { subject: draft.subject ?? null }),
      },
    });
  }
  const stage = ["New", ""].includes(String(lead.stage ?? "")) ? "Contacted" : lead.stage;
  await db.deskLead.update({ where: { id: lead.id }, data: { stage, lastContactAt: now } });
  await rejectOpenEmailDrafts(db, workspaceId, lead.id, { exceptId: draft.id });
  void updated;
  return { ok: true, providerId };
}

export interface BounceGuardResult {
  paused: boolean;
  sent: number;
  bounced: number;
  ratePct: number;
}

export function bounceGuardTriggered(
  drafts: Array<{ status?: string | null; deliveryStatus?: string | null }>,
  opts: { minSample?: number; thresholdPct?: number } = {},
): BounceGuardResult {
  const minSample = Math.max(1, Math.floor(opts.minSample ?? 20));
  const thresholdPct = Number.isFinite(Number(opts.thresholdPct)) ? Number(opts.thresholdPct) : 5;
  const sent = drafts.filter((d) => String(d.status ?? "") === "sent");
  const bounced = sent.filter((d) => ["bounced", "complained", "failed", "suppressed"].includes(String(d.deliveryStatus ?? "").toLowerCase()));
  const ratePct = sent.length ? Math.round((bounced.length / sent.length) * 1000) / 10 : 0;
  return { paused: sent.length >= minSample && ratePct >= thresholdPct, sent: sent.length, bounced: bounced.length, ratePct };
}

export interface AutopilotStats {
  mode: string;
  windowOpen: boolean;
  bouncePaused: boolean;
  promoted: number;
  sentNew: number;
  sentReplies: number;
  sentFollowups: number;
  escalated: number;
  optedOut: number;
  notInterested: number;
  capped: number;
  paced: number;
  ineligible: number;
  skippedHuman: number;
  staleRejected: number;
  failed: number;
  draftsGenerated: number;
  pendingForHuman: number;
}

function emptyStats(mode: string, windowOpen: boolean, bouncePaused = false): AutopilotStats {
  return {
    mode,
    windowOpen,
    bouncePaused,
    promoted: 0,
    sentNew: 0,
    sentReplies: 0,
    sentFollowups: 0,
    escalated: 0,
    optedOut: 0,
    notInterested: 0,
    capped: 0,
    paced: 0,
    ineligible: 0,
    skippedHuman: 0,
    staleRejected: 0,
    failed: 0,
    draftsGenerated: 0,
    pendingForHuman: 0,
  };
}

const FREE_EMAIL_HOSTS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "ymail.com",
  "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "msn.com",
  "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com",
  "mail.com", "zoho.com",
]);
const GENERIC_EMAIL_LOCALS = new Set([
  "info", "contact", "contacts", "hello", "hi", "admin", "administrator", "sales", "support",
  "bookings", "booking", "reception", "office", "enquiries", "enquiry", "inquiries", "inquiry",
  "mail", "email", "team", "care", "customercare", "orders", "order", "service", "services",
  "frontdesk", "appointments", "appointment", "help", "marketing", "accounts", "billing",
]);

function bestCardEmailCandidate(card: Record<string, unknown>): { email: string; source: string; verified: string } | null {
  const identity = asRecord(card.identity);
  const candidates: Array<{ email: string; source: string; verified: string }> = [];
  for (const raw of asArray(identity.emails)) {
    const email = str(raw).toLowerCase();
    if (email) candidates.push({ email, source: "overture", verified: "single_source" });
  }
  for (const item of asArray(card.contacts).map(asRecord)) {
    if (str(item.type) !== "email") continue;
    const email = str(item.value).toLowerCase();
    if (email) candidates.push({ email, source: str(item.source), verified: str(item.verified) });
  }
  let best: { email: string; source: string; verified: string; rank: number } | null = null;
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate.email)) continue;
    seen.add(candidate.email);
    const [local = "", domain = ""] = candidate.email.split("@");
    const observed = ["site_fetch", "website", "contact_page", "site_observed", "manual_verified"].includes(candidate.source.toLowerCase()) ||
      ["observed", "site_fetch", "verified"].includes(candidate.verified.toLowerCase());
    let rank = 0;
    if (domain && !FREE_EMAIL_HOSTS.has(domain)) rank += 25;
    if (local.length >= 3 && !GENERIC_EMAIL_LOCALS.has(local) && !/^\d+$/.test(local)) rank += 15;
    if (candidate.source === "site_fetch" || candidate.verified === "observed") rank += 40;
    else if (observed) rank += 30;
    if (GENERIC_EMAIL_LOCALS.has(local) && !observed) rank -= 12;
    if (FREE_EMAIL_HOSTS.has(domain) && !observed) rank -= 10;
    if (!best || rank > best.rank) best = { email: candidate.email, source: candidate.source, verified: candidate.verified, rank };
  }
  return best ? { email: best.email, source: best.source, verified: best.verified } : null;
}

function bestCardEmail(card: Record<string, unknown>): string | null {
  return bestCardEmailCandidate(card)?.email ?? null;
}

function topCardEvidence(card: Record<string, unknown>, limit = 6): string[] {
  const rows = asArray(card.evidence).map(asRecord);
  const measured = rows.filter((e) => str(e.method) !== "overture_attr" && str(e.claim));
  const listing = rows.filter((e) => str(e.method) === "overture_attr" && str(e.kind) === "identity" && str(e.claim));
  return [...measured, ...listing].slice(0, limit).map((e) => str(e.claim));
}

/**
 * Promote top eligible screened Recon Cards into New leads so the pipeline can
 * actually start conversations without a human hand-promoting every candidate.
 * Uses the same account-fit/contact/opportunity/confidence gates as cold send.
 */
async function autoPromoteCards(db: PrismaClient, workspaceId: string, policy: AutopilotPolicy, maxPromote: number, stats: AutopilotStats): Promise<void> {
  if (maxPromote <= 0 || !policy.allowedTiers.length || !policy.allowedCountries.length) return;
  let promoted = 0;
  const cards = await db.reconCard.findMany({
    where: {
      workspaceId,
      status: "screened",
      accountTier: { in: policy.allowedTiers },
      opportunity: { gte: policy.minOpportunity },
      confidence: { gte: policy.minConfidence },
      contactQuality: { gte: policy.minContactQuality },
    },
    orderBy: [{ opportunity: "desc" }, { accountFit: "desc" }, { updatedAt: "desc" }],
    take: 600,
  });
  const ranked: Array<{
    row: (typeof cards)[number];
    card: Record<string, unknown>;
    identity: Record<string, unknown>;
    emailCandidate: { email: string; source: string; verified: string };
    website: string;
    country: string;
    rank: number;
  }> = [];
  for (const row of cards) {
    const card = asRecord(row.cardJson);
    const identity = asRecord(card.identity);
    const country = str(identity.country).toUpperCase();
    if (!country || !policy.allowedCountries.includes(country)) continue;
    if (str(identity.operatingStatus) === "permanently_closed") continue;
    const site = asRecord(asRecord(card.recon).site);
    const website = str(identity.website) || str(site.finalUrl) || str(site.url) || "";
    const emailCandidate = bestCardEmailCandidate(card);
    if (!emailCandidate) continue;
    const screened = screenOutreachEmail({
      email: emailCandidate.email,
      business: str(identity.name) || row.name,
      website,
      area: str(identity.area),
      country,
      source: emailCandidate.source,
      verified: emailCandidate.verified,
    });
    if (!screened.ok) continue;
    ranked.push({
      row,
      card,
      identity,
      emailCandidate,
      website,
      country,
      rank: row.opportunity + (website ? 6 : 0) + (screened.observed ? 8 : 0),
    });
  }
  ranked.sort((a, b) => b.rank - a.rank || b.row.accountFit - a.row.accountFit);
  const categoryCounts = new Map<string, number>();
  const categoryCap = Math.max(2, Math.ceil(maxPromote * 0.5));
  for (const { row, card, identity, emailCandidate, website, country } of ranked) {
    if (promoted >= maxPromote) break;
    const email = emailCandidate.email;
    const categoryKey = str(identity.categoryGroup) || str(identity.category) || "other";
    if ((categoryCounts.get(categoryKey) ?? 0) >= categoryCap) continue;
    if (await isEmailSuppressed(db, workspaceId, email)) continue;
    const existing = await db.deskLead.findFirst({
      where: { workspaceId, email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    });
    if (existing) {
      await db.reconCard.update({ where: { id: row.id }, data: { status: "imported" } }).catch(() => null);
      continue;
    }
    const phone = str(asRecord(identity.phone).e164) || null;
    const websiteValue = website || null;
    const claimList = topCardEvidence(card);
    const findings = asArray(card.findings).map(asRecord).filter((f) => str(f.plainImpact) || str(f.claim)).slice(0, 8).map((f) => ({
      code: str(f.code),
      title: str(f.title),
      category: str(f.category),
      severity: str(f.severity),
      confidence: typeof f.confidence === "number" ? f.confidence : null,
      claim: str(f.claim),
      plainImpact: str(f.plainImpact),
      impact: typeof f.impact === "number" ? f.impact : null,
      sourceUrl: str(f.sourceUrl) || null,
      observedAt: str(f.observedAt) || null,
    }));
    const recon = {
      cardId: row.cardId,
      rowId: row.id,
      presence: row.presence,
      reach: row.reach,
      gap: row.gap,
      fit: row.fit,
      value: row.value,
      priority: row.priority,
      opportunity: row.opportunity,
      accountFit: row.accountFit,
      accountTier: row.accountTier,
      contactQuality: row.contactQuality,
      contactLabel: row.contactLabel,
      emailSource: emailCandidate.source,
      emailVerified: emailCandidate.verified,
      contactSource: emailCandidate.source,
      contactVerified: emailCandidate.verified,
      confidence: row.confidence,
      offer: row.offer,
      channel: row.channel,
      summary: row.summary,
      rationale: str(asRecord(card.recommendation).rationale) || null,
      evidenceClaims: claimList,
      findings,
      country,
      promotedAt: new Date().toISOString(),
    };
    const noteLines = [
      row.summary || `${str(identity.name) || row.name} — auto-promoted from Recon Card.`,
      "",
      "Recon evidence:",
      ...claimList.map((claim) => `- ${claim}`),
    ];
    try {
      await db.deskLead.create({
        data: {
          workspaceId,
          business: str(identity.name) || row.name,
          category: str(identity.categoryGroup) || str(identity.category) || null,
          area: str(identity.area) || null,
          source: "recon",
          stage: "New",
          email,
          phone,
          website: websiteValue,
          notes: noteLines.join("\n"),
          ownerAgent: "reach",
          score: row.opportunity,
          qualificationJson: { recon } as never,
        },
      });
      await db.reconCard.update({ where: { id: row.id }, data: { status: "imported" } });
      categoryCounts.set(categoryKey, (categoryCounts.get(categoryKey) ?? 0) + 1);
      promoted += 1;
      stats.promoted += 1;
    } catch (error) {
      log.warn("autopilot auto-promote failed", { cardId: row.cardId, error: String((error as Error)?.message ?? error) });
    }
  }
}

export function autopilotSummary(stats: AutopilotStats): string {
  if (stats.mode === "manual") return "Autopilot is off (manual mode): drafts still wait for human approval.";
  const parts = [
    `Autopilot (${stats.mode}) sent ${stats.sentNew} new outreach, ${stats.sentReplies} repl${stats.sentReplies === 1 ? "y" : "ies"} and ${stats.sentFollowups} follow-up${stats.sentFollowups === 1 ? "" : "s"}.`,
  ];
  if (stats.promoted) parts.push(`${stats.promoted} qualified candidate${stats.promoted === 1 ? "" : "s"} promoted from screening.`);
  if (!stats.windowOpen) parts.push("Outside the sending window, so nothing was sent this run.");
  if (stats.bouncePaused) parts.push("Automatic outreach paused: recent bounce rate is 5% or higher over at least 20 sends. Replies still send; clean the list before resuming.");
  if (stats.escalated) parts.push(`${stats.escalated} lead(s) escalated for human review.`);
  if (stats.optedOut) parts.push(`${stats.optedOut} opt-out request(s) honoured.`);
  if (stats.notInterested) parts.push(`${stats.notInterested} not-interested lead(s) closed.`);
  if (stats.capped) parts.push(`${stats.capped} draft(s) held by daily caps.`);
  if (stats.paced) parts.push(`${stats.paced} outreach action(s) held by pacing/warmup.`);
  if (stats.staleRejected) parts.push(`${stats.staleRejected} stale draft(s) rejected.`);
  if (stats.failed) parts.push(`${stats.failed} send(s) failed and stayed pending.`);
  if (stats.pendingForHuman) parts.push(`${stats.pendingForHuman} draft(s) need human review.`);
  return parts.join(" ");
}

async function rejectedDraft(db: PrismaClient, id: string): Promise<void> {
  await db.deskDraft.update({ where: { id }, data: { status: "rejected" } }).catch(() => null);
}

/**
 * Run one autopilot pass. Safe to call repeatedly: one open draft per lead,
 * deterministic guards, daily caps by local day and a send window.
 */
export async function runAutopilot(
  db: PrismaClient,
  workspaceId: string,
  sender: EmailSender | null,
  opts: { now?: Date } = {},
) {
  const now = opts.now ?? new Date();
  const policy = await loadAutopilotPolicy(db, workspaceId);
  if (policy.mode === "manual") {
    return { stats: emptyStats(policy.mode, false), summary: autopilotSummary(emptyStats(policy.mode, false)), policy };
  }
  const stats = emptyStats(policy.mode, autopilotSendWindowOpen(policy, now));
  if (!stats.windowOpen) {
    return { stats, summary: autopilotSummary(stats), policy };
  }
  if (!sender) {
    stats.failed += 0;
    return { stats, summary: "Email sender is not configured; nothing was sent by autopilot.", policy };
  }

  const bounceGuard = bounceGuardTriggered(
    await db.deskDraft.findMany({
      where: {
        workspaceId,
        status: "sent",
        kind: { in: ["new", "follow_up"] },
        reviewedAt: { gte: new Date(now.getTime() - 30 * 86_400_000) },
      },
      select: { deliveryStatus: true },
    }).then((rows) => rows.map((row) => ({ status: "sent", deliveryStatus: row.deliveryStatus }))),
    { minSample: 20, thresholdPct: 5 },
  );
  stats.bouncePaused = bounceGuard.paused;

  const caps = activeCaps(policy);
  const day = policyDayBounds(policy, now);
  const sentToday = await db.deskDraft.findMany({
    where: { workspaceId, autoSent: true, status: "sent", reviewedAt: { gte: day.start, lt: day.end } },
    select: { kind: true },
  });
  const used = { new: 0, follow_up: 0, reply: 0 };
  for (const row of sentToday) {
    const kind = str(row.kind);
    if (kind === "reply") used.reply += 1;
    else if (kind === "follow_up") used.follow_up += 1;
    else used.new += 1;
  }
  let remainingNew = Math.max(0, caps.newCap - used.new);
  let remainingFollowup = Math.max(0, caps.followupCap - used.follow_up);
  let remainingReply = Math.max(0, caps.replyCap - used.reply);

  // Warmup pacing: spread outreach across runs instead of dumping the daily
  // cap in one minute. Replies to real humans are still allowed promptly.
  const spacingMinutes = Math.max(1, Number(process.env.AUTOPILOT_MIN_SPACING_MINUTES ?? 8) || 8);
  const lastAutoOutreach = await db.deskDraft.findFirst({
    where: {
      workspaceId,
      autoSent: true,
      status: "sent",
      kind: { in: ["new", "follow_up"] },
      reviewedAt: { not: null },
    },
    orderBy: { reviewedAt: "desc" },
    select: { reviewedAt: true },
  });
  const outreachSpacingOpen = (!lastAutoOutreach?.reviewedAt
    || now.getTime() - new Date(lastAutoOutreach.reviewedAt).getTime() >= spacingMinutes * 60_000)
    && !bounceGuard.paused;
  const MAX_OUTREACH_PER_RUN = 1;
  const MAX_REPLIES_PER_RUN = 5;
  let outreachSentThisRun = 0;
  let repliesSentThisRun = 0;

  const profile = await loadProfile(db, workspaceId);
  const facts = await loadFacts(db, workspaceId);
  const activePlaybook = await loadActivePlaybook(db, workspaceId);
  const playbook = activePlaybook?.config ?? null;

  // ---- 1) Process pending reply / follow-up drafts from the deterministic pipeline.
  const pendingDrafts = await db.deskDraft.findMany({
    where: { workspaceId, channel: "email", status: "pending" },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const pendingLeadIds = [...new Set(pendingDrafts.map((d) => d.leadId).filter((id): id is string => Boolean(id)))];
  const pendingLeads = pendingLeadIds.length
    ? await db.deskLead.findMany({ where: { workspaceId, id: { in: pendingLeadIds } } })
    : [];
  const leadById = new Map(pendingLeads.map((l) => [l.id, l as unknown as LeadRow]));
  const orderedPending = pendingDrafts
    .filter((d) => d.kind === "reply" || d.kind === "follow_up")
    .sort((a, b) => {
      const ra = a.kind === "reply" ? 0 : 1;
      const rb = b.kind === "reply" ? 0 : 1;
      if (ra !== rb) return ra - rb;
      const la = leadById.get(a.leadId ?? "")?.score ?? 0;
      const lb = leadById.get(b.leadId ?? "")?.score ?? 0;
      return lb - la || (a.createdAt.getTime?.() ?? 0) - (b.createdAt.getTime?.() ?? 0);
    });

  for (const draft of orderedPending) {
    if (!draft.leadId) continue;
    const lead = leadById.get(draft.leadId);
    if (!lead) continue;
    const kind = str(draft.kind);
    const email = str(lead.email);

    if (lead.optOut || lead.demoted) {
      await rejectOpenEmailDrafts(db, workspaceId, lead.id);
      stats.ineligible += 1;
      continue;
    }
    if (!email || ["bounced", "complained", "failed", "suppressed"].includes(String(lead.emailStatus ?? "").toLowerCase())
      || await isEmailSuppressed(db, workspaceId, email)) {
      await rejectOpenEmailDrafts(db, workspaceId, lead.id);
      stats.ineligible += 1;
      continue;
    }
    if (kind !== "reply") {
      const verification = await verifyOutreachEmail(emailVerificationInputForLead(lead));
      const qualificationWithCheck = {
        ...asRecord(lead.qualificationJson),
        emailVerification: {
          ok: verification.ok,
          reason: verification.reason,
          checkedAt: verification.checkedAt,
          mxChecked: verification.mxChecked ?? false,
          smtpProbe: verification.smtpProbe ?? "skipped",
        },
      };
      await db.deskLead.update({ where: { id: lead.id }, data: { qualificationJson: qualificationWithCheck as never } }).catch(() => null);
      lead.qualificationJson = qualificationWithCheck;
      if (!verification.ok) {
        await rejectOpenEmailDrafts(db, workspaceId, lead.id);
        stats.ineligible += 1;
        continue;
      }
    }
    if (lead.escalated) {
      stats.skippedHuman += 1;
      stats.pendingForHuman += 1;
      continue;
    }
    const info = await reconLookup(db, workspaceId, lead);
    const gate = autoEligibleTierAndCountry(policy, info);
    if (gate) {
      stats.ineligible += 1;
      continue;
    }

    const state = await loadConversationState(db, workspaceId, lead.id);
    const guard = autoDraftGuard(policy, draft, lead, state, now);
    if (guard) {
      if (["stale_reply", "stale_followup", "no_reply_needed", "not_awaiting_reply", "followup_not_due"].includes(guard)) {
        await rejectedDraft(db, draft.id);
        stats.staleRejected += 1;
      } else {
        stats.skippedHuman += 1;
        stats.pendingForHuman += 1;
      }
      continue;
    }

    let body = draft.body;
    let subject = draft.subject ?? "";
    let agentId = draft.agentId ?? (kind === "reply" ? "reception" : "follow-up");

    if (kind === "reply") {
      if (repliesSentThisRun >= MAX_REPLIES_PER_RUN) {
        stats.paced += 1;
        continue;
      }
      const inbound = await latestInboundMessage(db, workspaceId, lead.id);
      if (!inbound) {
        await rejectedDraft(db, draft.id);
        stats.staleRejected += 1;
        continue;
      }
      const classification = classifyReply(inbound.body);
      if (classification.automated) {
        await rejectedDraft(db, draft.id);
        stats.staleRejected += 1;
        continue;
      }
      if (classification.suppress) {
        await db.deskLead.update({ where: { id: lead.id }, data: { optOut: true, escalated: false, escalationReason: null } });
        await rejectOpenEmailDrafts(db, workspaceId, lead.id);
        stats.optedOut += 1;
        lead.optOut = true;
        continue;
      }
      if (classification.stop) {
        await db.deskLead.update({ where: { id: lead.id }, data: { stage: "Lost", escalated: false, escalationReason: null } });
        await rejectOpenEmailDrafts(db, workspaceId, lead.id);
        stats.notInterested += 1;
        continue;
      }
      const persona = detectPersona({
        text: `${inbound.body}\n${str(asRecord(lead.qualificationJson).lastMessage)}`,
        email: lead.email ?? null,
      });
      const history = await loadConversationHistory(db, workspaceId, lead.id, { limit: 10 });
      const replyInput = conversationReplyInputFor(lead, profile, facts, playbook, persona, inbound, missingQuestion(lead), history);
      const generated = await draftConversationReply({ ...replyInput, classification });
      // Never deliver an automated-message fallback; if the model/chain could
      // not produce a real human reply, keep the draft pending for review.
      if (generated.fallbackReason === "automated_not_a_reply") {
        await rejectedDraft(db, draft.id);
        stats.staleRejected += 1;
        continue;
      }
      body = generated.body;
      subject = generated.subject;
      agentId = "reception";
      stats.draftsGenerated += 1;
      await db.deskDraft.update({ where: { id: draft.id }, data: { subject, body, agentId } });
      const qa = reviewDraft({
        subject,
        body,
        channel: "email",
        kind: "reply",
        input: outreachInputFor(lead, profile, facts, playbook, persona),
      });
      if (!qa.ok) {
        log.warn("autopilot reply held by QA", { leadId: lead.id, issues: qa.issues.map((issue) => issue.code).slice(0, 4) });
        stats.pendingForHuman += 1;
        continue;
      }
      if (classification.escalate) {
        await db.deskLead.update({
          where: { id: lead.id },
          data: { escalated: true, escalationReason: classification.reason ?? "needs_human" },
        });
        lead.escalated = true;
        stats.escalated += 1;
        stats.pendingForHuman += 1;
        continue;
      }
      if (remainingReply <= 0) {
        stats.capped += 1;
        stats.pendingForHuman += 1;
        continue;
      }
      const result = await deliverDraft(db, sender, workspaceId, lead, { ...draft, subject, body, agentId }, now);
      if (!result.ok) {
        log.warn("autopilot reply send failed", { leadId: lead.id, error: result.error });
        stats.failed += 1;
        continue;
      }
      remainingReply -= 1;
      repliesSentThisRun += 1;
      stats.sentReplies += 1;
      if (classification.closing) {
        await db.deskLead.update({
          where: { id: lead.id },
          data: { escalated: true, escalationReason: "closing_follow_up" },
        });
        lead.escalated = true;
        stats.escalated += 1;
      }
      continue;
    }

    // Follow-up draft.
    if (!policy.autoFollowUps) {
      stats.skippedHuman += 1;
      continue;
    }
    if (remainingFollowup <= 0) {
      stats.capped += 1;
      stats.pendingForHuman += 1;
      continue;
    }
    if (!outreachSpacingOpen || outreachSentThisRun >= MAX_OUTREACH_PER_RUN) {
      stats.paced += 1;
      continue;
    }
    const due = dueFollowUpStep(state, now);
    if (!due) {
      await rejectedDraft(db, draft.id);
      stats.staleRejected += 1;
      continue;
    }
    const persona = detectPersona({ text: str(asRecord(lead.qualificationJson).lastMessage), email: lead.email ?? null });
    const baseInput = outreachInputFor(lead, profile, facts, playbook, persona);
    const generated = await draftFollowUp({
      ...baseInput,
      previousSubject: state.lastOutboundSubject,
      previousBody: state.lastOutboundBody,
      step: due.step,
    });
    body = generated.body;
    subject = generated.subject;
    agentId = "follow-up";
    stats.draftsGenerated += 1;
    await db.deskDraft.update({ where: { id: draft.id }, data: { subject, body, agentId } });
    const qa = reviewDraft({ subject, body, channel: "email", kind: "follow_up", input: baseInput });
    if (!qa.ok) {
      log.warn("autopilot follow-up held by QA", { leadId: lead.id, issues: qa.issues.map((issue) => issue.code).slice(0, 4) });
      stats.pendingForHuman += 1;
      continue;
    }
    const result = await deliverDraft(db, sender, workspaceId, lead, { ...draft, subject, body, agentId }, now);
    if (!result.ok) {
      log.warn("autopilot follow-up send failed", { leadId: lead.id, error: result.error });
      stats.failed += 1;
      continue;
    }
    remainingFollowup -= 1;
    outreachSentThisRun += 1;
    stats.sentFollowups += 1;
  }

  // ---- 2) Auto-promote top eligible screened cards, then cold outreach for New Recon leads.
  if (remainingNew > 0 && outreachSpacingOpen && outreachSentThisRun < MAX_OUTREACH_PER_RUN) {
    await autoPromoteCards(db, workspaceId, policy, remainingNew, stats);
    const candidates = await db.deskLead.findMany({
      where: {
        workspaceId,
        stage: "New",
        optOut: false,
        demoted: false,
        escalated: false,
        email: { not: null },
      },
      orderBy: [{ score: "desc" }, { createdAt: "asc" }],
      take: 200,
    });
    let providerFailed = false;
    for (const rawLead of candidates) {
      if (remainingNew <= 0 || providerFailed || outreachSentThisRun >= MAX_OUTREACH_PER_RUN) break;
      const lead = rawLead as unknown as LeadRow;
      const email = str(lead.email);
      if (!email) continue;
      const { recon } = personalInfo(lead);
      if (!Object.keys(recon).length) continue;
      if (["bounced", "complained", "failed", "suppressed"].includes(String(lead.emailStatus ?? "").toLowerCase())
        || await isEmailSuppressed(db, workspaceId, email)) {
        stats.ineligible += 1;
        continue;
      }
      const info = await reconLookup(db, workspaceId, lead);
      const gate = autoEligibleCold(policy, info);
      if (gate) {
        stats.ineligible += 1;
        continue;
      }
      const verification = await verifyOutreachEmail(emailVerificationInputForLead(lead));
      const qualificationWithCheck = {
        ...asRecord(lead.qualificationJson),
        emailVerification: {
          ok: verification.ok,
          reason: verification.reason,
          checkedAt: verification.checkedAt,
          mxChecked: verification.mxChecked ?? false,
          smtpProbe: verification.smtpProbe ?? "skipped",
        },
      };
      await db.deskLead.update({ where: { id: lead.id }, data: { qualificationJson: qualificationWithCheck as never } }).catch(() => null);
      lead.qualificationJson = qualificationWithCheck;
      if (!verification.ok) {
        await rejectOpenEmailDrafts(db, workspaceId, lead.id);
        stats.ineligible += 1;
        continue;
      }
      const existingDraft = await db.deskDraft.findFirst({
        where: { workspaceId, leadId: lead.id, channel: "email", status: { in: ["pending", "approved"] } },
        select: { id: true },
      });
      if (existingDraft) {
        stats.pendingForHuman += 1;
        continue;
      }
      const state = await loadConversationState(db, workspaceId, lead.id);
      if (state.lastOutboundAt || state.lastInboundAt || state.needsReply || state.awaitingReply) {
        stats.ineligible += 1;
        continue;
      }
      const persona = detectPersona({ text: str(asRecord(lead.qualificationJson).lastMessage), email: lead.email ?? null });
      const input = outreachInputFor(lead, profile, facts, playbook, persona);
      const drafted = await draftOutreach(input);
      stats.draftsGenerated += 1;
      const qa = reviewDraft({ subject: drafted.subject, body: drafted.body, channel: "email", kind: "new", input });
      const draft = await db.deskDraft.create({
        data: {
          workspaceId,
          leadId: lead.id,
          channel: "email",
          subject: drafted.subject,
          body: drafted.body,
          agentId: "reach",
          kind: "new",
          status: "pending",
        },
      });
      if (!qa.ok) {
        log.warn("autopilot cold outreach held by QA", { leadId: lead.id, issues: qa.issues.map((issue) => issue.code).slice(0, 4) });
        stats.pendingForHuman += 1;
        continue;
      }
      const result = await deliverDraft(
        db,
        sender,
        workspaceId,
        lead,
        { id: draft.id, subject: drafted.subject, body: drafted.body, agentId: "reach" },
        now,
      );
      if (!result.ok) {
        log.warn("autopilot cold send failed", { leadId: lead.id, error: result.error });
        stats.failed += 1;
        providerFailed = true;
        continue;
      }
      remainingNew -= 1;
      outreachSentThisRun += 1;
      stats.sentNew += 1;
    }
  }

  const summary = autopilotSummary(stats);
  const didSomething = stats.sentNew + stats.sentReplies + stats.sentFollowups + stats.escalated + stats.optedOut + stats.notInterested + stats.failed > 0;
  if (didSomething) {
    await db.agentRun.create({
      data: {
        workspaceId,
        verticalId: "desk",
        agentId: "autopilot",
        status: "done",
        inputJson: { kind: "autopilot", mode: policy.mode, windowOpen: stats.windowOpen, caps },
        outputJson: { summary, stats } as never,
        completedAt: now,
      },
    });
  }
  return { stats, summary, policy };
}
