/**
 * Resend email events: outbound delivery tracking + inbound email intake.
 *
 * Authenticated by the Resend/Svix webhook signature (`RESEND_WEBHOOK_SECRET`),
 * never by a Desk session. Dormant (404) until the secret is configured.
 *
 * Outbound: email.sent/delivered/delayed/bounced/complained/failed/suppressed
 * update the DeskDraft delivery status. Bounce/complaint flags the lead and
 * stops further email drafts; a complaint also sets optOut.
 *
 * Inbound: email.received creates or reuses a lead, appends the message to an
 * email thread and drafts a reply for human approval. Nothing is sent here.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { logger } from "@app/observability";
import { env } from "../env.js";
import { verifySvixSignature } from "../integrations/svix.js";
import { missingFields, scoreLead, type Qualification, type SenderIdentity } from "../agents/pipeline.js";
import { detectPersona } from "../agents/persona.js";
import { loadProfile } from "../agents/profile.js";
import { isEmailSuppressed, suppressEmail } from "../agents/suppression.js";
import { classifyReply, draftConversationReply } from "../agents/conversation.js";
import { detectAutomatedEmail } from "../agents/automatedEmail.js";
import { loadConversationHistory } from "../agents/lifecycle.js";

const log = logger({ svc: "email-events" });

const DELIVERY_EVENTS: Record<string, string> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delayed",
  "email.complained": "complained",
  "email.bounced": "bounced",
  "email.failed": "failed",
  "email.suppressed": "suppressed",
};

const BLOCKING_STATUSES = new Set(["bounced", "complained", "failed", "suppressed"]);

interface ResendEvent {
  type?: string;
  data?: Record<string, unknown>;
}

function headerOf(req: FastifyRequest, name: string): string {
  const value = req.headers[name];
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseAddress(input: string): { email: string; name: string } {
  const raw = input.trim();
  const angle = raw.match(/^(.*)<([^>]+)>$/);
  const email = (angle ? (angle[2] ?? "") : raw).trim().toLowerCase();
  const quotedName = (angle ? (angle[1] ?? "") : "").trim().replace(/^"|"$/g, "");
  const name = quotedName || (email.includes("@") ? (email.split("@")[0] ?? "") : "");
  return { email, name };
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function fetchReceivedEmail(input: {
  emailId: string;
  apiKey: string;
}): Promise<{ text: string; subject: string; headers: unknown }> {
  if (!input.apiKey) throw new Error("resend_key_missing");
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(input.emailId)}`, {
    headers: { authorization: `Bearer ${input.apiKey}` },
  });
  const body = (await res.json().catch(() => null)) as
    | { text?: string | null; html?: string | null; subject?: string | null; headers?: unknown; message?: string; name?: string }
    | null;
  if (!res.ok) {
    const detail = body?.message ?? body?.name ?? "";
    throw new Error(`retrieve_received_${res.status}${detail ? `: ${detail}` : ""}`);
  }
  if (!body) throw new Error("retrieve_received_empty");
  const rawText = (body.text ?? "").trim();
  const textBody = rawText || stripHtml(body.html ?? "");
  return { text: textBody, subject: (body.subject ?? "").trim(), headers: body.headers ?? null };
}

async function handleDeliveryEvent(
  db: PrismaClient,
  type: string,
  data: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const deliveryStatus = DELIVERY_EVENTS[type];
  const emailId = text(data.email_id) || text(data.id);
  if (!deliveryStatus || !emailId) return { ignored: true };

  const draft = await db.deskDraft.findFirst({ where: { providerMessageId: emailId } });
  if (!draft) return { matched: false };

  await db.deskDraft.update({ where: { id: draft.id }, data: { deliveryStatus } });

  if (BLOCKING_STATUSES.has(deliveryStatus)) {
    const lead = draft.leadId ? await db.deskLead.findFirst({ where: { id: draft.leadId } }) : null;
    if (lead?.email) {
      // Workspace-wide suppression: every lead with this address is blocked
      // from further drafting/sending and all open email drafts are rejected.
      await suppressEmail(db, {
        workspaceId: draft.workspaceId,
        email: lead.email,
        reason: deliveryStatus as "bounced" | "complained" | "failed" | "suppressed",
        providerMessageId: emailId,
      });
    } else if (draft.leadId) {
      await db.deskLead.update({
        where: { id: draft.leadId },
        data: { emailStatus: deliveryStatus === "complained" ? "complained" : "bounced", ...(deliveryStatus === "complained" ? { optOut: true } : {}) },
      });
      await db.deskDraft.updateMany({
        where: {
          workspaceId: draft.workspaceId,
          leadId: draft.leadId,
          channel: "email",
          status: { in: ["pending", "approved"] },
        },
        data: { status: "rejected" },
      });
    }
  }

  return { matched: true, deliveryStatus };
}

async function handleReceivedEvent(
  db: PrismaClient,
  data: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const workspaceId = env.intakeWorkspace || env.telegramWorkspace;
  if (!workspaceId) throw new Error("no_workspace_configured");

  const emailId = text(data.email_id) || text(data.id);
  if (!emailId) return { ignored: "missing_email_id" };

  // Idempotency: webhooks are retried. One Resend email id = one message.
  const existing = await db.deskMessage.findUnique({ where: { providerMessageId: emailId } });
  if (existing) return { duplicate: true, threadId: existing.threadId };

  const from = parseAddress(text(data.from));
  if (!from.email || !from.email.includes("@")) return { ignored: "invalid_sender" };

  // Loop guard: never intake or auto-reply to mail from our own sending domain.
  const sendingDomain = parseAddress(env.emailFrom).email.split("@")[1] ?? "";
  if (sendingDomain && from.email.endsWith(`@${sendingDomain}`)) {
    return { ignored: "self_domain" };
  }

  const retrieved = await fetchReceivedEmail({ emailId, apiKey: env.resendApiKey });

  const subject = text(data.subject) || retrieved.subject || "(no subject)";
  const body = (retrieved.text.trim() || "(empty message)").slice(0, 12_000);
  const now = new Date();
  // Read the sender's technical fluency from the reply so later drafts adapt:
  // owners get plain language, technical contacts can get specifics.
  const persona = detectPersona({ text: `${subject}\n${body}`, email: from.email, source: "Email inbound" });
  const automated = detectAutomatedEmail({
    fromEmail: from.email,
    subject,
    body,
    headers: retrieved.headers ?? data.headers ?? null,
  });
  const replyClass = classifyReply(body);

  let lead = await db.deskLead.findFirst({
    where: { workspaceId, email: { equals: from.email, mode: "insensitive" } },
  });

  // Automated acknowledgements (support-desk ticket replies, out-of-office,
  // bounces, bulk mail) are NOT human replies. Keep them visible in the Inbox
  // label-only, but never mark the lead Replied, overwrite memory, reject
  // scheduled drafts or generate a reply.
  if (automated.automated) {
    if (!lead) {
      await db.agentRun.create({
        data: {
          workspaceId, verticalId: "desk", agentId: "reception", status: "done",
          inputJson: { kind: "email.received", emailId, from: from.email, subject } as never,
          outputJson: { summary: `Ignored automated email from ${from.email} (${automated.kind ?? "auto"}): no matching lead.`, automated: true, kind: automated.kind, reason: automated.reason } as never,
          completedAt: now,
        },
      });
      return { ignored: "automated_email_without_lead", automated: true, kind: automated.kind, reason: automated.reason };
    }
    let thread = await db.deskThread.findFirst({
      where: { workspaceId, leadId: lead.id, channel: "email" },
      orderBy: { lastActivityAt: "desc" },
    });
    if (!thread) {
      thread = await db.deskThread.create({
        data: { workspaceId, leadId: lead.id, channel: "email", subject, status: "open" },
      });
    }
    const message = await db.deskMessage.create({
      data: {
        threadId: thread.id, direction: "inbound", channel: "email", body,
        agentId: "reception", providerMessageId: emailId, sentAt: now,
        isAutomated: true, automationKind: automated.kind, automationReason: automated.reason,
      },
    });
    await db.deskThread.update({
      where: { id: thread.id },
      data: { lastActivityAt: now, ...(thread.subject ? {} : { subject }) },
    });
    await db.agentRun.create({
      data: {
        workspaceId, verticalId: "desk", agentId: "reception", status: "done",
        inputJson: { kind: "email.received", emailId, leadId: lead.id, threadId: thread.id, from: from.email, automated: true } as never,
        outputJson: {
          summary: `Automated email from ${from.email} recorded (${automated.kind ?? "auto"}) — excluded from conversation state; no reply drafted.`,
          automated: true, kind: automated.kind, reason: automated.reason, signals: automated.signals, draftId: null,
        } as never,
        completedAt: now,
      },
    });
    return { leadId: lead.id, threadId: thread.id, messageId: message.id, draftId: null, automated: true, kind: automated.kind, reason: automated.reason };
  }

  if (!lead) {
    const qualification: Qualification = {
      pain: body.slice(0, 500),
      lastMessage: body.slice(0, 500),
      persona,
    };
    const business = from.name || from.email.split("@")[0] || "Email enquiry";
    lead = await db.deskLead.create({
      data: {
        workspaceId,
        business,
        source: "Email inbound",
        stage: replyClass.stop ? "Lost" : "Replied",
        contactName: from.name || null,
        email: from.email,
        optOut: replyClass.suppress,
        escalated: replyClass.escalate,
        escalationReason: replyClass.escalate ? replyClass.reason ?? "needs_human" : null,
        ownerAgent: "reception",
        qualificationJson: qualification as never,
        score: scoreLead({ qualificationJson: qualification, email: from.email, stage: "Replied" }),
        lastContactAt: now,
      },
    });
  } else {
    const current = (lead.qualificationJson ?? {}) as Qualification;
    const qualification: Qualification = {
      ...current,
      pain: text(current.pain) ? current.pain : body.slice(0, 500),
      lastMessage: body.slice(0, 500),
      persona,
    };
    const stage = replyClass.stop
      ? "Lost"
      : ["Won", "Call booked"].includes(lead.stage)
        ? lead.stage
        : "Replied";
    lead = await db.deskLead.update({
      where: { id: lead.id },
      data: {
        qualificationJson: qualification as never,
        stage,
        lastContactAt: now,
        emailStatus: null,
        ...(replyClass.suppress
          ? { optOut: true, escalated: false, escalationReason: null }
          : replyClass.escalate
            ? { escalated: true, escalationReason: replyClass.reason ?? "needs_human" }
            : {}),
        score: scoreLead({ ...lead, qualificationJson: qualification, stage, email: lead.email ?? from.email }),
      },
    });
  }

  let thread = await db.deskThread.findFirst({
    where: { workspaceId, leadId: lead.id, channel: "email" },
    orderBy: { lastActivityAt: "desc" },
  });
  if (!thread) {
    thread = await db.deskThread.create({
      data: { workspaceId, leadId: lead.id, channel: "email", subject, status: "needs_reply" },
    });
  }

  const message = await db.deskMessage.create({
    data: {
      threadId: thread.id,
      direction: "inbound",
      channel: "email",
      body,
      agentId: "reception",
      providerMessageId: emailId,
      sentAt: now,
    },
  });

  await db.deskThread.update({
    where: { id: thread.id },
    data: {
      status: "needs_reply",
      lastActivityAt: now,
      ...(thread.subject ? {} : { subject }),
    },
  });

  // A reply supersedes any draft written before it: reject stale open drafts
  // and answer in-thread instead. Never send the older cold/follow-up copy.
  await db.deskDraft.updateMany({
    where: {
      workspaceId,
      leadId: lead.id,
      channel: "email",
      status: { in: ["pending", "approved"] },
    },
    data: { status: "rejected" },
  });

  let draft: { id: string } | null = null;
  const suppressed = lead.email ? await isEmailSuppressed(db, workspaceId, lead.email) : false;
  if (!lead.optOut && !lead.demoted && !suppressed && lead.emailStatus !== "bounced" && lead.emailStatus !== "complained" && !replyClass.stop && !replyClass.suppress) {
    const field = missingFields(lead)[0] ?? null;
    const profile = await loadProfile(db, workspaceId);
    const facts = await db.workspaceFact.findMany({ where: { workspaceId, active: true }, orderBy: [{ kind: "asc" }, { title: "asc" }], take: 40 });
    const qualification = (lead.qualificationJson ?? {}) as Qualification;
    const recon = (typeof qualification.recon === "object" && qualification.recon !== null ? qualification.recon : {}) as Record<string, unknown>;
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
    const history = await loadConversationHistory(db, workspaceId, lead.id, { limit: 10 });
    const reply = await draftConversationReply({
      business: lead.business,
      contactName: lead.contactName ?? null,
      category: lead.category ?? null,
      area: lead.area ?? null,
      website: lead.website ?? null,
      inboundSubject: subject,
      inboundBody: body,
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
      evidence: Array.isArray(recon.evidenceClaims) ? recon.evidenceClaims.filter((c): c is string => typeof c === "string").slice(0, 8) : [],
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
    draft = await db.deskDraft.create({
      data: {
        workspaceId,
        leadId: lead.id,
        threadId: thread.id,
        channel: "email",
        subject: reply.subject,
        body: reply.body,
        agentId: "reception",
        kind: "reply",
        status: "pending",
      },
    });
  }

  await db.agentRun.create({
    data: {
      workspaceId,
      verticalId: "desk",
      agentId: "reception",
      status: "done",
      inputJson: { kind: "email.received", emailId, leadId: lead.id, threadId: thread.id, from: from.email },
      outputJson: {
        summary: `Inbound email from ${from.email}: ${subject}`,
        draftId: draft?.id ?? null,
      },
      completedAt: now,
    },
  });

  return { leadId: lead.id, threadId: thread.id, messageId: message.id, draftId: draft?.id ?? null };
}

export function emailEventsRoutes(app: FastifyInstance, db: PrismaClient): void {
  app.post("/v1/integrations/email/events", async (req, reply) => {
    if (!env.resendWebhookSecret) return reply.status(404).send({ error: "not_found" });

    const rawBody = (req as FastifyRequest & { rawBody?: string }).rawBody ?? "";
    const verified = verifySvixSignature({
      secret: env.resendWebhookSecret,
      id: headerOf(req, "svix-id"),
      timestamp: headerOf(req, "svix-timestamp"),
      signature: headerOf(req, "svix-signature"),
      rawBody,
    });
    if (!verified) {
      return reply.status(401).send({ error: "invalid_signature" });
    }

    const event = (req.body ?? {}) as ResendEvent;
    const type = text(event.type);
    const data = (typeof event.data === "object" && event.data !== null ? event.data : {}) as Record<string, unknown>;
    if (!type) return reply.status(400).send({ error: "missing_event_type" });

    try {
      if (type in DELIVERY_EVENTS) {
        const result = await handleDeliveryEvent(db, type, data);
        return reply.send({ received: true, type, ...result });
      }
      if (type === "email.received") {
        const result = await handleReceivedEvent(db, data);
        return reply.send({ received: true, type, ...result });
      }
      return reply.send({ received: true, type, ignored: "unhandled_event" });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.error("email event failed", { type, message });
      return reply.status(502).send({ error: "event_processing_failed", message });
    }
  });
}
