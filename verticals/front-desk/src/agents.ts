/**
 * The Front Desk team.
 *
 * These are roles, not fake people. Each role has an objective, channels, a
 * cadence and guardrails. The orchestrator and supervisor use this registry.
 */
export type FrontDeskAgentId = "reach" | "follow-up" | "reception" | "supervisor";

export interface FrontDeskAgent {
  id: FrontDeskAgentId;
  name: string;
  role: string;
  objective: string;
  channels: Array<"email" | "whatsapp" | "linkedin" | "internal">;
  cadenceDays?: number[];
  guardrails: string[];
}

export const frontDeskAgents: FrontDeskAgent[] = [
  {
    id: "reach",
    name: "Reach",
    role: "Business development",
    objective: "Find fitting businesses, research them and open the conversation.",
    channels: ["email", "linkedin"],
    guardrails: [
      "One specific observation per message",
      "One ask per message",
      "No invented claims or urgency",
      "Stop on opt-out",
    ],
  },
  {
    id: "follow-up",
    name: "Follow-up",
    role: "Follow-up clerk",
    objective: "Chase unanswered threads with a new reason, then close the loop.",
    channels: ["email", "whatsapp"],
    cadenceDays: [3, 7, 14],
    guardrails: [
      "Never repeat the same message",
      "Add a new reason to reply",
      "Stop after the final touch",
      "Honour opt-outs immediately",
    ],
  },
  {
    id: "reception",
    name: "Reception",
    role: "Front desk",
    objective: "Answer inbound enquiries, qualify, answer FAQs and book calls.",
    channels: ["email", "whatsapp"],
    guardrails: [
      "Answer only from approved facts",
      "Escalate pricing and negotiation to a human",
      "Offer a human on request",
      "Log consent and next step",
    ],
  },
  {
    id: "supervisor",
    name: "Supervisor",
    role: "Quality and tone",
    objective: "Review every draft for facts, tone, length, claims and AI tells.",
    channels: ["internal"],
    guardrails: [
      "Block unprovable claims",
      "Block banned phrases",
      "Require one clear ask",
      "Escalate anything emotional to a human",
    ],
  },
];
