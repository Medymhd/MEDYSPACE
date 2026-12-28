import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { classifyReply } from "../agents/conversation.js";

export interface DeskAnalytics {
  leads: {
    total: number;
    byStage: Record<string, number>;
    contacted: number;
    replied: number;
    meetings: number;
    won: number;
    bounced: number;
    optOut: number;
    demoted: number;
  };
  drafts: {
    total: number;
    pending: number;
    approved: number;
    sent: number;
    rejected: number;
    autoSent: number;
    delivered: number;
    bounced: number;
    delayed: number;
    failed: number;
    byKind: { new: number; follow_up: number; reply: number };
    byChannel: Record<string, number>;
  };
  inbox: {
    threads: number;
    needsReply: number;
  };
  rates: {
    deliveryRatePct: number;
    bounceRatePct: number;
    replyRatePct: number;
    positiveReplyRatePct: number;
    meetingRatePct: number;
    approvalRatePct: number;
  };
  conversion: {
    contactToReplyPct: number;
    replyToMeetingPct: number;
    meetingToWonPct: number;
    replyToWonPct: number;
  };
  replyIntents: {
    total: number;
    positive: number;
    question: number;
    commit: number;
    later: number;
    not_interested: number;
    opt_out: number;
    escalate: number;
    neutral: number;
  };
  velocity: {
    medianHoursToFirstReply: number | null;
    medianDaysToMeeting: number | null;
    medianDaysToWon: number | null;
  };
  deliverability: {
    status: "not_started" | "healthy" | "watch" | "critical";
    label: string;
    recommendation: string;
  };
  daily: Array<{ date: string; sent: number; delivered: number; bounced: number }>;
  generatedAt: string;
}

interface LeadRow {
  id?: string;
  stage?: string | null;
  emailStatus?: string | null;
  optOut?: boolean | null;
  demoted?: boolean | null;
  qualificationJson?: unknown;
}

interface DraftRow {
  leadId?: string | null;
  channel?: string | null;
  status?: string | null;
  deliveryStatus?: string | null;
  kind?: string | null;
  autoSent?: boolean | null;
  reviewedAt?: Date | string | null;
  createdAt?: Date | string | null;
}

interface ThreadRow {
  id?: string;
  leadId?: string | null;
  status?: string | null;
}

interface MessageRow {
  threadId?: string | null;
  body?: string | null;
  isAutomated?: boolean | null;
  sentAt?: Date | string | null;
}

function pct(n: number, d: number): number {
  if (!d) return 0;
  return Math.round((n / d) * 1000) / 10;
}

function dayKey(value: Date | string | null | undefined): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return Math.round(value * 10) / 10;
}

function timeOf(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.getTime() : null;
}

