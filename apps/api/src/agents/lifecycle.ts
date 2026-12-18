/**
 * Draft lifecycle policy for Desk.
 *
 * A lead gets at most one open draft per channel. Already-contacted leads are
 * awaiting a reply and are never treated as fresh outreach again: a follow-up
 * only becomes due after a timed wait, and a reply only triggers an in-thread
 * response. Nothing here sends; every draft still waits for a human.
 */
import type { PrismaClient } from "@prisma/client";

export const DAY_MS = 86_400_000;
export const FOLLOWUP_DELAY_DAYS = [3, 7, 14] as const;
export type DraftKind = "new" | "follow_up" | "reply";

export interface ConversationState {
  lastOutboundAt: Date | null;
  lastOutboundThreadId: string | null;
  lastOutboundSubject: string | null;
  lastOutboundBody: string | null;
  lastInboundAt: Date | null;
  lastInboundThreadId: string | null;
  lastInboundSubject: string | null;
  outboundSinceInbound: number;
  awaitingReply: boolean;
  needsReply: boolean;
}

export interface DueFollowUp {
  step: 0 | 1 | 2;
  day: (typeof FOLLOWUP_DELAY_DAYS)[number];
  ageDays: number;
}

function dateOf(value: unknown): Date | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value === "string" && value.trim()) {
    const d = new Date(value);
    if (Number.isFinite(d.getTime())) return d;
  }
  return null;
}

/**
 * Read the email conversation for a lead from the durable thread/message log.
 * Sent drafts are used as a fallback for legacy rows that predate thread
 * message mirroring.
 */
export async function loadConversationState(
  db: PrismaClient,
  workspaceId: string,
  leadId: string,
): Promise<ConversationState> {
  const [lead, threads, sentDrafts] = await Promise.all([
    db.deskLead.findFirst({
      where: { id: leadId, workspaceId },
      select: { id: true, stage: true, lastContactAt: true, createdAt: true },
    }),
    db.deskThread.findMany({
      where: { workspaceId, leadId, channel: "email" },
      orderBy: { lastActivityAt: "desc" },
      take: 50,
      select: { id: true, subject: true, channel: true, status: true, lastActivityAt: true },
    }),
    db.deskDraft.findMany({
      where: { workspaceId, leadId, channel: "email", status: "sent" },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, threadId: true, subject: true, body: true, createdAt: true, updatedAt: true },
    }),
  ]);

  const threadIds = threads.map((t) => t.id);
  const threadById = new Map(threads.map((t) => [t.id, t]));
  const messages = threadIds.length
    ? await db.deskMessage.findMany({
        where: { threadId: { in: threadIds } },
        orderBy: { sentAt: "desc" },
        take: 500,
        select: { id: true, threadId: true, direction: true, body: true, sentAt: true },
      })
    : [];

  const outboundMessages = messages
    .filter((m) => m.direction === "outbound")
    .map((m) => ({ ...m, when: dateOf(m.sentAt) }))
    .filter((m): m is typeof m & { when: Date } => Boolean(m.when))
    .sort((a, b) => b.when.getTime() - a.when.getTime());
  const inboundMessages = messages
    .filter((m) => m.direction === "inbound")
    .map((m) => ({ ...m, when: dateOf(m.sentAt) }))
    .filter((m): m is typeof m & { when: Date } => Boolean(m.when))
    .sort((a, b) => b.when.getTime() - a.when.getTime());

  const lastInboundAt = inboundMessages[0]?.when ?? null;
  const lastInboundThreadId = inboundMessages[0]?.threadId ?? null;

  let lastOutboundAt = outboundMessages[0]?.when ?? null;
  let lastOutboundThreadId = outboundMessages[0]?.threadId ?? null;
  let lastOutboundSubject = lastOutboundThreadId ? threadById.get(lastOutboundThreadId)?.subject ?? null : null;
  let lastOutboundBody = outboundMessages[0]?.body ?? null;

  // Legacy fallback: sent draft row without mirrored thread messages.
  if (!lastOutboundAt && sentDrafts.length) {
    const latest = sentDrafts[0];
    if (latest) {
      lastOutboundAt = dateOf(latest.updatedAt) ?? dateOf(latest.createdAt);
      lastOutboundThreadId = latest.threadId ?? null;
      lastOutboundSubject = latest.subject ?? (lastOutboundThreadId ? threadById.get(lastOutboundThreadId)?.subject ?? null : null);
      lastOutboundBody = latest.body ?? null;
    }
  }
  // Last-resort fallback for manually contacted leads with no logs yet.
  if (!lastOutboundAt && lead && lead.stage !== "New" && !lastInboundAt) {
    lastOutboundAt = dateOf(lead.lastContactAt);
  }

  let outboundSinceInbound = outboundMessages.filter((m) =>
    !lastInboundAt || m.when.getTime() > lastInboundAt.getTime()
  ).length;
  if (!outboundMessages.length && lastOutboundAt) {
    const afterInbound = sentDrafts.filter((d) => {
      const when = dateOf(d.updatedAt) ?? dateOf(d.createdAt);
      return when && (!lastInboundAt || when.getTime() > lastInboundAt.getTime());
    }).length;
    outboundSinceInbound = afterInbound || (lastInboundAt && lastOutboundAt.getTime() <= lastInboundAt.getTime() ? 0 : 1);
  }

  const awaitingReply = Boolean(
    lastOutboundAt && (!lastInboundAt || lastOutboundAt.getTime() > lastInboundAt.getTime()),
  );
  const needsReply = Boolean(
    lastInboundAt && (!lastOutboundAt || lastInboundAt.getTime() > lastOutboundAt.getTime()),
  );
  const lastInboundThread = lastInboundThreadId ? threadById.get(lastInboundThreadId) : undefined;

  return {
    lastOutboundAt: lastOutboundAt ?? null,
    lastOutboundThreadId,
    lastOutboundSubject,
    lastOutboundBody,
    lastInboundAt,
    lastInboundThreadId,
    lastInboundSubject: lastInboundThread?.subject ?? null,
    outboundSinceInbound,
    awaitingReply,
    needsReply,
  };
}

