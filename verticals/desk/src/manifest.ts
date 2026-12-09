import type { VerticalManifest } from "@app/contracts";

/**
 * MEDYSPACE Desk.
 *
 * A digital front office: outbound (Reach), follow-up, reception and a
 * supervisor that keeps every message in the MEDYSPACE voice.
 *
 * Brand-neutral id stays "desk"; the display name is user-facing.
 */
export const deskManifest: VerticalManifest = {
  id: "desk",
  version: "0.1.0",
  displayName: "Desk",
  requiredCapabilities: ["chat", "structured_output", "streaming"],
  requiredPermissions: ["gmail.read", "gmail.send", "calendar.read", "crm.write"],
  routes: [
    { method: "GET", path: "/health", handlerId: "desk.health" },
    { method: "GET", path: "/leads", handlerId: "desk.leads.list" },
    { method: "POST", path: "/leads", handlerId: "desk.leads.create" },
    { method: "PATCH", path: "/leads/:id", handlerId: "desk.leads.update" },
    { method: "GET", path: "/threads", handlerId: "desk.threads.list" },
    { method: "POST", path: "/threads", handlerId: "desk.threads.create" },
    { method: "GET", path: "/threads/:id/messages", handlerId: "desk.threads.messages" },
    { method: "POST", path: "/threads/:id/messages", handlerId: "desk.threads.message.create" },
    { method: "GET", path: "/drafts", handlerId: "desk.drafts.list" },
    { method: "POST", path: "/drafts", handlerId: "desk.drafts.create" },
    { method: "PATCH", path: "/drafts/:id", handlerId: "desk.drafts.update" },
    { method: "POST", path: "/drafts/:id/send", handlerId: "desk.drafts.send" },
    { method: "GET", path: "/campaigns", handlerId: "desk.campaigns.list" },
    { method: "POST", path: "/campaigns", handlerId: "desk.campaigns.create" },
  ],
  tools: [
    {
      id: "desk.lead.create",
      description: "Add a researched business to the Desk pipeline.",
      inputSchema: {
        type: "object",
        properties: {
          business: { type: "string" },
          category: { type: "string" },
          area: { type: "string" },
          source: { type: "string" },
          email: { type: "string" },
          phone: { type: "string" },
          website: { type: "string" },
        },
        required: ["business"],
      },
      risk: "read",
    },
    {
      id: "desk.draft.create",
      description: "Draft a human-sounding outbound message for human review.",
      inputSchema: {
        type: "object",
        properties: {
          leadId: { type: "string" },
          channel: { type: "string", enum: ["email", "whatsapp", "linkedin", "instagram", "phone"] },
          subject: { type: "string" },
          body: { type: "string" },
          agentId: { type: "string", enum: ["reach", "follow-up", "reception", "supervisor"] },
        },
        required: ["channel", "body"],
      },
      risk: "read",
    },
    {
      id: "desk.draft.send",
      description: "Send an approved draft through a connected channel.",
      inputSchema: {
        type: "object",
        properties: { draftId: { type: "string" } },
        required: ["draftId"],
      },
      risk: "external_write",
    },
  ],
  retentionDefaults: "retain_30d",
  overlay: { mode: "none" },
};
