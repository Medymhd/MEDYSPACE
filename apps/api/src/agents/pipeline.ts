/**
 * Autonomous sales loop.
 *
 * Deterministic by default (scoring, missing-field detection, cadence) so it
 * works without a model key and cannot invent numbers. Message drafting is
 * template-based here; anything outward-facing still lands as a pending draft
 * for a human. Nothing in this file sends.
 */
import type { PrismaClient } from "@prisma/client";
import { loadProfile } from "./profile.js";

export interface SenderIdentity {
  companyName: string;
  signature: string;
  offers: string[];
}

function signOffLines(identity?: Partial<SenderIdentity>): string[] {
  const signature = String(identity?.signature ?? "").trim();
  if (signature) return signature.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 5);
  return [identity?.companyName || "The team"];
}

export interface Qualification {
  need?: string;
  timeline?: string;
  budgetBand?: string;
  decisionMaker?: string;
  location?: string;
  pain?: string;
  preferredChannel?: string;
  nextStep?: string;
  [key: string]: unknown;
}

const REQUIRED: Array<{ key: keyof Qualification; label: string; question: string }> = [
  { key: "need", label: "what they need", question: "What are you trying to fix or launch first?" },
  { key: "timeline", label: "timeline", question: "When do you need it live by?" },
  { key: "budgetBand", label: "budget range", question: "Do you have a budget range in mind? A rough band helps me scope properly; there are no surprises in the quote." },
  { key: "decisionMaker", label: "who decides", question: "Who else will weigh in on the decision?" },
  { key: "location", label: "location", question: "Which town or area is the business in?" },
];

export function missingFields(lead: { qualificationJson?: unknown }): Array<(typeof REQUIRED)[number]> {
  const q = (typeof lead.qualificationJson === "object" && lead.qualificationJson !== null
    ? (lead.qualificationJson as Qualification)
    : {}) as Qualification;
  return REQUIRED.filter((field) => !String(q[field.key] ?? "").trim());
}

export function scoreLead(lead: {
  qualificationJson?: unknown;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  stage?: string;
}): number {
  const q = (lead.qualificationJson ?? {}) as Qualification;
  const recon = (q.recon ?? {}) as Record<string, unknown>;
  const reconPriority = Number(recon.priority);
  const reconFit = Number(recon.fit);
  const hasRecon =
    (Number.isFinite(reconPriority) && reconPriority > 0) || (Number.isFinite(reconFit) && reconFit > 0);
  if (hasRecon) {
    // Promoted Recon leads keep their opportunity score and gain credit for
    // qualification progress, contact routes and engagement.
    const base = Math.round(0.65 * (reconPriority > 0 ? reconPriority : reconFit));
    let bonus = 0;
    if (String(q.need ?? "").trim()) bonus += 8;
    if (String(q.timeline ?? "").trim()) bonus += 4;
    if (String(q.budgetBand ?? "").trim()) bonus += 4;
    if (String(q.decisionMaker ?? "").trim()) bonus += 3;
    if (String(q.location ?? "").trim()) bonus += 2;
    if (lead.email) bonus += 5;
    if (lead.phone) bonus += 5;
    if (lead.website) bonus += 4;
    if (lead.stage === "Contacted") bonus += 4;
    if (lead.stage === "Replied") bonus += 10;
    if (lead.stage === "Call booked") bonus += 18;
    if (lead.stage === "Won") bonus += 25;
    return Math.min(100, base + Math.min(32, bonus));
  }
  let score = 0;
  if (String(q.need ?? "").trim()) score += 30;
  if (String(q.timeline ?? "").trim()) score += 20;
  if (String(q.budgetBand ?? "").trim()) score += 15;
  if (String(q.decisionMaker ?? "").trim()) score += 10;
  if (String(q.location ?? "").trim()) score += 10;
  if (lead.email) score += 5;
  if (lead.phone) score += 5;
  if (lead.website) score += 5;
  if (lead.stage === "Replied") score += 10;
  if (lead.stage === "Call booked") score += 20;
  return Math.min(100, score);
}

export function nextQuestion(lead: { qualificationJson?: unknown }): (typeof REQUIRED)[number] | null {
  return missingFields(lead)[0] ?? null;
}

