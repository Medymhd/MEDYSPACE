/**
 * One-time/idempotent repair for inboxes that ingested automated
 * acknowledgements as if they were human replies before automation detection
 * existed. Flags matching inbound messages, restores lead stage/memory when no
 * human reply exists, and rejects stale reply drafts created for auto-acks.
 */
import type { PrismaClient } from "@prisma/client";
import { detectAutomatedEmail } from "./automatedEmail.js";
import { loadConversationState } from "./lifecycle.js";

export interface AutomatedInboxRepairResult {
  scanned: number;
  flaggedMessages: number;
  restoredLeads: number;
  updatedThreads: number;
  rejectedReplyDrafts: number;
}

export async function repairAutomatedInbox(db: PrismaClient, workspaceId: string): Promise<AutomatedInboxRepairResult> {
  const result: AutomatedInboxRepairResult = {
    scanned: 0, flaggedMessages: 0, restoredLeads: 0, updatedThreads: 0, rejectedReplyDrafts: 0,
  };
  const threads = await db.deskThread.findMany({ where: { workspaceId }, select: { id: true } });
  const threadIds = threads.map((t) => t.id);
  if (!threadIds.length) return result;
  const inbound = await db.deskMessage.findMany({
    where: { threadId: { in: threadIds }, direction: "inbound", isAutomated: false },
    orderBy: { sentAt: "desc" },
    take: 3000,
    select: { id: true, threadId: true, body: true, sentAt: true },
  });
  result.scanned = inbound.length;
  const affectedThreadIds = new Set<string>();
  for (const msg of inbound) {
    const detection = detectAutomatedEmail({ body: msg.body });
    if (!detection.automated) continue;
    await db.deskMessage.update({
      where: { id: msg.id },
      data: {
        isAutomated: true,
        automationKind: detection.kind ?? "auto_reply",
        automationReason: detection.reason ?? "legacy_repaired",
      },
    });
    affectedThreadIds.add(msg.threadId);
    result.flaggedMessages += 1;
  }
  if (!affectedThreadIds.size) return result;

  const affectedThreads = await db.deskThread.findMany({
    where: { id: { in: [...affectedThreadIds] } },
    select: { id: true, leadId: true, status: true },
  });
  const leadIds = [...new Set(affectedThreads.map((t) => t.leadId).filter((id): id is string => Boolean(id)))];

  for (const threadId of affectedThreadIds) {
    const [lastHumanInbound, lastOutbound] = await Promise.all([
      db.deskMessage.findFirst({
        where: { threadId, direction: "inbound", isAutomated: false },
        orderBy: { sentAt: "desc" },
        select: { sentAt: true },
      }),
      db.deskMessage.findFirst({
        where: { threadId, direction: "outbound" },
        orderBy: { sentAt: "desc" },
        select: { sentAt: true },
      }),
    ]);
    const needsReply = Boolean(lastHumanInbound && (!lastOutbound || lastHumanInbound.sentAt.getTime() > lastOutbound.sentAt.getTime()));
    const thread = affectedThreads.find((t) => t.id === threadId);
    if (thread?.status === "needs_reply" && !needsReply) {
      await db.deskThread.update({ where: { id: threadId }, data: { status: "open" } });
      result.updatedThreads += 1;
    }
  }

  for (const leadId of leadIds) {
    const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
    if (!lead) continue;
    const [humanInbound, anyOutbound, automatedInbound] = await Promise.all([
      db.deskMessage.findFirst({
        where: { threadId: { in: threadIds }, direction: "inbound", isAutomated: false, thread: { leadId } },
        orderBy: { sentAt: "desc" },
        select: { body: true, sentAt: true },
      }),
      db.deskMessage.findFirst({
        where: { threadId: { in: threadIds }, direction: "outbound", thread: { leadId } },
        orderBy: { sentAt: "desc" },
        select: { id: true },
      }),
      db.deskMessage.findFirst({
        where: { threadId: { in: threadIds }, direction: "inbound", isAutomated: true, thread: { leadId } },
        orderBy: { sentAt: "desc" },
        select: { id: true },
      }),
    ]);
    if (humanInbound || !automatedInbound) continue;
    const qualification = (lead.qualificationJson && typeof lead.qualificationJson === "object"
      ? lead.qualificationJson
      : {}) as Record<string, unknown>;
    const lastMessage = typeof qualification.lastMessage === "string" ? qualification.lastMessage : "";
    const lastWasAutomated = Boolean(lastMessage && detectAutomatedEmail({ body: lastMessage }).automated);
    const nextQualification: Record<string, unknown> = { ...qualification };
    if (lastWasAutomated) delete nextQualification.lastMessage;
    const data: Record<string, unknown> = {};
    if (lead.stage === "Replied") data.stage = anyOutbound ? "Contacted" : "New";
    if (lastWasAutomated) data.qualificationJson = nextQualification;
    if (Object.keys(data).length) {
      await db.deskLead.update({ where: { id: leadId }, data: data as never });
      result.restoredLeads += 1;
    }
    const state = await loadConversationState(db, workspaceId, leadId);
    const openDrafts = await db.deskDraft.findMany({
      where: { workspaceId, leadId, channel: "email", kind: "reply", status: { in: ["pending", "approved"] } },
      select: { id: true, createdAt: true },
    });
    for (const draft of openDrafts) {
      const stale = !state.needsReply
        || Boolean(state.lastInboundAt && state.lastInboundAt.getTime() > draft.createdAt.getTime())
        || Boolean(state.lastOutboundAt && state.lastOutboundAt.getTime() > draft.createdAt.getTime());
      if (!stale) continue;
      await db.deskDraft.update({ where: { id: draft.id }, data: { status: "rejected" } });
      result.rejectedReplyDrafts += 1;
    }
  }
  return result;
}