/**
 * Next follow-up due for an awaiting-reply thread: 3 days after the first
 * outbound, 7 days after follow-up 1, 14 days after follow-up 2, then stop.
 * One follow-up at a time; a late run still picks the next step in sequence.
 */
export function dueFollowUpStep(state: ConversationState, now = new Date()): DueFollowUp | null {
  if (!state.awaitingReply || !state.lastOutboundAt) return null;
  const count = state.outboundSinceInbound;
  if (count < 1 || count > FOLLOWUP_DELAY_DAYS.length) return null;
  const step = (count - 1) as 0 | 1 | 2;
  const day = FOLLOWUP_DELAY_DAYS[step]!;
  const ageDays = Math.floor((now.getTime() - state.lastOutboundAt.getTime()) / DAY_MS);
  if (ageDays < day) return null;
  return { step, day, ageDays };
}

/** Reject stale/duplicate open email drafts for a lead, optionally keeping one. */
export async function rejectOpenEmailDrafts(
  db: PrismaClient,
  workspaceId: string,
  leadId: string,
  opts: { exceptId?: string; onlyIds?: string[] } = {},
): Promise<number> {
  const where: Record<string, unknown> = {
    workspaceId,
    leadId,
    channel: "email",
    status: { in: ["pending", "approved"] },
  };
  if (opts.exceptId) where.id = { not: opts.exceptId };
  else if (opts.onlyIds) where.id = { in: opts.onlyIds };
  const result = await db.deskDraft.updateMany({ where: where as never, data: { status: "rejected" } as never });
  return result.count;
}

/** Keep only the newest open email draft and return it (or null). */
export async function singleOpenEmailDraft(
  db: PrismaClient,
  workspaceId: string,
  leadId: string,
) {
  const open = await db.deskDraft.findMany({
    where: { workspaceId, leadId, channel: "email", status: { in: ["pending", "approved"] } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  if (!open.length) return null;
  const newest = open[0]!;
  if (open.length > 1) {
    const staleIds = open.slice(1).map((d) => d.id);
    await db.deskDraft.updateMany({
      where: { id: { in: staleIds } },
      data: { status: "rejected" },
    });
  }
  return newest;
}