export function qualificationDraft(input: {
  business: string;
  field: (typeof REQUIRED)[number];
  channel: string;
  identity?: Partial<SenderIdentity>;
}): { subject: string; body: string } {
  const name = input.business;
  const companyName = String(input.identity?.companyName ?? "").trim();
  const intro = companyName ? `I'm reaching out from ${companyName}.` : "I'm reaching out from our team.";
  if (input.field.key === "need") {
    return {
      subject: `A quick question about ${name}`,
      body: [
        `Hi ${name} team,`,
        "",
        `${intro} ${input.field.question}`,
        "",
        "A one-line answer is fine. I will reply with the sensible next step, and there is no obligation.",
        "",
        ...signOffLines(input.identity),
      ].join("\n"),
    };
  }
  return {
    subject: `${name} - ${input.field.label}`,
    body: [
      `Hi ${name} team,`,
      "",
      input.field.question,
      "",
      "If this is not relevant, reply \"no\" and I will not follow up.",
      "",
      ...signOffLines(input.identity),
    ].join("\n"),
  };
}

const FOLLOWUPS: Array<{ day: number; subject: string; body: (business: string, identity?: Partial<SenderIdentity>) => string }> = [
  {
    day: 3,
    subject: "following up",
    body: (b, identity) =>
      [
        `Hi ${b} team,`,
        "",
        "Following up with one useful thing: we can put together a small, no-obligation outline or example before any commitment, so you can judge the work first.",
        "",
        "Worth a look?",
        "",
        ...signOffLines(identity),
      ].join("\n"),
  },
  {
    day: 7,
    subject: "a different angle",
    body: (b, identity) =>
      [
        `Hi ${b} team,`,
        "",
        "A different angle: the gap is rarely the product itself — it is how easy it is for a customer to see the value and take the next step. We start there.",
        "",
        "Want me to send a short example of what that looks like?",
        "",
        ...signOffLines(identity),
      ].join("\n"),
  },
  {
    day: 14,
    subject: "closing the loop",
    body: (b, identity) =>
      [
        `Hi ${b} team,`,
        "",
        "Closing the loop so I do not keep nudging: if something like this is on your list this quarter, reply \"later\" and I will check back then. If not, no reply needed and I will leave it there.",
        "",
        ...signOffLines(identity),
      ].join("\n"),
  },
];

/** Which follow-up (if any) is due for a lead last contacted N days ago. */
export function dueFollowup(lastContactAt: Date | null, createdAt: Date, now = new Date()) {
  const base = lastContactAt ?? createdAt;
  const ageDays = Math.floor((now.getTime() - base.getTime()) / 86_400_000);
  for (const step of FOLLOWUPS) {
    if (ageDays >= step.day) return { ...step, ageDays };
  }
  return null;
}

export function channelFor(lead: { email?: string | null; phone?: string | null }): string {
  if (lead.email) return "email";
  if (lead.phone) return "whatsapp";
  return "phone";
}

/** Reply draft for an inbound email. Deterministic: it only asks the next
 *  missing qualification question (or acknowledges) and waits for approval. */
export function receptionReplyDraft(input: {
  business: string;
  subject: string;
  field: (typeof REQUIRED)[number] | null;
  identity?: Partial<SenderIdentity>;
}): { subject: string; body: string } {
  const base = input.subject.trim();
  const companyName = String(input.identity?.companyName ?? "").trim();
  const subject = base ? (/^re:/i.test(base) ? base : `Re: ${base}`) : `${input.business} - hello${companyName ? ` from ${companyName}` : ""}`;
  const lines = [`Hi ${input.business} team,`, "", "Thanks for getting back to me."];
  if (input.field) {
    lines.push("", input.field.question);
  } else {
    lines.push("", "I have what I need to put together the sensible next step and will come back to you shortly.");
  }
  lines.push("", ...signOffLines(input.identity));
  return { subject, body: lines.join("\n") };
}

const dayMs = 86_400_000;

