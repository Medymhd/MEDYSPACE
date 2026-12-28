import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { buildLeadContext } from "../agents/leadContext.js";
import { channelMessageTemplate } from "../agents/outreach.js";
import { channelActionLink, isManualChannel } from "../agents/channels.js";
import { reviewDraft } from "../agents/critic.js";

type Json = Record<string, unknown>;

const MANUAL_DRAFT_CHANNELS = new Set(["whatsapp", "linkedin"]);

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}

function workspaceOf(req: FastifyRequest, body: Json): string {
  const query = (req.query ?? {}) as Json;
  if (typeof query.workspaceId === "string" && query.workspaceId.trim()) return query.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}

export function channelRoutes(app: FastifyInstance, db: PrismaClient): void {
  /**
   * Draft a grounded manual-assist message for WhatsApp or LinkedIn.
   * Never sends: it creates a pending draft with a deep link the owner opens
   * and sends themselves, then marks sent in Approvals.
   */
  app.post("/v1/agents/leads/:id/channel-draft", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const leadId = String((req.params as { id?: string }).id ?? "");
    const channel = String(body.channel ?? "").trim().toLowerCase();
    if (!MANUAL_DRAFT_CHANNELS.has(channel)) {
      return reply.status(400).send({ error: "invalid_channel", hint: "Choose whatsapp or linkedin for manual-assist drafting." });
    }
    const lead = await db.deskLead.findFirst({ where: { id: leadId, workspaceId } });
    if (!lead) return reply.status(404).send({ error: "lead_not_found" });
    if (lead.optOut === true) return reply.status(409).send({ error: "lead_opted_out", hint: "This lead opted out; no outreach can be drafted." });
    if (lead.demoted === true) {
      return reply.status(409).send({ error: "lead_demoted", hint: "This lead is demoted from target accounts. Restore target status first." });
    }
    if (channel === "whatsapp" && !String(lead.phone ?? "").trim()) {
      return reply.status(409).send({ error: "no_phone", hint: "Add a phone / WhatsApp number to this lead before drafting a WhatsApp message." });
    }

    const ctx = await buildLeadContext(db, workspaceId, lead);
    const priorSent = await db.deskDraft.findFirst({
      where: { workspaceId, leadId: lead.id, status: "sent" },
      orderBy: { reviewedAt: "desc" },
      select: { id: true, kind: true, channel: true },
    });
    const followUp = Boolean(priorSent) || !["New", ""].includes(String(lead.stage ?? "New"));
    const template = channelMessageTemplate({ ...ctx.input, channel }, channel, { followUp });
    const review = reviewDraft({
      subject: template.subject,
      body: template.body,
      channel,
      kind: followUp ? "follow_up" : "new",
      input: ctx.input,
    });
    if (!review.ok) {
      return reply.status(422).send({
        error: "qa_blocked",
        hint: "The generated message did not pass the truth/language checks. Update the business profile or lead evidence and try again.",
        review,
      });
    }

    const existing = await db.deskDraft.findFirst({
      where: { workspaceId, leadId: lead.id, channel, status: { in: ["pending", "approved"] } },
      orderBy: { createdAt: "desc" },
    });
    const kind = followUp ? "follow_up" : "new";
    const draft = existing
      ? await db.deskDraft.update({
          where: { id: existing.id },
          data: {
            subject: template.subject,
            body: template.body,
            agentId: "reach",
            kind,
            status: "pending",
            reviewedAt: null,
            reviewedBy: null,
          },
        })
      : await db.deskDraft.create({
          data: {
            workspaceId,
            leadId: lead.id,
            channel,
            subject: template.subject,
            body: template.body,
            agentId: "reach",
            kind,
            status: "pending",
          },
        });
    const actionUrl = channelActionLink({
      channel,
      phone: lead.phone,
      business: lead.business,
      contactName: lead.contactName,
      qualificationJson: lead.qualificationJson,
      body: template.body,
    });
    return reply.status(existing ? 200 : 201).send({
      draft,
      channel,
      provider: "template",
      model: "channel-template",
      actionUrl,
      manual: isManualChannel(channel),
      review,
      updatedExisting: Boolean(existing),
    });
  });
}
