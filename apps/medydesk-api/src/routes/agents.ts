import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { constantTimeEqual } from "@app/security";
import { env } from "../env.js";
import { channelFor, missingFields, qualificationDraft, runPipeline, scoreLead, type Qualification } from "../agents/pipeline.js";
import { draftFollowUp, draftOutreach, reviseOutreach } from "../agents/outreach.js";
import { detectPersona } from "../agents/persona.js";
import { loadActivePlaybook, loadProfile } from "../agents/profile.js";
import { isEmailSuppressed } from "../agents/suppression.js";
import { emailVerificationInputForLead, verifyOutreachEmail } from "../agents/emailVerification.js";
import { classifyReply, draftConversationReply } from "../agents/conversation.js";
import { repairAutomatedInbox } from "../agents/automatedInboxRepair.js";
import {
  loadAutopilotPolicy,
  policyDayBounds,
  runAutopilot,
  saveAutopilotPolicy,
} from "../agents/autopilot.js";
import { resendSender } from "../integrations/resend.js";
import {
  appendStageHistory,
  dueFollowUpStep,
  loadConversationHistory,
  loadConversationState,
  loadLatestHumanInbound,
  rejectOpenEmailDrafts,
  singleOpenEmailDraft,
  type DraftKind,
} from "../agents/lifecycle.js";

function bodyOf(req: FastifyRequest): Record<string, unknown> {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}