export async function runPipeline(db: PrismaClient, workspaceId: string) {
  const now = new Date();
  const stats = {
    leadsScanned: 0,
    scored: 0,
    qualifyDrafts: 0,
    followupDrafts: 0,
    skippedOptOut: 0,
    skippedEmailBlocked: 0,
    skippedNoContact: 0,
    skippedNoEmailChannel: 0,
  };

  const profile = await loadProfile(db, workspaceId);
  const identity: SenderIdentity = {
    companyName: profile.companyName,
    signature: profile.signature,
    offers: profile.offers,
  };
  const leads = await db.deskLead.findMany({
    where: { workspaceId, stage: { notIn: ["Won", "Lost"] } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });

  for (const lead of leads) {
    stats.leadsScanned += 1;

    if (lead.optOut) {
      stats.skippedOptOut += 1;
      continue;
    }

    const score = scoreLead(lead);
    const update: Record<string, unknown> = { score };
    if (score !== lead.score) stats.scored += 1;

    const emailBlocked = lead.emailStatus === "bounced" || lead.emailStatus === "complained";
    if (emailBlocked && !lead.phone) {
      stats.skippedEmailBlocked += 1;
      if (Object.keys(update).length) await db.deskLead.update({ where: { id: lead.id }, data: update });
      continue;
    }

    if (!lead.email && !lead.phone) {
      stats.skippedNoContact += 1;
      if (Object.keys(update).length) await db.deskLead.update({ where: { id: lead.id }, data: update });
      continue;
    }

    // Email is the only connected sending channel. Never compose a draft for a
    // lead with no address on that channel (or for an unconnected channel);
    // phone-only and blocked-email leads stay in the pipeline for manual or
    // future WhatsApp handling without creating unsendable drafts.
    if (!lead.email || emailBlocked) {
      stats.skippedNoEmailChannel += 1;
      if (Object.keys(update).length) await db.deskLead.update({ where: { id: lead.id }, data: update });
      continue;
    }
    const channel = "email";

    const openDraft = await db.deskDraft.findFirst({
      where: { workspaceId, leadId: lead.id, channel: "email", status: { in: ["pending", "approved"] } },
      select: { id: true },
    });

    if (!openDraft) {
      const field = nextQuestion(lead);
      const isNew =
        lead.stage === "New" &&
        (!lead.lastContactAt) &&
        Math.floor((now.getTime() - lead.createdAt.getTime()) / dayMs) < 1;

      if (field && (isNew || lead.stage === "Replied" || lead.stage === "Contacted")) {
        const draft = qualificationDraft({ business: lead.business, field, channel, identity });
        await db.deskDraft.create({
          data: {
            workspaceId,
            leadId: lead.id,
            channel,
            subject: draft.subject,
            body: draft.body,
            agentId: "reception",
            status: "pending",
          },
        });
        stats.qualifyDrafts += 1;
        update.nextActionAt = new Date(now.getTime() + dayMs);
      } else {
        const due = dueFollowup(lead.lastContactAt, lead.createdAt, now);
        if (due && lead.stage !== "Replied" && lead.stage !== "Call booked") {
          await db.deskDraft.create({
            data: {
              workspaceId,
              leadId: lead.id,
              channel,
              subject: due.subject,
              body: due.body(lead.business, identity),
              agentId: "follow-up",
              status: "pending",
            },
          });
          stats.followupDrafts += 1;
          update.nextActionAt = new Date(now.getTime() + 4 * dayMs);
        }
      }
    }

    if (Object.keys(update).length) {
      await db.deskLead.update({ where: { id: lead.id }, data: update });
    }
  }

  const summary = [
    `Scanned ${stats.leadsScanned} leads.`,
    `${stats.qualifyDrafts} qualification draft(s) created.`,
    `${stats.followupDrafts} follow-up draft(s) created.`,
    `${stats.skippedOptOut} opted out, ${stats.skippedEmailBlocked} with blocked email, ${stats.skippedNoContact} with no contact route, ${stats.skippedNoEmailChannel} without an email address on the connected channel.`,
    "All drafts are pending human approval; nothing was sent.",
  ].join(" ");

  const run = await db.agentRun.create({
    data: {
      workspaceId,
      verticalId: "desk",
      agentId: "orchestrator",
      status: "done",
      inputJson: { kind: "pipeline" },
      outputJson: { summary, stats },
      completedAt: now,
    },
  });

  return { run, stats, summary };
}
