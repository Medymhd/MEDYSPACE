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
import {
  dueFollowUpStep,
  loadConversationHistory,
  loadConversationState,
  loadLatestHumanInbound,
  rejectOpenEmailDrafts,
  singleOpenEmailDraft,
} from "./lifecycle.js";
import { followUpTemplate, type OutreachFinding } from "./outreach.js";
import { classifyReply, draftConversationReply } from "./conversation.js";
import type { Persona } from "./persona.js";
import { isEmailSuppressed } from "./suppression.js";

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
  const reconOpportunity = Number(recon.opportunity);
  if (recon.opportunity != null && Number.isFinite(reconOpportunity)) {
    // Promoted Recon leads keep the candidate Opportunity score exactly so
    // Pipeline, Approvals, Inbox and the candidate queue never disagree.
    return Math.max(0, Math.min(100, Math.round(reconOpportunity)));
  }
  const reconPriority = Number(recon.priority);
  const reconFit = Number(recon.fit);
  const hasRecon =
    (Number.isFinite(reconPriority) && reconPriority > 0) || (Number.isFinite(reconFit) && reconFit > 0);
  if (hasRecon) {
    // Legacy promoted leads without an opportunity score fall back to the
    // previous readiness formula.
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
    replyDrafts: 0,
    followupDrafts: 0,
    skippedOptOut: 0,
    skippedDemoted: 0,
    skippedEmailBlocked: 0,
    skippedNoContact: 0,
    skippedNoEmailChannel: 0,
    skippedOpenDraft: 0,
    skippedAwaitingReply: 0,
  };

  const profile = await loadProfile(db, workspaceId);
  const identity: SenderIdentity = {
    companyName: profile.companyName,
    signature: profile.signature,
    offers: profile.offers,
  };
  const facts = await db.workspaceFact.findMany({
    where: { workspaceId, active: true },
    orderBy: [{ kind: "asc" }, { title: "asc" }],
    take: 40,
  });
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
    if (lead.demoted) {
      stats.skippedDemoted += 1;
      continue;
    }

    const score = scoreLead(lead);
    const update: Record<string, unknown> = { score };
    if (score !== lead.score) stats.scored += 1;

    const emailBlocked = lead.emailStatus === "bounced" || lead.emailStatus === "complained"
      || (lead.email ? await isEmailSuppressed(db, workspaceId, lead.email) : false);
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
    const closedStage = ["Call booked", "Won", "Lost", "Not now"].includes(String(lead.stage ?? ""));
    if (closedStage) {
      if (Object.keys(update).length) await db.deskLead.update({ where: { id: lead.id }, data: update });
      continue;
    }

    const state = await loadConversationState(db, workspaceId, lead.id);
    // One open draft per lead. Reject duplicates and drafts made stale by a
    // later reply or newer outbound message.
    let openDraft = await singleOpenEmailDraft(db, workspaceId, lead.id);
    if (openDraft) {
      const created = openDraft.createdAt instanceof Date ? openDraft.createdAt : new Date(String(openDraft.createdAt));
      const kind = String(openDraft.kind ?? "new");
      const staleReply = Boolean(state.lastInboundAt && state.lastInboundAt.getTime() > created.getTime());
      const staleOutbound = Boolean(state.lastOutboundAt && state.lastOutboundAt.getTime() > created.getTime());
      const wrongKind = (state.needsReply && kind !== "reply") || (state.awaitingReply && kind === "new");
      if (staleReply || staleOutbound || wrongKind) {
        await rejectOpenEmailDrafts(db, workspaceId, lead.id, { onlyIds: [openDraft.id] });
        openDraft = null;
      }
    }

    if (openDraft) {
      stats.skippedOpenDraft += 1;
      if (Object.keys(update).length) await db.deskLead.update({ where: { id: lead.id }, data: update });
      continue;
    }

    // Never create cold first-touch drafts here: new outreach is grounded and
    // created on purpose. The pipeline only answers real human replies and
    // follows up. Replies use the conversation model + history + memory; never
    // a stale template and never an automated acknowledgement.
    if (state.needsReply) {
      const inbound = await loadLatestHumanInbound(db, workspaceId, lead.id);
      if (!inbound) {
        stats.skippedAwaitingReply += 1;
        if (Object.keys(update).length) await db.deskLead.update({ where: { id: lead.id }, data: update });
        continue;
      }
      const replyClass = classifyReply(inbound.body);
      if (replyClass.automated) {
        stats.skippedAwaitingReply += 1;
        if (Object.keys(update).length) await db.deskLead.update({ where: { id: lead.id }, data: update });
        continue;
      }
      if (replyClass.suppress) {
        await db.deskLead.update({ where: { id: lead.id }, data: { optOut: true, escalated: false, escalationReason: null } });
        await rejectOpenEmailDrafts(db, workspaceId, lead.id);
        stats.skippedOptOut += 1;
        continue;
      }
      if (replyClass.stop) {
        await db.deskLead.update({ where: { id: lead.id }, data: { stage: "Lost", escalated: false, escalationReason: null } });
        await rejectOpenEmailDrafts(db, workspaceId, lead.id);
        continue;
      }
      const field = nextQuestion(lead);
      const qualification = (lead.qualificationJson ?? {}) as Qualification & { persona?: unknown };
      const recon = (qualification.recon ?? {}) as Record<string, unknown>;
      const evidence = Array.isArray(recon.evidenceClaims)
        ? recon.evidenceClaims.filter((c): c is string => typeof c === "string" && c.trim().length > 0).slice(0, 8)
        : [];
      const findings: OutreachFinding[] = Array.isArray(recon.findings)
        ? recon.findings
            .filter((f): f is Record<string, unknown> => typeof f === "object" && f !== null)
            .map((f) => ({
              code: typeof f.code === "string" ? f.code : undefined,
              title: typeof f.title === "string" ? f.title : undefined,
              category: typeof f.category === "string" ? f.category : undefined,
              severity: typeof f.severity === "string" ? f.severity : undefined,
              plainImpact: typeof f.plainImpact === "string" ? f.plainImpact : undefined,
              claim: typeof f.claim === "string" ? f.claim : undefined,
            }))
        : [];
      const persona = qualification.persona && typeof qualification.persona === "object"
        ? (qualification.persona as Persona)
        : null;
      const history = await loadConversationHistory(db, workspaceId, lead.id, { limit: 10 });
      const reply = await draftConversationReply({
        business: lead.business,
        contactName: lead.contactName ?? null,
        category: lead.category ?? null,
        area: lead.area ?? null,
        website: lead.website ?? null,
        inboundSubject: inbound.subject ?? state.lastInboundSubject ?? null,
        inboundBody: inbound.body,
        classification: replyClass,
        nextQuestion: field?.question ?? null,
        profile: {
          companyName: profile.companyName,
          description: profile.description,
          offers: profile.offers,
          website: profile.website,
          signature: profile.signature,
          bookingLink: profile.bookingLink,
        },
        facts: facts.map((f) => ({ kind: f.kind, title: f.title, body: f.body })),
        evidence,
        findings,
        offer: typeof recon.offer === "string" ? recon.offer : null,
        rationale: typeof recon.rationale === "string" ? recon.rationale : null,
        summary: typeof recon.summary === "string" ? recon.summary : null,
        persona,
        opportunityScore: typeof recon.opportunity === "number" ? recon.opportunity : null,
        websiteScore: typeof recon.websiteScore === "number" ? recon.websiteScore : null,
        accountTier: typeof recon.accountTier === "string" ? recon.accountTier : null,
        history,
        knownQualification: qualification as unknown as Record<string, unknown>,
      });
      if (reply.fallbackReason === "automated_not_a_reply") {
        stats.skippedAwaitingReply += 1;
        if (Object.keys(update).length) await db.deskLead.update({ where: { id: lead.id }, data: update });
        continue;
      }
      await db.deskDraft.create({
        data: {
          workspaceId,
          leadId: lead.id,
          threadId: inbound.threadId ?? state.lastInboundThreadId,
          channel,
          subject: reply.subject,
          body: reply.body,
          agentId: "reception",
          kind: "reply",
          status: "pending",
        },
      });
      stats.replyDrafts += 1;
      update.nextActionAt = new Date(now.getTime() + dayMs);
    } else if (state.awaitingReply) {
      const due = dueFollowUpStep(state, now);
      if (due) {
        const qualification = (lead.qualificationJson ?? {}) as Qualification & { persona?: unknown };
        const recon = (qualification.recon ?? {}) as Record<string, unknown>;
        const evidence = Array.isArray(recon.evidenceClaims)
          ? recon.evidenceClaims.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
          : [];
        const findings: OutreachFinding[] = Array.isArray(recon.findings)
          ? recon.findings
              .filter((f): f is Record<string, unknown> => typeof f === "object" && f !== null)
              .map((f) => ({
                code: typeof f.code === "string" ? f.code : undefined,
                title: typeof f.title === "string" ? f.title : undefined,
                category: typeof f.category === "string" ? f.category : undefined,
                severity: typeof f.severity === "string" ? f.severity : undefined,
                plainImpact: typeof f.plainImpact === "string" ? f.plainImpact : undefined,
                claim: typeof f.claim === "string" ? f.claim : undefined,
              }))
          : [];
        const persona = qualification.persona && typeof qualification.persona === "object"
          ? (qualification.persona as Persona)
          : null;
        const followUp = followUpTemplate({
          business: lead.business,
          contactName: lead.contactName ?? null,
          category: lead.category ?? null,
          area: lead.area ?? null,
          website: lead.website ?? null,
          evidence: evidence.slice(0, 8),
          findings,
          offer: typeof recon.offer === "string" ? recon.offer : null,
          channel,
          rationale: typeof recon.rationale === "string" ? recon.rationale : null,
          summary: typeof recon.summary === "string" ? recon.summary : null,
          persona,
          previousSubject: state.lastOutboundSubject,
          previousBody: state.lastOutboundBody,
          step: due.step,
          company: {
            name: profile.companyName,
            description: profile.description,
            offers: profile.offers,
            website: profile.website,
            signature: profile.signature,
          },
          facts: [],
        });
        await db.deskDraft.create({
          data: {
            workspaceId,
            leadId: lead.id,
            threadId: state.lastOutboundThreadId,
            channel,
            subject: followUp.subject,
            body: followUp.body,
            agentId: "follow-up",
            kind: "follow_up",
            status: "pending",
          },
        });
        stats.followupDrafts += 1;
        update.nextActionAt = new Date(now.getTime() + dayMs);
      } else {
        stats.skippedAwaitingReply += 1;
      }
    }

    if (Object.keys(update).length) {
      await db.deskLead.update({ where: { id: lead.id }, data: update });
    }
  }

  const summary = [
    `Scanned ${stats.leadsScanned} leads.`,
    `${stats.replyDrafts} reply draft(s) created.`,
    `${stats.followupDrafts} follow-up draft(s) created.`,
    `${stats.skippedOpenDraft} already have an open draft; ${stats.skippedAwaitingReply} contacted and awaiting a reply.`,
    `${stats.skippedOptOut} opted out, ${stats.skippedDemoted} demoted from target accounts, ${stats.skippedEmailBlocked} with blocked email, ${stats.skippedNoContact} with no contact route, ${stats.skippedNoEmailChannel} without an email address on the connected channel.`,
    "Drafts wait for human approval unless the workspace autopilot policy is enabled; concepts never auto-send.",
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
