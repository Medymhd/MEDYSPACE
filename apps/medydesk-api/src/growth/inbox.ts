/**
 * Unified growth inbox: one list across email threads, social DMs/comments
 * and fresh website/booking leads. Existing detailed inbox UIs stay the
 * place to reply; this view makes sure nothing is missed across channels.
 */
import type { PrismaClient } from "@prisma/client";
import { asJsonObject, cleanText } from "../workspaceState.js";
import { loadWorkspacePolicy } from "../workspaceState.js";
import { normaliseSocialPolicy } from "../social/store.js";

export type UnifiedInboxChannel = "email" | "whatsapp" | "linkedin" | "instagram" | "facebook" | "threads" | "tiktok" | "website" | "booking";

export interface UnifiedInboxItem {
  id: string;
  kind: "thread" | "social" | "website_enquiry" | "booking_request";
  channel: UnifiedInboxChannel;
  fromName: string;
  preview: string;
  status: "needs_reply" | "open" | "drafted" | "done" | "ignored" | "confirmed";
  leadId: string | null;
  updatedAt: string;
  action: { screen: "inbox" | "social" | "pipeline" | "frontdesk"; tab?: string; label: string; threadId?: string };
}

function channelOf(raw: string): UnifiedInboxChannel {
  const value = raw.toLowerCase();
  if (["email", "whatsapp", "linkedin", "instagram", "facebook", "threads", "tiktok"].includes(value)) return value as UnifiedInboxChannel;
  if (value.includes("website")) return "website";
  if (value.includes("booking")) return "booking";
  return "email";
}

export async function getUnifiedInbox(db: PrismaClient, workspaceId: string) {
  const [policy, threads, leads] = await Promise.all([
    loadWorkspacePolicy(db, workspaceId),
    db.deskThread.findMany({
      where: { workspaceId },
      orderBy: { lastActivityAt: "desc" },
      take: 60,
      select: { id: true, leadId: true, channel: true, subject: true, status: true, lastActivityAt: true },
    }).catch(() => []),
    db.deskLead.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, business: true, contactName: true, source: true, stage: true, notes: true, qualificationJson: true, createdAt: true, updatedAt: true },
    }).catch(() => []),
  ]);
  const social = normaliseSocialPolicy(policy.social);
  const leadById = new Map(leads.map((lead) => [lead.id, lead]));
  const items: UnifiedInboxItem[] = [];
  const threadLeadIds = new Set<string>();

  for (const thread of threads) {
    if (thread.leadId) threadLeadIds.add(thread.leadId);
    const lead = thread.leadId ? leadById.get(thread.leadId) : undefined;
    const status = thread.status === "needs_reply" ? "needs_reply" : thread.status === "closed" ? "done" : "open";
    items.push({
      id: `thread:${thread.id}`,
      kind: "thread",
      channel: channelOf(thread.channel),
      fromName: lead?.business ?? thread.subject ?? `${thread.channel} conversation`,
      preview: thread.subject ?? `${thread.channel} conversation`,
      status,
      leadId: thread.leadId,
      updatedAt: (thread.lastActivityAt instanceof Date ? thread.lastActivityAt.toISOString() : String(thread.lastActivityAt ?? new Date().toISOString())),
      action: { screen: "inbox", label: "Open thread", threadId: thread.id },
    });
  }

  for (const item of social.inbox) {
    items.push({
      id: `social:${item.id}`,
      kind: "social",
      channel: channelOf(item.platform),
      fromName: item.fromName,
      preview: item.text,
      status: item.status === "new" ? "needs_reply" : item.status,
      leadId: item.leadId ?? null,
      updatedAt: item.createdAt,
      action: { screen: "social", tab: "inbox", label: "Open Social Studio" },
    });
  }

  for (const lead of leads) {
    if (threadLeadIds.has(lead.id)) continue;
    const qual = asJsonObject(lead.qualificationJson);
    const enquiry = asJsonObject(qual.websiteEnquiry);
    const booking = asJsonObject(qual.booking);
    if (enquiry.reference) {
      items.push({
        id: `lead:${lead.id}:website`,
        kind: "website_enquiry",
        channel: "website",
        fromName: lead.business || lead.contactName || "Website enquiry",
        preview: [enquiry.service, enquiry.message].filter(Boolean).map((v) => cleanText(v, 240)).join(" · ") || cleanText(lead.notes, 240),
        status: lead.stage === "New" ? "needs_reply" : lead.stage === "Won" || lead.stage === "Lost" ? "done" : "open",
        leadId: lead.id,
        updatedAt: (lead.createdAt instanceof Date ? lead.createdAt.toISOString() : String(lead.createdAt ?? new Date().toISOString())),
        action: { screen: "pipeline", label: "Open lead" },
      });
    } else if (booking.ref) {
      items.push({
        id: `lead:${lead.id}:booking`,
        kind: "booking_request",
        channel: "booking",
        fromName: booking.customerName ? String(booking.customerName) : lead.business,
        preview: `${booking.serviceName ?? "Booking"} · ${booking.date ?? ""} at ${booking.time ?? ""} · ${booking.ref}`,
        status: lead.stage === "New" ? "needs_reply" : lead.stage === "Won" || lead.stage === "Lost" ? "done" : "confirmed",
        leadId: lead.id,
        updatedAt: (lead.createdAt instanceof Date ? lead.createdAt.toISOString() : String(lead.createdAt ?? new Date().toISOString())),
        action: { screen: "frontdesk", tab: "bookings", label: "Open Front Desk" },
      });
    }
  }

  const statusRank = (status: UnifiedInboxItem["status"]) => status === "needs_reply" ? 0 : status === "drafted" ? 1 : status === "confirmed" ? 2 : status === "open" ? 3 : 5;
  items.sort((a, b) => statusRank(a.status) - statusRank(b.status) || b.updatedAt.localeCompare(a.updatedAt));
  const counts = {
    total: items.length,
    needsReply: items.filter((item) => item.status === "needs_reply").length,
    byChannel: items.reduce<Record<string, number>>((acc, item) => {
      acc[item.channel] = (acc[item.channel] ?? 0) + 1;
      return acc;
    }, {}),
  };
  return { items: items.slice(0, 60), counts, note: "One list across email threads, social messages, website enquiries and bookings. Open the source view to reply or act — nothing sends automatically." };
}
