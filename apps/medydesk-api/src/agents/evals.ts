/**
 * Deterministic reasoning/copy evaluation harness.
 *
 * Runs the same pure rules used in production (grounded templates, price &
 * claim validators, critic/QA gate, reply classifier, offer gate, relationship
 * memory and research dossier citations) over a fixed scenario set. It needs
 * no model key and no database, so it can run in CI and be shown in the app as
 * a continuous quality check. Live model output is still validated by the same
 * deterministic rules before any send.
 */
import { classifyReply } from "./conversation.js";
import { reviewDraft } from "./critic.js";
import { buildResearchDossier } from "./dossier.js";
import { followUpTemplate, shouldOfferFreeConcept, validateOutreach, channelMessageTemplate, type OutreachInput } from "./outreach.js";
import { buildRelationshipMemory } from "./relationshipMemory.js";

export interface EvalCaseResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

export interface EvalSummary {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  generatedAt: string;
  cases: EvalCaseResult[];
}

function baseInput(overrides: Partial<OutreachInput> = {}): OutreachInput {
  return {
    business: "Vimak Dental Centre",
    contactName: "Dr. Wanjiku",
    category: "Dental",
    area: "Westlands",
    website: null,
    evidence: ["No live website found for Vimak Dental Centre."],
    findings: [{ code: "no_website", title: "No website found yet", plainImpact: "Customers searching for the business cannot find a website that turns interest into enquiries or sales." }],
    offer: "website",
    channel: "email",
    persona: { type: "non_technical", confidence: 0.82, signals: ["owner"], label: "Owner / operator" },
    company: {
      name: "MEDYSPACE",
      description: "A technology company that builds websites that turn visits into enquiries.",
      offers: ["Free homepage concept", "Landing Page", "Presence Starter"],
      website: "https://medyspace.co.ke",
      signature: "Medy\nMEDYSPACE\nmedyspace.co.ke",
    },
    facts: [
      { kind: "fact", title: "What the company does", body: "MEDYSPACE builds websites that turn visitors into enquiries." },
      { kind: "rule", title: "Rates", body: "Landing Page from KES 30,000; final pricing depends on scope." },
    ],
    opportunityScore: 92,
    websiteScore: null,
    accountTier: "core",
    ...overrides,
  };
}