export function computeDeskAnalytics(input: {
  leads: LeadRow[];
  drafts: DraftRow[];
  threads: ThreadRow[];
  messages?: MessageRow[];
  now?: Date;
}): DeskAnalytics {
  const now = input.now ?? new Date();
  const byStage: Record<string, number> = {};
  let contacted = 0;
  let replied = 0;
  let meetings = 0;
  let won = 0;
  let bouncedLeads = 0;
  let optOut = 0;
  let demoted = 0;
  for (const lead of input.leads) {
    const stage = String(lead.stage ?? "New");
    byStage[stage] = (byStage[stage] ?? 0) + 1;
    if (["Contacted", "Replied", "Call booked", "Won"].includes(stage)) contacted += 1;
    if (["Replied", "Call booked", "Won"].includes(stage)) replied += 1;
    if (["Call booked", "Won"].includes(stage)) meetings += 1;
    if (stage === "Won") won += 1;
    if (String(lead.emailStatus ?? "").toLowerCase() === "bounced") bouncedLeads += 1;
    if (lead.optOut === true) optOut += 1;
    if (lead.demoted === true) demoted += 1;
  }

  let pending = 0;
  let approved = 0;
  let sent = 0;
  let rejected = 0;
  let autoSent = 0;
  let delivered = 0;
  let bouncedDrafts = 0;
  let delayed = 0;
  let failed = 0;
  const byKind = { new: 0, follow_up: 0, reply: 0 };
  const byChannel: Record<string, number> = {};
  const firstOutboundByLead = new Map<string, number>();
  const dailyMap = new Map<string, { sent: number; delivered: number; bounced: number }>();
  for (let i = 13; i >= 0; i -= 1) {
    const date = new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    dailyMap.set(date, { sent: 0, delivered: 0, bounced: 0 });
  }
  for (const draft of input.drafts) {
    const status = String(draft.status ?? "pending");
    if (status === "pending") pending += 1;
    else if (status === "approved") approved += 1;
    else if (status === "sent") sent += 1;
    else if (status === "rejected") rejected += 1;
    if (status === "sent") {
      if (draft.autoSent === true) autoSent += 1;
      const delivery = String(draft.deliveryStatus ?? "").toLowerCase();
      if (delivery === "delivered") delivered += 1;
      else if (["bounced", "complained", "failed", "suppressed"].includes(delivery)) bouncedDrafts += 1;
      else if (delivery === "delayed") delayed += 1;
      if (delivery === "failed") failed += 1;
      const kind = String(draft.kind ?? "new");
      if (kind === "reply") byKind.reply += 1;
      else if (kind === "follow_up") byKind.follow_up += 1;
      else byKind.new += 1;
      const channel = String(draft.channel ?? "email").toLowerCase() || "email";
      byChannel[channel] = (byChannel[channel] ?? 0) + 1;
      const key = dayKey(draft.reviewedAt ?? draft.createdAt);
      const bucket = dailyMap.get(key);
      if (bucket) {
        bucket.sent += 1;
        if (delivery === "delivered") bucket.delivered += 1;
        if (["bounced", "complained", "failed", "suppressed"].includes(delivery)) bucket.bounced += 1;
      }
      if (draft.leadId) {
        const sentAt = timeOf(draft.reviewedAt ?? draft.createdAt);
        if (sentAt != null) {
          const prev = firstOutboundByLead.get(draft.leadId);
          if (prev == null || sentAt < prev) firstOutboundByLead.set(draft.leadId, sentAt);
        }
      }
    }
  }

  const threadLead = new Map<string, string>();
  for (const thread of input.threads) {
    if (thread.id && thread.leadId) threadLead.set(thread.id, thread.leadId);
  }
  const replyIntents = { total: 0, positive: 0, question: 0, commit: 0, later: 0, not_interested: 0, opt_out: 0, escalate: 0, neutral: 0 };
  const firstReplyByLead = new Map<string, number>();
  for (const message of input.messages ?? []) {
    if (String(message.isAutomated ?? false) === "true") continue;
    const classification = classifyReply(String(message.body ?? ""));
    if (classification.automated) continue;
    replyIntents.total += 1;
    const key = classification.intent as keyof Omit<typeof replyIntents, "total">;
    if (key in replyIntents) replyIntents[key] += 1;
    const leadId = message.threadId ? threadLead.get(message.threadId) : undefined;
    const at = timeOf(message.sentAt);
    if (leadId && at != null) {
      const prev = firstReplyByLead.get(leadId);
      if (prev == null || at < prev) firstReplyByLead.set(leadId, at);
    }
  }

  const replyHours: number[] = [];
  for (const [leadId, replyAt] of firstReplyByLead) {
    const outAt = firstOutboundByLead.get(leadId);
    if (outAt == null) continue;
    const diff = (replyAt - outAt) / 3_600_000;
    if (diff >= 0 && diff < 24 * 60) replyHours.push(diff);
  }
  const meetingDays: number[] = [];
  const wonDays: number[] = [];
  for (const lead of input.leads) {
    const leadId = lead.id;
    if (!leadId) continue;
    const outAt = firstOutboundByLead.get(leadId);
    if (outAt == null) continue;
    const qualification = typeof lead.qualificationJson === "object" && lead.qualificationJson !== null
      ? (lead.qualificationJson as Record<string, unknown>)
      : {};
    const history = Array.isArray(qualification.stageHistory) ? qualification.stageHistory : [];
    let meetingAt: number | null = null;
    let wonAt: number | null = null;
    for (const raw of history) {
      if (typeof raw !== "object" || raw === null) continue;
      const row = raw as Record<string, unknown>;
      const to = String(row.to ?? "");
      const at = timeOf(typeof row.at === "string" ? row.at : null);
      if (at == null) continue;
      if (["Call booked", "Won"].includes(to) && (meetingAt == null || at < meetingAt)) meetingAt = at;
      if (to === "Won" && (wonAt == null || at < wonAt)) wonAt = at;
    }
    if (meetingAt != null) {
      const days = (meetingAt - outAt) / 86_400_000;
      if (days >= 0 && days < 365) meetingDays.push(days);
    }
    if (wonAt != null) {
      const days = (wonAt - outAt) / 86_400_000;
      if (days >= 0 && days < 730) wonDays.push(days);
    }
  }

  const threads = input.threads.length;
  const needsReply = input.threads.filter((thread) => String(thread.status ?? "") === "needs_reply").length;
  const bounceRate = pct(bouncedDrafts, sent);
  const deliveryRate = pct(delivered, sent);
  const replyRate = pct(replied, sent);
  const positiveReplyRate = pct(meetings, sent);
  const meetingRate = pct(meetings, replied);
  const approvalRate = pct(sent, sent + pending + approved);

  const deliverability: DeskAnalytics["deliverability"] =
    sent === 0
      ? { status: "not_started", label: "No sends yet", recommendation: "Warm up with verified contacts and a small daily cap." }
      : bounceRate >= 5
        ? { status: "critical", label: `Bounce rate ${bounceRate}%`, recommendation: "Pause auto-send, clean bounced/suppressed addresses and re-check domain DNS before continuing." }
        : bounceRate >= 2
          ? { status: "watch", label: `Bounce rate ${bounceRate}%`, recommendation: "Watch closely. Prefer website-observed or SMTP-verified contacts and keep daily volume modest." }
          : { status: "healthy", label: `Bounce rate ${bounceRate}%`, recommendation: "Deliverability is healthy. Keep verifying contacts before every send." };

  return {
    leads: {
      total: input.leads.length,
      byStage,
      contacted,
      replied,
      meetings,
      won,
      bounced: bouncedLeads,
      optOut,
      demoted,
    },
    drafts: {
      total: input.drafts.length,
      pending,
      approved,
      sent,
      rejected,
      autoSent,
      delivered,
      bounced: bouncedDrafts,
      delayed,
      failed,
      byKind,
      byChannel,
    },
    inbox: { threads, needsReply },
    rates: {
      deliveryRatePct: deliveryRate,
      bounceRatePct: bounceRate,
      replyRatePct: replyRate,
      positiveReplyRatePct: positiveReplyRate,
      meetingRatePct: meetingRate,
      approvalRatePct: approvalRate,
    },
    conversion: {
      contactToReplyPct: pct(replied, contacted),
      replyToMeetingPct: pct(meetings, replied),
      meetingToWonPct: pct(won, meetings),
      replyToWonPct: pct(won, replied),
    },
    replyIntents,
    velocity: {
      medianHoursToFirstReply: median(replyHours),
      medianDaysToMeeting: median(meetingDays),
      medianDaysToWon: median(wonDays),
    },
    deliverability,
    daily: [...dailyMap.entries()].map(([date, counts]) => ({ date, ...counts })),
    generatedAt: now.toISOString(),
  };
}