function workspaceOf(req: FastifyRequest, body: Record<string, unknown>): string {
  const query = (req.query ?? {}) as Record<string, unknown>;
  if (typeof query.workspaceId === "string") return query.workspaceId;
  if (typeof body.workspaceId === "string") return body.workspaceId;
  return "";
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function reconOfferFlags(recon: Record<string, unknown>) {
  const opportunity = Number(recon.opportunity);
  const website = Number(recon.websiteScore);
  return {
    opportunityScore: recon.opportunity != null && Number.isFinite(opportunity) ? opportunity : null,
    websiteScore: recon.websiteScore != null && Number.isFinite(website) ? website : null,
    accountTier: typeof recon.accountTier === "string" && recon.accountTier.trim() ? recon.accountTier : null,
  };
}

export function agentRoutes(app: FastifyInstance, db: PrismaClient): void {
  /**
   * Hourly pipeline run from the Cloudflare Worker cron. Authenticated by the
   * shared CRON_SECRET, scoped to the intake workspace.
   */
  app.post("/v1/agents/cron-run", async (req, reply) => {
    if (!env.cronSecret) return reply.status(404).send({ error: "not_found" });
    const provided = req.headers["x-cron-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.cronSecret)) {
      return reply.status(401).send({ error: "unauthorized" });
    }
    const workspaceId = env.intakeWorkspace || env.telegramWorkspace;
    if (!workspaceId) return reply.status(409).send({ error: "no_workspace_configured" });

    const repaired = await repairAutomatedInbox(db, workspaceId);
    const result = await runPipeline(db, workspaceId);
    const sender = env.resendApiKey ? resendSender(env.resendApiKey, env.emailFrom, env.emailReplyTo) : null;
    const autopilot = await runAutopilot(db, workspaceId, sender);
    const sentAnything = autopilot.stats.mode !== "manual";
    return reply.send({
      stats: { ...result.stats, autopilot: autopilot.stats, repairedAutomatedMessages: repaired.flaggedMessages },
      summary: sentAnything ? `${result.summary} ${autopilot.summary}` : result.summary,
      autopilot: { mode: autopilot.policy.mode, stats: autopilot.stats, summary: autopilot.summary },
    });
  });

  /** One-time/idempotent workspace repair: flag legacy automated inbound notices, restore stages and reject stale reply drafts. */
  app.post("/v1/agents/repair-automated", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const repaired = await repairAutomatedInbox(db, workspaceId);
    return reply.send({ ok: true, repaired });
  });

  /**
   * Generate a grounded custom email draft for a lead. Uses workspace memory
   * and the verified Recon evidence stored on the lead; falls back to a
   * grounded template when no model answers. Never sends.
   */
  app.post("/v1/agents/leads/:id/draft", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const params = (req.params ?? {}) as { id?: string };
    const id = text(params.id);
    const lead = await db.deskLead.findFirst({ where: { id, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    if (lead.optOut === true) return reply.status(409).send({ error: "lead_opted_out" });
    if (lead.demoted === true) {
      return reply.status(409).send({
        error: "lead_demoted",
        hint: "This client has been demoted from target accounts. Restore target status before drafting.",
      });
    }
    if (!lead.email) {
      return reply.status(409).send({ error: "no_email", hint: "Add an email address to the lead before drafting an email." });
    }
    if (["bounced", "complained"].includes(String(lead.emailStatus ?? "")) || await isEmailSuppressed(db, workspaceId, lead.email)) {
      return reply.status(409).send({
        error: "email_blocked",
        hint: "This address bounced or complained and is suppressed. Update the lead email before drafting again.",
      });
    }

    // Lifecycle guard: one open draft per lead; contacted leads awaiting a
    // reply are never re-drafted with fresh outreach; follow-ups only when due;
    // replies only when the latest inbound is newer than our last outbound.
    const state = await loadConversationState(db, workspaceId, lead.id);
    let existingUnsent = await singleOpenEmailDraft(db, workspaceId, lead.id);
    if (existingUnsent) {
      const created = existingUnsent.createdAt instanceof Date
        ? existingUnsent.createdAt
        : new Date(String(existingUnsent.createdAt ?? Date.now()));
      const existingKind = String(existingUnsent.kind ?? "new");
      const stale =
        Boolean(state.lastInboundAt && state.lastInboundAt.getTime() > created.getTime()) ||
        Boolean(state.lastOutboundAt && state.lastOutboundAt.getTime() > created.getTime()) ||
        (state.needsReply && existingKind !== "reply") ||
        (state.awaitingReply && existingKind === "new");
      if (stale) {
        await rejectOpenEmailDrafts(db, workspaceId, lead.id, { onlyIds: [existingUnsent.id] });
        existingUnsent = null;
      }
    }
    let followUpDue: ReturnType<typeof dueFollowUpStep> = null;
    if (!state.needsReply && state.awaitingReply && !existingUnsent) {
      followUpDue = dueFollowUpStep(state);
      if (!followUpDue) {
        return reply.status(409).send({
          error: "awaiting_reply",
          hint: "This lead is already contacted and waiting for a reply. No new draft was created; a follow-up only becomes due after the timed wait.",
        });
      }
    }
    if (!state.needsReply) {
      const verification = await verifyOutreachEmail(emailVerificationInputForLead({
        email: lead.email,
        business: lead.business,
        website: lead.website,
        area: lead.area,
        source: lead.source,
        qualificationJson: lead.qualificationJson,
      }));
      if (!verification.ok) {
        return reply.status(409).send({
          error: "email_unverified",
          reason: verification.reason,
          hint: verification.hint ?? "Verify this email address before drafting outreach.",
        });
      }
    }

    const qualification = (lead.qualificationJson ?? {}) as Record<string, unknown>;
    const recon = (qualification.recon ?? {}) as Record<string, unknown>;
    const evidenceClaims = Array.isArray(recon.evidenceClaims)
      ? recon.evidenceClaims.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
      : String(lead.notes ?? "")
          .split(/\r?\n/)
          .map((line) => line.replace(/^[-•]\s*/, "").trim())
          .filter((line) => line.length > 24)
          .slice(0, 5);

    // Read the latest HUMAN inbound reply (automated acks/OOO/bounces are
    // excluded) to adapt tone to who is reading and ground the reply.
    const latestHumanInbound = await loadLatestHumanInbound(db, workspaceId, lead.id);
    const latestInbound = latestHumanInbound
      ? { body: latestHumanInbound.body, threadId: latestHumanInbound.threadId, subject: latestHumanInbound.subject }
      : null;
    // Only human communication (inbound replies / last message) tells us how
    // technical the reader is. Recon notes contain machine claims and must not
    // make an owner look like a developer.
    const persona = detectPersona({
      text: [
        typeof qualification.lastMessage === "string" ? qualification.lastMessage : "",
        latestInbound?.body ?? "",
      ].join("\n"),
      email: lead.email ?? null,
    });
    const effectivePersona = persona;

    const facts = await db.workspaceFact.findMany({
      where: { workspaceId, active: true },
      orderBy: [{ kind: "asc" }, { title: "asc" }],
      take: 40,
    });
    const profile = await loadProfile(db, workspaceId);
    const activePlaybook = await loadActivePlaybook(db, workspaceId);
    const findings = Array.isArray(recon.findings)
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
    let offer = typeof recon.offer === "string" ? recon.offer : null;
    let rationale = typeof recon.rationale === "string" ? recon.rationale : null;
    if (!offer && activePlaybook?.config?.offerRules && findings.length) {
      const codes = findings.map((f) => f.code).filter((c): c is string => Boolean(c));
      const rule = activePlaybook.config.offerRules.find((r) => r.when?.some((code) => codes.includes(code)));
      if (rule) {
        offer = rule.offer;
        rationale = rationale ?? rule.pitch;
      }
    }
    const company = {
      name: profile.companyName,
      description: profile.description,
      offers: profile.offers,
      website: profile.website,
      signature: profile.signature,
    };

    const outreachInput = {
      business: lead.business,
      contactName: lead.contactName ?? null,
      category: lead.category ?? null,
      area: lead.area ?? null,
      website: lead.website ?? null,
      evidence: evidenceClaims.slice(0, 8),
      findings,
      offer,
      channel: "email",
      rationale,
      summary: typeof recon.summary === "string" ? recon.summary : null,
      persona: effectivePersona,
      company,
      facts: facts.map((f) => ({ kind: f.kind, title: f.title, body: f.body })),
      ...reconOfferFlags(recon),
    };

    let drafted: { subject: string; body: string; provider: string; model: string; fallbackReason?: string };
    let kind: DraftKind;
    let agentId: string;
    let threadId: string | null;
    let replyClassification: ReturnType<typeof classifyReply> | null = null;
    if (state.needsReply) {
      kind = "reply";
      agentId = "reception";
      threadId = state.lastInboundThreadId;
      const field = missingFields(lead)[0] ?? null;
      const inboundBody = latestInbound?.body ?? "";
      replyClassification = classifyReply(inboundBody);
      if (!inboundBody || replyClassification.automated) {
        await db.deskLead.update({
          where: { id: lead.id },
          data: { escalated: true, escalationReason: "no_human_inbound_to_reply_to" },
        });
        return reply.status(409).send({
          error: "no_human_inbound",
          hint: "There is no human reply to answer (automated acknowledgements are ignored). Nothing was drafted.",
        });
      }
      if (replyClassification.suppress) {
        await db.deskLead.update({
          where: { id: lead.id },
          data: { optOut: true, escalated: false, escalationReason: null },
        });
        await rejectOpenEmailDrafts(db, workspaceId, lead.id);
        return reply.status(409).send({ error: "lead_opted_out", hint: "The lead asked not to be contacted. All open drafts were rejected." });
      }
      if (replyClassification.stop) {
        await db.deskLead.update({
          where: { id: lead.id },
          data: { stage: "Lost", escalated: false, escalationReason: null },
        });
        await rejectOpenEmailDrafts(db, workspaceId, lead.id);
        return reply.status(409).send({ error: "lead_not_interested", hint: "The lead declined. Open drafts were rejected." });
      }
      const history = await loadConversationHistory(db, workspaceId, lead.id, { limit: 10 });
      drafted = await draftConversationReply({
        business: lead.business,
        contactName: lead.contactName ?? null,
        category: lead.category ?? null,
        area: lead.area ?? null,
        website: lead.website ?? null,
        inboundSubject: latestInbound?.subject ?? state.lastInboundSubject ?? null,
        inboundBody,
        classification: replyClassification,
        nextQuestion: field?.question ?? null,
        profile: {
          companyName: profile.companyName,
          description: profile.description,
          offers: profile.offers,
          website: profile.website,
          signature: profile.signature,
          bookingLink: profile.bookingLink,
        },
        facts: outreachInput.facts,
        evidence: outreachInput.evidence,
        findings: outreachInput.findings ?? [],
        offer: outreachInput.offer,
        rationale: outreachInput.rationale,
        summary: outreachInput.summary,
        persona: effectivePersona,
        opportunityScore: outreachInput.opportunityScore,
        websiteScore: outreachInput.websiteScore,
        accountTier: outreachInput.accountTier,
        history,
        knownQualification: qualification,
      });
    } else if (state.awaitingReply) {
      kind = "follow_up";
      agentId = "follow-up";
      threadId = state.lastOutboundThreadId;
      const step = (followUpDue?.step ?? Math.max(0, Math.min(2, state.outboundSinceInbound - 1))) as 0 | 1 | 2;
      drafted = await draftFollowUp({
        ...outreachInput,
        previousSubject: state.lastOutboundSubject,
        previousBody: state.lastOutboundBody,
        step,
      });
    } else {
      kind = "new";
      agentId = "reach";
      threadId = null;
      drafted = await draftOutreach(outreachInput);
    }

    await db.deskLead.update({
      where: { id: lead.id },
      data: {
        qualificationJson: { ...qualification, persona: effectivePersona } as never,
        ownerAgent: agentId,
        ...(replyClassification?.escalate
          ? { escalated: true, escalationReason: replyClassification.reason ?? "needs_human" }
          : {}),
      },
    });

    const targetThreadId = threadId ?? existingUnsent?.threadId ?? null;
    const draft = existingUnsent
      ? await db.deskDraft.update({
          where: { id: existingUnsent.id },
          data: {
            subject: drafted.subject,
            body: drafted.body,
            agentId,
            kind,
            status: "pending",
            reviewedAt: null,
            threadId: targetThreadId,
          },
        })
      : await db.deskDraft.create({
          data: {
            workspaceId,
            leadId: lead.id,
            channel: "email",
            threadId: targetThreadId,
            subject: drafted.subject,
            body: drafted.body,
            agentId,
            kind,
            status: "pending",
          },
        });

    return reply.send({
      draft,
      provider: drafted.provider,
      model: drafted.model,
      fallbackReason: drafted.fallbackReason ?? null,
      persona: effectivePersona,
      kind,
      updatedExisting: Boolean(existingUnsent),
    });
  });

  /**
   * Copilot edit: rewrite a draft from a natural-language instruction without
   * saving or sending. The owner reviews the revised subject/body in the
   * editor and presses Save changes.
   */
  app.post("/v1/agents/drafts/:id/copilot", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const params = (req.params ?? {}) as { id?: string };
    const id = text(params.id);
    const draft = await db.deskDraft.findFirst({ where: { id, workspaceId } });
    if (!draft) return reply.status(404).send({ error: "draft_not_found" });
    const instruction = text(body.instruction).slice(0, 1000);
    if (!instruction) return reply.status(400).send({ error: "instruction required" });
    const lead = draft.leadId ? await db.deskLead.findFirst({ where: { id: draft.leadId, workspaceId } }) : null;
    if (!lead) return reply.status(409).send({ error: "lead_not_found", hint: "This draft is not linked to a lead." });

    const qualification = (lead.qualificationJson ?? {}) as Record<string, unknown>;
    const recon = (qualification.recon ?? {}) as Record<string, unknown>;
    const evidenceClaims = Array.isArray(recon.evidenceClaims)
      ? recon.evidenceClaims.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
      : String(lead.notes ?? "")
          .split(/\r?\n/)
          .map((line) => line.replace(/^[-•]\s*/, "").trim())
          .filter((line) => line.length > 24)
          .slice(0, 5);

    const leadThreads = await db.deskThread.findMany({
      where: { workspaceId, leadId: lead.id },
      select: { id: true },
      take: 20,
    });
    const threadIds = leadThreads.map((t) => t.id);
    const latestInbound = threadIds.length
      ? await db.deskMessage.findFirst({
          where: { threadId: { in: threadIds }, direction: "inbound" },
          orderBy: { sentAt: "desc" },
        })
      : null;
    const persona = detectPersona({
      text: [
        typeof qualification.lastMessage === "string" ? qualification.lastMessage : "",
        latestInbound?.body ?? "",
      ].join("\n"),
      email: lead.email ?? null,
    });

    const facts = await db.workspaceFact.findMany({
      where: { workspaceId, active: true },
      orderBy: [{ kind: "asc" }, { title: "asc" }],
      take: 40,
    });
    const profile = await loadProfile(db, workspaceId);
    const activePlaybook = await loadActivePlaybook(db, workspaceId);
    const findings = Array.isArray(recon.findings)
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
    let offer = typeof recon.offer === "string" ? recon.offer : null;
    let rationale = typeof recon.rationale === "string" ? recon.rationale : null;
    if (!offer && activePlaybook?.config?.offerRules && findings.length) {
      const codes = findings.map((f) => f.code).filter((c): c is string => Boolean(c));
      const rule = activePlaybook.config.offerRules.find((r) => r.when?.some((code) => codes.includes(code)));
      if (rule) {
        offer = rule.offer;
        rationale = rationale ?? rule.pitch;
      }
    }
    const company = {
      name: profile.companyName,
      description: profile.description,
      offers: profile.offers,
      website: profile.website,
      signature: profile.signature,
    };

    const currentSubject = typeof body.subject === "string" ? body.subject.trim() : typeof draft.subject === "string" ? draft.subject : "";
    const currentBody = typeof body.body === "string" ? body.body : String(draft.body ?? "");

    try {
      const revised = await reviseOutreach({
        business: lead.business,
        contactName: lead.contactName ?? null,
        category: lead.category ?? null,
        area: lead.area ?? null,
        website: lead.website ?? null,
        evidence: evidenceClaims.slice(0, 8),
        findings,
        offer,
        channel: draft.channel ?? "email",
        rationale,
        summary: typeof recon.summary === "string" ? recon.summary : null,
        persona,
        company,
        facts: facts.map((f) => ({ kind: f.kind, title: f.title, body: f.body })),
        ...reconOfferFlags(recon),
        currentSubject,
        currentBody,
        instruction,
      });
      return reply.send({
        subject: revised.subject,
        body: revised.body,
        provider: revised.provider,
        model: revised.model,
        persona,
      });
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      if (message.includes("no_llm_configured")) {
        return reply.status(503).send({ error: "no_llm_configured", hint: "No drafting model is configured on the API." });
      }
      if (message.startsWith("revision_rejected:")) {
        return reply.status(422).send({
          error: "revision_rejected",
          hint: "The copilot's revision did not pass the truth/plain-language check. Try rephrasing the instruction.",
          detail: message.slice("revision_rejected:".length),
        });
      }
      return reply.status(502).send({ error: "copilot_failed", hint: "The model did not answer. Try again in a moment." });
    }
  });

  /** Run pipeline + policy-governed autopilot once (manual approval while mode is "manual"). */
  app.post("/v1/agents/run", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const result = await runPipeline(db, workspaceId);
    const sender = env.resendApiKey ? resendSender(env.resendApiKey, env.emailFrom, env.emailReplyTo) : null;
    const autopilot = await runAutopilot(db, workspaceId, sender);
    const sentAnything = autopilot.stats.mode !== "manual";
    return reply.send({
      run: result.run,
      stats: { ...result.stats, autopilot: autopilot.stats },
      summary: sentAnything ? `${result.summary} ${autopilot.summary}` : result.summary,
      autopilot: { mode: autopilot.policy.mode, stats: autopilot.stats, summary: autopilot.summary },
    });
  });

  /** Read the workspace autopilot policy plus today's auto-send activity. */
  app.get("/v1/agents/autopilot", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const policy = await loadAutopilotPolicy(db, workspaceId);
    const now = new Date();
    const day = policyDayBounds(policy, now);
    const todayRows = await db.deskDraft.findMany({
      where: { workspaceId, autoSent: true, status: "sent", reviewedAt: { gte: day.start, lt: day.end } },
      select: { id: true, kind: true },
    });
    const sent = { new: 0, follow_up: 0, reply: 0 };
    for (const row of todayRows) {
      if (row.kind === "reply") sent.reply += 1;
      else if (row.kind === "follow_up") sent.follow_up += 1;
      else sent.new += 1;
    }
    const recent = await db.deskDraft.findMany({
      where: { workspaceId, autoSent: true },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: {
        id: true,
        leadId: true,
        kind: true,
        subject: true,
        status: true,
        deliveryStatus: true,
        reviewedAt: true,
        updatedAt: true,
        providerMessageId: true,
      },
    });
    const leadIds = [...new Set(recent.map((d) => d.leadId).filter((id): id is string => Boolean(id)))];
    const leads = leadIds.length
      ? await db.deskLead.findMany({ where: { workspaceId, id: { in: leadIds } }, select: { id: true, business: true } })
      : [];
    const names = new Map(leads.map((l) => [l.id, l.business]));
    return reply.send({
      policy,
      activity: {
        date: day.localDay,
        sentToday: sent,
        recentDrafts: recent.map((d) => ({
          ...d,
          business: d.leadId ? names.get(d.leadId) ?? null : null,
          reviewedAt: d.reviewedAt ? d.reviewedAt.toISOString() : null,
          updatedAt: d.updatedAt.toISOString(),
        })),
      },
    });
  });

  /** Save workspace autopilot policy (manual | canary | autopilot). */
  app.put("/v1/agents/autopilot", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const policy = await saveAutopilotPolicy(db, workspaceId, body);
    return reply.send({ policy });
  });

  app.get("/v1/agents/runs", async (req, reply) => {
    const workspaceId = workspaceOf(req, {});
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.agentRun.findMany({ where: { workspaceId }, orderBy: { startedAt: "desc" }, take: 20 });
    return reply.send({ runs: rows });
  });

  /** Record answers to qualification questions and queue the next one. */
  app.post("/v1/agents/leads/:id/qualify", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    const id = (req.params as { id?: string }).id ?? "";
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const lead = await db.deskLead.findFirst({ where: { id, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead not found" });

    const current = (lead.qualificationJson ?? {}) as Qualification;
    const answers = (typeof body.answers === "object" && body.answers !== null ? body.answers : {}) as Record<string, unknown>;
    const next: Qualification = { ...current };
    for (const [key, value] of Object.entries(answers)) {
      if (typeof value === "string" && value.trim()) next[key] = value.trim();
    }
    if (typeof body.message === "string" && body.message.trim()) {
      next.lastMessage = body.message.trim();
    }

    const merged = { ...lead, qualificationJson: next };
    const score = scoreLead(merged);
    const missing = missingFields({ qualificationJson: next });
    const stage = score >= 60 && missing.length === 0 ? "Call booked" : missing.length < (missingFields(lead).length) ? "Replied" : lead.stage;
    const qualification = appendStageHistory(next, String(lead.stage ?? ""), String(stage ?? ""));

    const updated = await db.deskLead.update({
      where: { id },
      data: { qualificationJson: qualification as never, score, stage },
    });

    let draft = null;
    const field = missing[0];
    const updatedEmailBlocked = ["bounced", "complained"].includes(String(updated.emailStatus ?? ""))
      || (updated.email ? await isEmailSuppressed(db, workspaceId, updated.email) : false);
    if (field && !updated.optOut && !updated.demoted && !updatedEmailBlocked && updated.email) {
      const channel = "email";
      const drafted = qualificationDraft({ business: updated.business, field, channel });
      const state = await loadConversationState(db, workspaceId, id);
      const existingOpen = await singleOpenEmailDraft(db, workspaceId, id);
      const draftData = {
        channel,
        subject: drafted.subject,
        body: drafted.body,
        agentId: "reception",
        kind: "reply",
        status: "pending",
        reviewedAt: null,
        threadId: state.lastInboundThreadId,
      };
      draft = existingOpen
        ? await db.deskDraft.update({ where: { id: existingOpen.id }, data: draftData })
        : await db.deskDraft.create({ data: { workspaceId, leadId: id, ...draftData } });
    }

    return reply.send({ lead: updated, missing: missing.map((f) => f.key), draft });
  });

  /**
   * Public capture for the marketing site. Authenticated by INTAKE_SECRET in
   * the x-intake-key header, never by a browser token.
   */
  app.post("/v1/agents/capture", async (req, reply) => {
    if (!env.intakeSecret || !env.intakeWorkspace) {
      return reply.status(404).send({ error: "not_found" });
    }
    const provided = req.headers["x-intake-key"];
    const key = Array.isArray(provided) ? provided[0] : provided;
    if (!key || !constantTimeEqual(key, env.intakeSecret)) {
      return reply.status(401).send({ error: "unauthorized" });
    }

    const body = bodyOf(req);
    const business = text(body.business) || text(body.name) || "Website enquiry";
    const email = text(body.email);
    const phone = text(body.phone);
    const message = text(body.message);
    if (!email && !phone) return reply.status(400).send({ error: "email or phone required" });

    const qualification: Qualification = {};
    if (message) qualification.pain = message;
    if (text(body.need)) qualification.need = text(body.need);
    if (text(body.timeline)) qualification.timeline = text(body.timeline);
    if (text(body.area)) qualification.location = text(body.area);
    if (text(body.contactName)) qualification.contactName = text(body.contactName);

    const lead = await db.deskLead.create({
      data: {
        workspaceId: env.intakeWorkspace,
        business,
        category: text(body.category) || null,
        area: text(body.area) || null,
        source: "Website intake",
        stage: "New",
        contactName: text(body.contactName) || null,
        email: email || null,
        phone: phone || null,
        website: text(body.website) || null,
        notes: message || null,
        ownerAgent: "reception",
        qualificationJson: qualification as never,
        score: scoreLead({ qualificationJson: qualification, email: email || null, phone: phone || null }),
      },
    });

    const channel = channelFor(lead);
    const thread = await db.deskThread.create({
      data: { workspaceId: env.intakeWorkspace, leadId: lead.id, channel, subject: "Website enquiry", status: "needs_reply" },
    });
    if (message) {
      await db.deskMessage.create({
        data: { threadId: thread.id, direction: "inbound", channel, body: message, agentId: "reception" },
      });
    }

    // First reception draft asks the next missing question. It waits for approval.
    const field = missingFields(lead)[0];
    let draft = null;
    if (field && !lead.optOut && lead.email) {
      const drafted = qualificationDraft({ business: lead.business, field, channel: "email" });
      draft = await db.deskDraft.create({
        data: {
          workspaceId: env.intakeWorkspace,
          leadId: lead.id,
          threadId: thread.id,
          channel: "email",
          subject: drafted.subject,
          body: drafted.body,
          agentId: "reception",
          kind: "reply",
          status: "pending",
        },
      });
    }

    await db.agentRun.create({
      data: {
        workspaceId: env.intakeWorkspace,
        verticalId: "desk",
        agentId: "reception",
        status: "done",
        inputJson: { kind: "capture", leadId: lead.id },
        outputJson: { summary: `Captured enquiry from ${business} via website intake.` },
        completedAt: new Date(),
      },
    });

    return reply.status(201).send({ lead, thread, draft });
  });
}
