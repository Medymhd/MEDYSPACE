/**
 * Workspace-wide email suppression from delivery events.
 *
 * A bounce, complaint, failure or suppression from Resend marks every lead with
 * that address, records the suppression, and closes all open email drafts so a
 * dead address never receives another automatic or manual draft.
 */
import type { PrismaClient } from "@prisma/client";

export type SuppressionReason = "bounced" | "complained" | "failed" | "suppressed";

export function normalizeSuppressionEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export async function isEmailSuppressed(
  db: PrismaClient,
  workspaceId: string,
  email: string | null | undefined,
): Promise<boolean> {
  const normalized = normalizeSuppressionEmail(email);
  if (!normalized) return false;
  const row = await db.emailSuppression.findUnique({
    where: { workspaceId_email: { workspaceId, email: normalized } },
    select: { id: true },
  });
  return Boolean(row);
}

export async function suppressEmail(
  db: PrismaClient,
  input: {
    workspaceId: string;
    email: string;
    reason: SuppressionReason;
    providerMessageId?: string | null;
  },
): Promise<{ leads: number; draftsRejected: number }> {
  const workspaceId = input.workspaceId;
  const email = normalizeSuppressionEmail(input.email);
  if (!email) return { leads: 0, draftsRejected: 0 };
  const providerMessageId = input.providerMessageId?.trim() || null;
  await db.emailSuppression.upsert({
    where: { workspaceId_email: { workspaceId, email } },
    update: { reason: input.reason, providerMessageId },
    create: { workspaceId, email, reason: input.reason, providerMessageId },
  });
  const emailStatus = input.reason === "complained" ? "complained" : "bounced";
  const leads = await db.deskLead.findMany({
    where: { workspaceId, email: { equals: email, mode: "insensitive" } },
    select: { id: true },
  });
  let draftsRejected = 0;
  for (const lead of leads) {
    await db.deskLead.update({
      where: { id: lead.id },
      data: { emailStatus, ...(input.reason === "complained" ? { optOut: true } : {}) },
    });
    const rejected = await db.deskDraft.updateMany({
      where: {
        workspaceId,
        leadId: lead.id,
        channel: "email",
        status: { in: ["pending", "approved"] },
      },
      data: { status: "rejected" },
    });
    draftsRejected += rejected.count;
  }
  return { leads: leads.length, draftsRejected };
}
