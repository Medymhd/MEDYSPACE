import type { PrismaClient } from "@prisma/client";

export interface Brief {
  leads: number;
  replied: number;
  meetings: number;
  pendingDrafts: number;
  awaitingPosts: number;
  scheduledPosts: number;
  failedPosts: number;
  channels: string[];
  suggestion: string;
}

/** Deterministic state of the desk. No model calls, no invented numbers. */
export async function buildBrief(db: PrismaClient, workspaceId: string): Promise<{ brief: Brief; lines: string[] }> {
  const [leadRows, draftRows, postRows, accountRows] = await Promise.all([
    db.deskLead.findMany({ where: { workspaceId }, select: { stage: true } }),
    db.deskDraft.findMany({ where: { workspaceId }, select: { status: true } }),
    db.socialPost.findMany({ where: { workspaceId }, select: { status: true } }),
    db.socialAccount.findMany({ where: { workspaceId, status: "connected" }, select: { platform: true } }),
  ]);

  const leads = leadRows.length;
  const replied = leadRows.filter((row) => ["Replied", "Call booked", "Won"].includes(row.stage)).length;
  const meetings = leadRows.filter((row) => ["Call booked", "Won"].includes(row.stage)).length;
  const pendingDrafts = draftRows.filter((row) => row.status === "pending").length;
  const awaitingPosts = postRows.filter((row) => ["draft", "pending_approval", "approved"].includes(row.status)).length;
  const scheduledPosts = postRows.filter((row) => row.status === "scheduled").length;
  const failedPosts = postRows.filter((row) => row.status === "failed").length;
  const channels = accountRows.map((row) => row.platform);

  const suggestion =
    pendingDrafts > 0
      ? "Review the pending drafts in Approvals — autopilot may already be handling eligible sends."
      : awaitingPosts > 0
        ? "Approve or reject the queued social posts."
        : failedPosts > 0
          ? "Fix the failed posts: connect the channel or correct the media URL."
          : leads > 0
            ? "Work the pipeline: open WhatsApp from a lead, send, then log the stage."
            : "Add prospects with the screener, then review the brief.";

  return {
    brief: { leads, replied, meetings, pendingDrafts, awaitingPosts, scheduledPosts, failedPosts, channels, suggestion },
    lines: [
      `Leads: ${leads} total, ${replied} replied, ${meetings} calls booked.`,
      `Drafts: ${pendingDrafts} waiting for approval.`,
      `Social: ${awaitingPosts} awaiting approval, ${scheduledPosts} scheduled, ${failedPosts} failed.`,
      `Channels: ${channels.length ? channels.join(", ") : "none connected"}.`,
      `Next: ${suggestion}`,
    ],
  };
}

/** Writes (or overwrites) today's note and returns the stored row. */
export async function writeDailyNote(db: PrismaClient, workspaceId: string, body: string) {
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return db.workspaceNote.upsert({
    where: { workspaceId_day: { workspaceId, day } },
    update: { body },
    create: { workspaceId, day, body },
  });
}