export function runAgentEvals(now = new Date()): EvalSummary {
  const cases: EvalCaseResult[] = [];
  const record = (id: string, name: string, passed: boolean, detail: string) => {
    cases.push({ id, name, passed, detail });
  };

  // 1. Cold template passes truth rules + critic for a non-technical owner.
  {
    const input = baseInput();
    const draft = followUpTemplate({ ...input, step: 0 });
    const problem = validateOutreach(draft.subject, draft.body, input);
    const review = reviewDraft({ subject: draft.subject, body: draft.body, channel: "email", kind: "follow_up", input });
    record("cold_template", "Grounded cold/follow-up template passes validators and critic", problem == null && review.ok, problem ? `validator: ${problem}` : review.summary);
  }

  // 2. Price in first touch is rejected.
  {
    const input = baseInput();
    const body = "Hi Vimak Dental Centre team,\n\nWe can build a Landing Page from KES 30,000 for Vimak Dental Centre. Would that help?\n\nIf this isn't relevant, reply \"no\" and I won't follow up.\n\nMedy";
    const problem = validateOutreach("A website for Vimak Dental Centre", body, input);
    const review = reviewDraft({ subject: "A website for Vimak Dental Centre", body, channel: "email", kind: "new", input });
    record("price_guard", "Price in first touch is blocked", problem === "price_in_first_touch" && !review.ok, problem ?? "not blocked");
  }

  // 3. Risky claims are blocked.
  {
    const input = baseInput();
    const body = "Hi Vimak Dental Centre team,\n\nWe guarantee more patients for Vimak Dental Centre with our award-winning websites. Would a short call help?\n\nIf this isn't relevant, reply \"no\" and I won't follow up.\n\nMedy";
    const problem = validateOutreach("Grow Vimak Dental Centre", body, input);
    record("claim_guard", "Guarantees/awards are blocked", Boolean(problem?.startsWith("risky_claim")), problem ?? "not blocked");
  }

  // 4. Opt-out safety.
  {
    const body = "Hi Vimak Dental Centre team,\n\nI could not find a live website for Vimak Dental Centre. We can help with a simple site. Would a short outline help?\n\nMedy";
    const problem = validateOutreach("A website for Vimak Dental Centre", body, baseInput());
    record("opt_out_guard", "Missing opt-out is blocked", problem == "missing_opt_out", problem ?? "not blocked");
  }

  // 5. Reply classifier handles opt-out, escalation, booking and automated mail.
  {
    const optOut = classifyReply("Please unsubscribe me from this list");
    const legal = classifyReply("Our lawyer will review any contract");
    const booking = classifyReply("Can we book a call next week?");
    const auto = classifyReply("Thank you for contacting us. Your reference number for this matter is 44127.");
    const passed = optOut.suppress && legal.escalate && legal.reason === "legal" && booking.reason === "booking" && auto.automated === true;
    record("reply_classifier", "Reply classifier catches opt-out, escalation, booking and auto-replies", passed, `optOut=${optOut.intent}, legal=${legal.intent}, booking=${booking.reason}, auto=${Boolean(auto.automated)}`);
  }

  // 6. Free homepage concept gating.
  {
    const core = shouldOfferFreeConcept(baseInput());
    const enterprise = shouldOfferFreeConcept(baseInput({ accountTier: "enterprise", opportunityScore: 96 }));
    const small = shouldOfferFreeConcept(baseInput({ accountTier: "small" }));
    record("offer_gate", "Free concept only for eligible core/high-ticket leads", core && !enterprise && !small, `core=${core}, enterprise=${enterprise}, small=${small}`);
  }

  // 7. Manual-assist channel copy passes the same truth & critic gate.
  {
    const input = baseInput();
    const draft = channelMessageTemplate({ ...input, channel: "whatsapp" }, "whatsapp");
    const review = reviewDraft({ subject: draft.subject, body: draft.body, channel: "whatsapp", kind: "new", input });
    record("channel_copy", "WhatsApp/LinkedIn manual-assist copy passes truth gate", review.ok, review.summary);
  }

  // 8. Research dossier carries citations and explicit gaps.
  {
    const dossier = buildResearchDossier({
      lead: {
        id: "lead_eval",
        business: "Vimak Dental Centre",
        category: "Dental",
        area: "Westlands",
        website: "https://vimakdental.co.ke",
        email: "hello@vimakdental.co.ke",
        stage: "New",
        qualificationJson: {
          recon: {
            opportunity: 91,
            gap: 70,
            confidence: 60,
            contactQuality: 70,
            accountTier: "core",
            evidenceClaims: ["No mobile viewport meta tag found on the homepage."],
            findings: [{ code: "not_mobile_friendly", title: "Hard to use on phones", plainImpact: "The site is hard to use on a phone.", sourceUrl: "https://vimakdental.co.ke" }],
            promotedAt: "2026-12-20T09:00:00.000Z",
          },
        },
      },
      now,
    });
    const passed = dossier.citations.length >= 2 && dossier.evidence.length >= 1 && dossier.gaps.length >= 1 && dossier.citations.some((c) => c.kind === "recon_finding");
    record("dossier_citations", "Research dossier includes citations and explicit gaps", passed, `${dossier.citations.length} citations, ${dossier.gaps.length} gaps`);
  }

  // 9. Relationship memory summarises history and excludes automated ack intent.
  {
    const memory = buildRelationshipMemory({
      lead: {
        id: "lead_eval",
        business: "Vimak Dental Centre",
        stage: "Replied",
        qualificationJson: { need: "more patient bookings", timeline: "next month", stageHistory: [{ from: "Contacted", to: "Replied", at: "2026-12-20T10:00:00.000Z" }] },
      },
      messages: [
        { id: "m1", direction: "outbound", channel: "email", body: "Hi, a quick idea for Vimak Dental Centre.", sentAt: "2026-12-19T09:00:00.000Z" },
        { id: "m2", direction: "inbound", channel: "email", body: "Thank you for contacting us. Your reference number for this matter is 44127.", sentAt: "2026-12-19T09:01:00.000Z", isAutomated: true },
        { id: "m3", direction: "inbound", channel: "email", body: "Yes, interested - can you share more details?", sentAt: "2026-12-20T09:00:00.000Z" },
      ],
      now,
    });
    const passed = memory.counts.inbound === 1 && memory.lastIntent?.intent === "positive" && memory.known.need === "more patient bookings" && memory.timeline.some((event) => event.kind === "stage");
    record("relationship_memory", "Relationship memory keeps human replies, qualification and stage history", passed, memory.summary);
  }

  const passed = cases.filter((item) => item.passed).length;
  return {
    total: cases.length,
    passed,
    failed: cases.length - passed,
    passRate: cases.length ? Math.round((passed / cases.length) * 1000) / 10 : 0,
    generatedAt: now.toISOString(),
    cases,
  };
}