function workspaceIdOf(query: unknown, body: unknown): string {
  const q = (query ?? {}) as Record<string, unknown>;
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof q.workspaceId === "string" && q.workspaceId.trim()) return q.workspaceId.trim();
  if (typeof b.workspaceId === "string" && b.workspaceId.trim()) return b.workspaceId.trim();
  return "";
}

export function deskAnalyticsRoutes(app: FastifyInstance, db: PrismaClient): void {
  const handler = async (req: { query?: unknown; body?: unknown }, reply: { status: (code: number) => { send: (body: unknown) => unknown }; send: (body: unknown) => unknown }) => {
    const workspaceId = workspaceIdOf(req.query, req.body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const [leads, drafts, threads] = await Promise.all([
      db.deskLead.findMany({
        where: { workspaceId },
        select: { id: true, stage: true, emailStatus: true, optOut: true, demoted: true, qualificationJson: true },
        take: 10_000,
      }),
      db.deskDraft.findMany({
        where: { workspaceId },
        select: { leadId: true, channel: true, status: true, deliveryStatus: true, kind: true, autoSent: true, reviewedAt: true, createdAt: true },
        take: 10_000,
      }),
      db.deskThread.findMany({
        where: { workspaceId },
        select: { id: true, leadId: true, status: true },
        take: 10_000,
      }),
    ]);
    const threadIds = threads.map((thread) => thread.id);
    const messages = threadIds.length
      ? await db.deskMessage.findMany({
          where: { threadId: { in: threadIds }, direction: "inbound" },
          select: { threadId: true, body: true, isAutomated: true, sentAt: true },
          orderBy: { sentAt: "desc" },
          take: 10_000,
        })
      : [];
    return reply.send({ analytics: computeDeskAnalytics({ leads, drafts, threads, messages }) });
  };
  app.get("/v1/desk/analytics", handler);
  app.get("/v1/verticals/desk/analytics", handler);
}
