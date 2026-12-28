import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { APP_NAME } from "brand";
import Onboarding from "./Onboarding";
import {
  apiEnabled,
  apiUrl,
  approveConceptProject,
  checkApiReady,
  approveSocialPost,
  clearSession,
  createSocialAccount,
  createSocialPost,
  crawlModelWeights,
  createMemoryFact,
  deleteDraft,
  deleteMemoryFact,
  draftLeadEmail,
  draftProfileFromWebsite,
  draftSocialPost,
  findProspects,
  getDeskAnalytics,
  getSendingIdentity,
  saveSendingIdentity,
  generateConceptProject,
  chatWithConceptProject,
  conceptExportUrl,
  updateConceptAsset,
  draftLeadChannel,
  markDraftSent,
  getLeadDossier,
  reviewDraftWithCritic,
  searchMemory,
  getDiscoveryQueue,
  enqueueDiscovery,
  cancelDiscoveryJob,
  runQualityEvals,
  generateContract,
  generateQuotation,
  getClosing,
  saveClosing,
  confirmClosingScope,
  issueClosingPortal,
  closingDocumentUrl,
  sendClosingEmail,
  setClosingStatus,
  getAutopilot,
  getBusinessProfile,
  getConceptModels,
  getConceptSystem,
  getModelIntelligenceOverview,
  getReconQueue,
  getToken,
  reviseDraftWithCopilot,
  listDrafts,
  listLeads,
  listMemoryFacts,
  listMemoryNotes,
  listAgentRuns,
  listConceptProjects,
  listReconCards,
  listPlaybookTemplates,
  listPlaybooks,
  saveBusinessProfile,
  usePlaybookTemplate,
  activatePlaybook,
  listSocialAccounts,
  listSocialPosts,
  listThreadMessages,
  listThreads,
  promoteReconCard,
  publishSocialPost,
  qualifyLead,
  runHeartbeat,
  runAgentPipeline,
  runModelDiscovery,
  listProviderConnections,
  saveProviderConnection,
  testProviderConnection,
  deleteProviderConnection,
  saveAutopilot,
  saveConceptModelScores,
  seedMemory,
  selectBestFreeModel,
  sendDraft,
  signIn,
  submitSocialPost,
  updateDraft,
  conceptAssetUrl,
  conceptPreviewUrl,
  conceptRevisionPreviewUrl,
  issueConceptShareLink,
  revokeConceptShareLink,
  listConceptRevisions,
  reviseConceptProject,
  restoreConceptRevision,
  deleteConceptAsset,
  listConceptAssets,
  uploadConceptAsset,
  updateLead,
  type AgentRun,
  type AutopilotActivity,
  type AutopilotPolicy,
  type BusinessProfile,
  type ClosingWorkflow,
  type ConceptAsset,
  type ConceptChatResult,
  type ConceptConversationMessage,
  type ConceptModelScore,
  type ConceptModelsInfo,
  type ConceptProject,
  type ConceptRevision,
  type ConceptSystemInfo,
  type CriticReview,
  type DeskAnalytics,
  type DiscoveryQueueInfo,
  type DomainHealthInfo,
  type Draft,
  type EvalSummaryInfo,
  type LeadDossierInfo,
  type MemorySearchResult,
  type RelationshipMemoryInfo,
  type SendingMailboxInfo,
  type SendingWarmupInfo,
  type ModelIntelligenceOverview,
  type Lead,
  type PlaybookSummary,
  type PlaybookTemplate,
  type ProviderConnectionInfo,
  type ReconCardSort,
  type ReconCardSummary,
  type ReconQueueInfo,
  type SendingIdentityInfo,
  type SocialAccount,
  type SocialPost,
  type Thread,
  type WorkspaceFact,
  type WorkspaceNote,
} from "./api";
import {
  createArrival,
  createMediaJob,
  createOfferCards,
  deleteArrival,
  deleteMediaAsset,
  deleteMediaProvider,
  getMediaStudio,
  pollMediaJob,
  saveMediaProvider,
  updateArrival,
  uploadMediaAsset,
  type ArrivalProjectInfo,
  type ArrivalResponse,
  type MediaAssetInfo,
  type MediaJobInfo,
  type MediaStudioInfo,
} from "./mediaApi";
import {
  addVisibilitySnapshot,
  buildUtmLink,
  deleteVisibilitySnapshot,
  disconnectVisibility,
  getGrowthOverview,
  runGrowthCheckup,
  saveGrowthTruth,
  startVisibilityOAuth,
  syncVisibility,
  updateVisibilityChecklist,
  type GrowthActionInfo,
  type GrowthOverviewInfo,
  type GrowthTruthInfo,
  type GrowthVisibilityInfo,
  type UnifiedInboxItemInfo,
} from "./growthOsApi";
import {
  addSocialInboxMessage,
  addSocialReview,
  addSuppression,
  composeSocialDraft,
  convertSocialInboxToLead,
  createAdCampaign,
  createConceptSocialPosts,
  createLocalBooking,
  createLocalTask,
  createReviewRequest,
  deleteLocalTask,
  deleteSocialMedia,
  deleteSuppression,
  disconnectSocialAccount,
  downloadWorkspaceExport,
  draftFromPlanItem,
  draftSocialInboxReply,
  draftSocialReviewReply,
  generateSocialPlan,
  getBookingReminder,
  getLocalOverview,
  getRebookMessage,
  getSocialStudio,
  importLeadsCsv,
  listSuppressions,
  localQuickReply,
  publishConceptSite,
  pushAdCampaign,
  saveAdsSettings,
  saveLocalConfig,
  startSocialOAuth,
  unpublishConceptSite,
  updateAdCampaign,
  updateConceptCopy,
  updateLocalBooking,
  updateLocalCustomer,
  updateLocalTask,
  updateReviewRequest,
  updateSocialInboxItem,
  updateSocialPlanItem,
  updateSocialReview,
  uploadSocialMedia,
  type AdCampaignInfo,
  type LeadImportResult,
  type LocalBookingInfo,
  type LocalConfigInfo,
  type LocalCustomerInfo,
  type LocalFaqInfo,
  type LocalOverviewInfo,
  type LocalServiceInfo,
  type LocalTaskInfo,
  type LocalTemplateInfo,
  type ReviewRequestInfo,
  type SocialInboxItemInfo,
  type SocialMediaItem,
  type SocialPlanItemInfo,
  type SocialReviewInfo,
  type SocialStudioInfo,
  type SuppressionInfo,
} from "./growthApi";

type Screen = "growth" | "today" | "pipeline" | "candidates" | "inbox" | "agents" | "social" | "frontdesk" | "media" | "memory" | "campaigns" | "approvals" | "concepts" | "models" | "brand" | "settings";

function initialScreen(): Screen {
  try {
    const params = new URLSearchParams(window.location.search);
    const tool = (params.get("tool") ?? params.get("view") ?? "").toLowerCase();
    const path = window.location.pathname.toLowerCase();
    if (["concept", "concepts", "studio", "concept-studio"].includes(tool) || path === "/studio" || path === "/concepts") return "concepts";
    if (["frontdesk", "front-desk", "bookings", "local"].includes(tool) || path === "/frontdesk" || path === "/front-desk") return "frontdesk";
    if (["social", "social-studio"].includes(tool) || path === "/social") return "social";
    if (["media", "media-studio", "visuals"].includes(tool) || path === "/media") return "media";
    if (["growth", "growth-os", "os"].includes(tool) || path === "/growth") return "growth";
    const hash = window.location.hash.replace(/^#/, "").toLowerCase();
    if (["studio", "concepts"].includes(hash)) return "concepts";
  } catch {
    /* fall through */
  }
  return "today";
}

const NAV_GROUPS: Array<{ label: string; items: Array<{ id: Screen; label: string; hint: string }> }> = [
  {
    label: "Growth",
    items: [
      { id: "growth", label: "Growth OS", hint: "Score, next actions, Business Truth, visibility & attribution" },
      { id: "today", label: "Today", hint: "What needs you now" },
      { id: "pipeline", label: "Leads", hint: "Leads, stages and CSV import" },
      { id: "candidates", label: "Candidates", hint: "Screened Recon Cards" },
      { id: "inbox", label: "Inbox", hint: "Replies, handoffs and social messages" },
      { id: "approvals", label: "Approvals", hint: "Drafts waiting" },
    ],
  },
  {
    label: "Presence",
    items: [
      { id: "concepts", label: "Concept Studio", hint: "Standalone websites, chat revision, publish & export" },
      { id: "media", label: "Media Studio", hint: "Product shots, video, offer cards & arrival pages" },
      { id: "social", label: "Social Studio", hint: "Plan, compose, connect, inbox, reviews & ads" },
      { id: "frontdesk", label: "Front Desk", hint: "Bookings, services, reminders and local tools" },
    ],
  },
  {
    label: "Setup",
    items: [
      { id: "brand", label: "Brand & playbooks", hint: "Business profile and playbooks" },
      { id: "campaigns", label: "Campaigns", hint: "Sequences and analytics" },
      { id: "settings", label: "Settings", hint: "Sending, mailboxes, BYOK and data" },
    ],
  },
  {
    label: "Labs",
    items: [
      { id: "agents", label: "Agents", hint: "Autonomous follow-up and evals" },
      { id: "models", label: "Model Intel", hint: "Discovery, benchmarks & rankings" },
      { id: "memory", label: "Memory", hint: "What the agents may say" },
    ],
  },
];

const PRIMARY_NAV: Array<{ id: Screen; label: string; hint: string }> = [
  { id: "today", label: "Today", hint: "What needs you now" },
  { id: "pipeline", label: "Leads", hint: "Leads and stages" },
  { id: "inbox", label: "Inbox", hint: "Replies and handoffs" },
  { id: "approvals", label: "Approvals", hint: "Drafts waiting" },
];

const QUAL_FIELDS: Array<{ key: string; label: string }> = [
  { key: "need", label: "need" },
  { key: "timeline", label: "timeline" },
  { key: "budgetBand", label: "budget" },
  { key: "decisionMaker", label: "who decides" },
  { key: "location", label: "location" },
];

const PREVIEW_LEADS: Lead[] = [
  { id: "p1", business: "Leo's Salon, Barber & Spa", category: "Salon", area: "Westlands", source: "Instagram", stage: "New" },
  { id: "p2", business: "Beauty With Jackie Kenya", category: "Salon & spa", area: "Westlands", source: "Instagram", stage: "Replied" },
  { id: "p3", business: "Keren Hammam & Spa", category: "Spa", area: "Kilimani", source: "Directory", stage: "New" },
  { id: "p4", business: "Prini Kids Spa & Barber", category: "Kids salon", area: "Lavington", source: "Directory", stage: "New" },
  { id: "p5", business: "Aurora Spa", category: "Spa", area: "Riverside", source: "Directory", stage: "Call booked" },
  { id: "p6", business: "Ace Dental Care", category: "Dental", area: "Chiromo", source: "Directory", stage: "New" },
];

const PREVIEW_THREADS: Thread[] = [
  { id: "t1", channel: "instagram", status: "replied", subject: "Beauty With Jackie — yes, send the concept. WhatsApp is best." },
  { id: "t2", channel: "whatsapp", status: "needs_reply", subject: "Leo's Salon — who is this? We already have Instagram." },
  { id: "t3", channel: "email", status: "open", subject: "Divas Beauty Spot — interesting, can you send pricing?" },
  { id: "t4", channel: "whatsapp", status: "closed", subject: "Prini Kids Spa — not now, maybe next quarter." },
];

const PREVIEW_DRAFTS: Draft[] = [
  {
    id: "d1",
    channel: "email",
    subject: "A single page for four locations",
    body: "Your Instagram lists Sarit, Victoria Plaza, Garden City and Two Rivers. One page could show all four with booking.",
    status: "pending",
    agentId: "reach",
  },
  {
    id: "d2",
    channel: "email",
    subject: "The hammam experience, online",
    body: "You offer hammam rituals, massage and facials in Kilimani. A simple page could explain the ritual and take bookings.",
    status: "pending",
    agentId: "reach",
  },
];

const SEQUENCE = [
  { day: "Day 0", channel: "Email", title: "Specific observation + free concept" },
  { day: "Day 3", channel: "Email", title: "Short check-in" },
  { day: "Day 7", channel: "WhatsApp", title: "New reason: booking and Google presence" },
  { day: "Day 14", channel: "Email", title: "Close the loop, leave the door open" },
];

function toneForStatus(status: string): "neutral" | "good" | "warn" | "info" {
  if (["Replied", "replied", "approved", "Call booked", "Won"].includes(status)) return "good";
  if (["needs_reply", "pending", "Needs reply"].includes(status)) return "warn";
  if (["New", "open", "draft"].includes(status)) return "info";
  return "neutral";
}

function toneForDelivery(status: string): "neutral" | "good" | "warn" | "info" {
  if (["delivered", "sent"].includes(status)) return "good";
  if (["bounced", "complained", "failed", "suppressed"].includes(status)) return "warn";
  if (status === "delayed") return "info";
  return "neutral";
}

function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warn" | "info" }) {
  return <span className={`fd-pill fd-pill--${tone}`}>{children}</span>;
}

function ScoreBar({ label, value, hint }: { label: string; value: number; hint?: string }) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="col" style={{ gap: 4 }}>
      <span className="row" style={{ justifyContent: "space-between" }}>
        <span className="small muted">{label}</span>
        <b className="small">{clamped}</b>
      </span>
      <div aria-hidden="true" style={{ height: 6, borderRadius: 999, background: "rgba(127,127,127,0.18)", overflow: "hidden" }}>
        <div style={{ width: `${clamped}%`, height: "100%", borderRadius: 999, background: "currentColor", opacity: 0.55 }} />
      </div>
      {hint && <span className="small muted" style={{ fontSize: 11 }}>{hint}</span>}
    </div>
  );
}

function numberOrZero(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function modeLabel(mode: string): string {
  if (mode === "autopilot") return "Autopilot — within daily caps";
  if (mode === "canary") return "Canary — small auto batch only";
  return "Manual — every draft waits";
}

const AUTOPILOT_WARMUP_PRESET: Partial<AutopilotPolicy> = {
  dailyOutreachCap: 3,
  dailyFollowupCap: 2,
  dailyReplyCap: 10,
  canaryOutreachCap: 2,
  canaryFollowupCap: 1,
  canaryReplyCap: 5,
  minOpportunity: 85,
  minConfidence: 50,
  minContactQuality: 55,
  allowedTiers: ["core", "high_ticket_local"],
  allowedCountries: ["KE"],
  autoFollowUps: true,
  quietStartHour: 17,
  quietEndHour: 9,
  timezoneOffsetMinutes: 180,
  weekdaysOnly: true,
};

const AUTOPILOT_REACH_PRESET: Partial<AutopilotPolicy> = {
  dailyOutreachCap: 30,
  dailyFollowupCap: 20,
  dailyReplyCap: 50,
  canaryOutreachCap: 15,
  canaryFollowupCap: 10,
  canaryReplyCap: 25,
  minOpportunity: 80,
  minConfidence: 45,
  minContactQuality: 50,
  allowedTiers: ["enterprise", "core", "high_ticket_local", "small"],
  allowedCountries: ["KE"],
  autoFollowUps: true,
  quietStartHour: 20,
  quietEndHour: 8,
  timezoneOffsetMinutes: 180,
  weekdaysOnly: false,
};

function profileToForm(p: BusinessProfile) {
  return {
    companyName: p.companyName ?? "",
    website: p.website ?? "",
    description: p.description ?? "",
    whatWeSell: (p.whatWeSell ?? []).join("\n"),
    offers: (p.offers ?? []).join("\n"),
    proof: (p.proof ?? []).join("\n"),
    targetCustomers: (p.targetCustomers ?? []).join("\n"),
    signature: p.signature ?? "",
    senderEmail: p.senderEmail ?? "",
    bookingLink: p.bookingLink ?? "",
  };
}

function shortDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "—";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return value.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function roleLabel(agentId?: string | null): string {
  if (agentId === "reach") return "Outreach";
  if (agentId === "reception") return "Reception";
  if (agentId === "follow-up") return "Follow-up";
  if (agentId === "supervisor") return "Supervisor";
  return "Desk";
}

function channelLabel(channel?: string | null): string {
  const c = String(channel ?? "email").toLowerCase();
  if (c === "email") return "Email";
  if (c === "whatsapp") return "WhatsApp";
  if (c === "instagram") return "Instagram";
  if (c === "linkedin") return "LinkedIn";
  if (c === "phone") return "Phone";
  return c;
}

function channelIsConnected(channel?: string | null): boolean {
  return String(channel ?? "email").toLowerCase() === "email";
}

function recipientFieldLabel(channel?: string | null): string {
  const c = String(channel ?? "email").toLowerCase();
  if (c === "email") return "email address";
  if (c === "whatsapp" || c === "phone") return "phone number";
  return `${channelLabel(c)} handle`;
}

function draftRecipient(draft: Draft, lead: Lead | undefined): string | null {
  const channel = String(draft.channel ?? "email").toLowerCase();
  if (channel === "email") return lead?.email ?? null;
  if (channel === "whatsapp" || channel === "phone") return lead?.phone ?? null;
  if (channel === "linkedin" || channel === "instagram") return lead?.contactName || lead?.business || `${channelLabel(channel)} target`;
  return null;
}

function isManualDraftChannel(channel?: string | null): boolean {
  return ["whatsapp", "linkedin", "phone", "instagram"].includes(String(channel ?? "email").toLowerCase());
}

function manualChannelActionUrl(draft: Draft, lead: Lead | undefined): string | null {
  const channel = String(draft.channel ?? "").toLowerCase();
  const qualification = (lead?.qualificationJson ?? {}) as Record<string, unknown>;
  const body = String(draft.body ?? "");
  if (channel === "whatsapp") {
    const digits = String(lead?.phone ?? "").replace(/[^\d]/g, "");
    if (!digits) return null;
    const phone = digits.startsWith("0") && digits.length >= 10 ? `254${digits.slice(1)}` : digits.startsWith("254") ? digits : digits.length === 9 ? `254${digits}` : digits;
    return `https://wa.me/${phone}?text=${encodeURIComponent(body.slice(0, 1500))}`;
  }
  if (channel === "phone") {
    const digits = String(lead?.phone ?? "").replace(/[^\d+]/g, "");
    return digits ? `tel:${digits}` : null;
  }
  if (channel === "linkedin") {
    const raw = typeof qualification.linkedinUrl === "string" ? qualification.linkedinUrl.trim() : "";
    if (/^https:\/\/([a-z]{2,3}\.)?linkedin\.com\//i.test(raw)) return raw;
    const query = [lead?.contactName, lead?.business].filter(Boolean).join(" ").trim();
    return `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(query.slice(0, 180))}`;
  }
  if (channel === "instagram") {
    const query = [lead?.business, lead?.area].filter(Boolean).join(" ").trim();
    return `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(query.slice(0, 120))}`;
  }
  return null;
}

type Tone = "neutral" | "good" | "warn" | "info";

function draftState(draft: Draft): { label: string; tone: Tone; detail: string } {
  if (draft.status === "pending") {
    return { label: "Needs approval", tone: "warn", detail: "Not sent yet. Choose Approve & send or Approve only." };
  }
  if (draft.status === "approved") {
    return { label: "Approved · not sent", tone: "info", detail: "Approved, but not sent yet. Press Send now to deliver it." };
  }
  if (draft.status === "sent") {
    const delivery = String(draft.deliveryStatus ?? "sent").toLowerCase();
    if (delivery === "delivered") return { label: "Delivered", tone: "good", detail: "Delivered to the recipient." };
    if (["bounced", "complained", "failed", "suppressed"].includes(delivery)) {
      return { label: `Email ${delivery}`, tone: "warn", detail: `The email provider reported: ${delivery}.` };
    }
    if (delivery === "delayed") return { label: "Sent · delayed", tone: "info", detail: "Sent, but delivery is delayed." };
    return { label: "Sent", tone: "good", detail: "Sent to the recipient. Waiting for the delivery update." };
  }
  if (draft.status === "rejected") return { label: "Rejected", tone: "neutral", detail: "This draft was rejected." };
  return { label: draft.status, tone: "neutral", detail: "" };
}

function scoreTone(score: number): Tone {
  if (score >= 70) return "good";
  if (score >= 40) return "info";
  if (score > 0) return "warn";
  return "neutral";
}

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "ymail.com", "outlook.com",
  "hotmail.com", "hotmail.co.uk", "live.com", "msn.com", "icloud.com", "me.com",
  "proton.me", "protonmail.com", "aol.com", "mail.com", "zoho.com",
]);
const GENERIC_EMAIL_LOCALS = new Set([
  "info", "contact", "contacts", "hello", "hi", "admin", "administrator", "sales", "support",
  "bookings", "booking", "reception", "office", "enquiries", "enquiry", "inquiries", "inquiry",
  "mail", "email", "team", "care", "customercare", "orders", "order", "service", "services",
  "frontdesk", "appointments", "appointment", "help", "marketing", "accounts", "billing",
]);

function emailRouteLabel(email?: string | null): string {
  const value = String(email ?? "").trim().toLowerCase();
  if (!value.includes("@")) return "";
  const [local = "", domain = ""] = value.split("@");
  const custom = domain !== "" && !FREE_EMAIL_DOMAINS.has(domain);
  const generic = GENERIC_EMAIL_LOCALS.has(local) || /^\d+$/.test(local);
  if (custom && !generic) return "custom-domain named inbox";
  if (custom) return "custom-domain role inbox";
  if (!generic) return "free webmail named inbox · lower confidence";
  return "free webmail role inbox · lower confidence";
}

function accountTierLabel(tier?: string | null): string {
  const t = String(tier ?? "").toLowerCase();
  if (t === "enterprise") return "Enterprise";
  if (t === "core") return "Core mid-market";
  if (t === "high_ticket_local") return "High-ticket local";
  if (t === "small") return "Small";
  if (t === "micro") return "Micro";
  if (t === "closed") return "Closed";
  return "Unrated";
}

function accountTierTone(tier?: string | null): "neutral" | "good" | "warn" | "info" {
  const t = String(tier ?? "").toLowerCase();
  if (t === "enterprise" || t === "core") return "good";
  if (t === "high_ticket_local") return "info";
  if (t === "small") return "warn";
  return "neutral";
}

function freeConceptGuidance(card: ReconCardSummary): string {
  const tier = String(card.accountTier ?? "").toLowerCase();
  const opportunity = Number(card.scores?.opportunity) || 0;
  const websiteScore = Number(card.scores?.website) || 0;
  const findings = card.card?.findings ?? [];
  const noSite = findings.some((f) => ["no_website", "website_unreachable", "not_verified_business_site"].includes(String(f.code)));
  if (tier === "enterprise") return "Enterprise/corporate lead: offer a paid discovery/audit or a short call — no free homepage concept.";
  if (tier === "small" || tier === "micro") return "Lower account-fit tier: offer a free check or starter guide — no free custom concept.";
  if (["core", "high_ticket_local"].includes(tier) && opportunity >= 85 && (noSite || (websiteScore > 0 && websiteScore < 75))) {
    return "Eligible for a free homepage concept after the lead replies or opts in.";
  }
  return "Outside the free-concept gate: offer a free conversion/visibility check or a short call instead.";
}

function leadPersona(lead: Lead): { type: string; label: string } {
  const q = (lead.qualificationJson ?? {}) as Record<string, unknown>;
  const persona = q.persona as Record<string, unknown> | undefined;
  if (persona && typeof persona.type === "string") {
    return {
      type: persona.type,
      label: typeof persona.label === "string" && persona.label
        ? persona.label
        : persona.type === "technical"
          ? "Technical contact — specifics welcome"
          : "Owner / operator — plain language",
    };
  }
  return { type: "non_technical", label: "Owner / operator — plain language" };
}

function leadEmailState(lead: Lead, drafts: Draft[]): { label: string; tone: Tone } {
  const list = drafts.filter((d) => d.leadId === lead.id);
  if (list.length === 0) return { label: lead.email ? "Not emailed" : "No email", tone: "neutral" };
  const sent = list.filter((d) => d.status === "sent");
  if (sent.some((d) => d.deliveryStatus === "bounced" || d.deliveryStatus === "complained" || d.deliveryStatus === "failed")) {
    return { label: "Email problem", tone: "warn" };
  }
  if (sent.some((d) => d.deliveryStatus === "delivered")) return { label: "Delivered", tone: "good" };
  if (sent.length > 0) return { label: "Sent", tone: "good" };
  if (list.some((d) => d.status === "approved")) return { label: "Approved · not sent", tone: "info" };
  if (list.some((d) => d.status === "pending")) return { label: "Draft ready", tone: "warn" };
  return { label: lead.email ? "Not emailed" : "No email", tone: "neutral" };
}

type DraftKind = "new" | "follow_up" | "reply";

function draftKindOf(draft: Draft): DraftKind {
  const kind = String(draft.kind ?? "").toLowerCase();
  if (kind === "follow_up" || kind === "reply") return kind;
  if (String(draft.agentId ?? "").toLowerCase() === "follow-up") return "follow_up";
  return "new";
}

function draftKindLabel(kind: DraftKind): string {
  if (kind === "follow_up") return "Follow-up";
  if (kind === "reply") return "Reply";
  return "New outreach";
}

/** Potential = Opportunity score (aligns with candidate ranking); Gap = measured need. */
function draftLeadScores(lead: Lead | undefined): { potential: number; gap: number | null } {
  const q = (lead?.qualificationJson ?? {}) as Record<string, unknown>;
  const recon = (q.recon && typeof q.recon === "object" ? q.recon : {}) as Record<string, unknown>;
  const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
  const opp = Number(recon.opportunity);
  const potential = recon.opportunity != null && Number.isFinite(opp) ? clamp(opp) : clamp(Number(lead?.score) || 0);
  const gapRaw = Number(recon.gap);
  const gap = recon.gap != null && Number.isFinite(gapRaw) ? clamp(gapRaw) : null;
  return { potential, gap };
}

function draftFailureText(result: { error?: string; hint?: string }, fallback: string): string {
  if (result.error === "awaiting_reply") {
    return result.hint ?? "This lead is already contacted and waiting for a reply. No new draft was created.";
  }
  return result.hint ? `${fallback} ${result.hint}` : fallback;
}

type Theme = "light" | "dark";
const THEME_KEY = "medyspace.theme";

function storedTheme(): Theme {
  if (typeof window === "undefined") return "light";
  try {
    return window.localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  const dark = theme === "dark";
  return (
    <button
      className="theme-toggle"
      type="button"
      onClick={onToggle}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      title={dark ? "Switch to light theme" : "Switch to dark theme"}
    >
      {dark ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
      <span>{dark ? "Light" : "Dark"}</span>
    </button>
  );
}

function NavIcon({ name }: { name: Screen | "more" }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "growth":
      return (
        <svg {...common}>
          <path d="M4 18.5 9.5 12l3.5 3 6.5-8" />
          <path d="M15 6.5h4.5V11" />
          <path d="M4 20h16" />
        </svg>
      );
    case "today":
      return (
        <svg {...common}>
          <path d="M4 11.5 12 4l8 7.5" />
          <path d="M6 10v9h12v-9" />
          <path d="M10 19v-5h4v5" />
        </svg>
      );
    case "pipeline":
      return (
        <svg {...common}>
          <path d="M3.5 5.5h17l-6.5 7.5v5l-4 2v-7L3.5 5.5Z" />
        </svg>
      );
    case "candidates":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        </svg>
      );
    case "inbox":
      return (
        <svg {...common}>
          <path d="M4 5.5h16v13H4z" />
          <path d="M4 12.5h4l2 2.5h4l2-2.5h4" />
        </svg>
      );
    case "approvals":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="m8.5 12.2 2.4 2.4 4.6-5" />
        </svg>
      );
    case "concepts":
      return (
        <svg {...common}>
          <path d="m12 3.5 8.5 5-8.5 5-8.5-5 8.5-5Z" />
          <path d="m4.5 12.5 7.5 4.4 7.5-4.4" />
          <path d="m4.5 16 7.5 4.4L19.5 16" />
        </svg>
      );
    case "agents":
      return (
        <svg {...common}>
          <path d="M12 3.5 13.7 9l5.3 1.8-5.3 1.8L12 18l-1.7-5.4L5 10.8 10.3 9 12 3.5Z" />
          <path d="m18.5 3.5.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z" />
        </svg>
      );
    case "campaigns":
      return (
        <svg {...common}>
          <path d="M20.5 3.5 9.5 14.5" />
          <path d="m20.5 3.5-6.7 17-3.6-6.7-6.7-3.6 17-6.7Z" />
        </svg>
      );
    case "media":
      return (
        <svg {...common}>
          <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m4.5 17 5-4.5 3.2 2.7 2.6-2.2 4.2 4" />
        </svg>
      );
    case "social":
      return (
        <svg {...common}>
          <circle cx="18" cy="5" r="2.5" />
          <circle cx="6" cy="12" r="2.5" />
          <circle cx="18" cy="19" r="2.5" />
          <path d="m8.2 10.7 7.6-4.4M8.2 13.3l7.6 4.4" />
        </svg>
      );
    case "frontdesk":
      return (
        <svg {...common}>
          <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
          <path d="M3.5 9.5h17M8 3.5v3M16 3.5v3M8 13.5h3M8 17h6" />
        </svg>
      );
    case "brand":
      return (
        <svg {...common}>
          <path d="M4 20V9.5L12 4l8 5.5V20" />
          <path d="M9 20v-6h6v6" />
        </svg>
      );
    case "models":
      return (
        <svg {...common}>
          <rect x="7" y="7" width="10" height="10" rx="2" />
          <path d="M9.5 3.5V7M14.5 3.5V7M9.5 17v3.5M14.5 17v3.5M3.5 9.5H7M3.5 14.5H7M17 9.5h3.5M17 14.5h3.5" />
        </svg>
      );
    case "memory":
      return (
        <svg {...common}>
          <path d="M6.5 4.5h11v16L12 17l-5.5 3.5v-16Z" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <path d="M4 7h6M14 7h6M4 17h10M18 17h2M4 12h3M11 12h9" />
          <circle cx="12" cy="7" r="2" />
          <circle cx="16" cy="17" r="2" />
          <circle cx="9" cy="12" r="2" />
        </svg>
      );
    case "more":
      return (
        <svg {...common}>
          <rect x="4" y="4" width="6" height="6" rx="1.5" />
          <rect x="14" y="4" width="6" height="6" rx="1.5" />
          <rect x="4" y="14" width="6" height="6" rx="1.5" />
          <rect x="14" y="14" width="6" height="6" rx="1.5" />
        </svg>
      );
  }
}

function OutageScreen({
  outage,
  loading,
  onRetry,
  onSignOut,
}: {
  outage: { kind: "database" | "api"; message: string };
  loading: boolean;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  const database = outage.kind === "database";
  return (
    <div className="outage-page">
      <div className="outage-card">
        <img src="/brand-mark.svg" alt="" width={44} height={44} />
        <span className="kicker">Connection problem</span>
        <h1>{database ? "Your workspace data is temporarily unavailable." : "We can’t reach the Desk API right now."}</h1>
        <p>
          {database
            ? "The API is running, but its database is unreachable. Your data has not been replaced with preview or sample data."
            : "The API did not respond. Check your connection and try again. We won’t show preview data while you are signed in."}
        </p>
        <div className="outage-detail">
          <span>{database ? "Database: unreachable" : "API: unreachable"}</span>
          <span>Nothing is being sent while this is unresolved.</span>
        </div>
        <div className="outage-actions">
          <button className="primary" type="button" onClick={onRetry} disabled={loading}>
            {loading ? "Checking…" : "Retry connection"}
          </button>
          <button className="ghost" type="button" onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </div>
  );
}

function MediaPicker({
  assets,
  selected,
  onChange,
  multiple = true,
  imagesOnly = false,
  limit = 12,
}: {
  assets: MediaAssetInfo[];
  selected: string[];
  onChange: (ids: string[]) => void;
  multiple?: boolean;
  imagesOnly?: boolean;
  limit?: number;
}) {
  const visible = assets.filter((asset) => !imagesOnly || asset.mediaKind === "image").slice(0, limit);
  if (!visible.length) return <span className="small muted">No media yet. Upload a photo or video in Library.</span>;
  return (
    <div className="media-grid">
      {visible.map((asset) => {
        const active = selected.includes(asset.id);
        return (
          <button
            key={asset.id}
            type="button"
            className={"media-card" + (active ? " on" : "")}
            aria-pressed={active}
            onClick={() => {
              if (multiple) onChange(active ? selected.filter((id) => id !== asset.id) : [...selected, asset.id]);
              else onChange(active ? [] : [asset.id]);
            }}
            style={{ cursor: "pointer" }}
          >
            {asset.mediaKind === "video" ? (
              <video className="media-thumb" src={asset.url} muted loop playsInline preload="metadata" />
            ) : (
              <img className="media-thumb" src={asset.url} alt={asset.alt || asset.description || asset.filename} loading="lazy" />
            )}
            <div className="media-meta">
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={asset.description || asset.filename}>{asset.description || asset.filename}</span>
              <span>{active ? "✓" : asset.mediaKind}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [session, setSession] = useState<boolean>(() => Boolean(getToken()));
  const [apiOutage, setApiOutage] = useState<{ kind: "database" | "api"; message: string } | null>(null);
  const [theme, setTheme] = useState<Theme>(storedTheme);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#090e17" : "#f6f2ea");
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* private mode: theme still applies for this session */
    }
  }, [theme]);
  const toggleTheme = () => setTheme((current) => (current === "dark" ? "light" : "dark"));
  const [demoMode, setDemoMode] = useState(false);
  const [authMode, setAuthMode] = useState<"start" | "signin">("start");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [closing, setClosing] = useState<ClosingWorkflow | null>(null);
  const [closingBusy, setClosingBusy] = useState<string | null>(null);
  const [closingPortalUrl, setClosingPortalUrl] = useState<string | null>(null);
  const [closingForm, setClosingForm] = useState({
    packageKey: "starter",
    carePlan: "essential",
    fee: "",
    depositPct: "50",
    timelineWeeks: "",
    paymentLink: "",
    paymentInstructions: "",
  });
  const [draftingLeadId, setDraftingLeadId] = useState<string | null>(null);
  const [draftingCardId, setDraftingCardId] = useState<string | null>(null);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [savingDraftId, setSavingDraftId] = useState<string | null>(null);
  const [sendingDraftId, setSendingDraftId] = useState<string | null>(null);
  const [copilotInstruction, setCopilotInstruction] = useState("");
  const [copilotBusyId, setCopilotBusyId] = useState<string | null>(null);
  const [confirmSendDraftId, setConfirmSendDraftId] = useState<string | null>(null);
  const [confirmDeleteDraftId, setConfirmDeleteDraftId] = useState<string | null>(null);
  const [deletingDraftId, setDeletingDraftId] = useState<string | null>(null);
  const [demotingLeadId, setDemotingLeadId] = useState<string | null>(null);
  const [draftFilter, setDraftFilter] = useState<"action" | "pending" | "approved" | "sent" | "hold" | "all">("action");
  const [draftKindFilter, setDraftKindFilter] = useState<"all" | DraftKind>("all");
  const [docPackage, setDocPackage] = useState<"landing" | "starter" | "growth">("growth");
  const [docCare, setDocCare] = useState<"auto" | "essential" | "landing_lite" | "none">("auto");
  const [docBusy, setDocBusy] = useState<string | null>(null);
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [socialPosts, setSocialPosts] = useState<SocialPost[] | null>(null);
  const [socialAccounts, setSocialAccounts] = useState<SocialAccount[] | null>(null);
  const [postBody, setPostBody] = useState("");
  const [postPlatforms, setPostPlatforms] = useState<string[]>(["instagram"]);
  const [postMedia, setPostMedia] = useState("");
  const [postWhen, setPostWhen] = useState("");
  const [draftBrief, setDraftBrief] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [accountPlatform, setAccountPlatform] = useState("instagram");
  const [accountHandle, setAccountHandle] = useState("");
  const [accountExternal, setAccountExternal] = useState("");
  const [accountToken, setAccountToken] = useState("");
  const [accountBusy, setAccountBusy] = useState(false);
  const [socialStudio, setSocialStudio] = useState<SocialStudioInfo | null>(null);
  const [socialTab, setSocialTab] = useState<"compose" | "calendar" | "inbox" | "reviews" | "ads">("compose");
  const [socialExtras, setSocialExtras] = useState({ cta: "", mediaDescription: "", planDate: "", planFocus: "", fromConceptId: "", conceptPlatforms: ["instagram", "facebook", "tiktok"] });
  const [socialBusy, setSocialBusy] = useState<string | null>(null);
  const [socialMediaDesc, setSocialMediaDesc] = useState("");
  const [socialSelectedMedia, setSocialSelectedMedia] = useState<SocialMediaItem | null>(null);
  const [socialInboxForm, setSocialInboxForm] = useState({ platform: "instagram", kind: "dm" as "dm" | "comment" | "mention" | "manual", fromName: "", handle: "", text: "" });
  const [socialReviewForm, setSocialReviewForm] = useState({ platform: "google", author: "", rating: 5, text: "", reviewedAt: "" });
  const [socialReviewRequestForm, setSocialReviewRequestForm] = useState({ customerName: "", contact: "", channel: "whatsapp" as "whatsapp" | "email", service: "" });
  const [socialReviewRequestLinks, setSocialReviewRequestLinks] = useState<Record<string, Array<{ label: string; href: string }>>>({});
  const [socialAdsSettings, setSocialAdsSettings] = useState({ currency: "KES", maxDailyBudget: "3000", maxMonthlyBudget: "60000", metaAdAccountId: "" });
  const [socialAdForm, setSocialAdForm] = useState({ name: "", platform: "meta", objective: "awareness", dailyBudget: "1500", durationDays: "7", postId: "", creativeBody: "", mediaUrl: "", location: "", ageMin: "21", ageMax: "55", interests: "", radiusKm: "10" });
  const [frontdesk, setFrontdesk] = useState<LocalOverviewInfo | null>(null);
  const [frontdeskTab, setFrontdeskTab] = useState<"bookings" | "setup" | "customers" | "tools">("bookings");
  const [frontdeskDraft, setFrontdeskDraft] = useState<LocalConfigInfo | null>(null);
  const [frontdeskBusy, setFrontdeskBusy] = useState<string | null>(null);
  const [frontdeskBookingForm, setFrontdeskBookingForm] = useState({ serviceId: "", date: "", time: "", customerName: "", phone: "", email: "", notes: "", override: false });
  const [frontdeskTaskForm, setFrontdeskTaskForm] = useState({ title: "", dueDate: "" });
  const [frontdeskQuickQuestion, setFrontdeskQuickQuestion] = useState("");
  const [frontdeskQuickResult, setFrontdeskQuickResult] = useState<{ reply: string; links: Array<{ label: string; href: string }> } | null>(null);
  const [frontdeskMessage, setFrontdeskMessage] = useState<{ title: string; text: string; links: Array<{ label: string; href: string }> } | null>(null);
  const [frontdeskCustomerNote, setFrontdeskCustomerNote] = useState<{ id: string; notes: string } | null>(null);
  const [conceptCopyEditId, setConceptCopyEditId] = useState<string | null>(null);
  const [conceptCopyEdit, setConceptCopyEdit] = useState<Record<string, string>>({});
  const [conceptCopyServices, setConceptCopyServices] = useState<Array<{ title: string; body: string }>>([]);
  const [conceptCopyApproach, setConceptCopyApproach] = useState<Array<{ title: string; body: string }>>([]);
  const [conceptCopyBrief, setConceptCopyBrief] = useState({ business: "", category: "", city: "", email: "", phone: "", website: "" });
  const [conceptSiteLinks, setConceptSiteLinks] = useState<Record<string, string>>({});
  const [importOpen, setImportOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState("");
  const [importSource, setImportSource] = useState("Import");
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState<LeadImportResult | null>(null);
  const [pipelineView, setPipelineView] = useState<"list" | "board">("list");
  const [suppressions, setSuppressions] = useState<SuppressionInfo[]>([]);
  const [suppressionEmail, setSuppressionEmail] = useState("");
  const [suppressionBusy, setSuppressionBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [growthOverview, setGrowthOverview] = useState<GrowthOverviewInfo | null>(null);
  const [growthTab, setGrowthTab] = useState<"overview" | "truth" | "visibility" | "attribution">("overview");
  const [growthBusy, setGrowthBusy] = useState<string | null>(null);
  const [growthTruthDraft, setGrowthTruthDraft] = useState<GrowthTruthInfo | null>(null);
  const [growthTruthText, setGrowthTruthText] = useState({
    whatWeSell: "", valueProps: "", offers: "", proof: "", highlights: "", targetCustomers: "", tone: "", bannedClaims: "", signature: "",
  });
  const [visibilitySnapshotForm, setVisibilitySnapshotForm] = useState({
    date: new Date().toISOString().slice(0, 10), gbpViews: "", gbpSearches: "", gbpCalls: "", gbpDirections: "", websiteVisits: "", notes: "",
  });
  const [growthUtmForm, setGrowthUtmForm] = useState({
    base: "booking" as "booking" | "site" | "arrival" | "custom",
    customUrl: "",
    source: "instagram",
    medium: "social",
    campaign: "launch",
    content: "",
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [mediaStudio, setMediaStudio] = useState<MediaStudioInfo | null>(null);
  const [mediaTab, setMediaTab] = useState<"generate" | "offercards" | "arrival" | "library" | "providers">("generate");
  const [mediaBusy, setMediaBusy] = useState<string | null>(null);
  const [mediaProviderForm, setMediaProviderForm] = useState({ provider: "gemini", secret: "", modelId: "", baseUrl: "" });
  const [mediaJobForm, setMediaJobForm] = useState({
    kind: "image" as "image" | "video",
    provider: "gemini",
    mode: "product_shot",
    model: "",
    prompt: "",
    sourceAssetIds: [] as string[],
    aspectRatio: "1:1",
    durationSeconds: "5",
    description: "",
    providerInput: "",
  });
  const [mediaLastJob, setMediaLastJob] = useState<MediaJobInfo | null>(null);
  const [mediaLastAssets, setMediaLastAssets] = useState<MediaAssetInfo[]>([]);
  const [mediaUploadDesc, setMediaUploadDesc] = useState("");
  const [offerForm, setOfferForm] = useState({
    assetId: "",
    logoAssetId: "",
    headline: "",
    subline: "",
    offer: "",
    badge: "",
    cta: "Book now",
    theme: "cobalt",
    formats: ["square", "portrait"] as string[],
  });
  const [arrivalForm, setArrivalForm] = useState({
    businessName: "",
    tagline: "",
    address: "",
    destinationQuery: "",
    originQuery: "",
    entranceAssetId: "",
    interiorAssetIds: [] as string[],
    logoAssetId: "",
    videoAssetId: "",
    phone: "",
    whatsapp: "",
    email: "",
    bookingUrl: "",
    mapUrl: "",
  });
  const [arrivalEditingId, setArrivalEditingId] = useState<string | null>(null);
  const [arrivalResult, setArrivalResult] = useState<ArrivalResponse | null>(null);
  const [facts, setFacts] = useState<WorkspaceFact[] | null>(null);
  const [notes, setNotes] = useState<WorkspaceNote[] | null>(null);
  const [factKind, setFactKind] = useState("fact");
  const [factTitle, setFactTitle] = useState("");
  const [factBody, setFactBody] = useState("");
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [runs, setRuns] = useState<AgentRun[] | null>(null);
  const [reconCards, setReconCards] = useState<ReconCardSummary[] | null>(null);
  const [reconTotal, setReconTotal] = useState(0);
  const [reconStats, setReconStats] = useState<{ total: number; screened: number; promoted: number; highPriority: number; highOpportunity: number; highGap: number; targetAccounts?: number; byTier?: Record<string, number> } | null>(null);
  const [cardSort, setCardSort] = useState<ReconCardSort>("account");
  const [cardTier, setCardTier] = useState<"all" | "target" | "enterprise" | "core" | "high_ticket_local" | "small" | "micro">("target");
  const [cardSearch, setCardSearch] = useState("");
  const [cardSearchApplied, setCardSearchApplied] = useState("");
  const [cardsBusy, setCardsBusy] = useState(false);
  const [findingProspects, setFindingProspects] = useState(false);
  const [loadingMoreCards, setLoadingMoreCards] = useState(false);
  const [batchCount, setBatchCount] = useState(10);
  const [batchBusy, setBatchBusy] = useState<{ done: number; total: number; current: string } | null>(null);
  const batchCancelRef = useRef(false);
  const [cardPane, setCardPane] = useState<"list" | "detail">("list");
  const [reconQueue, setReconQueue] = useState<ReconQueueInfo | null>(null);
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [playbooks, setPlaybooks] = useState<PlaybookSummary[] | null>(null);
  const [templates, setTemplates] = useState<PlaybookTemplate[] | null>(null);
  const [websiteInput, setWebsiteInput] = useState("");
  const [brandBusy, setBrandBusy] = useState(false);
  const [profileForm, setProfileForm] = useState({
    companyName: "", website: "", description: "", whatWeSell: "", offers: "", proof: "",
    targetCustomers: "", signature: "", senderEmail: "", bookingLink: "",
  });
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Array<{ id: string; direction: string; body: string; sentAt?: string; isAutomated?: boolean; automationKind?: string | null; automationReason?: string | null }> | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [autopilot, setAutopilot] = useState<AutopilotActivity | null>(null);
  const [autopilotForm, setAutopilotForm] = useState<AutopilotPolicy | null>(null);
  const [autopilotBusy, setAutopilotBusy] = useState(false);
  const [analytics, setAnalytics] = useState<DeskAnalytics | null>(null);
  const [sendingIdentity, setSendingIdentity] = useState<SendingIdentityInfo | null>(null);
  const [sendingHealth, setSendingHealth] = useState<DomainHealthInfo | null>(null);
  const [sendingForm, setSendingForm] = useState({ fromName: "", fromEmail: "", replyTo: "", physicalAddress: "", sendingDomain: "" });
  const [sendingBusy, setSendingBusy] = useState(false);
  const [sendingMessage, setSendingMessage] = useState<string | null>(null);
  const [sendingMailboxes, setSendingMailboxes] = useState<SendingMailboxInfo[]>([]);
  const [sendingWarmup, setSendingWarmup] = useState<SendingWarmupInfo>({ enabled: false, startDate: new Date().toISOString().slice(0, 10), initialDailyCap: 5, incrementPerDay: 5, maxDailyCap: 30 });
  const [mailboxForm, setMailboxForm] = useState({ name: "", fromEmail: "", replyTo: "", dailyCap: 30 });
  const [leadDossier, setLeadDossier] = useState<LeadDossierInfo | null>(null);
  const [dossierBusy, setDossierBusy] = useState(false);
  const [draftReviews, setDraftReviews] = useState<Record<string, CriticReview>>({});
  const [reviewingDraftId, setReviewingDraftId] = useState<string | null>(null);
  const [manualSendingDraftId, setManualSendingDraftId] = useState<string | null>(null);
  const [channelDraftBusy, setChannelDraftBusy] = useState<string | null>(null);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [memoryResults, setMemoryResults] = useState<MemorySearchResult[] | null>(null);
  const [memoryIndexed, setMemoryIndexed] = useState<Record<string, number> | null>(null);
  const [memorySearching, setMemorySearching] = useState(false);
  const [discoveryQueue, setDiscoveryQueue] = useState<DiscoveryQueueInfo | null>(null);
  const [discoveryCategory, setDiscoveryCategory] = useState("dental");
  const [discoveryArea, setDiscoveryArea] = useState("Westlands");
  const [discoveryLimit, setDiscoveryLimit] = useState(6);
  const [discoveryBusy, setDiscoveryBusy] = useState(false);
  const [qualityEvals, setQualityEvals] = useState<EvalSummaryInfo | null>(null);
  const [evalsBusy, setEvalsBusy] = useState(false);
  const [conceptSource, setConceptSource] = useState<"lead" | "candidate" | "custom">("lead");
  const [conceptCardId, setConceptCardId] = useState("");
  const [conceptMood, setConceptMood] = useState("");
  const [conceptHighlights, setConceptHighlights] = useState("");
  const [conceptThemeDefault, setConceptThemeDefault] = useState<"auto" | "paper" | "dark">("auto");
  const [conceptCustom, setConceptCustom] = useState({
    business: "", category: "", city: "", email: "", phone: "", website: "", summary: "",
    services: "", audience: "", description: "", tags: "",
  });
  const [assetRole, setAssetRole] = useState("gallery");
  const [assetDescription, setAssetDescription] = useState("");
  const [conceptAssetSelection, setConceptAssetSelection] = useState<string[]>([]);
  const [assetMetaBusyId, setAssetMetaBusyId] = useState<string | null>(null);
  const [conceptChatInputs, setConceptChatInputs] = useState<Record<string, string>>({});
  const [conceptChatBusyId, setConceptChatBusyId] = useState<string | null>(null);
  const [providerConnections, setProviderConnections] = useState<ProviderConnectionInfo[] | null>(null);
  const [byokProvider, setByokProvider] = useState("groq");
  const [byokSecret, setByokSecret] = useState("");
  const [byokModel, setByokModel] = useState("");
  const [byokBaseUrl, setByokBaseUrl] = useState("");
  const [byokBusy, setByokBusy] = useState(false);
  const [byokTestingId, setByokTestingId] = useState<string | null>(null);
  const [byokMessage, setByokMessage] = useState<string | null>(null);
  const [resumingLeadId, setResumingLeadId] = useState<string | null>(null);
  const [conceptModels, setConceptModels] = useState<ConceptModelsInfo | null>(null);
  const [conceptSystem, setConceptSystem] = useState<ConceptSystemInfo | null>(null);
  const [conceptProjects, setConceptProjects] = useState<ConceptProject[] | null>(null);
  const [conceptAssets, setConceptAssets] = useState<ConceptAsset[] | null>(null);
  const [assetKind, setAssetKind] = useState("photo");
  const [assetBusy, setAssetBusy] = useState(false);
  const [deletingAssetId, setDeletingAssetId] = useState<string | null>(null);
  const [conceptLeadId, setConceptLeadId] = useState("");
  const [conceptTier, setConceptTier] = useState<"signature" | "flagship">("signature");
  const [conceptDirection, setConceptDirection] = useState("auto");
  const [conceptMoment, setConceptMoment] = useState("auto");
  const [conceptTags, setConceptTags] = useState("");
  const [conceptBriefNotes, setConceptBriefNotes] = useState("");
  const [conceptBusy, setConceptBusy] = useState(false);
  const [conceptPreferFree, setConceptPreferFree] = useState(false);
  const [miFreeBusy, setMiFreeBusy] = useState(false);
  const [conceptApprovingId, setConceptApprovingId] = useState<string | null>(null);
  const [conceptRevisionFor, setConceptRevisionFor] = useState<string | null>(null);
  const [conceptRevisionText, setConceptRevisionText] = useState("");
  const [conceptRevisionDirection, setConceptRevisionDirection] = useState("");
  const [conceptRevisionMoment, setConceptRevisionMoment] = useState("");
  const [conceptRevisionTier, setConceptRevisionTier] = useState("");
  const [conceptRevisionBusy, setConceptRevisionBusy] = useState<string | null>(null);
  const [conceptRevisions, setConceptRevisions] = useState<Record<string, ConceptRevision[]>>({});
  const [conceptShareLinks, setConceptShareLinks] = useState<Record<string, string>>({});
  const [conceptShareBusy, setConceptShareBusy] = useState<string | null>(null);
  const [scoreForm, setScoreForm] = useState({
    task: "concept.copy",
    provider: "groq",
    model: "",
    uiUxScore: 90,
    reliabilityScore: 80,
    accessibilityScore: 80,
    performanceScore: 80,
    responsivenessScore: 80,
    sampleCount: 1,
    notes: "",
  });
  const [scoreBusy, setScoreBusy] = useState(false);
  const [miOverview, setMiOverview] = useState<ModelIntelligenceOverview | null>(null);
  const [miBusy, setMiBusy] = useState(false);
  const [miLoading, setMiLoading] = useState(false);
  const [miProvider, setMiProvider] = useState("");
  const [miFreeOnly, setMiFreeOnly] = useState(false);
  const [miOpenWeight, setMiOpenWeight] = useState(false);
  const [miCapability, setMiCapability] = useState("");
  const [miQuery, setMiQuery] = useState("");
  const [miTask, setMiTask] = useState("ui_ux");
  const [miOffset, setMiOffset] = useState(0);
  const [miWeightsBusy, setMiWeightsBusy] = useState(false);
  const [qualAnswers, setQualAnswers] = useState<Record<string, string>>({});

  function applyClosingState(c: ClosingWorkflow | null) {
    setClosing(c);
    if (c) {
      setClosingForm({
        packageKey: c.packageKey || "starter",
        carePlan: c.carePlan || "essential",
        fee: c.fee != null ? String(c.fee) : "",
        depositPct: String(c.depositPct || 50),
        timelineWeeks: c.timelineWeeks ?? "",
        paymentLink: c.paymentLink ?? "",
        paymentInstructions: c.paymentInstructions ?? "",
      });
    }
  }

  useEffect(() => {
    let alive = true;
    setClosing(null);
    setClosingPortalUrl(null);
    setLeadDossier(null);
    if (!selectedLeadId || !apiEnabled() || !getToken()) return;
    void getClosing(selectedLeadId).then((result) => {
      if (!alive) return;
      if (result.ok && result.closing) applyClosingState(result.closing);
      else applyClosingState(null);
    });
    setDossierBusy(true);
    void getLeadDossier(selectedLeadId).then((result) => {
      if (!alive) return;
      setLeadDossier(result?.dossier ?? null);
      setDossierBusy(false);
    }).catch(() => { if (alive) setDossierBusy(false); });
    return () => { alive = false; };
  }, [selectedLeadId]);

  useEffect(() => {
    if (screen !== "agents" || !apiEnabled() || !getToken()) return;
    let alive = true;
    setEvalsBusy(true);
    void runQualityEvals().then((result) => {
      if (!alive) return;
      setQualityEvals(result);
      setEvalsBusy(false);
    });
    return () => { alive = false; };
  }, [screen]);

  // Refresh the Growth OS every time the screen opens so edits from Front Desk,
  // Brand, Concept Studio, Social Studio and public bookings are reflected.
  useEffect(() => {
    if (screen !== "growth" || !apiEnabled() || !getToken()) return;
    void refreshGrowthOs(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  const live = Boolean(getToken() && (leads || threads || drafts || socialPosts || facts || reconCards || socialStudio || frontdesk || mediaStudio || growthOverview));

  async function load() {
    if (!apiEnabled() || !getToken()) return;
    setLoading(true);
    try {
      const [l, t, d, p, a, f, n, r, rc, rq, pr, pb, pt, ap, cm, cs, cp, ca, mi, si, an, dq, gs, gl, gsup, gm, gos] = await Promise.all([
        listLeads(),
        listThreads(),
        listDrafts(),
        listSocialPosts(),
        listSocialAccounts(),
        listMemoryFacts(),
        listMemoryNotes(),
        listAgentRuns(),
        listReconCards({ limit: 100, sort: "account", tier: "target" }),
        getReconQueue(),
        getBusinessProfile(),
        listPlaybooks(),
        listPlaybookTemplates(),
        getAutopilot(),
        getConceptModels(),
        getConceptSystem(),
        listConceptProjects(),
        listConceptAssets(),
        getModelIntelligenceOverview({ limit: 100 }),
        getSendingIdentity(),
        getDeskAnalytics(),
        getDiscoveryQueue(),
        getSocialStudio(),
        getLocalOverview(),
        listSuppressions(),
        getMediaStudio(),
        getGrowthOverview(),
      ]);
      const allFailed = [l, t, d, p, a, f, n, r, rc, rq, pr, pb, pt, ap, cm, cs, cp, ca, mi, si, an, dq, gs.data ?? null, gl.data ?? null, gsup.data ?? null, gm.data ?? null, gos.data ?? null].every((value) => value == null);
      if (allFailed) {
        const ready = await checkApiReady();
        setApiOutage({
          kind: ready.database === "unreachable" ? "database" : "api",
          message: ready.error ?? "api_unavailable",
        });
        setLoading(false);
        return;
      }
      setApiOutage(null);
      setMiOverview(mi);
      setAutopilot(ap);
      if (ap) setAutopilotForm(ap.policy);
      setConceptModels(cm);
      setConceptSystem(cs);
      setConceptProjects(cp);
      setConceptAssets(ca);
      if (cm?.providers?.length) {
        setScoreForm((prev) => ({
          ...prev,
          provider: cm.providers.some((p) => p.provider === prev.provider) ? prev.provider : cm.providers[0]!.provider,
          model: prev.model || cm.providers[0]!.defaultModel,
        }));
      }
      setLeads(l);
      setThreads(t);
      setDrafts(d);
      setSocialPosts(p);
      setSocialAccounts(a);
      setFacts(f);
      setNotes(n);
      setRuns(r);
      setReconCards(rc?.cards ?? null);
      setReconTotal(rc?.total ?? 0);
      setReconStats(rc?.stats ?? null);
      const firstCard = rc?.cards?.[0];
      if (rc?.cards?.some((c) => c.id === selectedCardId)) {
        /* keep current selection */
      } else if (firstCard) {
        setSelectedCardId(firstCard.id);
      }
      setReconQueue(rq);
      setProfile(pr);
      if (pr) {
        setProfileForm(profileToForm(pr));
        if (pr.website) setWebsiteInput((current) => current || pr.website || "");
      }
      setPlaybooks(pb);
      setTemplates(pt);
      setAnalytics(an);
      setDiscoveryQueue(dq);
      if (gs.ok && gs.data) {
        setSocialStudio(gs.data);
        setSocialAdsSettings({
          currency: gs.data.ads.currency,
          maxDailyBudget: String(gs.data.ads.maxDailyBudget),
          maxMonthlyBudget: String(gs.data.ads.maxMonthlyBudget),
          metaAdAccountId: gs.data.ads.metaAdAccountId,
        });
      }
      if (gl.ok && gl.data) applyFrontdesk(gl.data, true);
      if (gsup.ok && gsup.data) setSuppressions(gsup.data.suppressions);
      if (gm.ok && gm.data) setMediaStudio(gm.data);
      if (gos.ok && gos.data) applyGrowthOverview(gos.data, true);
      if (si) {
        setSendingIdentity(si.identity);
        setSendingHealth(si.health);
        setSendingForm({
          fromName: si.identity.fromName,
          fromEmail: si.identity.fromEmail,
          replyTo: si.identity.replyTo,
          physicalAddress: si.identity.physicalAddress,
          sendingDomain: si.identity.sendingDomain,
        });
        setSendingMailboxes(si.mailboxes ?? []);
        if (si.warmup) setSendingWarmup(si.warmup);
      }
    } finally {
      setLoading(false);
    }
  }

  async function onRetryConnection() {
    setLoading(true);
    const ready = await checkApiReady();
    if (!ready.ok) {
      setApiOutage({
        kind: ready.database === "unreachable" ? "database" : "api",
        message: ready.error ?? "api_unavailable",
      });
      setLoading(false);
      return;
    }
    setApiOutage(null);
    await load();
    setLoading(false);
  }

  async function onProfileFromWebsite() {
    if (!websiteInput.trim()) {
      setNotice("Enter your website address first.");
      return;
    }
    setBrandBusy(true);
    const result = await draftProfileFromWebsite(websiteInput.trim());
    setBrandBusy(false);
    if (!result.profile) {
      setNotice(result.error === "invalid_url" ? "Enter a valid website address." : "Could not read that website. Fill the profile manually or try a different URL.");
      return;
    }
    setProfileForm(profileToForm(result.profile));
    setNotice(`Website analysed with ${result.provider ?? "AI"}. Review the draft profile below and press Save profile.`);
  }

  async function onSaveProfile() {
    setBrandBusy(true);
    const saved = await saveBusinessProfile({
      companyName: profileForm.companyName.trim(),
      website: profileForm.website.trim(),
      description: profileForm.description.trim(),
      whatWeSell: profileForm.whatWeSell.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean),
      offers: profileForm.offers.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean),
      proof: profileForm.proof.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
      targetCustomers: profileForm.targetCustomers.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean),
      signature: profileForm.signature,
      senderEmail: profileForm.senderEmail.trim(),
      bookingLink: profileForm.bookingLink.trim(),
    });
    setBrandBusy(false);
    if (!saved) {
      setNotice("Could not save the profile. Check the company name and API connection.");
      return;
    }
    setProfile(saved);
    setProfileForm(profileToForm(saved));
    const freshFacts = await listMemoryFacts();
    if (freshFacts) setFacts(freshFacts);
    setNotice("Business profile saved. New drafts and suggestions will use these details.");
  }

  async function onUseTemplate(templateId: string) {
    setBrandBusy(true);
    const created = await usePlaybookTemplate(templateId);
    setBrandBusy(false);
    if (!created) {
      setNotice("Could not activate that playbook template.");
      return;
    }
    const fresh = await listPlaybooks();
    setPlaybooks(fresh);
    setNotice(`Playbook “${created.name}” is now active.`);
  }

  async function onActivatePlaybook(id: string) {
    setBrandBusy(true);
    const updated = await activatePlaybook(id);
    setBrandBusy(false);
    if (!updated) {
      setNotice("Could not activate that playbook.");
      return;
    }
    const fresh = await listPlaybooks();
    setPlaybooks(fresh);
    setNotice(`Playbook “${updated.name}” is now active.`);
  }

  function markCardPromoted(previousStatus: string) {
    if (previousStatus === "imported") return;
    setReconStats((current) =>
      current
        ? {
            ...current,
            promoted: current.promoted + 1,
            screened: Math.max(0, current.screened - 1),
          }
        : current,
    );
  }

  function reconCardEmail(c: ReconCardSummary): string | null {
    return (
      c.card.identity?.emails?.[0] ??
      (c.card.contacts ?? []).find((x) => x.type === "email")?.value ??
      null
    );
  }

  function openCard(id: string) {
    setSelectedCardId(id);
    setCardPane("detail");
    if (window.matchMedia("(max-width: 1100px)").matches) {
      window.requestAnimationFrame(() => {
        document.querySelector(".content")?.scrollTo({ top: 0, behavior: "smooth" });
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
  }

  function closeCard() {
    setCardPane("list");
    window.requestAnimationFrame(() => {
      document.querySelector(".content")?.scrollTo({ top: 0, behavior: "smooth" });
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  async function fetchCardPage(opts: { append?: boolean; q?: string; keepPane?: boolean; sort?: ReconCardSort; tier?: string } = {}) {
    if (!apiEnabled() || !getToken()) return;
    const q = opts.q ?? cardSearchApplied;
    const sort = opts.sort ?? cardSort;
    const tier = opts.tier ?? cardTier;
    const offset = opts.append ? (reconCards?.length ?? 0) : 0;
    const page = await listReconCards({ limit: 100, offset, q, sort, tier });
    if (!page) {
      setNotice("Could not load candidates. Check your connection and try again.");
      return;
    }
    setReconTotal(page.total);
    if (page.stats) setReconStats(page.stats);
    if (opts.append) {
      setReconCards((current) => {
        const base = current ?? [];
        const seen = new Set(base.map((c) => c.id));
        return [...base, ...page.cards.filter((c) => !seen.has(c.id))];
      });
    } else {
      setReconCards(page.cards);
      setSelectedCardId((current) => (current && page.cards.some((c) => c.id === current) ? current : page.cards[0]?.id ?? null));
      if (!opts.keepPane) setCardPane("list");
    }
  }

  async function onSearchCards(event: FormEvent) {
    event.preventDefault();
    const q = cardSearch.trim();
    setCardSearchApplied(q);
    setCardsBusy(true);
    await fetchCardPage({ q });
    setCardsBusy(false);
  }

  async function onClearCardSearch() {
    setCardSearch("");
    setCardSearchApplied("");
    setCardsBusy(true);
    await fetchCardPage({ q: "" });
    setCardsBusy(false);
  }

  async function onLoadMoreCards() {
    setLoadingMoreCards(true);
    await fetchCardPage({ append: true });
    setLoadingMoreCards(false);
  }

  async function onRefreshCards() {
    setCardsBusy(true);
    await fetchCardPage({ q: cardSearchApplied, keepPane: true });
    const freshQueue = await getReconQueue();
    if (freshQueue) setReconQueue(freshQueue);
    setCardsBusy(false);
    setNotice("Candidates refreshed.");
  }

  async function onFindProspects() {
    if (!apiEnabled() || !getToken()) {
      setNotice("Sign in to find prospects.");
      return;
    }
    setFindingProspects(true);
    const result = await findProspects(20);
    setFindingProspects(false);
    if (!result.ok) {
      setNotice(result.hint || "Could not search for prospects right now. Please try again.");
      return;
    }
    setScreen("candidates");
    await fetchCardPage({ q: cardSearchApplied, sort: cardSort, tier: cardTier, keepPane: true });
    const freshQueue = await getReconQueue();
    if (freshQueue) setReconQueue(freshQueue);
    if (result.added) {
      setNotice(`Added ${result.added} starter prospect${result.added === 1 ? "" : "s"} matched to your business.`);
    } else if (result.total) {
      setNotice(`Your candidate shortlist is ready with ${result.total} prospect${result.total === 1 ? "" : "s"}.`);
    } else {
      setNotice("No starter prospects are available yet. Try again after more screening runs.");
    }
  }

  async function onChangeSort(next: ReconCardSort) {
    setCardSort(next);
    setCardsBusy(true);
    await fetchCardPage({ q: cardSearchApplied, keepPane: true, sort: next });
    setCardsBusy(false);
  }

  async function onChangeTier(next: typeof cardTier) {
    setCardTier(next);
    setCardsBusy(true);
    await fetchCardPage({ q: cardSearchApplied, keepPane: true, tier: next });
    setCardsBusy(false);
  }

  async function onPromoteCard(cardId: string) {
    const previous = (reconCards ?? []).find((c) => c.cardId === cardId);
    setPromotingId(cardId);
    const result = await promoteReconCard(cardId);
    setPromotingId(null);
    if (!result) {
      setNotice("Could not promote that card. Check you are signed in and the card still exists.");
      return;
    }
    setReconCards((current) => (current ?? []).map((c) => (c.cardId === cardId ? result.card : c)));
    if (previous) markCardPromoted(previous.status);
    setLeads(await listLeads());
    setNotice(`Promoted ${result.lead.business} into the Pipeline. No message was sent; drafts still need your approval.`);
  }

  async function onDraftFromCard(card: ReconCardSummary) {
    setDraftingCardId(card.cardId);
    const promoted = await promoteReconCard(card.cardId);
    if (!promoted) {
      setDraftingCardId(null);
      setNotice("Could not start a draft for that card. Check you are signed in and try again.");
      return;
    }
    setReconCards((current) => (current ?? []).map((c) => (c.cardId === card.cardId ? promoted.card : c)));
    markCardPromoted(card.status);
    setLeads(await listLeads());
    const result = await draftLeadEmail(promoted.lead.id);
    setDraftingLeadId(promoted.lead.id);
    const freshDrafts = await listDrafts();
    setDraftingLeadId(null);
    setDraftingCardId(null);
    if (freshDrafts) setDrafts(freshDrafts);
    if (!result.draft) {
      setNotice(
        result.error === "no_email"
          ? `${card.name} is in the Pipeline, but has no email address on file yet. Add one before drafting.`
          : draftFailureText(
              result,
              `Promoted ${card.name}, but the draft could not be generated. You can retry from the Pipeline.`,
            ),
      );
      return;
    }
    const how = result.provider === "template" ? "a grounded template" : `${result.provider} (${result.model})`;
    setNotice(`Custom email drafted for ${card.name} using ${how}. Review, edit, approve and send it in Approvals.`);
    setDraftFilter("action");
    setScreen("approvals");
  }

  async function onPrepareDrafts(count: number) {
    if (batchBusy) return;
    const cards = reconCards ?? [];
    // Skip duplicate cards, dismissed cards and anything already in Pipeline
    // (including another card pointing at the same email or business name).
    const seenEmails = new Set<string>();
    const seenNames = new Set<string>();
    for (const c of cards) {
      if (c.status !== "imported") continue;
      const email = reconCardEmail(c)?.trim().toLowerCase();
      if (email) seenEmails.add(email);
      const name = c.name.trim().toLowerCase();
      if (name) seenNames.add(name);
    }
    const pool: ReconCardSummary[] = [];
    for (const c of cards) {
      if (c.status === "imported" || c.status === "dismissed") continue;
      if (c.accountTier && !["enterprise", "core", "high_ticket_local"].includes(String(c.accountTier))) continue;
      const email = reconCardEmail(c)?.trim().toLowerCase();
      const name = c.name.trim().toLowerCase();
      if (!email || seenEmails.has(email) || (name && seenNames.has(name))) continue;
      seenEmails.add(email);
      if (name) seenNames.add(name);
      pool.push(c);
      if (pool.length >= count) break;
    }
    if (!pool.length) {
      setNotice("No new target-tier candidates with an email are loaded. Change the tier filter, refresh or load more first.");
      return;
    }
    batchCancelRef.current = false;
    setBatchBusy({ done: 0, total: pool.length, current: pool[0]?.name ?? "" });
    let created = 0;
    let failed = 0;
    let waitingReply = 0;
    let stopped = false;
    for (let i = 0; i < pool.length; i += 1) {
      if (batchCancelRef.current) {
        stopped = true;
        break;
      }
      const card = pool[i];
      if (!card) continue;
      setBatchBusy({ done: i, total: pool.length, current: card.name });
      const promoted = await promoteReconCard(card.cardId);
      if (!promoted) {
        failed += 1;
        continue;
      }
      setReconCards((current) => (current ?? []).map((c) => (c.cardId === card.cardId ? promoted.card : c)));
      markCardPromoted(card.status);
      const result = await draftLeadEmail(promoted.lead.id);
      if (result.draft) created += 1;
      else if (result.error === "awaiting_reply") waitingReply += 1;
      else failed += 1;
      setBatchBusy({ done: i + 1, total: pool.length, current: card.name });
    }
    setLeads(await listLeads());
    const freshDrafts = await listDrafts();
    if (freshDrafts) setDrafts(freshDrafts);
    setBatchBusy(null);
    setNotice(
      stopped
        ? `Stopped after ${created} draft(s). ${created ? "Review them in Approvals. " : ""}${waitingReply ? `${waitingReply} skipped (already contacted, awaiting reply). ` : ""}Nothing has been sent.`
        : `${created} draft(s) ready for review in Approvals.${waitingReply ? ` ${waitingReply} skipped because already contacted and awaiting a reply.` : ""}${failed ? ` ${failed} could not be drafted.` : ""} Nothing has been sent.`,
    );
    if (created > 0) {
      setDraftFilter("action");
      setScreen("approvals");
    }
  }

  async function onDraftLead(lead: Lead) {
    if (!lead.email) {
      setNotice("This lead has no email address on file. Add one before drafting an email.");
      return;
    }
    setDraftingLeadId(lead.id);
    const result = await draftLeadEmail(lead.id);
    const [freshLeads, freshDrafts] = await Promise.all([listLeads(), listDrafts()]);
    setDraftingLeadId(null);
    if (freshLeads) setLeads(freshLeads);
    if (freshDrafts) setDrafts(freshDrafts);
    if (!result.draft) {
      setNotice(
        result.error === "no_email"
          ? "This lead has no email address on file."
          : draftFailureText(result, "Could not draft an email. Check your connection and try again."),
      );
      return;
    }
    const how = result.provider === "template" ? "a grounded template" : `${result.provider} (${result.model})`;
    setNotice(`Custom draft ready for ${lead.business} using ${how}. Review, approve and send it in Approvals.`);
    setDraftFilter("action");
    setScreen("approvals");
  }

  async function onGenerateDocument(kind: "quotation" | "contract", lead: Lead) {
    const popup = window.open("", "_blank", "width=980,height=1200");
    setDocBusy(`${kind}:${lead.id}`);
    const result = kind === "quotation"
      ? await generateQuotation({
          leadId: lead.id,
          packageKey: docPackage,
          ...(docCare === "auto" ? {} : { carePlan: docCare }),
        })
      : await generateContract({ leadId: lead.id, packageKey: docPackage });
    setDocBusy(null);
    if (!result?.html) {
      popup?.close();
      setNotice("Could not generate the document. Check your connection and try again.");
      return;
    }
    if (!popup) {
      setNotice("Allow pop-ups in the browser to open the printable quotation or contract.");
      return;
    }
    popup.document.open();
    popup.document.write(result.html);
    popup.document.close();
    popup.focus();
    setTimeout(() => {
      try {
        popup.print();
      } catch {
        /* user can still press the Save / print PDF button */
      }
    }, 650);
    setNotice(
      kind === "quotation"
        ? `Quotation ready for ${lead.business}. Use Save / print PDF in the new tab.`
        : `Contract ready for ${lead.business}. Use Save / print PDF in the new tab.`,
    );
  }

  function closingPayload() {
    const fee = closingForm.fee.trim() === "" ? undefined : Number(closingForm.fee);
    return {
      packageKey: closingForm.packageKey,
      carePlan: closingForm.carePlan,
      ...(fee != null && Number.isFinite(fee) ? { fee } : {}),
      depositPct: Number(closingForm.depositPct) || 50,
      ...(closingForm.timelineWeeks.trim() ? { timelineWeeks: closingForm.timelineWeeks.trim() } : {}),
      ...(closingForm.paymentLink.trim() ? { paymentLink: closingForm.paymentLink.trim() } : {}),
      ...(closingForm.paymentInstructions.trim() ? { paymentInstructions: closingForm.paymentInstructions.trim() } : {}),
    };
  }

  function closingErrorText(code: string | undefined): string {
    if (!code) return "unknown error";
    const map: Record<string, string> = {
      scope_not_confirmed: "Confirm the scope first before sending a quotation or agreement.",
      quote_must_be_sent_before_contract: "Send the quotation first; then send the service agreement.",
      email_not_configured: "Email sending is not configured on the API (Resend key missing).",
      lead_email_missing: "This lead has no valid email address on file.",
      lead_opted_out: "This lead opted out; closing emails are blocked.",
      email_bounced: "This email previously bounced; fix the address before sending.",
      email_complained: "This email previously complained; sending is blocked.",
      api_not_configured: "API URL is not configured for this Desk build.",
      network_error: "Network error — check your connection and try again.",
    };
    return map[code] ?? code;
  }

  async function onSaveClosing(lead: Lead) {
    setClosingBusy(`save:${lead.id}`);
    const result = await saveClosing(lead.id, closingPayload());
    setClosingBusy(null);
    if (!result.ok || !result.closing) {
      setNotice(`Could not save closing details: ${closingErrorText(result.error)}`);
      return;
    }
    applyClosingState(result.closing);
    setNotice(`Closing details saved for ${lead.business}. Quote ${result.closing.quoteNumber} and agreement ${result.closing.agreementNumber} regenerated.`);
  }

  async function onConfirmClosing(lead: Lead, autoSend: boolean) {
    setClosingBusy(`${autoSend ? "confirm-send" : "confirm"}:${lead.id}`);
    const result = await confirmClosingScope(lead.id, { ...closingPayload(), autoSend });
    setClosingBusy(null);
    if (!result.ok || !result.closing) {
      setNotice(`Could not confirm scope: ${closingErrorText(result.error)}`);
      return;
    }
    applyClosingState(result.closing);
    if (autoSend) {
      if (result.autoSend?.ok) setNotice(`Scope confirmed and quotation ${result.closing.quoteNumber} emailed to ${lead.email}.`);
      else setNotice(`Scope confirmed, but quotation email was not sent: ${closingErrorText(result.autoSend?.error)}. You can send it from the closing panel.`);
    } else {
      setNotice(`Scope confirmed for ${lead.business}. Quote ${result.closing.quoteNumber} is ready; sending is unlocked.`);
    }
  }

  async function onIssueClosingPortal(lead: Lead) {
    setClosingBusy(`portal:${lead.id}`);
    const result = await issueClosingPortal(lead.id, 14);
    setClosingBusy(null);
    if (!result.ok || !result.portalUrl) {
      setNotice(`Could not issue client portal link: ${closingErrorText(result.error)}`);
      return;
    }
    if (result.closing) applyClosingState(result.closing);
    setClosingPortalUrl(result.portalUrl);
    try { await navigator.clipboard.writeText(result.portalUrl); } catch { /* clipboard may be blocked */ }
    setNotice(`Client portal link issued for ${lead.business} (expires ${result.expiresAt ? shortDate(result.expiresAt) : "in 14 days"}) and copied to clipboard. Share only with the client.`);
  }

  async function onSendClosing(lead: Lead, kind: "assets" | "quote" | "contract" | "deposit") {
    setClosingBusy(`send-${kind}:${lead.id}`);
    const result = await sendClosingEmail(lead.id, kind);
    setClosingBusy(null);
    if (!result.ok) {
      setNotice(`Email not sent: ${closingErrorText(result.error)}`);
      return;
    }
    if (result.closing) applyClosingState(result.closing);
    if (result.portalUrl) setClosingPortalUrl(result.portalUrl);
    const labels: Record<string, string> = { assets: "asset request", quote: "quotation", contract: "service agreement", deposit: "deposit instructions" };
    setNotice(`${labels[kind]} emailed to ${lead.email}. A secure client portal link was included; the client can upload assets and e-sign there.`);
  }

  async function onSetClosingStatus(lead: Lead, status: string) {
    setClosingBusy(`status:${lead.id}`);
    const result = await setClosingStatus(lead.id, status);
    setClosingBusy(null);
    if (!result.ok || !result.closing) {
      setNotice(`Could not update closing status: ${closingErrorText(result.error)}`);
      return;
    }
    applyClosingState(result.closing);
    setNotice(status === "won" ? `${lead.business} marked Won.` : status === "lost" ? `${lead.business} marked Lost.` : `Closing status updated to ${status}.`);
    if (status === "won" || status === "lost") {
      const fresh = await listLeads();
      if (fresh) setLeads(fresh);
    }
  }

  async function onDeleteDraft(draft: Draft) {
    setDeletingDraftId(draft.id);
    const ok = await deleteDraft(draft.id);
    setDeletingDraftId(null);
    if (!ok) {
      setNotice("Could not delete the draft. Check your connection and try again.");
      return;
    }
    setConfirmDeleteDraftId(null);
    if (editingDraftId === draft.id) setEditingDraftId(null);
    if (confirmSendDraftId === draft.id) setConfirmSendDraftId(null);
    const freshDrafts = await listDrafts();
    if (freshDrafts) setDrafts(freshDrafts);
    const freshLeads = await listLeads();
    if (freshLeads) setLeads(freshLeads);
    setNotice("Draft deleted. Nothing was sent.");
  }

  async function onSetTarget(lead: Lead, demoted: boolean) {
    setDemotingLeadId(lead.id);
    const updated = await updateLead(lead.id, { demoted });
    const [freshLeads, freshDrafts] = await Promise.all([listLeads(), listDrafts()]);
    setDemotingLeadId(null);
    if (!updated) {
      setNotice("Could not update target status. Check your connection and try again.");
      return;
    }
    if (freshLeads) setLeads(freshLeads);
    if (freshDrafts) setDrafts(freshDrafts);
    setConfirmSendDraftId(null);
    setConfirmDeleteDraftId(null);
    setNotice(
      demoted
        ? `${lead.business} demoted from target accounts. Open drafts were rejected and automatic outreach will skip this client. Restore target status from Pipeline any time.`
        : `${lead.business} restored to target accounts. You can draft again when ready.`,
    );
  }

  async function refreshSocial() {
    const [p, a] = await Promise.all([listSocialPosts(), listSocialAccounts()]);
    setSocialPosts(p);
    setSocialAccounts(a);
  }

  async function onDraft() {
    if (!draftBrief.trim()) return;
    setDrafting(true);
    const result = await draftSocialPost(draftBrief.trim(), postPlatforms[0] ?? "instagram");
    setDrafting(false);
    if (!result.text) {
      setNotice(
        result.error === "memory_empty"
          ? "Load the company facts in Memory before drafting."
          : result.error === "no_llm_configured"
            ? "No drafting provider is configured on the API."
            : "Draft failed. Try again."
      );
      return;
    }
    setPostBody(result.text);
    setNotice(`Drafted with ${result.provider ?? "the model"}. Edit it before saving.`);
  }

  async function onCreatePost(event: FormEvent) {    event.preventDefault();
    if (!postBody.trim() || postPlatforms.length === 0) return;
    setBusy(true);
    const created = await createSocialPost({
      body: postBody.trim(),
      platforms: postPlatforms,
      mediaUrl: postMedia.trim() || undefined,
      scheduledAt: postWhen ? new Date(postWhen).toISOString() : null,
    });
    setBusy(false);
    if (!created) {
      setNotice("Could not save the post.");
      return;
    }
    setPostBody("");
    setPostMedia("");
    setPostWhen("");
    setSocialSelectedMedia(null);
    await refreshSocial();
    setNotice("Draft saved. Submit it for approval when ready.");
  }

  async function onPostAction(id: string, action: "submit" | "approve" | "publish") {    const fn = action === "submit" ? submitSocialPost : action === "approve" ? approveSocialPost : publishSocialPost;
    const updated = await fn(id);
    if (!updated) {
      setNotice("That action did not go through.");
      return;
    }
    await refreshSocial();
    if (action === "publish") {
      const ok = Object.values(updated.results ?? {}).some((entry) => entry.ok);
      setNotice(ok ? "Published." : "Nothing sent: no channel is connected for those platforms yet.");
    }
  }

  function initGrowthTruthForm(truth: GrowthTruthInfo) {
    setGrowthTruthDraft(truth);
    setGrowthTruthText({
      whatWeSell: truth.whatWeSell.join("\n"),
      valueProps: truth.valueProps.join("\n"),
      offers: truth.offers.join("\n"),
      proof: truth.proof.join("\n"),
      highlights: truth.highlights.join("\n"),
      targetCustomers: truth.targetCustomers.join("\n"),
      tone: truth.tone.join("\n"),
      bannedClaims: truth.bannedClaims.join("\n"),
      signature: truth.signature,
    });
  }

  function applyGrowthOverview(data: GrowthOverviewInfo, syncTruth = false) {
    setGrowthOverview(data);
    if (syncTruth || !growthTruthDraft) initGrowthTruthForm(data.truth);
  }

  async function refreshGrowthOs(syncTruth = false): Promise<GrowthOverviewInfo | null> {
    const res = await getGrowthOverview();
    if (res.ok && res.data) {
      applyGrowthOverview(res.data, syncTruth);
      return res.data;
    }
    setNotice("Could not load Growth OS right now. Please try again.");
    return null;
  }

  function linesOf(value: string): string[] {
    return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  }

  async function onSaveGrowthTruth(event: FormEvent) {
    event.preventDefault();
    if (!growthTruthDraft) return;
    setGrowthBusy("truth-save");
    const payload: Partial<GrowthTruthInfo> = {
      ...growthTruthDraft,
      services: growthTruthDraft.services.filter((service) => service.name.trim()),
      whatWeSell: linesOf(growthTruthText.whatWeSell),
      valueProps: linesOf(growthTruthText.valueProps),
      offers: linesOf(growthTruthText.offers),
      proof: linesOf(growthTruthText.proof),
      highlights: linesOf(growthTruthText.highlights),
      targetCustomers: linesOf(growthTruthText.targetCustomers),
      tone: linesOf(growthTruthText.tone),
      bannedClaims: linesOf(growthTruthText.bannedClaims),
      signature: growthTruthText.signature,
    };
    const res = await saveGrowthTruth(payload);
    setGrowthBusy(null);
    if (!res.ok || !res.data) {
      setNotice("Could not save Business Truth right now. Please try again.");
      return;
    }
    await Promise.all([refreshGrowthOs(true), refreshFrontdesk(true)]);
    const freshProfile = await getBusinessProfile();
    if (freshProfile) {
      setProfile(freshProfile);
      setProfileForm(profileToForm(freshProfile));
    }
    setNotice(res.data.note);
  }

  async function onRunGrowthCheckup() {
    setGrowthBusy("checkup");
    const res = await runGrowthCheckup();
    setGrowthBusy(null);
    if (!res.ok || !res.data) {
      setNotice("Could not update your checkup right now. Please try again.");
      return;
    }
    setGrowthOverview((prev) => (prev ? { ...prev, checkup: res.data!.checkup } : prev));
    setNotice(res.data.note);
  }

  async function onToggleVisibilityChecklist(itemId: string, checked: boolean) {
    setGrowthBusy(`check:${itemId}`);
    const res = await updateVisibilityChecklist(itemId, checked);
    setGrowthBusy(null);
    if (!res.ok || !res.data) {
      setNotice("Could not update the checklist right now. Please try again.");
      return;
    }
    setGrowthOverview((prev) => (prev ? { ...prev, visibility: res.data as GrowthVisibilityInfo } : prev));
    await refreshGrowthOs(false);
  }

  async function onAddVisibilitySnapshot(event: FormEvent) {
    event.preventDefault();
    setGrowthBusy("visibility-snapshot");
    const res = await addVisibilitySnapshot({
      date: visibilitySnapshotForm.date,
      gbpViews: numberOrZero(visibilitySnapshotForm.gbpViews),
      gbpSearches: numberOrZero(visibilitySnapshotForm.gbpSearches),
      gbpCalls: numberOrZero(visibilitySnapshotForm.gbpCalls),
      gbpDirections: numberOrZero(visibilitySnapshotForm.gbpDirections),
      websiteVisits: numberOrZero(visibilitySnapshotForm.websiteVisits),
      notes: visibilitySnapshotForm.notes.trim(),
    });
    setGrowthBusy(null);
    if (!res.ok || !res.data) {
      setNotice("Could not save those numbers right now. Please try again.");
      return;
    }
    setGrowthOverview((prev) => (prev ? { ...prev, visibility: res.data as GrowthVisibilityInfo } : prev));
    setVisibilitySnapshotForm({ date: new Date().toISOString().slice(0, 10), gbpViews: "", gbpSearches: "", gbpCalls: "", gbpDirections: "", websiteVisits: "", notes: "" });
    await refreshGrowthOs(false);
    setNotice(res.data.note);
  }

  async function onDeleteVisibilitySnapshot(id: string) {
    setGrowthBusy(`snapshot:${id}`);
    const res = await deleteVisibilitySnapshot(id);
    setGrowthBusy(null);
    if (!res.ok || !res.data) {
      setNotice("Could not remove that entry right now. Please try again.");
      return;
    }
    setGrowthOverview((prev) => (prev ? { ...prev, visibility: res.data as GrowthVisibilityInfo } : prev));
    await refreshGrowthOs(false);
    setNotice(res.data.note);
  }

  async function onStartVisibilityOAuth(provider: "google_business" | "search_console") {
    setGrowthBusy(`oauth:${provider}`);
    const res = await startVisibilityOAuth(provider);
    setGrowthBusy(null);
    if (!res.ok || !res.data?.url) {
      setNotice("Google connection isn't available right now. You can still use the checklist and monthly numbers below.");
      return;
    }
    window.location.href = res.data.url;
  }

  async function onSyncVisibility(provider: "google_business" | "search_console") {
    setGrowthBusy(`sync:${provider}`);
    const res = await syncVisibility(provider);
    setGrowthBusy(null);
    if (!res.ok || !res.data) {
      setNotice("Could not refresh Google data right now. Please try again.");
      return;
    }
    setGrowthOverview((prev) => (prev ? { ...prev, visibility: res.data as GrowthVisibilityInfo } : prev));
    await refreshGrowthOs(false);
    setNotice(res.data.note);
  }

  async function onDisconnectVisibility(provider: "google_business" | "search_console") {
    setGrowthBusy(`disconnect:${provider}`);
    const res = await disconnectVisibility(provider);
    setGrowthBusy(null);
    if (!res.ok || !res.data) {
      setNotice("Could not disconnect Google right now. Please try again.");
      return;
    }
    setGrowthOverview((prev) => (prev ? { ...prev, visibility: res.data as GrowthVisibilityInfo } : prev));
    await refreshGrowthOs(false);
    setNotice(res.data.note);
  }

  function onGrowthAction(action: GrowthActionInfo) {
    if (action.screen === "growth") {
      setScreen("growth");
      const tab = action.tab === "truth" || action.tab === "visibility" || action.tab === "attribution" ? action.tab : "overview";
      setGrowthTab(tab);
      return;
    }
    if (action.screen === "social" && action.tab) setSocialTab(action.tab as "compose" | "calendar" | "inbox" | "reviews" | "ads");
    if (action.screen === "media" && action.tab) setMediaTab(action.tab as "generate" | "offercards" | "arrival" | "library" | "providers");
    if (action.screen === "frontdesk" && action.tab) setFrontdeskTab(action.tab as "bookings" | "setup" | "customers" | "tools");
    if (action.screen === "pipeline") setPipelineView("list");
    setScreen(action.screen as Screen);
  }

  function onGrowthInboxItem(item: UnifiedInboxItemInfo) {
    if (item.action.screen === "social") {
      setScreen("social");
      setSocialTab("inbox");
    } else if (item.action.screen === "inbox") {
      setScreen("inbox");
      if (item.action.threadId) setSelectedThreadId(item.action.threadId);
    } else if (item.action.screen === "frontdesk") {
      setScreen("frontdesk");
      setFrontdeskTab("bookings");
    } else {
      setScreen("pipeline");
      if (item.leadId) setSelectedLeadId(item.leadId);
    }
  }

  async function refreshMediaStudio(showError = true): Promise<MediaStudioInfo | null> {
    const res = await getMediaStudio();
    if (res.ok && res.data) {
      setMediaStudio(res.data);
      return res.data;
    }
    if (showError) setNotice(res.hint ?? res.error ?? "Could not load Media Studio.");
    return null;
  }

  async function syncConceptAssetsFromLibrary() {
    const fresh = await listConceptAssets();
    if (fresh) setConceptAssets(fresh);
  }

  function mediaCopy(text: string, label: string) {
    void navigator.clipboard.writeText(text).then(() => setNotice(`${label} copied.`)).catch(() => setNotice(`Could not copy ${label.toLowerCase()} automatically — select and copy it manually.`));
  }

  async function onSaveMediaProvider(event: FormEvent) {
    event.preventDefault();
    if (!mediaProviderForm.secret.trim()) return;
    setMediaBusy("provider-save");
    const res = await saveMediaProvider({
      provider: mediaProviderForm.provider,
      secret: mediaProviderForm.secret.trim(),
      ...(mediaProviderForm.modelId.trim() ? { modelId: mediaProviderForm.modelId.trim() } : {}),
      ...(mediaProviderForm.provider === "openai" && mediaProviderForm.baseUrl.trim() ? { baseUrl: mediaProviderForm.baseUrl.trim() } : {}),
    });
    setMediaBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not save the media provider key.");
      return;
    }
    setMediaProviderForm({ ...mediaProviderForm, secret: "" });
    await refreshMediaStudio(false);
    setNotice("Provider key saved securely.");
  }

  async function onDeleteMediaProvider(provider: string, label: string) {
    setMediaBusy(`provider-del:${provider}`);
    const res = await deleteMediaProvider(provider);
    setMediaBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not remove the provider key.");
      return;
    }
    await refreshMediaStudio(false);
    setNotice(`${label} key removed.`);
  }

  async function onUploadMediaAssets(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    setMediaBusy("upload");
    let ok = 0;
    let failed = 0;
    let lastError = "";
    for (const file of files.slice(0, 4)) {
      if (file.size > 8 * 1024 * 1024) {
        failed += 1;
        lastError = `${file.name} is over 8MB`;
        continue;
      }
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = () => reject(reader.error ?? new Error("read_failed"));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.replace(/^data:[^;]+;base64,/i, "");
        const isVideo = /^video\//i.test(file.type) || /\.(mp4|webm)$/i.test(file.name);
        const res = await uploadMediaAsset({
          kind: isVideo ? "video" : "image",
          filename: file.name,
          base64,
          ...(mediaUploadDesc.trim() ? { description: mediaUploadDesc.trim(), alt: mediaUploadDesc.trim() } : {}),
        });
        if (res.ok) ok += 1;
        else {
          failed += 1;
          lastError = res.hint ?? res.error ?? "upload_failed";
        }
      } catch {
        failed += 1;
        lastError = "Could not read file";
      }
    }
    setMediaBusy(null);
    setMediaUploadDesc("");
    await refreshMediaStudio(false);
    setNotice(ok ? `${ok} file${ok === 1 ? "" : "s"} uploaded and optimised${failed ? `; ${failed} failed (${lastError})` : ""}.` : `No files uploaded${lastError ? ` (${lastError})` : ""}. Use JPG/PNG/WebP/AVIF or MP4/WebM up to 8MB.`);
  }

  async function onDeleteMediaAsset(item: MediaAssetInfo) {
    setMediaBusy(`asset:${item.id}`);
    const res = await deleteMediaAsset(item.id);
    setMediaBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not delete the asset.");
      return;
    }
    if (offerForm.assetId === item.id) setOfferForm((prev) => ({ ...prev, assetId: "" }));
    if (arrivalForm.entranceAssetId === item.id) setArrivalForm((prev) => ({ ...prev, entranceAssetId: "" }));
    setArrivalForm((prev) => ({ ...prev, interiorAssetIds: prev.interiorAssetIds.filter((id) => id !== item.id) }));
    await refreshMediaStudio(false);
    await syncConceptAssetsFromLibrary();
    setNotice("Asset deleted from your library.");
  }

  async function onGenerateMediaJob(event: FormEvent) {
    event.preventDefault();
    if (!mediaJobForm.prompt.trim() && mediaJobForm.sourceAssetIds.length === 0) {
      setNotice("Describe what to create or attach a reference photo.");
      return;
    }
    let providerInput: Record<string, unknown> | undefined;
    if (mediaJobForm.providerInput.trim()) {
      try {
        const parsed = JSON.parse(mediaJobForm.providerInput) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not_object");
        providerInput = parsed as Record<string, unknown>;
      } catch {
        setNotice("Advanced model input must be a JSON object, e.g. {\"seed\": 42}.");
        return;
      }
    }
    setMediaBusy("generate");
    const res = await createMediaJob({
      kind: mediaJobForm.kind,
      provider: mediaJobForm.provider,
      mode: mediaJobForm.mode,
      prompt: mediaJobForm.prompt.trim(),
      ...(mediaJobForm.model.trim() ? { model: mediaJobForm.model.trim() } : {}),
      sourceAssetIds: mediaJobForm.sourceAssetIds,
      aspectRatio: mediaJobForm.aspectRatio,
      ...(mediaJobForm.kind === "video" ? { durationSeconds: numberOrZero(mediaJobForm.durationSeconds) || 5 } : {}),
      ...(mediaJobForm.description.trim() ? { description: mediaJobForm.description.trim() } : {}),
      ...(providerInput ? { providerInput } : {}),
    });
    setMediaBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not start generation.");
      return;
    }
    setMediaLastJob(res.data.job);
    setMediaLastAssets([...(res.data.asset ? [res.data.asset] : []), ...(res.data.assets ?? [])]);
    await refreshMediaStudio(false);
    if (res.data.job.status === "completed") await syncConceptAssetsFromLibrary();
    setNotice(`${res.data.note}${res.data.job.error ? ` (${res.data.job.error})` : ""}`);
  }

  async function onPollMediaJob(job: MediaJobInfo) {
    setMediaBusy(`poll:${job.id}`);
    const res = await pollMediaJob(job.id);
    setMediaBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not check job status.");
      return;
    }
    setMediaLastJob(res.data.job);
    if (res.data.asset || res.data.assets) {
      setMediaLastAssets([...(res.data.asset ? [res.data.asset] : []), ...(res.data.assets ?? [])]);
    }
    await refreshMediaStudio(false);
    if (res.data.job.status === "completed") await syncConceptAssetsFromLibrary();
    setNotice(`${res.data.note}${res.data.job.error ? ` (${res.data.job.error})` : ""}`);
  }

  async function onGenerateOfferCards(event: FormEvent) {
    event.preventDefault();
    if (!offerForm.assetId) {
      setNotice("Choose a product or place photo from the library first.");
      return;
    }
    if (!offerForm.headline.trim()) {
      setNotice("Add the main headline for the offer card.");
      return;
    }
    if (!offerForm.formats.length) {
      setNotice("Choose at least one format.");
      return;
    }
    setMediaBusy("offercards");
    const res = await createOfferCards({
      assetId: offerForm.assetId,
      ...(offerForm.logoAssetId ? { logoAssetId: offerForm.logoAssetId } : {}),
      headline: offerForm.headline.trim(),
      subline: offerForm.subline.trim(),
      offer: offerForm.offer.trim(),
      badge: offerForm.badge.trim(),
      cta: offerForm.cta.trim(),
      theme: offerForm.theme,
      formats: offerForm.formats,
    });
    setMediaBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not generate offer cards.");
      return;
    }
    setMediaLastJob(res.data.job);
    setMediaLastAssets(res.data.cards);
    await refreshMediaStudio(false);
    await syncConceptAssetsFromLibrary();
    await refreshSocialStudio(false);
    setNotice(res.data.note);
  }

  async function onBuildArrival(event: FormEvent) {
    event.preventDefault();
    if (!arrivalForm.address.trim() && !arrivalForm.destinationQuery.trim()) {
      setNotice("Enter the business address or place name first.");
      return;
    }
    const payload = {
      businessName: arrivalForm.businessName.trim(),
      tagline: arrivalForm.tagline.trim(),
      address: arrivalForm.address.trim(),
      destinationQuery: arrivalForm.destinationQuery.trim(),
      originQuery: arrivalForm.originQuery.trim(),
      ...(arrivalForm.entranceAssetId ? { entranceAssetId: arrivalForm.entranceAssetId } : {}),
      interiorAssetIds: arrivalForm.interiorAssetIds,
      ...(arrivalForm.logoAssetId ? { logoAssetId: arrivalForm.logoAssetId } : {}),
      ...(arrivalForm.videoAssetId ? { videoAssetId: arrivalForm.videoAssetId } : {}),
      phone: arrivalForm.phone.trim(),
      whatsapp: arrivalForm.whatsapp.trim(),
      email: arrivalForm.email.trim(),
      bookingUrl: arrivalForm.bookingUrl.trim(),
      mapUrl: arrivalForm.mapUrl.trim(),
    };
    setMediaBusy("arrival");
    const res = arrivalEditingId ? await updateArrival(arrivalEditingId, payload) : await createArrival(payload);
    setMediaBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not build the arrival page.");
      return;
    }
    setArrivalResult(res.data);
    setArrivalEditingId(res.data.arrival.id);
    await refreshMediaStudio(false);
    setNotice(res.data.note ?? "Arrival page saved.");
  }

  function onEditArrival(project: ArrivalProjectInfo) {
    setArrivalEditingId(project.id);
    setArrivalForm({
      businessName: project.businessName,
      tagline: project.tagline,
      address: project.address,
      destinationQuery: project.destinationQuery,
      originQuery: project.originQuery,
      entranceAssetId: project.entranceAssetId ?? "",
      interiorAssetIds: project.interiorAssetIds,
      logoAssetId: project.logoAssetId ?? "",
      videoAssetId: project.videoAssetId ?? "",
      phone: project.phone,
      whatsapp: project.whatsapp,
      email: project.email,
      bookingUrl: project.bookingUrl,
      mapUrl: project.mapUrl,
    });
    if (project.storyboard && project.publicUrl && project.mapsUrl) {
      setArrivalResult({ arrival: project, publicUrl: project.publicUrl, mapsUrl: project.mapsUrl, storyboard: project.storyboard, media: [] });
    } else {
      setArrivalResult(null);
    }
    setMediaTab("arrival");
  }

  function resetArrivalForm() {
    setArrivalEditingId(null);
    setArrivalResult(null);
    setArrivalForm({
      businessName: mediaStudio?.businessName ?? "",
      tagline: "",
      address: "",
      destinationQuery: "",
      originQuery: "",
      entranceAssetId: "",
      interiorAssetIds: [],
      logoAssetId: "",
      videoAssetId: "",
      phone: "",
      whatsapp: "",
      email: "",
      bookingUrl: "",
      mapUrl: "",
    });
  }

  async function onDeleteArrival(project: ArrivalProjectInfo) {
    setMediaBusy(`arrival-del:${project.id}`);
    const res = await deleteArrival(project.id);
    setMediaBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not delete the arrival page.");
      return;
    }
    if (arrivalEditingId === project.id) resetArrivalForm();
    await refreshMediaStudio(false);
    setNotice("Arrival page deleted. Its public link no longer works.");
  }

  async function onRecomputeArrival(project: ArrivalProjectInfo) {
    setMediaBusy(`arrival-route:${project.id}`);
    const res = await updateArrival(project.id, { recomputeRoute: true });
    setMediaBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not recompute the route.");
      return;
    }
    if (arrivalEditingId === project.id) setArrivalResult(res.data);
    await refreshMediaStudio(false);
    setNotice(res.data.note ?? "Route recomputed.");
  }

  async function onMoveLeadStage(lead: Lead, stage: string) {
    if (stage === lead.stage) return;
    const updated = await updateLead(lead.id, { stage });
    if (!updated) {
      setNotice("Could not update the stage. Check your connection and try again.");
      return;
    }
    setLeads((prev) => (prev ? prev.map((item) => (item.id === lead.id ? { ...item, ...updated } : item)) : prev));
    setNotice(`${lead.business} moved to ${stage}.`);
    void refreshFrontdesk(false);
  }

  function applyFrontdesk(data: LocalOverviewInfo, syncDraft = true) {
    setFrontdesk(data);
    if (syncDraft) setFrontdeskDraft(data.config);
    const firstActive = data.config.services.find((service) => service.active);
    setFrontdeskBookingForm((prev) => ({
      ...prev,
      date: prev.date || data.today,
      serviceId: data.config.services.some((service) => service.id === prev.serviceId && service.active) ? prev.serviceId : firstActive?.id ?? "",
    }));
  }

  async function refreshFrontdesk(syncDraft = false): Promise<LocalOverviewInfo | null> {
    const res = await getLocalOverview();
    if (res.ok && res.data) {
      applyFrontdesk(res.data, syncDraft);
      return res.data;
    }
    setNotice(res.hint ?? res.error ?? "Could not load Front Desk.");
    return null;
  }

  async function refreshSocialStudio(showError = true): Promise<SocialStudioInfo | null> {
    const res = await getSocialStudio();
    if (res.ok && res.data) {
      setSocialStudio(res.data);
      setSocialAdsSettings({
        currency: res.data.ads.currency,
        maxDailyBudget: String(res.data.ads.maxDailyBudget),
        maxMonthlyBudget: String(res.data.ads.maxMonthlyBudget),
        metaAdAccountId: res.data.ads.metaAdAccountId,
      });
      return res.data;
    }
    if (showError) setNotice(res.hint ?? res.error ?? "Could not load Social Studio.");
    return null;
  }

  async function onStartOAuth(platform: "meta" | "tiktok") {
    setSocialBusy(`oauth:${platform}`);
    const res = await startSocialOAuth(platform);
    setSocialBusy(null);
    if (!res.ok || !res.data?.url) {
      setNotice(`${platform === "tiktok" ? "TikTok" : "Facebook / Instagram"} connection isn't available right now. You can still add a manual token or publish manually.`);
      return;
    }
    setNotice(res.data.note ?? "Redirecting to connect your account.");
    window.location.href = res.data.url;
  }

  async function onDisconnectSocialAccount(id: string, label: string) {
    setSocialBusy(`disconnect:${id}`);
    const res = await disconnectSocialAccount(id);
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not disconnect that account.");
      return;
    }
    setNotice(`${label} disconnected.`);
    await refreshSocial();
    await refreshSocialStudio(false);
  }

  async function onUploadSocialMedia(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    setSocialBusy("media");
    let ok = 0;
    let failed = 0;
    let lastError = "";
    for (const file of files.slice(0, 4)) {
      if (file.size > 8 * 1024 * 1024) {
        failed += 1;
        lastError = `${file.name} is over 8MB`;
        continue;
      }
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = () => reject(reader.error ?? new Error("read_failed"));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.replace(/^data:[^;]+;base64,/i, "");
        const isVideo = /^video\//i.test(file.type) || /\.(mp4|webm)$/i.test(file.name);
        const res = await uploadSocialMedia({
          kind: isVideo ? "video" : "image",
          filename: file.name,
          base64,
          ...(socialMediaDesc.trim() ? { description: socialMediaDesc.trim(), alt: socialMediaDesc.trim() } : {}),
        });
        if (res.ok && res.data?.media) ok += 1;
        else {
          failed += 1;
          lastError = res.hint ?? res.error ?? "upload_failed";
        }
      } catch {
        failed += 1;
        lastError = "Could not read file";
      }
    }
    setSocialBusy(null);
    setSocialMediaDesc("");
    await refreshSocialStudio(false);
    setNotice(
      ok
        ? `${ok} media file${ok === 1 ? "" : "s"} optimised and ready${failed ? `; ${failed} failed (${lastError})` : ""}. Select it on a post or ad.`
        : `No media uploaded${lastError ? ` (${lastError})` : ""}. Use JPG/PNG/WebP/AVIF images or MP4/WebM video up to 8MB.`,
    );
  }

  async function onDeleteSocialMedia(item: SocialMediaItem) {
    setSocialBusy(`media:${item.id}`);
    const res = await deleteSocialMedia(item.id);
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not delete media.");
      return;
    }
    if (socialSelectedMedia?.id === item.id) {
      setSocialSelectedMedia(null);
      setPostMedia("");
    }
    await refreshSocialStudio(false);
    setNotice("Media removed from the library.");
  }

  async function onComposeSocialDraft() {
    if (!draftBrief.trim()) return;
    setDrafting(true);
    const platform = postPlatforms[0] ?? "instagram";
    const res = await composeSocialDraft({
      brief: draftBrief.trim(),
      platform,
      ...(socialSelectedMedia?.description
        ? { mediaDescription: socialSelectedMedia.description }
        : socialExtras.mediaDescription.trim()
          ? { mediaDescription: socialExtras.mediaDescription.trim() }
          : {}),
      ...(socialExtras.cta.trim() ? { cta: socialExtras.cta.trim() } : {}),
    });
    setDrafting(false);
    if (!res.ok || !res.data?.text) {
      setNotice(
        res.error === "context_empty"
          ? res.hint ?? "Add your business profile in Brand so drafts use your services and voice."
          : res.hint ?? res.error ?? "Draft failed. Try again.",
      );
      return;
    }
    setPostBody(res.data.text);
    setNotice(`Draft ready for ${platform}. Review it before saving.`);
  }

  async function onGenerateSocialPlan() {
    setSocialBusy("plan");
    const res = await generateSocialPlan({
      ...(socialExtras.planDate ? { startDate: socialExtras.planDate } : {}),
      ...(socialExtras.planFocus.trim() ? { focus: socialExtras.planFocus.trim() } : {}),
    });
    setSocialBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not generate the plan.");
      return;
    }
    await refreshSocialStudio(false);
    setSocialTab("calendar");
    setNotice(res.data.note ?? "Weekly plan generated.");
  }

  async function onUpdateSocialPlanItem(item: SocialPlanItemInfo, patch: { status?: SocialPlanItemInfo["status"]; caption?: string; idea?: string; platforms?: string[] }) {
    setSocialBusy(`plan:${item.id}`);
    const res = await updateSocialPlanItem(item.id, patch);
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not update the plan item.");
      return;
    }
    await refreshSocialStudio(false);
  }

  async function onDraftFromPlanItem(item: SocialPlanItemInfo) {
    setSocialBusy(`plan-draft:${item.id}`);
    const res = await draftFromPlanItem(item.id);
    setSocialBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not create a draft from this idea.");
      return;
    }
    await refreshSocial();
    await refreshSocialStudio(false);
    setNotice(res.data.note ?? "Draft created from the plan.");
  }

  async function onPostsFromConcept() {
    if (!socialExtras.fromConceptId) {
      setNotice("Choose a concept first.");
      return;
    }
    setSocialBusy("from-concept");
    const res = await createConceptSocialPosts(socialExtras.fromConceptId, socialExtras.conceptPlatforms);
    setSocialBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not draft posts from that concept.");
      return;
    }
    await refreshSocial();
    await refreshSocialStudio(false);
    setSocialTab("compose");
    setNotice(res.data.note ?? "Launch posts drafted from the concept.");
  }

  async function onAddSocialInboxMessage(event: FormEvent) {
    event.preventDefault();
    if (!socialInboxForm.text.trim()) return;
    setSocialBusy("inbox-add");
    const res = await addSocialInboxMessage({
      platform: socialInboxForm.platform,
      kind: socialInboxForm.kind,
      ...(socialInboxForm.fromName.trim() ? { fromName: socialInboxForm.fromName.trim() } : {}),
      ...(socialInboxForm.handle.trim() ? { handle: socialInboxForm.handle.trim() } : {}),
      text: socialInboxForm.text.trim(),
    });
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not save that message.");
      return;
    }
    setSocialInboxForm({ ...socialInboxForm, fromName: "", handle: "", text: "" });
    await refreshSocialStudio(false);
    setNotice("Message logged. Draft a grounded reply when ready.");
  }

  async function onDraftInboxReply(item: SocialInboxItemInfo) {
    setSocialBusy(`inbox-reply:${item.id}`);
    const res = await draftSocialInboxReply(item.id);
    setSocialBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not draft a reply.");
      return;
    }
    await refreshSocialStudio(false);
    setNotice(res.data.note);
  }

  async function onInboxStatus(item: SocialInboxItemInfo, status: SocialInboxItemInfo["status"]) {
    setSocialBusy(`inbox:${item.id}`);
    const res = await updateSocialInboxItem(item.id, { status });
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not update the message.");
      return;
    }
    await refreshSocialStudio(false);
  }

  async function onUpdateInboxDraft(item: SocialInboxItemInfo, replyDraft: string) {
    const res = await updateSocialInboxItem(item.id, { replyDraft });
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not save the reply draft.");
      return;
    }
    await refreshSocialStudio(false);
  }

  async function onConvertInboxLead(item: SocialInboxItemInfo) {
    setSocialBusy(`inbox-lead:${item.id}`);
    const res = await convertSocialInboxToLead(item.id);
    setSocialBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not create a lead.");
      return;
    }
    await refreshSocialStudio(false);
    const freshLeads = await listLeads();
    if (freshLeads) setLeads(freshLeads);
    setNotice(res.data.note);
  }

  async function onAddSocialReview(event: FormEvent) {
    event.preventDefault();
    if (!socialReviewForm.text.trim()) return;
    setSocialBusy("review-add");
    const res = await addSocialReview({
      platform: socialReviewForm.platform,
      author: socialReviewForm.author.trim() || "Customer",
      rating: socialReviewForm.rating,
      text: socialReviewForm.text.trim(),
      ...(socialReviewForm.reviewedAt ? { reviewedAt: socialReviewForm.reviewedAt } : {}),
    });
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not save the review.");
      return;
    }
    setSocialReviewForm({ ...socialReviewForm, author: "", text: "", reviewedAt: "" });
    await refreshSocialStudio(false);
    setNotice("Review logged. Draft a considered public reply next.");
  }

  async function onDraftReviewReply(review: SocialReviewInfo) {
    setSocialBusy(`review-reply:${review.id}`);
    const res = await draftSocialReviewReply(review.id);
    setSocialBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not draft a review reply.");
      return;
    }
    await refreshSocialStudio(false);
    setNotice(res.data.note);
  }

  async function onReviewStatus(review: SocialReviewInfo, status: SocialReviewInfo["status"]) {
    setSocialBusy(`review:${review.id}`);
    const res = await updateSocialReview(review.id, { status });
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not update the review.");
      return;
    }
    await refreshSocialStudio(false);
  }

  async function onCreateReviewRequest(event: FormEvent) {
    event.preventDefault();
    if (!socialReviewRequestForm.customerName.trim()) return;
    setSocialBusy("review-request");
    const res = await createReviewRequest({
      customerName: socialReviewRequestForm.customerName.trim(),
      contact: socialReviewRequestForm.contact.trim(),
      channel: socialReviewRequestForm.channel,
      ...(socialReviewRequestForm.service.trim() ? { service: socialReviewRequestForm.service.trim() } : {}),
    });
    setSocialBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not create the review request.");
      return;
    }
    const created = res.data;
    setSocialReviewRequestLinks((prev) => ({ ...prev, [created.request.id]: created.links }));
    setSocialReviewRequestForm({ ...socialReviewRequestForm, customerName: "", contact: "", service: "" });
    await refreshSocialStudio(false);
    setNotice([created.note, created.warning].filter(Boolean).join(" "));
  }

  async function onReviewRequestStatus(request: ReviewRequestInfo, status: ReviewRequestInfo["status"]) {
    setSocialBusy(`review-request:${request.id}`);
    const res = await updateReviewRequest(request.id, { status });
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not update the request.");
      return;
    }
    await refreshSocialStudio(false);
  }

  async function onSaveAdsSettings(event: FormEvent) {
    event.preventDefault();
    setSocialBusy("ads-settings");
    const res = await saveAdsSettings({
      currency: socialAdsSettings.currency,
      maxDailyBudget: numberOrZero(socialAdsSettings.maxDailyBudget),
      maxMonthlyBudget: numberOrZero(socialAdsSettings.maxMonthlyBudget),
      metaAdAccountId: socialAdsSettings.metaAdAccountId,
    });
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not save guardrails.");
      return;
    }
    await refreshSocialStudio(false);
    setNotice(res.data?.note ?? "Guardrails saved.");
  }

  async function onCreateAd(event: FormEvent) {
    event.preventDefault();
    setSocialBusy("ad-create");
    const res = await createAdCampaign({
      name: socialAdForm.name.trim() || `${socialAdForm.objective} campaign`,
      platform: socialAdForm.platform,
      objective: socialAdForm.objective,
      dailyBudget: numberOrZero(socialAdForm.dailyBudget),
      durationDays: numberOrZero(socialAdForm.durationDays),
      currency: socialAdsSettings.currency,
      postId: socialAdForm.postId || null,
      creativeBody: socialAdForm.creativeBody.trim(),
      mediaUrl: socialAdForm.mediaUrl.trim() || null,
      location: socialAdForm.location.trim(),
      ageMin: numberOrZero(socialAdForm.ageMin),
      ageMax: numberOrZero(socialAdForm.ageMax),
      interests: socialAdForm.interests.trim(),
      radiusKm: numberOrZero(socialAdForm.radiusKm),
    });
    setSocialBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not save the ad plan.");
      return;
    }
    await refreshSocialStudio(false);
    setSocialAdForm({ ...socialAdForm, name: "", creativeBody: "", postId: "" });
    setNotice(res.data.note);
  }

  async function onUpdateAd(campaign: AdCampaignInfo, patch: Record<string, unknown>) {
    setSocialBusy(`ad:${campaign.id}`);
    const res = await updateAdCampaign(campaign.id, patch);
    setSocialBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not update the campaign.");
      return;
    }
    await refreshSocialStudio(false);
    setNotice("Campaign updated. Nothing is live unless you push a paused shell and activate it in Ads Manager yourself.");
  }

  async function onPushAd(campaign: AdCampaignInfo) {
    setSocialBusy(`ad-push:${campaign.id}`);
    const res = await pushAdCampaign(campaign.id);
    setSocialBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not push the campaign.");
      return;
    }
    await refreshSocialStudio(false);
    setNotice(res.data.note);
  }

  async function onSaveFrontdeskConfig(applyTemplate?: string) {
    if (!frontdeskDraft) return;
    setFrontdeskBusy(applyTemplate ? `template:${applyTemplate}` : "save-config");
    const res = await saveLocalConfig(
      applyTemplate
        ? {
            applyTemplate,
            displayName: frontdeskDraft.displayName,
            phone: frontdeskDraft.phone,
            whatsapp: frontdeskDraft.whatsapp,
            email: frontdeskDraft.email,
            address: frontdeskDraft.address,
            mapUrl: frontdeskDraft.mapUrl,
            reviewLink: frontdeskDraft.reviewLink,
            currency: frontdeskDraft.currency,
          }
        : {
            displayName: frontdeskDraft.displayName,
            tagline: frontdeskDraft.tagline,
            about: frontdeskDraft.about,
            category: frontdeskDraft.category,
            phone: frontdeskDraft.phone,
            whatsapp: frontdeskDraft.whatsapp,
            email: frontdeskDraft.email,
            address: frontdeskDraft.address,
            mapUrl: frontdeskDraft.mapUrl,
            reviewLink: frontdeskDraft.reviewLink,
            currency: frontdeskDraft.currency,
            hours: frontdeskDraft.hours,
            slotStepMinutes: frontdeskDraft.slotStepMinutes,
            bufferMinutes: frontdeskDraft.bufferMinutes,
            capacity: frontdeskDraft.capacity,
            leadTimeHours: frontdeskDraft.leadTimeHours,
            maxDaysAhead: frontdeskDraft.maxDaysAhead,
            services: frontdeskDraft.services,
            faq: frontdeskDraft.faq,
          },
    );
    setFrontdeskBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not save Front Desk settings.");
      return;
    }
    await refreshFrontdesk(true);
    setNotice(applyTemplate ? "Template applied. Edit prices, FAQ answers and hours to match your business, then save." : res.data.note);
  }

  async function onRegenerateBookingToken() {
    setFrontdeskBusy("token");
    const res = await saveLocalConfig({ regenerateToken: true });
    setFrontdeskBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not regenerate the link.");
      return;
    }
    await refreshFrontdesk(true);
    setNotice("New booking link generated. The previous link stops working immediately.");
  }

  async function onCreateFrontdeskBooking(event: FormEvent) {
    event.preventDefault();
    if (!frontdeskBookingForm.serviceId || !frontdeskBookingForm.date || !frontdeskBookingForm.time || !frontdeskBookingForm.customerName.trim()) {
      setNotice("Choose a service, date, time and customer name.");
      return;
    }
    setFrontdeskBusy("booking-create");
    const res = await createLocalBooking({
      serviceId: frontdeskBookingForm.serviceId,
      date: frontdeskBookingForm.date,
      time: frontdeskBookingForm.time,
      customerName: frontdeskBookingForm.customerName.trim(),
      phone: frontdeskBookingForm.phone.trim(),
      email: frontdeskBookingForm.email.trim(),
      notes: frontdeskBookingForm.notes.trim(),
      override: frontdeskBookingForm.override,
    });
    setFrontdeskBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not create the booking.");
      return;
    }
    setFrontdeskBookingForm((prev) => ({ ...prev, customerName: "", phone: "", email: "", notes: "", time: "" }));
    await refreshFrontdesk(false);
    setNotice(`Booking saved as ${res.data.booking.ref} and linked to Leads.`);
  }

  async function onBookingStatus(booking: LocalBookingInfo, status: LocalBookingInfo["status"]) {
    setFrontdeskBusy(`booking:${booking.id}`);
    const res = await updateLocalBooking(booking.id, { status });
    setFrontdeskBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not update the booking.");
      return;
    }
    await refreshFrontdesk(false);
    setNotice(`${booking.customerName}'s ${booking.serviceName} marked ${status}.`);
  }

  async function onBookingReminder(booking: LocalBookingInfo) {
    setFrontdeskBusy(`reminder:${booking.id}`);
    const res = await getBookingReminder(booking.id);
    setFrontdeskBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not prepare the reminder.");
      return;
    }
    setFrontdeskMessage({ title: `Reminder for ${booking.customerName} (${booking.ref})`, text: res.data.message, links: res.data.links });
    setNotice(res.data.note);
  }

  async function onMarkReminderSent(booking: LocalBookingInfo) {
    setFrontdeskBusy(`reminder-sent:${booking.id}`);
    const res = await updateLocalBooking(booking.id, { reminderSentAt: true });
    setFrontdeskBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not update the booking.");
      return;
    }
    await refreshFrontdesk(false);
    setNotice(`Reminder marked sent for ${booking.ref}.`);
  }

  async function onRebookCustomer(customer: LocalCustomerInfo) {
    setFrontdeskBusy(`rebook:${customer.id}`);
    const res = await getRebookMessage(customer.id);
    setFrontdeskBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not prepare the message.");
      return;
    }
    setFrontdeskMessage({ title: `Rebooking message for ${customer.name}`, text: res.data.message, links: res.data.links });
  }

  async function onQuickReply() {
    if (!frontdeskQuickQuestion.trim()) return;
    setFrontdeskBusy("quick-reply");
    const res = await localQuickReply(frontdeskQuickQuestion.trim());
    setFrontdeskBusy(null);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not draft a reply.");
      return;
    }
    setFrontdeskQuickResult({ reply: res.data.reply, links: res.data.links });
  }

  async function onCreateTask(event: FormEvent) {
    event.preventDefault();
    if (!frontdeskTaskForm.title.trim()) return;
    setFrontdeskBusy("task-create");
    const res = await createLocalTask({
      title: frontdeskTaskForm.title.trim(),
      ...(frontdeskTaskForm.dueDate ? { dueDate: frontdeskTaskForm.dueDate } : {}),
    });
    setFrontdeskBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not add the task.");
      return;
    }
    setFrontdeskTaskForm({ title: "", dueDate: "" });
    await refreshFrontdesk(false);
  }

  async function onToggleTask(task: LocalTaskInfo) {
    setFrontdeskBusy(`task:${task.id}`);
    const res = await updateLocalTask(task.id, { done: !task.done });
    setFrontdeskBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not update the task.");
      return;
    }
    await refreshFrontdesk(false);
  }

  async function onDeleteTask(task: LocalTaskInfo) {
    setFrontdeskBusy(`task-del:${task.id}`);
    const res = await deleteLocalTask(task.id);
    setFrontdeskBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not delete the task.");
      return;
    }
    await refreshFrontdesk(false);
  }

  async function onSaveCustomerNote(customer: LocalCustomerInfo) {
    const notes = frontdeskCustomerNote?.id === customer.id ? frontdeskCustomerNote.notes : customer.notes;
    setFrontdeskBusy(`customer:${customer.id}`);
    const res = await updateLocalCustomer(customer.id, { notes });
    setFrontdeskBusy(null);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not save the customer note.");
      return;
    }
    setFrontdeskCustomerNote(null);
    await refreshFrontdesk(false);
    setNotice("Customer note saved.");
  }

  async function onImportLeads(event: FormEvent) {
    event.preventDefault();
    if (!importCsvText.trim()) {
      setNotice("Paste CSV rows or choose a .csv file first.");
      return;
    }
    setImportBusy(true);
    const res = await importLeadsCsv(importCsvText.trim(), importSource.trim() || "Import");
    setImportBusy(false);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Import failed.");
      return;
    }
    setImportResult(res.data);
    setNotice(res.data.note);
    const freshLeads = await listLeads();
    if (freshLeads) setLeads(freshLeads);
  }

  async function onImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 1_500_000) {
      setNotice("That file is larger than 1.5MB. Split it into smaller batches.");
      return;
    }
    try {
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error ?? new Error("read_failed"));
        reader.readAsText(file);
      });
      setImportCsvText(text);
      setNotice(`Loaded ${file.name} (${text.split(/\r?\n/).filter((line) => line.trim()).length} lines). Review then import.`);
    } catch {
      setNotice("Could not read that file as text.");
    }
  }

  async function onAddSuppression(event: FormEvent) {
    event.preventDefault();
    if (!suppressionEmail.trim()) return;
    setSuppressionBusy(true);
    const res = await addSuppression(suppressionEmail.trim());
    setSuppressionBusy(false);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not add suppression.");
      return;
    }
    setSuppressionEmail("");
    setNotice(res.data?.note ?? "Address suppressed.");
    const fresh = await listSuppressions();
    if (fresh.ok && fresh.data) setSuppressions(fresh.data.suppressions);
  }

  async function onDeleteSuppression(item: SuppressionInfo) {
    setSuppressionBusy(true);
    const res = await deleteSuppression(item.id);
    setSuppressionBusy(false);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not remove suppression.");
      return;
    }
    setSuppressions((prev) => prev.filter((row) => row.id !== item.id));
    setNotice("Removed from suppression list. Restore the lead manually if they should be contacted again.");
  }

  async function onExportWorkspace() {
    setExportBusy(true);
    const res = await downloadWorkspaceExport();
    setExportBusy(false);
    setNotice(res.ok ? "Workspace export downloaded as JSON." : "Could not export workspace data right now.");
  }

  function openConceptCopyEditor(project: ConceptProject) {
    const copyObj = (project.copyJson ?? {}) as Record<string, unknown>;
    setConceptCopyEditId(project.id);
    setConceptCopyEdit({
      eyebrow: String(copyObj.eyebrow ?? ""),
      headline: String(copyObj.headline ?? ""),
      headlineAccent: String(copyObj.headlineAccent ?? ""),
      subheadline: String(copyObj.subheadline ?? ""),
      primaryCta: String(copyObj.primaryCta ?? ""),
      secondaryCta: String(copyObj.secondaryCta ?? ""),
      statementTitle: String(copyObj.statementTitle ?? ""),
      statementBody: String(copyObj.statementBody ?? ""),
      servicesTitle: String(copyObj.servicesTitle ?? ""),
      servicesIntro: String(copyObj.servicesIntro ?? ""),
      approachTitle: String(copyObj.approachTitle ?? ""),
      approachIntro: String(copyObj.approachIntro ?? ""),
      closingTitle: String(copyObj.closingTitle ?? ""),
      closingBody: String(copyObj.closingBody ?? ""),
    });
    setConceptCopyServices(
      Array.isArray(copyObj.services)
        ? (copyObj.services as Array<{ title?: string; body?: string }>).map((item) => ({ title: String(item.title ?? ""), body: String(item.body ?? "") }))
        : [],
    );
    setConceptCopyApproach(
      Array.isArray(copyObj.approach)
        ? (copyObj.approach as Array<{ title?: string; body?: string }>).map((item) => ({ title: String(item.title ?? ""), body: String(item.body ?? "") }))
        : [],
    );
    const brief = (project.briefJson ?? {}) as Record<string, unknown>;
    setConceptCopyBrief({
      business: String(brief.business ?? project.business ?? ""),
      category: String(brief.category ?? project.category ?? ""),
      city: String(brief.city ?? project.city ?? ""),
      email: String(brief.email ?? ""),
      phone: String(brief.phone ?? ""),
      website: String(brief.website ?? ""),
    });
  }

  async function onSaveConceptCopy(project: ConceptProject) {
    setConceptBusy(true);
    const res = await updateConceptCopy(project.id, {
      copy: {
        ...conceptCopyEdit,
        services: conceptCopyServices,
        approach: conceptCopyApproach,
      },
      brief: conceptCopyBrief,
    });
    setConceptBusy(false);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not save the copy edits.");
      return;
    }
    setNotice(res.data.note ?? "Concept copy updated.");
    await refreshConcepts();
    if (res.data.site?.status === "live" && res.data.site.slug) {
      setConceptSiteLinks((prev) => ({ ...prev, [project.id]: res.data!.site!.url ?? prev[project.id] ?? "" }));
    }
  }

  async function onPublishConcept(project: ConceptProject) {
    setConceptBusy(true);
    const res = await publishConceptSite(project.id);
    setConceptBusy(false);
    if (!res.ok || !res.data) {
      setNotice(res.hint ?? res.error ?? "Could not publish the site.");
      return;
    }
    if (res.data.site?.url) setConceptSiteLinks((prev) => ({ ...prev, [project.id]: res.data!.site!.url! }));
    await refreshConcepts();
    setNotice(res.data.note ?? "Site published.");
  }

  async function onUnpublishConcept(project: ConceptProject) {
    setConceptBusy(true);
    const res = await unpublishConceptSite(project.id);
    setConceptBusy(false);
    if (!res.ok) {
      setNotice(res.hint ?? res.error ?? "Could not unpublish the site.");
      return;
    }
    await refreshConcepts();
    setNotice("Live site unpublished.");
  }

  useEffect(() => {
    void load();
    const onUnauthorized = () => {
      clearSession();
      setSession(false);
      setDemoMode(false);
      setApiOutage(null);
      setLeads(null);
      setThreads(null);
      setDrafts(null);
      setReconCards(null);
      setSocialPosts(null);
      setSocialAccounts(null);
      setFacts(null);
      setNotes(null);
      setRuns(null);
      setNotice("Your session expired. Sign in again to load live data.");
    };
    const onApiError = (event: Event) => {
      const detail = (event as CustomEvent<{ status?: number; error?: string }>).detail;
      if (!getToken()) return;
      setApiOutage({
        kind: /can't reach database|database server/i.test(detail?.error ?? "") ? "database" : "api",
        message: "database_unreachable",
      });
    };
    window.addEventListener("desk:unauthorized", onUnauthorized);
    window.addEventListener("desk:api-error", onApiError as EventListener);
    return () => {
      window.removeEventListener("desk:unauthorized", onUnauthorized);
      window.removeEventListener("desk:api-error", onApiError as EventListener);
    };
  }, []);

  const stats = useMemo(() => {
    if (!leads) return null;
    const replied = leads.filter((l) => l.stage === "Replied" || l.stage === "Call booked" || l.stage === "Won").length;
    const meetings = leads.filter((l) => l.stage === "Call booked" || l.stage === "Won").length;
    const needsYou = drafts?.filter((d) => d.status === "pending").length ?? 0;
    const approvedNotSent = drafts?.filter((d) => d.status === "approved").length ?? 0;
    const sentCount = drafts?.filter((d) => d.status === "sent").length ?? 0;
    return { leads: leads.length, replied, meetings, needsYou, approvedNotSent, sentCount };
  }, [leads, drafts]);

  async function onSignIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    const ok = await signIn(email.trim(), password);
    setBusy(false);
    if (!ok) {
      setNotice("Sign-in failed. Check the email and password, then try again.");
      return;
    }
    setSession(true);
    setDemoMode(false);
    setApiOutage(null);
    await load();
    setNotice("Signed in. Showing live Desk data.");
  }

  function signOutToLogin() {
    clearSession();
    setSession(false);
    setDemoMode(false);
    setApiOutage(null);
    setAuthMode("signin");
    setScreen("today");
    setMobileNavOpen(false);
    setLeads(null);
    setThreads(null);
    setDrafts(null);
    setReconCards(null);
    setSocialPosts(null);
    setSocialAccounts(null);
    setFacts(null);
    setNotes(null);
    setRuns(null);
    setSelectedLeadId(null);
    setNotice(null);
  }

  async function onStartEditDraft(draft: Draft) {
    setEditingDraftId(draft.id);
    setEditSubject(draft.subject ?? "");
    setEditBody(draft.body ?? "");
    setCopilotInstruction("");
  }

  async function onCopilotRevise(draft: Draft) {
    const instruction = copilotInstruction.trim();
    if (!instruction) {
      setNotice("Tell the copilot what to change, then press Ask copilot.");
      return;
    }
    setCopilotBusyId(draft.id);
    const result = await reviseDraftWithCopilot(draft.id, {
      instruction,
      subject: editSubject,
      body: editBody,
    });
    setCopilotBusyId(null);
    if (!result.subject || !result.body) {
      setNotice(
        result.error === "no_llm_configured"
          ? "No drafting model is configured on the API."
          : result.error === "revision_rejected"
            ? "The copilot's revision did not pass the truth/plain-language check. Try rephrasing your instruction."
            : `Copilot could not revise the draft (${result.error ?? "unknown_error"}). Your current edit is unchanged.`,
      );
      return;
    }
    setEditSubject(result.subject);
    setEditBody(result.body);
    setCopilotInstruction("");
    const how = result.provider === "template" ? "a grounded template" : `${result.provider} (${result.model})`;
    setNotice(`Copilot revised the draft using ${how}. Review it, then press Save changes.`);
  }

  async function onSaveDraft(draft: Draft) {
    if (!editBody.trim()) {
      setNotice("Draft body cannot be empty.");
      return;
    }
    setSavingDraftId(draft.id);
    const updated = await updateDraft(draft.id, { subject: editSubject.trim(), body: editBody.trim() });
    setSavingDraftId(null);
    if (!updated) {
      setNotice("Could not save the draft.");
      return;
    }
    setDrafts((rows) => rows?.map((d) => (d.id === draft.id ? updated : d)) ?? rows);
    setEditingDraftId(null);
    setNotice("Draft updated. Nothing has been sent.");
  }

  async function onApprove(draft: Draft) {
    const updated = await updateDraft(draft.id, { status: "approved" });
    if (!updated) {
      setNotice("Approve failed — the draft is unchanged.");
      return;
    }
    setDrafts((rows) => rows?.map((d) => (d.id === draft.id ? updated : d)) ?? rows);
    setConfirmSendDraftId(null);
    setNotice("Approved — not sent yet. Press Send now in Approvals to deliver it.");
  }

  async function onApproveAndSend(draft: Draft) {
    setSendingDraftId(draft.id);
    const approved = await updateDraft(draft.id, { status: "approved" });
    if (!approved) {
      setSendingDraftId(null);
      setNotice("Could not approve the draft. Nothing was sent.");
      return;
    }
    setDrafts((rows) => rows?.map((d) => (d.id === draft.id ? approved : d)) ?? rows);
    const result = await sendDraft(draft.id);
    const [freshDrafts, freshLeads] = await Promise.all([listDrafts(), listLeads()]);
    setSendingDraftId(null);
    setConfirmSendDraftId(null);
    if (freshDrafts) setDrafts(freshDrafts);
    if (freshLeads) setLeads(freshLeads);
    if (result.ok) {
      const lead = (leads ?? []).find((l) => l.id === draft.leadId);
      setNotice(`Sent to ${lead?.email ?? "the recipient"}. Delivery updates will appear on the draft.`);
      return;
    }
    setNotice(
      result.error === "channel_not_connected"
        ? `Nothing sent: ${draft.channel} is not connected yet.`
        : result.error === "missing_recipient"
          ? "Nothing sent: this lead has no email address."
          : result.hint
            ? `Nothing sent — ${result.hint}`
            : `Nothing sent (${result.error}). The draft is approved but still waiting.`,
    );
  }

  async function onSend(draft: Draft) {
    setSendingDraftId(draft.id);
    const result = await sendDraft(draft.id);
    const [freshDrafts, freshLeads] = await Promise.all([listDrafts(), listLeads()]);
    setSendingDraftId(null);
    if (freshDrafts) setDrafts(freshDrafts);
    if (freshLeads) setLeads(freshLeads);
    if (result.ok) {
      const lead = (leads ?? []).find((l) => l.id === draft.leadId);
      setNotice(`Sent to ${lead?.email ?? "the recipient"}. Delivery updates will appear on the draft.`);
      return;
    }
    setNotice(
      result.error === "channel_not_connected"
        ? `Nothing sent: ${draft.channel} is not connected yet.`
        : result.error === "missing_recipient"
          ? "Nothing sent: this lead has no email address."
          : result.error === "not_approved"
            ? "Nothing sent: approve the draft first."
            : result.hint
              ? `Nothing sent — ${result.hint}`
              : `Nothing sent (${result.error}). The draft is still here.`,
    );
  }

  async function onConnectAccount(event: FormEvent) {    event.preventDefault();
    if (!accountExternal.trim() || !accountToken.trim()) return;
    setAccountBusy(true);
    const created = await createSocialAccount({
      platform: accountPlatform,
      handle: accountHandle.trim() || undefined,
      externalId: accountExternal.trim(),
      accessToken: accountToken.trim(),
    });
    setAccountBusy(false);
    if (!created) {
      setNotice("Could not connect that channel. Check the id and token.");
      return;
    }
    setAccountToken("");
    setAccountExternal("");
    setAccountHandle("");
    await refreshSocial();
    setNotice(`${created.platform} connected.`);
  }

  async function refreshMemory() {
    const [f, n] = await Promise.all([listMemoryFacts(), listMemoryNotes()]);
    setFacts(f);
    setNotes(n);
  }

  async function onRunPipeline() {
    setAgentBusy(true);
    const result = await runAgentPipeline();
    setAgentBusy(false);
    if (!result) {
      setNotice("Pipeline run failed.");
      return;
    }
    await load();
    const ap = await getAutopilot();
    if (ap) {
      setAutopilot(ap);
      setAutopilotForm(ap.policy);
    }
    setNotice(result.summary ?? "Pipeline run complete. Review the new drafts in Approvals.");
  }

  async function onSaveAutopilot() {
    if (!autopilotForm) return;
    setAutopilotBusy(true);
    const saved = await saveAutopilot(autopilotForm);
    setAutopilotBusy(false);
    if (!saved) {
      setNotice("Could not save the autopilot policy. Check your connection.");
      return;
    }
    setAutopilotForm(saved);
    const fresh = await getAutopilot();
    if (fresh) setAutopilot(fresh);
    setNotice(
      saved.mode === "manual"
        ? "Autopilot saved in manual mode. Every draft still waits for your approval."
        : `Autopilot saved in ${saved.mode} mode. Eligible outreach and replies can now send within the policy limits.`,
    );
  }

  async function onSaveSendingIdentity() {
    if (!apiEnabled() || !getToken()) {
      setSendingMessage("Sign in to save sending settings.");
      return;
    }
    setSendingBusy(true);
    setSendingMessage(null);
    const saved = await saveSendingIdentity({
      ...sendingForm,
      mailboxes: sendingMailboxes.map(({ todayUsed: _used, todayCap: _cap, ...mailbox }) => mailbox),
      warmup: sendingWarmup,
    });
    setSendingBusy(false);
    if (!saved) {
      setSendingMessage("Could not save the sending identity. Check the connection and try again.");
      return;
    }
    setSendingIdentity(saved.identity);
    setSendingHealth(saved.health);
    setSendingMailboxes(saved.mailboxes ?? []);
    if (saved.warmup) setSendingWarmup(saved.warmup);
    setSendingForm({
      fromName: saved.identity.fromName,
      fromEmail: saved.identity.fromEmail,
      replyTo: saved.identity.replyTo,
      physicalAddress: saved.identity.physicalAddress,
      sendingDomain: saved.identity.sendingDomain,
    });
    setSendingMessage("Sending identity, mailboxes and warmup saved. Domain health refreshed.");
  }

  function onAddMailbox(event: FormEvent) {
    event.preventDefault();
    const email = mailboxForm.fromEmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setSendingMessage("Enter a valid mailbox email address (it must be verified in Resend).");
      return;
    }
    if (sendingMailboxes.some((mailbox) => mailbox.fromEmail === email)) {
      setSendingMessage("That mailbox is already in the rotation.");
      return;
    }
    setSendingMailboxes((current) => [
      ...current,
      {
        id: `mb_local_${Date.now().toString(36)}`,
        name: mailboxForm.name.trim() || sendingForm.fromName,
        fromEmail: email,
        replyTo: mailboxForm.replyTo.trim().toLowerCase() || email,
        dailyCap: Math.max(1, Math.min(500, Number(mailboxForm.dailyCap) || 30)),
        active: true,
      },
    ]);
    setMailboxForm({ name: "", fromEmail: "", replyTo: "", dailyCap: 30 });
    setSendingMessage("Mailbox added. Press Save sending identity to apply.");
  }

  function onUpdateMailbox(id: string, patch: Partial<SendingMailboxInfo>) {
    setSendingMailboxes((current) => current.map((mailbox) => (mailbox.id === id ? { ...mailbox, ...patch } : mailbox)));
  }

  function onRemoveMailbox(id: string) {
    setSendingMailboxes((current) => current.filter((mailbox) => mailbox.id !== id));
  }

  async function onReviewDraft(draft: Draft) {
    setReviewingDraftId(draft.id);
    const review = await reviewDraftWithCritic(draft.id);
    setReviewingDraftId(null);
    if (!review) {
      setNotice("Could not run the QA check for this draft.");
      return;
    }
    setDraftReviews((current) => ({ ...current, [draft.id]: review }));
  }

  async function onMarkDraftSent(draft: Draft) {
    setManualSendingDraftId(draft.id);
    const result = await markDraftSent(draft.id);
    const [freshDrafts, freshLeads] = await Promise.all([listDrafts(), listLeads()]);
    setManualSendingDraftId(null);
    if (freshDrafts) setDrafts(freshDrafts);
    if (freshLeads) setLeads(freshLeads);
    if (!result.ok) {
      setNotice(result.hint || `Could not mark the draft sent (${result.error ?? "unknown error"}).`);
      return;
    }
    setNotice(`${channelLabel(draft.channel)} message marked sent in the conversation log.`);
  }

  async function onDraftLeadChannel(lead: Lead, channel: "whatsapp" | "linkedin") {
    setChannelDraftBusy(`${lead.id}:${channel}`);
    const result = await draftLeadChannel(lead.id, channel);
    const freshDrafts = await listDrafts();
    setChannelDraftBusy(null);
    if (freshDrafts) setDrafts(freshDrafts);
    if (!result.draft) {
      setNotice(result.hint || `Could not draft a ${channelLabel(channel)} message (${result.error ?? "unknown error"}).`);
      return;
    }
    setDraftFilter("action");
    setScreen("approvals");
    setNotice(`${channelLabel(channel)} draft ready for ${lead.business}. Open the channel from Approvals, send it yourself, then press Mark sent.`);
  }

  async function onSearchMemory(event: FormEvent) {
    event.preventDefault();
    if (!memoryQuery.trim()) return;
    setMemorySearching(true);
    const result = await searchMemory(memoryQuery.trim(), 10);
    setMemorySearching(false);
    if (!result) {
      setNotice("Memory search failed. Check your connection.");
      return;
    }
    setMemoryResults(result.results ?? []);
    setMemoryIndexed(result.indexed ?? null);
  }

  async function onQueueDiscovery() {
    if (!discoveryArea.trim()) {
      setNotice("Enter or choose an area for discovery.");
      return;
    }
    setDiscoveryBusy(true);
    const result = await enqueueDiscovery({ jobs: [{ category: discoveryCategory, area: discoveryArea.trim(), limit: discoveryLimit }] });
    setDiscoveryBusy(false);
    if (!result.ok) {
      setNotice(result.error === "already_queued"
        ? "That category + area is already queued."
        : `Could not queue discovery (${result.error ?? "unknown error"}).`);
      return;
    }
    if (result.queue) setDiscoveryQueue(result.queue);
    else {
      const fresh = await getDiscoveryQueue();
      if (fresh) setDiscoveryQueue(fresh);
    }
    setNotice(`Queued hosted discovery: ${discoveryCategory} in ${discoveryArea.trim()}. The scheduled worker will screen and import candidates in the background.`);
  }

  async function onCancelDiscovery(id: string) {
    setDiscoveryBusy(true);
    const result = await cancelDiscoveryJob(id);
    setDiscoveryBusy(false);
    if (!result.ok) {
      setNotice(`Could not cancel that discovery job (${result.error ?? "unknown error"}).`);
      return;
    }
    if (result.queue) setDiscoveryQueue(result.queue);
    setNotice("Discovery job cancelled.");
  }

  async function onResumeAutopilot(lead: Lead) {
    setResumingLeadId(lead.id);
    const updated = await updateLead(lead.id, { escalated: false, escalationReason: null });
    setResumingLeadId(null);
    if (!updated) {
      setNotice("Could not resume autopilot for this lead.");
      return;
    }
    const fresh = await listLeads();
    if (fresh) setLeads(fresh);
    setNotice(`${lead.business} returned to normal autopilot handling.`);
  }

  async function refreshConcepts() {
    const [models, projects] = await Promise.all([getConceptModels(), listConceptProjects()]);
    if (models) setConceptModels(models);
    if (projects) setConceptProjects(projects);
  }

  async function onGenerateConcept() {
    if (!apiEnabled() || !getToken()) {
      setNotice("Sign in to use Concept Studio.");
      return;
    }
    if (conceptSource === "lead" && !conceptLeadId) {
      setNotice("Choose a lead, switch source to a candidate or enter custom design details.");
      return;
    }
    if (conceptSource === "candidate" && !conceptCardId) {
      setNotice("Choose a candidate card or switch to custom design.");
      return;
    }
    if (conceptSource === "custom" && !conceptCustom.business.trim()) {
      setNotice("Enter the business name to start a custom concept.");
      return;
    }
    setConceptBusy(true);
    const tags = conceptTags.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
    const highlights = conceptHighlights.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const splitList = (value: string) => value.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
    const selectedAssetIds = conceptSource === "lead"
      ? undefined
      : (conceptAssets ?? []).filter((asset) => !asset.leadId && conceptAssetSelection.includes(asset.id)).map((asset) => asset.id);
    const customTags = splitList(conceptCustom.tags);
    const payload = conceptSource === "custom"
      ? {
          business: conceptCustom.business.trim(),
          category: conceptCustom.category.trim() || null,
          city: conceptCustom.city.trim() || null,
          email: conceptCustom.email.trim() || null,
          phone: conceptCustom.phone.trim() || null,
          website: conceptCustom.website.trim() || null,
          summary: conceptCustom.summary.trim() || conceptCustom.description.trim() || undefined,
          description: conceptCustom.description.trim() || undefined,
          tier: conceptTier,
          artDirection: conceptDirection === "auto" ? null : conceptDirection,
          signatureMoment: conceptMoment === "auto" ? null : conceptMoment,
          defaultTheme: conceptThemeDefault === "auto" ? null : conceptThemeDefault,
          preferFree: conceptPreferFree,
          autoScanModels: true,
          ...(selectedAssetIds?.length ? { assetIds: selectedAssetIds } : {}),
          brief: {
            ...(conceptCustom.summary.trim() ? { summary: conceptCustom.summary.trim() } : {}),
            ...(splitList(conceptCustom.services).length ? { services: splitList(conceptCustom.services) } : {}),
            ...(splitList(conceptCustom.audience).length ? { audience: splitList(conceptCustom.audience) } : {}),
            ...(conceptCustom.tags.trim() || tags.length ? { tags: [...splitList(conceptCustom.tags), ...tags] } : {}),
            ...(conceptBriefNotes.trim() ? { notes: conceptBriefNotes.trim() } : {}),
            ...(conceptMood.trim() ? { mood: conceptMood.trim() } : {}),
            ...(highlights.length ? { highlights } : {}),
          },
        }
      : {
          ...(conceptSource === "lead" ? { leadId: conceptLeadId } : { cardId: conceptCardId }),
          tier: conceptTier,
          artDirection: conceptDirection === "auto" ? null : conceptDirection,
          signatureMoment: conceptMoment === "auto" ? null : conceptMoment,
          defaultTheme: conceptThemeDefault === "auto" ? null : conceptThemeDefault,
          preferFree: conceptPreferFree,
          autoScanModels: true,
          ...(selectedAssetIds?.length ? { assetIds: selectedAssetIds } : {}),
          brief: {
            ...(tags.length ? { tags } : {}),
            ...(conceptBriefNotes.trim() ? { notes: conceptBriefNotes.trim() } : {}),
            ...(conceptMood.trim() ? { mood: conceptMood.trim() } : {}),
            ...(highlights.length ? { highlights } : {}),
          },
        };
    const result = await generateConceptProject(payload);
    setConceptBusy(false);
    if (!result.project) {
      const errorMessage = result.error === "lead_not_found"
        ? "That lead no longer exists."
        : result.error === "card_not_found"
          ? "That candidate card no longer exists."
          : `Concept generation failed (${result.error ?? "unknown error"}).`;
      setNotice(errorMessage);
      return;
    }
    await refreshConcepts();
    setNotice(`Concept preview ready for ${result.project.business}. Open preview to check light/dark modes, review QA, chat revisions or export the project. Nothing was sent.`);
  }

  async function onChatConcept(project: ConceptProject) {
    const message = (conceptChatInputs[project.id] ?? "").trim();
    if (!message) {
      setNotice("Tell the studio what to change, then press Send.");
      return;
    }
    setConceptChatBusyId(project.id);
    const result = await chatWithConceptProject(project.id, { message });
    setConceptChatBusyId(null);
    if (!result.project) {
      setNotice(result.detail ? `Revision failed: ${result.detail}` : `Revision failed (${result.error ?? "unknown error"}).`);
      return;
    }
    setConceptProjects((prev) => (prev ? prev.map((item) => (item.id === project.id ? result.project! : item)) : prev));
    setConceptChatInputs((prev) => ({ ...prev, [project.id]: "" }));
    const revisions = await listConceptRevisions(project.id);
    if (revisions) setConceptRevisions((prev) => ({ ...prev, [project.id]: revisions }));
    setNotice(result.reply || "Concept revised in chat as a new unapproved draft.");
  }

  function onExportConcept(project: ConceptProject, format: "zip" | "html") {
    const url = conceptExportUrl(project.id, format);
    if (!url) {
      setNotice("Export is unavailable. Check your connection and sign in again.");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
    setNotice(format === "zip"
      ? `Export started for ${project.business}: full project .zip with HTML, copy, tokens, assets and revision history.`
      : `Standalone HTML export started for ${project.business}.`);
  }

  async function onApproveConcept(project: ConceptProject, approved: boolean) {
    setConceptApprovingId(project.id);
    const result = await approveConceptProject(project.id, approved);
    setConceptApprovingId(null);
    if (!result.project) {
      setNotice(`Could not update concept approval (${result.error ?? "unknown error"}).`);
      return;
    }
    await refreshConcepts();
    setNotice(approved
      ? `${project.business} concept approved to share. Nothing was sent automatically — share it yourself when ready.`
      : `${project.business} concept marked rejected.`);
  }

  function onOpenConceptPreview(project: ConceptProject) {
    const url = conceptPreviewUrl(project.id);
    if (!url) {
      setNotice("Preview is unavailable. Check your connection and sign in again.");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function onLoadConceptRevisions(project: ConceptProject) {
    setConceptRevisionBusy(`history:${project.id}`);
    const rows = await listConceptRevisions(project.id);
    setConceptRevisionBusy(null);
    if (!rows) {
      setNotice("Could not load revision history.");
      return;
    }
    setConceptRevisions((prev) => ({ ...prev, [project.id]: rows }));
  }

  async function onReviseConcept(project: ConceptProject) {
    const instruction = conceptRevisionText.trim();
    if (!instruction) {
      setNotice("Describe what to change before applying a revision.");
      return;
    }
    setConceptRevisionBusy(`revise:${project.id}`);
    const result = await reviseConceptProject(project.id, {
      instruction,
      ...(conceptRevisionDirection ? { artDirection: conceptRevisionDirection } : {}),
      ...(conceptRevisionMoment ? { signatureMoment: conceptRevisionMoment } : {}),
      ...(conceptRevisionTier ? { tier: conceptRevisionTier as "signature" | "flagship" } : {}),
    });
    setConceptRevisionBusy(null);
    if (!result.project) {
      setNotice(`Revision failed (${result.error ?? "unknown error"}).`);
      return;
    }
    setConceptProjects((prev) => (prev ? prev.map((p) => (p.id === project.id ? result.project! : p)) : prev));
    setConceptRevisionFor(null);
    setConceptRevisionText("");
    setConceptRevisionDirection("");
    setConceptRevisionMoment("");
    setConceptRevisionTier("");
    const revisions = await listConceptRevisions(project.id);
    if (revisions) setConceptRevisions((prev) => ({ ...prev, [project.id]: revisions }));
    setNotice(`Revised concept saved for ${project.business}. It is a new draft and needs owner approval again before sharing.`);
  }

  async function onLoadRevisionRevisionsIfOpen(project: ConceptProject) {
    await onLoadConceptRevisions(project);
  }

  async function onRestoreRevision(project: ConceptProject, version: number) {
    setConceptRevisionBusy(`restore:${project.id}:${version}`);
    const result = await restoreConceptRevision(project.id, version);
    setConceptRevisionBusy(null);
    if (!result.project) {
      setNotice(`Could not restore version ${version} (${result.error ?? "unknown error"}).`);
      return;
    }
    setConceptProjects((prev) => (prev ? prev.map((p) => (p.id === project.id ? result.project! : p)) : prev));
    const revisions = await listConceptRevisions(project.id);
    if (revisions) setConceptRevisions((prev) => ({ ...prev, [project.id]: revisions }));
    setNotice(`Restored version ${version} for ${project.business} as a new draft. Approval is required again.`);
  }

  async function onIssueConceptShareLink(project: ConceptProject) {
    setConceptShareBusy(project.id);
    const result = await issueConceptShareLink(project.id, 14);
    setConceptShareBusy(null);
    if (!result.shareUrl) {
      setNotice(`Could not create client preview link (${result.error ?? "unknown error"}).`);
      return;
    }
    if (result.project) setConceptProjects((prev) => (prev ? prev.map((p) => (p.id === project.id ? result.project! : p)) : prev));
    setConceptShareLinks((prev) => ({ ...prev, [project.id]: result.shareUrl! }));
    try { await navigator.clipboard.writeText(result.shareUrl); } catch { /* clipboard may be blocked */ }
    setNotice(`Client preview link for ${project.business} created and copied. Share it manually; it expires ${result.expiresAt ? shortDate(result.expiresAt) : "in 14 days"}. Nothing was sent automatically.`);
  }

  async function onRevokeConceptShareLink(project: ConceptProject) {
    setConceptShareBusy(project.id);
    const result = await revokeConceptShareLink(project.id);
    setConceptShareBusy(null);
    if (!result.project) {
      setNotice(`Could not revoke client preview link (${result.error ?? "unknown error"}).`);
      return;
    }
    setConceptProjects((prev) => (prev ? prev.map((p) => (p.id === project.id ? result.project! : p)) : prev));
    setConceptShareLinks((prev) => {
      const next = { ...prev };
      delete next[project.id];
      return next;
    });
    setNotice(`Client preview link revoked for ${project.business}.`);
  }

  async function onSaveConceptScore(event: FormEvent) {
    event.preventDefault();
    if (!scoreForm.model.trim()) {
      setNotice("Enter a model id before saving a benchmark score.");
      return;
    }
    setScoreBusy(true);
    const result = await saveConceptModelScores([{
      task: scoreForm.task,
      provider: scoreForm.provider,
      model: scoreForm.model.trim(),
      uiUxScore: scoreForm.uiUxScore,
      reliabilityScore: scoreForm.reliabilityScore,
      accessibilityScore: scoreForm.accessibilityScore,
      performanceScore: scoreForm.performanceScore,
      responsivenessScore: scoreForm.responsivenessScore,
      sampleCount: scoreForm.sampleCount,
      notes: scoreForm.notes.trim() || null,
      active: true,
    }]);
    setScoreBusy(false);
    if (result.error) {
      setNotice(`Could not save score (${result.error}).`);
      return;
    }
    await refreshConcepts();
    setNotice(`Scoreboard saved for ${scoreForm.task} · ${scoreForm.provider}/${scoreForm.model}.`);
  }

  function onEditConceptScore(score: ConceptModelScore) {
    setScoreForm({
      task: score.task,
      provider: score.provider,
      model: score.model,
      uiUxScore: score.uiUxScore,
      reliabilityScore: score.reliabilityScore,
      accessibilityScore: score.accessibilityScore,
      performanceScore: score.performanceScore,
      responsivenessScore: score.responsivenessScore,
      sampleCount: score.sampleCount,
      notes: score.notes ?? "",
    });
  }

  async function onUploadConceptAssets(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    if (conceptSource === "lead" && !conceptLeadId) {
      setNotice("Choose a lead first, or switch the source to a candidate / custom design.");
      return;
    }
    setAssetBusy(true);
    let ok = 0;
    let failed = 0;
    let lastError = "";
    const uploadedIds: string[] = [];
    for (const file of files.slice(0, 6)) {
      if (file.size > 8 * 1024 * 1024) {
        failed += 1;
        lastError = `${file.name} is over 8MB`;
        continue;
      }
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = () => reject(reader.error ?? new Error("read_failed"));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.replace(/^data:[^;]+;base64,/i, "");
        const isVideo = /^video\//i.test(file.type) || /\.(mp4|webm)$/i.test(file.name);
        const kind = isVideo ? "video" : /logo/i.test(file.name) ? "logo" : assetKind;
        const role = /logo/i.test(file.name) ? "logo" : isVideo ? (assetRole === "hero" ? "hero" : "video") : assetRole;
        const result = await uploadConceptAsset({
          leadId: conceptSource === "lead" ? conceptLeadId : null,
          kind,
          filename: file.name,
          base64,
          role,
          ...(assetDescription.trim() ? { description: assetDescription.trim() } : {}),
        });
        if (result.asset) {
          ok += 1;
          uploadedIds.push(result.asset.id);
        } else {
          failed += 1;
          lastError = result.detail ?? result.error ?? "upload_failed";
        }
      } catch {
        failed += 1;
        lastError = "Could not read file";
      }
    }
    setAssetBusy(false);
    if (uploadedIds.length) setConceptAssetSelection((current) => [...new Set([...current, ...uploadedIds])]);
    const fresh = await listConceptAssets();
    if (fresh) setConceptAssets(fresh);
    setNotice(ok
      ? `${ok} asset${ok === 1 ? "" : "s"} validated and optimised${failed ? `; ${failed} failed (${lastError})` : ""}. ${conceptSource === "lead" ? "They will be used automatically for this lead." : "They are selected for your custom concept."}`
      : `No assets uploaded${lastError ? ` (${lastError})` : ""}. Use JPG, PNG, WebP or AVIF images, or MP4/WebM video up to 8MB.`);
  }

  async function onUpdateConceptAssetMeta(asset: ConceptAsset, patch: { description?: string; caption?: string; role?: string }) {
    setAssetMetaBusyId(asset.id);
    const result = await updateConceptAsset(asset.id, patch);
    setAssetMetaBusyId(null);
    if (!result.asset) {
      setNotice(`Could not save asset details (${result.error ?? "unknown error"}).`);
      return;
    }
    setConceptAssets((current) => current ? current.map((item) => (item.id === asset.id ? result.asset! : item)) : current);
  }

  async function onDeleteConceptAsset(asset: ConceptAsset) {
    setDeletingAssetId(asset.id);
    const ok = await deleteConceptAsset(asset.id);
    setDeletingAssetId(null);
    if (!ok) {
      setNotice("Could not delete that asset.");
      return;
    }
    const fresh = await listConceptAssets();
    if (fresh) setConceptAssets(fresh);
    setNotice(`Removed ${asset.filename}.`);
  }

  async function refreshModelIntelligence(offset = miOffset) {
    setMiLoading(true);
    const data = await getModelIntelligenceOverview({
      provider: miProvider || undefined,
      freeOnly: miFreeOnly,
      openWeight: miOpenWeight,
      capability: miCapability || undefined,
      q: miQuery.trim() || undefined,
      limit: 100,
      offset,
    });
    setMiLoading(false);
    if (!data) {
      setNotice("Could not load Model Intelligence.");
      return null;
    }
    setMiOverview(data);
    setMiOffset(offset);
    return data;
  }

  async function onRunModelDiscovery() {
    setMiBusy(true);
    const result = await runModelDiscovery();
    setMiBusy(false);
    if (!result || result.error) {
      setNotice(`Provider discovery failed (${result?.error ?? "unknown error"}).`);
      return;
    }
    const data = await refreshModelIntelligence(0);
    const ready = result.discovery?.summary?.filter((s) => s.status === "ready").length ?? 0;
    setNotice(`Discovery scanned ${result.discovery?.providersScanned ?? 0} providers: ${ready} ready, ${result.discovery?.modelsDiscovered ?? 0} model endpoints discovered.${data ? ` ${data.summary.freeAccessModels} free/trial endpoints classified.` : ""}`);
  }

  async function onCrawlModelWeights() {
    setMiWeightsBusy(true);
    const result = await crawlModelWeights();
    setMiWeightsBusy(false);
    if (!result || result.error) {
      setNotice(`Weight crawl failed (${result?.error ?? "unknown error"}).`);
      return;
    }
    const w = result.weights;
    await refreshModelIntelligence(0);
    setNotice(`Crawled ${w?.hfChecked ?? 0}/${w?.specs ?? 0} Hugging Face model cards; updated ${w?.endpointsUpdated ?? 0} endpoints.`);
  }

  async function onApplyModelFilters() {
    await refreshModelIntelligence(0);
  }

  async function onFindBestFreeModel(task = "concept.copy") {
    setMiFreeBusy(true);
    const result = await selectBestFreeModel(task, true);
    setMiFreeBusy(false);
    if (!result || result.error) {
      setNotice(`Free-model check failed (${result?.error ?? "unknown error"}).`);
      return;
    }
    if (result.selected) {
      setNotice(result.note ?? `Best free candidate: ${result.selected.providerKey}/${result.selected.modelId} (${result.selected.evidence}, score ${result.selected.score}).`);
      await refreshModelIntelligence(miOffset);
    } else {
      setNotice(result.note ?? "No explicitly free endpoint is available right now.");
    }
  }

  async function openThread(threadId: string) {
    setSelectedThreadId(threadId);
    setMessages(await listThreadMessages(threadId));
  }

  async function onQualify(leadId: string, field: string) {
    const answers = qualAnswers[`${leadId}:${field}`];
    if (!answers?.trim()) return;
    setAgentBusy(true);
    const ok = await qualifyLead(leadId, { [field]: answers });
    setAgentBusy(false);
    if (!ok) {
      setNotice("Could not save that answer.");
      return;
    }
    await load();
    setNotice("Saved. The next question is drafted in Approvals.");
  }

  async function onRunHeartbeat() {
    setMemoryBusy(true);
    const result = await runHeartbeat();
    setMemoryBusy(false);
    if (!result) {
      setNotice("Check-in failed.");
      return;
    }
    await refreshMemory();
    setNotice("Check-in written to today's note.");
  }

  async function refreshProviderConnections() {
    setProviderConnections(await listProviderConnections());
  }

  async function onSaveProviderKey(event: FormEvent) {
    event.preventDefault();
    if (!byokSecret.trim()) {
      setByokMessage("Paste the provider API key first.");
      return;
    }
    setByokBusy(true);
    setByokMessage(null);
    const result = await saveProviderConnection({
      provider: byokProvider,
      secret: byokSecret.trim(),
      ...(byokModel.trim() ? { modelId: byokModel.trim() } : {}),
      ...(byokProvider === "openai-compat" ? { baseUrl: byokBaseUrl.trim() } : {}),
    });
    setByokBusy(false);
    if (!result.ok) {
      setByokMessage(result.hint ?? `Could not save key (${result.error ?? "unknown_error"}).`);
      return;
    }
    setByokSecret("");
    await refreshProviderConnections();
    setByokMessage(`Saved your ${byokProvider} key. It is encrypted at rest and used for this workspace's drafting before managed keys.`);
  }

  async function onTestProviderKey(id: string) {
    setByokTestingId(id);
    setByokMessage(null);
    const result = await testProviderConnection(id);
    setByokTestingId(null);
    setByokMessage(result.ok
      ? `Key works${result.model ? ` ? ${result.model}` : ""}${result.latencyMs != null ? ` ? ${result.latencyMs}ms` : ""}.`
      : `Key test failed${result.error ? `: ${result.error}` : ""}.`);
  }

  async function onDeleteProviderKey(id: string, provider: string) {
    if (typeof window !== "undefined" && !window.confirm(`Remove the workspace ${provider} key? Drafting will fall back to managed keys.`)) return;
    const ok = await deleteProviderConnection(id);
    await refreshProviderConnections();
    setByokMessage(ok ? `Removed ${provider} key.` : "Could not remove that key.");
  }

  async function onSeedMemory() {
    setMemoryBusy(true);
    const result = await seedMemory();
    setMemoryBusy(false);
    if (!result) {
      setNotice("Could not load the default facts.");
      return;
    }
    await refreshMemory();
    setNotice(`Memory: ${result.created} created, ${result.updated} updated.`);
  }

  async function onCreateFact(event: FormEvent) {
    event.preventDefault();
    if (!factTitle.trim() || !factBody.trim()) return;
    const created = await createMemoryFact({
      kind: factKind,
      title: factTitle.trim(),
      body: factBody.trim(),
    });
    if (!created) {
      setNotice("Could not save that fact.");
      return;
    }
    setFactTitle("");
    setFactBody("");
    await refreshMemory();
    setNotice("Fact saved.");
  }

  async function onDeleteFact(id: string) {
    const ok = await deleteMemoryFact(id);
    if (!ok) {
      setNotice("Could not remove that fact.");
      return;
    }
    await refreshMemory();
  }

  useEffect(() => {
    if (!session) return;
    const params = new URLSearchParams(window.location.search);
    const socialResult = params.get("social");
    const growthResult = params.get("growth");
    const visibilityResult = params.get("visibility");
    if (!socialResult && !(growthResult === "visibility" && visibilityResult)) return;
    const url = new URL(window.location.href);
    if (growthResult === "visibility" && visibilityResult) {
      setScreen("growth");
      setGrowthTab("visibility");
      const providerLabel = params.get("provider") === "search_console" ? "Search Console" : "Google Business Profile";
      if (visibilityResult === "connected") {
        setNotice(`${providerLabel} connected. Use Refresh data to pull your latest visibility numbers.`);
        void refreshGrowthOs(false);
      } else {
        setNotice(`Could not connect ${providerLabel}. Please try again.`);
      }
      for (const key of ["growth", "visibility", "provider", "reason"]) url.searchParams.delete(key);
      window.history.replaceState({}, "", url.toString());
      return;
    }
    setScreen("social");
    if (socialResult === "connected") {
      const platform = params.get("platform") === "tiktok" ? "TikTok" : "Facebook / Instagram";
      const accounts = params.get("accounts") ?? "1";
      setNotice(`${platform} connected (${accounts} account${accounts === "1" ? "" : "s"}).`);
      void refreshSocial();
      void refreshSocialStudio(false);
    } else {
      setNotice(`Could not connect ${params.get("platform") === "tiktok" ? "TikTok" : "Facebook / Instagram"}. Please try again.`);
    }
    for (const key of ["social", "platform", "accounts", "reason"]) url.searchParams.delete(key);
    window.history.replaceState({}, "", url.toString());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        setPaletteQuery("");
      } else if (event.key === "Escape") {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (apiEnabled() && !session && !demoMode) {
    return (
      <Onboarding
        key={authMode}
        theme={theme}
        initialMode={authMode}
        onToggleTheme={toggleTheme}
        onSignedIn={async (message) => {
          setSession(true);
          setDemoMode(false);
          setApiOutage(null);
          setAuthMode("start");
          await load();
          if (message) setNotice(message);
        }}
        onPreview={() => {
          setAuthMode("start");
          setDemoMode(true);
        }}
      />
    );
  }

  if (apiEnabled() && Boolean(getToken()) && apiOutage) {
    return (
      <OutageScreen
        outage={apiOutage}
        loading={loading}
        onRetry={() => void onRetryConnection()}
        onSignOut={signOutToLogin}
      />
    );
  }

  const shownLeads = leads ?? PREVIEW_LEADS;
  const shownThreads = threads ?? PREVIEW_THREADS;
  const shownDrafts = drafts ?? PREVIEW_DRAFTS;
  const orderedLeads = [...shownLeads].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
  const leadLookup = new Map(shownLeads.map((l) => [l.id, l]));
  const draftContext = (draft: Draft) => {
    const lead = draft.leadId ? leadLookup.get(draft.leadId) : undefined;
    const channel = String(draft.channel ?? "email").toLowerCase();
    const manual = isManualDraftChannel(channel);
    const connected = channelIsConnected(channel) || manual;
    const recipient = draftRecipient(draft, lead);
    const actionable = connected && Boolean(recipient);
    return { lead, channel, connected, manual, recipient, actionable };
  };
  const actionablePending = shownDrafts.filter((d) => d.status === "pending" && draftContext(d).actionable);
  const actionableApproved = shownDrafts.filter((d) => d.status === "approved" && draftContext(d).actionable);
  const needsApprovalCount = actionablePending.length;
  const approvedNotSentCount = actionableApproved.length;
  const sentCount = shownDrafts.filter((d) => d.status === "sent").length;
  const onHoldCount = shownDrafts.filter((d) => d.status !== "sent" && d.status !== "rejected" && !draftContext(d).actionable).length;
  const statusFilteredDrafts = shownDrafts.filter((d) => {
    const ctx = draftContext(d);
    if (draftFilter === "action") return (d.status === "pending" || d.status === "approved") && ctx.actionable;
    if (draftFilter === "pending") return d.status === "pending" && ctx.actionable;
    if (draftFilter === "approved") return d.status === "approved" && ctx.actionable;
    if (draftFilter === "sent") return d.status === "sent";
    if (draftFilter === "hold") return d.status !== "sent" && d.status !== "rejected" && !ctx.actionable;
    return true;
  });
  const draftKindCounts = { new: 0, follow_up: 0, reply: 0 } as Record<DraftKind, number>;
  for (const draft of statusFilteredDrafts) draftKindCounts[draftKindOf(draft)] += 1;
  const filteredDrafts = statusFilteredDrafts
    .filter((d) => draftKindFilter === "all" || draftKindOf(d) === draftKindFilter)
    .sort((a, b) => {
      const aScores = draftLeadScores(a.leadId ? leadLookup.get(a.leadId) : undefined);
      const bScores = draftLeadScores(b.leadId ? leadLookup.get(b.leadId) : undefined);
      // Most potential first, then largest measured gap; newest breaks ties.
      return (
        bScores.potential - aScores.potential ||
        (bScores.gap ?? -1) - (aScores.gap ?? -1) ||
        String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))
      );
    });

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" />
          <div className="col" style={{ gap: 0 }}>
            <b>{APP_NAME}</b>
            <span className="small muted">Desk</span>
          </div>
        </div>

        <div className="sidebar-nav-desktop">
          {NAV_GROUPS.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="sidebar-group">{group.label}</div>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  className={`nav-item${screen === item.id ? " active" : ""}`}
                  onClick={() => setScreen(item.id)}
                  title={item.hint}
                >
                  <span className="nav-icon" aria-hidden="true"><NavIcon name={item.id} /></span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="foot small muted">
          <div>v0.1.0</div>
          <div>{live ? "Live data" : "Preview data"}</div>
          {apiEnabled() && getToken() && (
            <button className="ghost sidebar-signout" type="button" onClick={signOutToLogin}>
              Sign out
            </button>
          )}
        </div>
        <div className="mobile-nav">
          {PRIMARY_NAV.map((item) => (
            <button
              key={item.id}
              className={`nav-item${screen === item.id ? " active" : ""}`}
              onClick={() => setScreen(item.id)}
              title={item.hint}
            >
              <span className="nav-icon" aria-hidden="true"><NavIcon name={item.id} /></span>
              <span>{item.label}</span>
            </button>
          ))}
          <button className={`nav-item${mobileNavOpen ? " active" : ""}`} type="button" onClick={() => setMobileNavOpen(true)}>
            <span className="nav-icon" aria-hidden="true"><NavIcon name="more" /></span>
            <span>More</span>
          </button>
        </div>
      </aside>
      {mobileNavOpen && (
        <div className="mobile-sheet-backdrop" onClick={() => setMobileNavOpen(false)}>
          <div className="mobile-sheet" role="dialog" aria-label="All sections" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-sheet-head">
              <b>All sections</b>
              <div className="row" style={{ gap: 8 }}>
                {apiEnabled() && getToken() && (
                  <button className="ghost" type="button" onClick={signOutToLogin}>Sign out</button>
                )}
                <button className="ghost" type="button" onClick={() => setMobileNavOpen(false)}>Close</button>
              </div>
            </div>
            {NAV_GROUPS.map((group) => (
              <div className="mobile-sheet-group" key={group.label}>
                <span className="kicker">{group.label}</span>
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    className={`nav-item${screen === item.id ? " active" : ""}`}
                    type="button"
                    onClick={() => { setScreen(item.id); setMobileNavOpen(false); }}
                  >
                    <span className="nav-icon" aria-hidden="true"><NavIcon name={item.id} /></span>
                    <span className="mobile-sheet-copy">
                      <span>{item.label}</span>
                      <span className="small muted">{item.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      <main className="content">
        <div className="content-inner">
          <div className="fd-topline">
            <span className="kicker">MEDYSPACE Desk</span>
            <div className="row desk-topline-actions">
              <span className="small muted">
                {live ? "Connected" : apiEnabled() ? "Preview data · not signed in" : "Preview data · API URL not set"}
              </span>
              {apiEnabled() && getToken() && (
                <button className="ghost desk-signout" type="button" onClick={signOutToLogin}>
                  Sign out
                </button>
              )}
              {apiEnabled() && !getToken() && (
                <button
                  className="ghost desk-signout"
                  type="button"
                  onClick={() => {
                    setDemoMode(false);
                    setAuthMode("signin");
                  }}
                >
                  Sign in
                </button>
              )}
              <button className="palette-btn" type="button" onClick={() => { setPaletteOpen(true); setPaletteQuery(""); }} title="Command palette (Ctrl or Cmd + K)">
                Search <span className="small muted">Ctrl K</span>
              </button>
              <ThemeToggle theme={theme} onToggle={toggleTheme} />
            </div>
          </div>

          {notice && (
            <div className="notice">
              <span>{notice}</span>
            </div>
          )}
          {loading && <div className="loading">Loading live desk…</div>}

          {screen === "growth" && (() => {
            const data = growthOverview;
            const checkup = data?.checkup ?? null;
            const truth = growthTruthDraft;
            const visibility = data?.visibility ?? null;
            const attribution = data?.attribution ?? null;
            const inbox = data?.inbox ?? null;
            const links = data?.links ?? null;
            const titleCase = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
            const actionAreaLabel = (area: string): string => (({
              truth: "Business profile", presence: "Presence", visibility: "Visibility",
              marketing: "Marketing", conversion: "Bookings", reputation: "Reviews",
            } as Record<string, string>)[area] ?? titleCase(area));
            const priorityLabel = (priority: number) => priority >= 85 ? "Top priority" : priority >= 65 ? "Recommended" : "Next step";
            const eventTypeLabel = (type: string): string => (({
              site_view: "Website visit", arrival_view: "Arrival page visit", enquiry: "Website enquiry",
              booking_request: "Booking request", booking_confirmed: "Booking confirmed", social_message: "Social message",
              review_received: "Review received", post_published: "Post published", concept_shared: "Concept shared",
              leads_imported: "Leads imported",
            } as Record<string, string>)[type] ?? titleCase(type));
            const eventPageLabel = (path: string) => path.startsWith("/sites/") ? "Website"
              : path.startsWith("/visit/") ? "Arrival page"
                : path.startsWith("/book/") ? "Booking page"
                  : path.startsWith("/social") ? "Social Studio"
                    : path.startsWith("/client/") ? "Concept preview"
                      : "";
            const googleErrorMessage = (message: string): string => (({
              no_search_console_site: "No Search Console site was found for this Google account.",
              no_google_business_account: "No Google Business Profile was found for this Google account.",
              no_google_business_location: "No Google Business Profile location was found for this Google account.",
            } as Record<string, string>)[message] ?? "We couldn't refresh data from Google. Please try again.");
            const updateTruth = (patch: Partial<GrowthTruthInfo>) => setGrowthTruthDraft((prev) => (prev ? { ...prev, ...patch } : prev));
            const updateTruthService = (id: string, patch: Partial<GrowthTruthInfo["services"][number]>) => setGrowthTruthDraft((prev) => prev ? {
              ...prev,
              services: prev.services.map((service) => (service.id === id ? { ...service, ...patch } : service)),
            } : prev);
            const addTruthService = () => setGrowthTruthDraft((prev) => prev ? {
              ...prev,
              services: [...prev.services, {
                id: `svc_${Math.random().toString(36).slice(2, 8)}`, name: "", description: "", price: "",
                durationMinutes: 30, kind: "service", active: true, cycleDays: null, depositPct: null,
              }],
            } : prev);
            const removeTruthService = (id: string) => setGrowthTruthDraft((prev) => prev ? { ...prev, services: prev.services.filter((service) => service.id !== id) } : prev);
            const utmBaseValue = growthUtmForm.base === "booking"
              ? links?.booking ?? ""
              : growthUtmForm.base === "site"
                ? links?.sites?.[0]?.url ?? ""
                : growthUtmForm.base === "arrival"
                  ? links?.arrivals?.[0]?.url ?? ""
                  : growthUtmForm.customUrl.trim();
            const utmPreview = buildUtmLink(utmBaseValue, {
              source: growthUtmForm.source, medium: growthUtmForm.medium, campaign: growthUtmForm.campaign, content: growthUtmForm.content,
            });
            const metricCards: Array<{ label: string; value: string | number }> = checkup ? [
              { label: "Leads", value: checkup.metrics.leads },
              { label: "Website enquiries", value: checkup.metrics.enquiries },
              { label: "Bookings", value: checkup.metrics.bookings },
              { label: "Won", value: checkup.metrics.won },
              { label: "Site views", value: checkup.metrics.siteViews },
              { label: "Reviews", value: checkup.metrics.reviews },
              { label: "Avg rating", value: checkup.metrics.averageRating != null ? `${checkup.metrics.averageRating.toFixed(1)}★` : "—" },
            ] : [];
            const visibilityGroups: Array<{ area: "google_business" | "search_console" | "presence"; label: string; hint: string }> = [
              { area: "google_business", label: "Google Business Profile", hint: "Search & Maps presence" },
              { area: "search_console", label: "Google Search Console", hint: "Website search visibility" },
              { area: "presence", label: "Consistency & links", hint: "Keep every channel aligned and measurable" },
            ];
            return (
              <section className="col">
                <div className="page-header">
                  <div className="titles">
                    <span className="kicker">Growth OS</span>
                    <h2>Build presence. Get discovered. Turn attention into bookings.</h2>
                  </div>
                  <span className="small muted">Your reputation, visibility, leads and bookings in one place.</span>
                </div>

                <div className="studio-tabs" role="tablist" aria-label="Growth OS sections">
                  {([
                    ["overview", "Overview"],
                    ["truth", "Business Truth"],
                    ["visibility", "Visibility"],
                    ["attribution", "Attribution & links"],
                  ] as const).map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={growthTab === key} className={"studio-tab" + (growthTab === key ? " on" : "")} onClick={() => setGrowthTab(key)}>
                      {label}
                    </button>
                  ))}
                </div>

                {!live && (
                  <div className="notice notice--warn">
                    <span>Sign in to open Growth OS and see your Growth Score, Business Truth and visibility.</span>
                  </div>
                )}

                {live && !data && (
                  <div className="empty">Loading Growth OS…</div>
                )}

                {growthTab === "overview" && data && checkup && (
                  <>
                    <div className="fd-split">
                      <div className="card col" style={{ gap: 10 }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="kicker">Growth score</span>
                            <b className="small">Built from your profile, presence, visibility and reviews.</b>
                          </div>
                          <Pill tone={checkup.grade === "A" || checkup.grade === "B" ? "good" : checkup.grade === "C" ? "info" : "warn"}>Grade {checkup.grade}</Pill>
                        </div>
                        <div className="row" style={{ alignItems: "baseline", gap: 10 }}>
                          <span style={{ fontFamily: "var(--font-display)", fontSize: 64, lineHeight: 1 }}>{checkup.overall}</span>
                          <span className="small muted">/ 100</span>
                          <span className="small muted">Presence 25% · Visibility 30% · Conversion 25% · Reputation 20%</span>
                        </div>
                        {checkup.history.length > 1 && (
                          <div className="row" style={{ alignItems: "flex-end", gap: 4, height: 44 }} aria-label="Growth score history">
                            {checkup.history.slice(-12).map((point) => (
                              <div
                                key={point.at}
                                title={`${point.at.slice(0, 10)}: ${point.overall}`}
                                style={{ width: 14, height: `${Math.max(8, point.overall)}%`, borderRadius: 4, background: "rgba(104,152,255,0.65)" }}
                              />
                            ))}
                            <span className="small muted" style={{ marginLeft: 6 }}>Recent checkups</span>
                          </div>
                        )}
                        <div className="g-row">
                          <button className="primary" type="button" disabled={!live || growthBusy === "checkup"} onClick={() => void onRunGrowthCheckup()}>
                            {growthBusy === "checkup" ? "Saving..." : "Save checkup"}
                          </button>
                          <button className="ghost" type="button" disabled={!live} onClick={() => void refreshGrowthOs(false)}>Refresh</button>
                        </div>
                        <span className="small muted">Updated {shortDate(checkup.computedAt)} · Next steps refresh as you make progress.</span>
                      </div>

                      <div className="card col" style={{ gap: 12 }}>
                        <span className="kicker">Four pillars</span>
                        {checkup.dimensions.map((dimension) => (
                          <div key={dimension.key} className="col" style={{ gap: 4 }}>
                            <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                              <b className="small">{dimension.label}</b>
                              <span className="small muted">{dimension.score}/100</span>
                            </div>
                            <div aria-hidden="true" style={{ height: 7, borderRadius: 999, background: "rgba(127,127,127,0.18)", overflow: "hidden" }}>
                              <div style={{ width: `${dimension.score}%`, height: "100%", borderRadius: 999, background: "linear-gradient(90deg, #2d63ff, #e0a074)" }} />
                            </div>
                            <span className="small muted">{dimension.summary}</span>
                            {dimension.gaps.length > 0 && <span className="small" style={{ color: "#ffb340" }}>Next: {dimension.gaps.slice(0, 2).join(" · ")}</span>}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="card col" style={{ gap: 8 }}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">Next best actions</span>
                          <b className="small">Your next steps, in order of impact.</b>
                        </div>
                        <span className="small muted">{checkup.actions.length} action{checkup.actions.length === 1 ? "" : "s"}</span>
                      </div>
                      {checkup.actions.length === 0 && <span className="small muted">You are in great shape. Keep your content fresh, answer reviews and check your numbers monthly.</span>}
                      <div className="g-grid-2">
                        {checkup.actions.slice(0, 6).map((action) => (
                          <div key={action.id} className="g-card g-card--accent" style={{ gap: 6 }}>
                            <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                              <Pill tone={action.priority >= 85 ? "warn" : action.priority >= 65 ? "info" : "neutral"}>{actionAreaLabel(action.area)}</Pill>
                              <span className="small muted">{priorityLabel(action.priority)}</span>
                            </div>
                            <b className="small">{action.title}</b>
                            <span className="small muted">{action.why}</span>
                            <div className="g-row">
                              <button className="primary" type="button" onClick={() => onGrowthAction(action)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>{action.cta}</button>
                              {action.link && <a className="palette-btn" href={action.link} target="_blank" rel="noreferrer">Open guide</a>}
                            </div>
                          </div>
                        ))}
                      </div>
                      {checkup.actions.length > 6 && (
                        <details>
                          <summary className="small muted">More actions ({checkup.actions.length - 6})</summary>
                          <div className="col" style={{ gap: 6, marginTop: 8 }}>
                            {checkup.actions.slice(6).map((action) => (
                              <div key={action.id} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                                <span className="small"><b>{action.title}</b> — <span className="muted">{action.why}</span></span>
                                <button className="ghost" type="button" onClick={() => onGrowthAction(action)} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>{action.cta}</button>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>

                    <div className="fd-grid">
                      {metricCards.map((metric) => (
                        <div key={metric.label} className="card stat">
                          <span className="label">{metric.label}</span>
                          <span className="value">{metric.value}</span>
                        </div>
                      ))}
                    </div>

                    <div className="fd-split">
                      <div className="card col" style={{ gap: 8 }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="kicker">Unified inbox</span>
                            <b className="small">Email threads, social DMs, website enquiries and bookings in one list</b>
                          </div>
                          <div className="g-row">
                            <Pill tone={inbox?.counts.needsReply ? "warn" : "good"}>{inbox?.counts.needsReply ?? 0} need reply</Pill>
                            <Pill tone="neutral">{inbox?.counts.total ?? 0} total</Pill>
                          </div>
                        </div>
                        {(inbox?.items.length ?? 0) === 0 && <span className="small muted">Nothing waiting. New replies, DMs, enquiries and bookings will show here.</span>}
                        {inbox?.items.slice(0, 8).map((item) => (
                          <div key={item.id} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", padding: "7px 0", borderTop: "1px solid var(--border)" }}>
                            <div className="col" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                              <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                                <b className="small">{item.fromName}</b>
                                <Pill tone={item.channel === "email" ? "neutral" : "info"}>{titleCase(item.channel)}</Pill>
                                <Pill tone={item.status === "needs_reply" ? "warn" : item.status === "done" ? "good" : "neutral"}>{titleCase(item.status)}</Pill>
                              </span>
                              <span className="small muted" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{item.preview}</span>
                            </div>
                            <button className="ghost" type="button" onClick={() => onGrowthInboxItem(item)} style={{ minHeight: 28, padding: "2px 9px", fontSize: 11 }}>{item.action.label}</button>
                          </div>
                        ))}
                        {inbox && inbox.items.length > 8 && <span className="small muted">Showing 8 of {inbox.items.length}. Open the related inbox for the rest.</span>}
                      </div>

                      <div className="card col" style={{ gap: 8 }}>
                        <span className="kicker">Live presence</span>
                        <span className="small muted">Your live pages, all built from Business Truth.</span>
                        {links?.booking && (
                          <div className="g-card">
                            <b className="small">Booking page</b>
                            <input className="g-input" readOnly value={links.booking} aria-label="Public booking page URL" />
                            <div className="g-row">
                              <button className="palette-btn" type="button" onClick={() => mediaCopy(links.booking!, "Booking link")}>Copy link</button>
                              <a className="palette-btn" href={links.booking} target="_blank" rel="noreferrer">Open</a>
                            </div>
                          </div>
                        )}
                        {(links?.sites ?? []).map((site) => (
                          <div key={site.conceptId} className="g-card">
                            <b className="small">Live website · {site.business}</b>
                            <input className="g-input" readOnly value={site.url} aria-label="Live website URL" />
                            <div className="g-row">
                              <button className="palette-btn" type="button" onClick={() => mediaCopy(site.url, "Website link")}>Copy link</button>
                              <a className="palette-btn" href={site.url} target="_blank" rel="noreferrer">Open</a>
                            </div>
                          </div>
                        ))}
                        {(links?.arrivals ?? []).map((arrival) => (
                          <div key={arrival.id} className="g-card">
                            <b className="small">Arrival page · {arrival.businessName}</b>
                            <input className="g-input" readOnly value={arrival.url} aria-label="Arrival page URL" />
                            <div className="g-row">
                              <button className="palette-btn" type="button" onClick={() => mediaCopy(arrival.url, "Arrival link")}>Copy link</button>
                              <a className="palette-btn" href={arrival.url} target="_blank" rel="noreferrer">Open</a>
                            </div>
                          </div>
                        ))}
                        {links?.reviewLink && (
                          <div className="g-row">
                            <span className="small muted">Review link:</span>
                            <a className="small" href={links.reviewLink} target="_blank" rel="noreferrer">{links.reviewLink}</a>
                          </div>
                        )}
                        {!links?.booking && !(links?.sites.length) && !(links?.arrivals.length) && (
                          <span className="small muted">Nothing live yet. Complete Business Truth, then publish a website, booking page or arrival page.</span>
                        )}
                        <div className="g-row">
                          <button className="ghost" type="button" onClick={() => { setScreen("concepts"); }} style={{ minHeight: 28, padding: "2px 9px", fontSize: 11 }}>Concept Studio</button>
                          <button className="ghost" type="button" onClick={() => { setScreen("media"); setMediaTab("arrival"); }} style={{ minHeight: 28, padding: "2px 9px", fontSize: 11 }}>Arrival pages</button>
                          <button className="ghost" type="button" onClick={() => { setScreen("frontdesk"); setFrontdeskTab("setup"); }} style={{ minHeight: 28, padding: "2px 9px", fontSize: 11 }}>Front Desk setup</button>
                        </div>
                      </div>
                    </div>

                    {data.truth && (
                      <div className="card col" style={{ gap: 8 }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="kicker">Business Truth completeness</span>
                            <b className="small">{checkup.metrics.truthCompleteness}% complete · {data.truth.companyName}</b>
                          </div>
                          <button className="ghost" type="button" onClick={() => setGrowthTab("truth")}>Edit Business Truth</button>
                        </div>
                        <div aria-hidden="true" style={{ height: 7, borderRadius: 999, background: "rgba(127,127,127,0.18)", overflow: "hidden" }}>
                          <div style={{ width: `${checkup.metrics.truthCompleteness}%`, height: "100%", borderRadius: 999, background: "linear-gradient(90deg, #2d63ff, #e0a074)" }} />
                        </div>
                        {checkup.metrics.truthGaps.length > 0 && <span className="small muted">To finish: {checkup.metrics.truthGaps.join(" · ")}</span>}
                        <span className="small muted">Hours: {checkup.metrics.hoursSummary}</span>
                      </div>
                    )}
                  </>
                )}

                {growthTab === "truth" && (
                  <div className="col" style={{ gap: 12 }}>
                    <div className="notice">
                      <span>
                        <b>One reliable source for your business details.</b> Keep your services, hours, voice, proof and contact details up to date here — your website concepts, booking page, media, social posts and Growth Score will use them. Changes made in Brand profile or Front Desk setup also appear here.
                      </span>
                    </div>
                    {!truth && <div className="empty">Sign in to edit Business Truth.</div>}
                    {truth && (
                      <>
                        {checkup && (
                          <div className="card col" style={{ gap: 6 }}>
                            <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                              <span className="small"><b>Business Truth {checkup.metrics.truthCompleteness}% complete</b></span>
                              <span className="small muted">Hours: {checkup.metrics.hoursSummary}</span>
                            </div>
                            {checkup.metrics.truthGaps.length > 0 && <span className="small" style={{ color: "#ffb340" }}>To finish: {checkup.metrics.truthGaps.join(" · ")}</span>}
                            <div className="g-row">
                              <button className="ghost" type="button" onClick={() => { setScreen("frontdesk"); setFrontdeskTab("setup"); }} style={{ minHeight: 28, padding: "2px 9px", fontSize: 11 }}>Edit hours, FAQ &amp; templates in Front Desk</button>
                              <span className="small muted">Hours, FAQs and booking rules edited in Front Desk appear here automatically.</span>
                            </div>
                          </div>
                        )}
                        <form className="col" style={{ gap: 12 }} onSubmit={(event) => void onSaveGrowthTruth(event)}>
                          <div className="card col" style={{ gap: 10 }}>
                            <span className="kicker">Identity &amp; contact</span>
                            <div className="g-grid-2">
                              <label className="g-label"><span>Business name *</span><input className="g-input" value={truth.companyName} onChange={(event) => updateTruth({ companyName: event.target.value })} /></label>
                              <label className="g-label"><span>Category / industry</span><input className="g-input" value={truth.category} onChange={(event) => updateTruth({ category: event.target.value })} placeholder="e.g. Salon & beauty, Laundry, Dental" /></label>
                              <label className="g-label" style={{ gridColumn: "1 / -1" }}><span>Tagline</span><input className="g-input" value={truth.tagline} onChange={(event) => updateTruth({ tagline: event.target.value })} placeholder="e.g. Calm hair care, booked around your day" /></label>
                              <label className="g-label" style={{ gridColumn: "1 / -1" }}><span>Description (what you do, who you serve)</span><textarea className="g-textarea" rows={3} value={truth.description} onChange={(event) => updateTruth({ description: event.target.value })} /></label>
                              <label className="g-label"><span>Website</span><input className="g-input" value={truth.website} onChange={(event) => updateTruth({ website: event.target.value })} placeholder="https://..." /></label>
                              <label className="g-label"><span>Email</span><input className="g-input" value={truth.email} onChange={(event) => updateTruth({ email: event.target.value })} placeholder="hello@business.co.ke" /></label>
                              <label className="g-label"><span>Phone</span><input className="g-input" value={truth.phone} onChange={(event) => updateTruth({ phone: event.target.value })} placeholder="+254..." /></label>
                              <label className="g-label"><span>WhatsApp</span><input className="g-input" value={truth.whatsapp} onChange={(event) => updateTruth({ whatsapp: event.target.value })} placeholder="+254..." /></label>
                              <label className="g-label"><span>Address / area</span><input className="g-input" value={truth.address} onChange={(event) => updateTruth({ address: event.target.value })} placeholder="Street, area, town" /></label>
                              <label className="g-label"><span>Currency</span><input className="g-input" value={truth.currency} onChange={(event) => updateTruth({ currency: event.target.value })} placeholder="KES" /></label>
                              <label className="g-label"><span>Map link (optional)</span><input className="g-input" value={truth.mapUrl} onChange={(event) => updateTruth({ mapUrl: event.target.value })} placeholder="https://maps.google.com/..." /></label>
                              <label className="g-label"><span>Review link (Google / Facebook)</span><input className="g-input" value={truth.reviewLink} onChange={(event) => updateTruth({ reviewLink: event.target.value })} placeholder="https://g.page/r/.../review" /></label>
                              <label className="g-label" style={{ gridColumn: "1 / -1" }}><span>Booking link (if you use an external booking tool)</span><input className="g-input" value={truth.bookingUrl} onChange={(event) => updateTruth({ bookingUrl: event.target.value })} placeholder="https://..." /></label>
                            </div>
                          </div>

                          <div className="card col" style={{ gap: 10 }}>
                            <span className="kicker">Voice, offers &amp; proof</span>
                            <div className="g-grid-2">
                              <label className="g-label"><span>What you sell (one per line)</span><textarea className="g-textarea" rows={3} value={growthTruthText.whatWeSell} onChange={(event) => setGrowthTruthText({ ...growthTruthText, whatWeSell: event.target.value })} /></label>
                              <label className="g-label"><span>Value propositions (one per line)</span><textarea className="g-textarea" rows={3} value={growthTruthText.valueProps} onChange={(event) => setGrowthTruthText({ ...growthTruthText, valueProps: event.target.value })} /></label>
                              <label className="g-label"><span>Current offers (one per line — leave blank if none)</span><textarea className="g-textarea" rows={3} value={growthTruthText.offers} onChange={(event) => setGrowthTruthText({ ...growthTruthText, offers: event.target.value })} /></label>
                              <label className="g-label"><span>Proof points you can stand behind (one per line)</span><textarea className="g-textarea" rows={3} value={growthTruthText.proof} onChange={(event) => setGrowthTruthText({ ...growthTruthText, proof: event.target.value })} /></label>
                              <label className="g-label"><span>Hero highlights (one per line: value | label)</span><textarea className="g-textarea" rows={2} value={growthTruthText.highlights} onChange={(event) => setGrowthTruthText({ ...growthTruthText, highlights: event.target.value })} placeholder={"6 days | Open Mon-Sat\nWestlands | Free parking"} /></label>
                              <label className="g-label"><span>Who you serve (one per line)</span><textarea className="g-textarea" rows={2} value={growthTruthText.targetCustomers} onChange={(event) => setGrowthTruthText({ ...growthTruthText, targetCustomers: event.target.value })} /></label>
                              <label className="g-label"><span>Brand voice words (one per line or commas)</span><textarea className="g-textarea" rows={2} value={growthTruthText.tone} onChange={(event) => setGrowthTruthText({ ...growthTruthText, tone: event.target.value })} placeholder={"warm\ncalm\nclear"} /></label>
                              <label className="g-label"><span>Phrases to avoid (one per line)</span><textarea className="g-textarea" rows={2} value={growthTruthText.bannedClaims} onChange={(event) => setGrowthTruthText({ ...growthTruthText, bannedClaims: event.target.value })} placeholder={"guaranteed\n100% results"} /></label>
                              <label className="g-label" style={{ gridColumn: "1 / -1" }}><span>Email signature</span><textarea className="g-textarea" rows={2} value={growthTruthText.signature} onChange={(event) => setGrowthTruthText({ ...growthTruthText, signature: event.target.value })} /></label>
                            </div>
                          </div>

                          <div className="card col" style={{ gap: 10 }}>
                            <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <div className="col" style={{ gap: 2 }}>
                                <span className="kicker">Bookable services &amp; meeting types</span>
                                <span className="small muted">Shown on your booking page and used in your website concepts, social posts and Growth Score. Use accurate durations and prices.</span>
                              </div>
                              <button className="ghost" type="button" onClick={addTruthService}>Add service</button>
                            </div>
                            {truth.services.length === 0 && <span className="small muted">No services yet. Add your first or apply a template in Front Desk Setup.</span>}
                            {truth.services.map((service) => (
                              <div key={service.id} className="g-card">
                                <div className="g-grid-3">
                                  <label className="g-label" style={{ gridColumn: "1 / -1" }}><span>Name</span><input className="g-input" value={service.name} onChange={(event) => updateTruthService(service.id, { name: event.target.value })} placeholder="e.g. Haircut & styling / Wash & fold" /></label>
                                  <label className="g-label" style={{ gridColumn: "1 / -1" }}><span>Description</span><input className="g-input" value={service.description} onChange={(event) => updateTruthService(service.id, { description: event.target.value })} /></label>
                                  <label className="g-label"><span>Price label</span><input className="g-input" value={service.price} onChange={(event) => updateTruthService(service.id, { price: event.target.value })} placeholder="e.g. KES 1,500" /></label>
                                  <label className="g-label"><span>Duration (min)</span><input className="g-input" type="number" min={10} max={720} value={service.durationMinutes} onChange={(event) => updateTruthService(service.id, { durationMinutes: numberOrZero(event.target.value) })} /></label>
                                  <label className="g-label"><span>Type</span>
                                    <select className="g-select" value={service.kind} onChange={(event) => updateTruthService(service.id, { kind: event.target.value === "meeting" ? "meeting" : "service" })}>
                                      <option value="service">Service appointment</option>
                                      <option value="meeting">Meeting / discovery call</option>
                                    </select>
                                  </label>
                                </div>
                                <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
                                  <label className="row" style={{ gap: 6, alignItems: "center" }}>
                                    <input type="checkbox" checked={service.active} onChange={(event) => updateTruthService(service.id, { active: event.target.checked })} />
                                    <span className="small">Active — visible to customers</span>
                                  </label>
                                  <button className="ghost" type="button" onClick={() => removeTruthService(service.id)} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Remove</button>
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="g-row">
                            <button className="primary" type="submit" disabled={!live || growthBusy === "truth-save"}>
                              {growthBusy === "truth-save" ? "Saving..." : "Save Business Truth"}
                            </button>
                            <span className="small muted">Updates your profile, booking page, services and Growth Score.</span>
                          </div>
                        </form>
                      </>
                    )}
                  </div>
                )}

                {growthTab === "visibility" && (
                  <div className="col" style={{ gap: 12 }}>
                    {!visibility && <div className="empty">Sign in to manage visibility.</div>}
                    {visibility && (
                      <>
                        <div className="g-grid-2">
                          {visibility.providers.map((provider) => {
                            const providerData = provider.provider === "google_business" ? visibility.googleBusiness : visibility.searchConsole;
                            return (
                              <div key={provider.provider} className="g-card">
                                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                                  <div className="col" style={{ gap: 2 }}>
                                    <b>{provider.label}</b>
                                    <span className="small muted">{provider.provider === "google_business" ? "Your Google reviews, profile details and search performance." : "The searches and queries bringing visitors to your website."}</span>
                                  </div>
                                  <Pill tone={provider.connected ? "good" : "neutral"}>{provider.connected ? "Connected" : "Not connected"}</Pill>
                                </div>
                                {provider.connected ? (
                                  <div className="g-row">
                                    <button className="primary" type="button" disabled={!live || growthBusy === `sync:${provider.provider}`} onClick={() => void onSyncVisibility(provider.provider)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                                      {growthBusy === `sync:${provider.provider}` ? "Refreshing..." : "Refresh data"}
                                    </button>
                                    <button className="ghost" type="button" disabled={!live || growthBusy === `disconnect:${provider.provider}`} onClick={() => void onDisconnectVisibility(provider.provider)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Disconnect</button>
                                    {provider.connectedAt && <span className="small muted">Connected {shortDate(provider.connectedAt)}</span>}
                                  </div>
                                ) : provider.configured ? (
                                  <div className="g-row">
                                    <button className="ghost" type="button" disabled={!live || growthBusy === `oauth:${provider.provider}`} onClick={() => void onStartVisibilityOAuth(provider.provider)}>
                                      {growthBusy === `oauth:${provider.provider}` ? "Opening..." : `Connect ${provider.label}`}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="small muted">Automatic Google connection isn't available yet. Use the checklist and monthly numbers below to track progress.</span>
                                )}
                                {providerData?.error && <span className="small" style={{ color: "#ffb340" }}>{googleErrorMessage(providerData.error)}</span>}
                                {provider.provider === "google_business" && visibility.googleBusiness && !visibility.googleBusiness.error && (
                                  <div className="col" style={{ gap: 4 }}>
                                    <span className="small"><b>{visibility.googleBusiness.title || visibility.googleBusiness.locationName || "Google location"}</b>{visibility.googleBusiness.averageRating != null ? ` · ${visibility.googleBusiness.averageRating}★ (${visibility.googleBusiness.reviewCount ?? 0} reviews)` : ""}</span>
                                    {visibility.googleBusiness.address && <span className="small muted">{visibility.googleBusiness.address}</span>}
                                    {visibility.googleBusiness.recentReviews.slice(0, 3).map((review, index) => (
                                      <span key={index} className="small muted">{"★".repeat(review.rating)} {review.author}: {review.text.slice(0, 120)}</span>
                                    ))}
                                    {visibility.googleBusiness.mapsUri && <a className="small" href={visibility.googleBusiness.mapsUri} target="_blank" rel="noreferrer">Open Google Maps listing</a>}
                                  </div>
                                )}
                                {provider.provider === "search_console" && visibility.searchConsole && !visibility.searchConsole.error && (
                                  <div className="col" style={{ gap: 4 }}>
                                    <span className="small"><b>{visibility.searchConsole.siteUrl}</b> · {visibility.searchConsole.totals.clicks} clicks / {visibility.searchConsole.totals.impressions} impressions (28 days)</span>
                                    {visibility.searchConsole.topQueries.slice(0, 5).map((row, index) => (
                                      <span key={index} className="small muted">“{row.query}” — {row.clicks} clicks · {row.impressions} impressions · avg. position {row.position.toFixed(1)}</span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        <div className="fd-split">
                          <form className="card col" style={{ gap: 8 }} onSubmit={(event) => void onAddVisibilitySnapshot(event)}>
                            <div className="col" style={{ gap: 2 }}>
                              <span className="kicker">Visibility numbers</span>
                              <b className="small">Add this month’s Google and website numbers</b>
                              <span className="small muted">Pull views, searches, calls and visits from your Google Business Profile and website analytics. Saving the same date again updates that entry.</span>
                            </div>
                            <div className="g-grid-3">
                              <label className="g-label"><span>Date</span><input className="g-input" type="date" value={visibilitySnapshotForm.date} onChange={(event) => setVisibilitySnapshotForm({ ...visibilitySnapshotForm, date: event.target.value })} /></label>
                              <label className="g-label"><span>Google profile views</span><input className="g-input" type="number" min={0} value={visibilitySnapshotForm.gbpViews} onChange={(event) => setVisibilitySnapshotForm({ ...visibilitySnapshotForm, gbpViews: event.target.value })} /></label>
                              <label className="g-label"><span>Google searches</span><input className="g-input" type="number" min={0} value={visibilitySnapshotForm.gbpSearches} onChange={(event) => setVisibilitySnapshotForm({ ...visibilitySnapshotForm, gbpSearches: event.target.value })} /></label>
                              <label className="g-label"><span>Google calls</span><input className="g-input" type="number" min={0} value={visibilitySnapshotForm.gbpCalls} onChange={(event) => setVisibilitySnapshotForm({ ...visibilitySnapshotForm, gbpCalls: event.target.value })} /></label>
                              <label className="g-label"><span>Direction requests</span><input className="g-input" type="number" min={0} value={visibilitySnapshotForm.gbpDirections} onChange={(event) => setVisibilitySnapshotForm({ ...visibilitySnapshotForm, gbpDirections: event.target.value })} /></label>
                              <label className="g-label"><span>Website visits</span><input className="g-input" type="number" min={0} value={visibilitySnapshotForm.websiteVisits} onChange={(event) => setVisibilitySnapshotForm({ ...visibilitySnapshotForm, websiteVisits: event.target.value })} /></label>
                            </div>
                            <label className="g-label"><span>Notes (optional — for example, a promotion or new photos)</span><input className="g-input" value={visibilitySnapshotForm.notes} onChange={(event) => setVisibilitySnapshotForm({ ...visibilitySnapshotForm, notes: event.target.value })} /></label>
                            <button className="primary" type="submit" disabled={!live || growthBusy === "visibility-snapshot"} style={{ alignSelf: "flex-start" }}>
                              {growthBusy === "visibility-snapshot" ? "Saving..." : "Save numbers"}
                            </button>
                          </form>

                          <div className="card col" style={{ gap: 8 }}>
                            <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <span className="kicker">Visibility history</span>
                              <span className="small muted">{visibility.snapshots.length} {visibility.snapshots.length === 1 ? "entry" : "entries"}</span>
                            </div>
                            {visibility.snapshots.length === 0 && <span className="small muted">No numbers saved yet. Add last month’s figures to start tracking progress.</span>}
                            {visibility.snapshots.length > 0 && (
                              <div className="fd-table-wrap">
                                <table className="fd-table">
                                  <thead><tr><th>Date</th><th>Views</th><th>Searches</th><th>Calls</th><th>Directions</th><th>Website</th><th /></tr></thead>
                                  <tbody>
                                    {visibility.snapshots.slice(0, 12).map((snapshot) => (
                                      <tr key={snapshot.id}>
                                        <td>{snapshot.date}</td>
                                        <td>{snapshot.gbpViews}</td>
                                        <td>{snapshot.gbpSearches}</td>
                                        <td>{snapshot.gbpCalls}</td>
                                        <td>{snapshot.gbpDirections}</td>
                                        <td>{snapshot.websiteVisits}</td>
                                        <td><button className="ghost" type="button" disabled={!live || growthBusy === `snapshot:${snapshot.id}`} onClick={() => void onDeleteVisibilitySnapshot(snapshot.id)} style={{ minHeight: 24, padding: "1px 7px", fontSize: 10 }}>Delete</button></td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                            <span className="small muted">{visibility.note}</span>
                          </div>
                        </div>

                        <div className="card col" style={{ gap: 10 }}>
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <div className="col" style={{ gap: 2 }}>
                              <span className="kicker">Local visibility checklist</span>
                              <b className="small">{visibility.checklist.filter((item) => item.checked).length} of {visibility.checklist.length} completed</b>
                            </div>
                          </div>
                          {visibilityGroups.map((group) => (
                            <div key={group.area} className="col" style={{ gap: 6 }}>
                              <span className="small"><b>{group.label}</b> <span className="muted">· {group.hint}</span></span>
                              {visibility.checklist.filter((item) => item.area === group.area).map((item) => (
                                <label key={item.id} className="row" style={{ gap: 8, alignItems: "flex-start", padding: "7px 9px", borderRadius: 9, background: "var(--surface-2)" }}>
                                  <input type="checkbox" checked={item.checked} disabled={!live || growthBusy === `check:${item.id}`} onChange={() => void onToggleVisibilityChecklist(item.id, !item.checked)} style={{ marginTop: 2 }} />
                                  <span className="col" style={{ gap: 1, flex: 1 }}>
                                    <span className="small" style={{ textDecoration: item.checked ? "line-through" : undefined, opacity: item.checked ? 0.65 : 1 }}>{item.title}</span>
                                    <span className="small muted">{item.detail}</span>
                                  </span>
                                  {item.link && <a className="small" href={item.link} target="_blank" rel="noreferrer">Open</a>}
                                </label>
                              ))}
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {growthTab === "attribution" && (
                  <div className="col" style={{ gap: 12 }}>
                    {!attribution && <div className="empty">Sign in to see where your leads come from.</div>}
                    {attribution && (
                      <>
                        <div className="fd-grid">
                          <div className="card stat"><span className="label">Leads</span><span className="value">{attribution.totals.leads}</span></div>
                          <div className="card stat"><span className="label">Website enquiries</span><span className="value">{attribution.totals.enquiries}</span></div>
                          <div className="card stat"><span className="label">Bookings</span><span className="value">{attribution.totals.bookings}</span></div>
                          <div className="card stat"><span className="label">Won</span><span className="value">{attribution.totals.won}</span></div>
                          <div className="card stat"><span className="label">Site views</span><span className="value">{attribution.totals.siteViews}</span></div>
                          <div className="card stat"><span className="label">Arrival views</span><span className="value">{attribution.totals.arrivalViews}</span></div>
                        </div>

                        <div className="card col" style={{ gap: 8 }}>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="kicker">Tracked links</span>
                            <b className="small">Share a tracked link so you know which channel brings each enquiry and booking</b>
                            <span className="small muted">Use these links on your booking page, website and arrival pages. Every enquiry or booking keeps the source that brought the customer.</span>
                          </div>
                          <div className="g-grid-3">
                            <label className="g-label">
                              <span>Page to share</span>
                              <select className="g-select" value={growthUtmForm.base} onChange={(event) => setGrowthUtmForm({ ...growthUtmForm, base: event.target.value as typeof growthUtmForm.base })}>
                                <option value="booking">Booking page{links?.booking ? "" : " (not published yet)"}</option>
                                <option value="site">Live website{links?.sites?.length ? ` (${links.sites[0]!.business})` : " (not published yet)"}</option>
                                <option value="arrival">Arrival page{links?.arrivals?.length ? ` (${links.arrivals[0]!.businessName})` : " (not published yet)"}</option>
                                <option value="custom">Custom URL</option>
                              </select>
                            </label>
                            {growthUtmForm.base === "custom" && (
                              <label className="g-label" style={{ gridColumn: "span 2" }}><span>Custom URL</span><input className="g-input" value={growthUtmForm.customUrl} onChange={(event) => setGrowthUtmForm({ ...growthUtmForm, customUrl: event.target.value })} placeholder="https://..." /></label>
                            )}
                            <label className="g-label"><span>Source</span><input className="g-input" value={growthUtmForm.source} onChange={(event) => setGrowthUtmForm({ ...growthUtmForm, source: event.target.value })} placeholder="e.g. instagram, google, whatsapp" /></label>
                            <label className="g-label"><span>Medium</span><input className="g-input" value={growthUtmForm.medium} onChange={(event) => setGrowthUtmForm({ ...growthUtmForm, medium: event.target.value })} placeholder="e.g. social, email, print" /></label>
                            <label className="g-label"><span>Campaign</span><input className="g-input" value={growthUtmForm.campaign} onChange={(event) => setGrowthUtmForm({ ...growthUtmForm, campaign: event.target.value })} placeholder="e.g. launch, weekend-offer" /></label>
                            <label className="g-label"><span>Content (optional)</span><input className="g-input" value={growthUtmForm.content} onChange={(event) => setGrowthUtmForm({ ...growthUtmForm, content: event.target.value })} placeholder="e.g. story, bio link, QR code" /></label>
                          </div>
                          <div className="g-row">
                            <input className="g-input" style={{ flex: 1, minWidth: 220 }} readOnly value={utmPreview} aria-label="Tracked link" placeholder="Choose a live link or enter a custom URL" />
                            <button className="ghost" type="button" disabled={!utmPreview} onClick={() => mediaCopy(utmPreview, "Tracked link")}>Copy tracked link</button>
                          </div>
                          {!utmBaseValue && <span className="small muted">That page isn't live yet. Publish a website, booking page or arrival page, or choose Custom URL.</span>}
                        </div>

                        <div className="card col" style={{ gap: 8 }}>
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span className="kicker">Leads by source</span>
                            <span className="small muted">{attribution.note}</span>
                          </div>
                          {attribution.sources.length === 0 ? <span className="small muted">No leads yet. Share a tracked link to see where enquiries come from.</span> : (
                            <div className="fd-table-wrap">
                              <table className="fd-table">
                                <thead><tr><th>Source</th><th>Medium</th><th>Campaign</th><th>Leads</th><th>Enquiries</th><th>Bookings</th><th>Won</th></tr></thead>
                                <tbody>
                                  {attribution.sources.map((row, index) => (
                                    <tr key={`${row.source}-${row.medium}-${row.campaign}-${index}`}>
                                      <td><b>{row.source}</b></td>
                                      <td>{row.medium || "—"}</td>
                                      <td>{row.campaign || "—"}</td>
                                      <td>{row.leads}</td>
                                      <td>{row.enquiries}</td>
                                      <td>{row.bookings}</td>
                                      <td>{row.won}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>

                        {attribution.campaigns.length > 0 && (
                          <div className="card col" style={{ gap: 8 }}>
                            <span className="kicker">Campaigns</span>
                            <div className="fd-table-wrap">
                              <table className="fd-table">
                                <thead><tr><th>Campaign</th><th>Leads</th><th>Bookings</th><th>Won</th></tr></thead>
                                <tbody>
                                  {attribution.campaigns.map((row) => (
                                    <tr key={row.campaign}><td><b>{row.campaign}</b></td><td>{row.leads}</td><td>{row.bookings}</td><td>{row.won}</td></tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                        <div className="card col" style={{ gap: 8 }}>
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span className="kicker">Recent activity</span>
                            {attribution.recentEvents.length > 0 && <span className="small muted">{Math.min(20, attribution.recentEvents.length)} of {attribution.recentEvents.length} events</span>}
                          </div>
                          {attribution.recentEvents.length === 0 && <span className="small muted">No activity yet. Website visits, enquiries, bookings, messages, reviews and published posts will appear here.</span>}
                          {attribution.recentEvents.slice(0, 20).map((event) => {
                            const pageLabel = eventPageLabel(event.path);
                            return (
                              <div key={event.id} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", padding: "5px 0", borderTop: "1px solid var(--border)" }}>
                                <span className="small"><Pill tone="info">{eventTypeLabel(event.type)}</Pill> <b>{event.source}</b>{event.campaign ? ` · ${event.campaign}` : ""}{pageLabel ? ` · ${pageLabel}` : ""}</span>
                                <span className="small muted">{shortDate(event.createdAt)}</span>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </section>
            );
          })()}

          {screen === "today" && (() => {
            const leadCount = shownLeads.length;
            const contacted = shownLeads.filter((l) => ["Contacted", "Replied", "Call booked", "Won"].includes(l.stage)).length;
            const repliedCount = shownLeads.filter((l) => ["Replied", "Call booked", "Won"].includes(l.stage)).length;
            const meetings = shownLeads.filter((l) => ["Call booked", "Won"].includes(l.stage)).length;
            const sent = shownDrafts.filter((d) => d.status === "sent").length;
            const bounced = shownLeads.filter((l) => l.emailStatus === "bounced").length;
            const pending = shownDrafts.filter((d) => d.status === "pending").length;
            const approvedNotSent = shownDrafts.filter((d) => d.status === "approved").length;
            const needsReply = shownThreads.filter((t) => t.status === "needs_reply").length;
            const bounceRate = sent ? Math.round((bounced / sent) * 100) : 0;
            const matched = reconCards?.length ?? 0;
            const fdToday = frontdesk?.todayBookings.length ?? 0;
            const fdPending = frontdesk?.upcoming.filter((b) => b.status === "pending").length ?? 0;
            const fdTasks = frontdesk?.tasks.filter((t) => !t.done).length ?? 0;
            const newSocial = socialStudio?.inbox.filter((m) => m.status === "new").length ?? 0;
            const failedSocial = (socialPosts ?? []).filter((p) => p.status === "failed").length;
            const newReviews = socialStudio?.reviews.filter((r) => r.status === "new").length ?? 0;
            const actions: Array<{ count: number; title: string; detail: string; action: string; target: Screen }> = [
              { count: needsReply, title: "Replies waiting", detail: "Answer real human replies without losing context.", action: "Open inbox", target: "inbox" },
              { count: pending, title: "Drafts ready to review", detail: "Approve, edit or reject messages before anything sends.", action: "Review drafts", target: "approvals" },
              { count: fdToday + fdPending, title: "Front Desk bookings", detail: "Confirm appointments, send reminders yourself and keep today on track.", action: "Open Front Desk", target: "frontdesk" },
              { count: fdTasks, title: "Front Desk tasks", detail: "Follow-ups and to-dos for the business.", action: "Open tasks", target: "frontdesk" },
              { count: newSocial + failedSocial, title: "Social messages & posts", detail: "New DMs/comments, failed posts or drafts needing approval.", action: "Open Social Studio", target: "social" },
              { count: newReviews, title: "New reviews to answer", detail: "Draft a calm, grounded public reply.", action: "Open reviews", target: "social" },
              { count: approvedNotSent, title: "Approved but not sent", detail: "Press Send now to deliver these messages.", action: "Open approvals", target: "approvals" },
              { count: matched, title: "Starter prospects to review", detail: "Promote the best fits into your pipeline.", action: "Review candidates", target: "candidates" },
            ];
            return (
              <section className="col">
                <div className="page-header">
                  <div className="titles">
                    <span className="kicker">Today</span>
                    <h2>{live ? "Here’s what needs you." : "Preview: here’s what needs you."}</h2>
                  </div>
                  <div className="actions">
                    <button className="primary" type="button" disabled={findingProspects} onClick={() => void onFindProspects()}>
                      {findingProspects ? "Searching…" : "Find prospects"}
                    </button>
                  </div>
                </div>

                {!live && (
                  <div className="notice notice--warn">
                    <span>You are viewing preview data. Sign in to see your live workspace.</span>
                  </div>
                )}

                {live && leadCount === 0 && profile && (
                  <div className="card welcome-card">
                    <div className="col" style={{ gap: 6 }}>
                      <span className="kicker">{matched > 0 ? "Starter shortlist ready" : "Workspace ready"}</span>
                      <h2 className="welcome-title">
                        {matched > 0
                          ? `${matched} starter prospect${matched === 1 ? "" : "s"} ready for ${profile.companyName && profile.companyName !== "Your business" ? profile.companyName : "your business"}.`
                          : `Find your first clients for ${profile.companyName && profile.companyName !== "Your business" ? profile.companyName : "your business"}.`}
                      </h2>
                      <p className="small muted" style={{ margin: 0 }}>
                        {matched > 0
                          ? "Review the starter shortlist, promote the best fits into Leads, then draft tailored outreach for your approval."
                          : "Your business profile and playbook are saved. Find a starter shortlist matched to your profile, or refine your business profile first."}
                      </p>
                    </div>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      {matched > 0 ? (
                        <button className="primary" type="button" onClick={() => setScreen("candidates")}>Review starter prospects</button>
                      ) : (
                        <button className="primary" type="button" disabled={findingProspects} onClick={() => void onFindProspects()}>
                          {findingProspects ? "Searching…" : "Find my first prospects"}
                        </button>
                      )}
                      <button className="ghost" type="button" onClick={() => setScreen("brand")}>Review business profile</button>
                    </div>
                  </div>
                )}

                <div className="fd-grid today-metrics">
                  <div className="card stat"><span className="label">Leads</span><span className="value">{leadCount}</span></div>
                  <div className="card stat"><span className="label">Contacted</span><span className="value">{contacted}</span></div>
                  <div className="card stat"><span className="label">Replies</span><span className="value">{repliedCount}</span></div>
                  <div className="card stat"><span className="label">Meetings</span><span className="value">{meetings}</span></div>
                </div>

                <div className="today-grid">
                  <div className="card col today-actions-card">
                    <span className="kicker">Needs you now</span>
                    {actions.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        className={`today-action${item.count > 0 ? " is-due" : ""}`}
                        onClick={() => setScreen(item.target)}
                      >
                        <span className="today-action-count">{item.count}</span>
                        <span className="today-action-copy">
                          <b>{item.title}</b>
                          <span className="small muted">{item.detail}</span>
                        </span>
                        <span className="small muted">{item.action} →</span>
                      </button>
                    ))}
                  </div>

                  <div className="card col today-health-card">
                    <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                      <div className="col" style={{ gap: 3 }}>
                        <span className="kicker">Outbound health</span>
                        <b>{sent === 0 ? "No sends yet" : bounceRate >= 5 ? "Deliverability needs attention" : "Sending looks healthy"}</b>
                      </div>
                      <Pill tone={sent === 0 ? "neutral" : bounceRate >= 5 ? "warn" : "good"}>
                        {sent === 0 ? "Not started" : `${100 - bounceRate}% delivered`}
                      </Pill>
                    </div>
                    <div className="today-progress" aria-hidden="true">
                      <i style={{ width: `${sent === 0 ? 0 : Math.max(0, Math.min(100, 100 - bounceRate))}%` }} />
                    </div>
                    <span className="small muted">
                      {sent} sent · {bounced} bounced{sent ? ` · ${bounceRate}% bounce rate` : ""} · {pending} drafts pending
                    </span>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      <button className="ghost" type="button" onClick={() => setScreen("settings")}>Sending settings</button>
                      <button className="ghost" type="button" onClick={() => setScreen("approvals")}>Review drafts</button>
                      <button className="ghost" type="button" onClick={() => setScreen("candidates")}>Find more prospects</button>
                    </div>
                    <span className="small muted">
                      Emails are filtered for deliverable contacts before sending. Watch bounce rate; below 2% is healthy, above 5% needs pausing and cleaning.
                    </span>
                  </div>
                </div>

                {(frontdesk?.notifications?.length ?? 0) > 0 && (
                  <div className="card col">
                    <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <span className="kicker">Latest activity</span>
                      <span className="small muted">Bookings, enquiries and social messages</span>
                    </div>
                    {frontdesk!.notifications.slice(0, 6).map((item) => (
                      <div key={item.id} className="notice-feed-item">
                        <b className="small">{item.title}</b>
                        <span className="small muted">{item.detail}</span>
                        <span className="small muted" style={{ fontSize: 10.5 }}>{shortDate(item.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="card col">
                  <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span className="kicker">Recent conversations</span>
                    <button className="ghost" type="button" style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }} onClick={() => setScreen("inbox")}>Open inbox</button>
                  </div>
                  {shownThreads.length === 0 ? (
                    <div className="empty">No conversations yet. Replies from prospects will appear here.</div>
                  ) : (
                    <div className="col" style={{ gap: 8 }}>
                      {shownThreads.slice(0, 5).map((thread) => (
                        <button
                          key={thread.id}
                          type="button"
                          className="thread-btn"
                          onClick={() => { setScreen("inbox"); setSelectedThreadId(thread.id); }}
                        >
                          <span className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <b>{thread.subject || "(no subject)"}</b>
                            <Pill tone={thread.status === "needs_reply" ? "warn" : thread.status === "replied" ? "good" : "neutral"}>
                              {thread.status.replace(/_/g, " ")}
                            </Pill>
                          </span>
                          <span className="small muted">{thread.channel}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            );
          })()}

          {screen === "pipeline" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Pipeline</span>
                  <h2>Who we are talking to.</h2>
                </div>
                <div className="actions" style={{ flexWrap: "wrap" }}>
                  <button className="ghost" type="button" onClick={() => setPipelineView(pipelineView === "list" ? "board" : "list")}>
                    {pipelineView === "list" ? "Board view" : "List view"}
                  </button>
                  <button className="ghost" type="button" onClick={() => setImportOpen((open) => !open)}>
                    {importOpen ? "Close import" : "Import CSV"}
                  </button>
                  <button className="primary" type="button" onClick={() => setScreen("candidates")}>Screen candidates</button>
                </div>
              </div>

              {importOpen && (
                <form className="card col" style={{ gap: 10 }} onSubmit={(event) => void onImportLeads(event)}>
                  <div className="col" style={{ gap: 3 }}>
                    <span className="kicker">Import existing leads</span>
                    <b>Bring your own list from a spreadsheet or CRM</b>
                    <span className="small muted">Paste CSV rows or upload a .csv file. One business per row. Columns understood: business / company / name, category, area / city, contact name, email, phone, website, source, notes. Duplicates are skipped automatically. Nothing is contacted on import.</span>
                  </div>
                  <div className="g-row g-row--end">
                    <label className="g-label" style={{ minWidth: 180 }}>
                      <span>Source label (optional)</span>
                      <input className="g-input" value={importSource} onChange={(event) => setImportSource(event.target.value)} placeholder="e.g. Old CRM, Excel, Referrals" />
                    </label>
                    <label className="g-label" style={{ minWidth: 190 }}>
                      <span>Upload .csv file</span>
                      <input className="g-input" type="file" accept=".csv,text/csv,text/plain" onChange={(event) => void onImportFile(event)} />
                    </label>
                  </div>
                  <textarea
                    className="g-textarea"
                    rows={5}
                    value={importCsvText}
                    onChange={(event) => setImportCsvText(event.target.value)}
                    placeholder={"business,category,area,email,phone,website\nTidy Touch Salon,Salon,Westlands,hello@tidytouch.co.ke,+254700000001,tidytouch.co.ke\nFresh Fold Laundry,Laundromat,Kilimani,hello@freshfold.co.ke,+254711000002,"}
                  />
                  <div className="g-row">
                    <button className="primary" type="submit" disabled={!live || importBusy || !importCsvText.trim()}>
                      {importBusy ? "Importing..." : "Import leads"}
                    </button>
                    <span className="small muted">First row must be the header. Up to ~1,000 rows per batch.</span>
                  </div>
                  {importResult && (
                    <div className="g-card">
                      <div className="g-row">
                        <Pill tone={importResult.imported > 0 ? "good" : "warn"}>{importResult.imported} imported</Pill>
                        <Pill tone="neutral">{importResult.skipped} skipped</Pill>
                        <Pill tone="neutral">{importResult.totalRows} rows read</Pill>
                      </div>
                      <span className="small muted">{importResult.note}</span>
                      {(importResult.duplicates.length > 0 || importResult.errors.length > 0) && (
                        <details>
                          <summary className="small muted">Skipped rows ({importResult.duplicates.length + importResult.errors.length})</summary>
                          <div className="col" style={{ gap: 2, marginTop: 6 }}>
                            {importResult.duplicates.slice(0, 10).map((item) => <span key={"d" + item.row} className="small muted">Row {item.row}: duplicate{item.business ? " — " + item.business : ""}</span>)}
                            {importResult.errors.slice(0, 10).map((item) => <span key={"e" + item.row} className="small muted">Row {item.row}: {item.reason.replace(/_/g, " ")}{item.business ? " — " + item.business : ""}</span>)}
                          </div>
                        </details>
                      )}
                    </div>
                  )}
                </form>
              )}

              {live && leads && leads.length === 0 && profile && (() => {
                const matchedCount = reconCards?.length ?? 0;
                return (
                  <div className="card welcome-card">
                    <div className="col" style={{ gap: 6 }}>
                      <span className="kicker">{matchedCount > 0 ? "Starter shortlist ready" : "Workspace ready"}</span>
                      <h2 className="welcome-title">
                        {matchedCount > 0
                          ? `${matchedCount} starter prospect${matchedCount === 1 ? "" : "s"} ready for ${profile.companyName && profile.companyName !== "Your business" ? profile.companyName : "your business"}.`
                          : `Find your first clients for ${profile.companyName && profile.companyName !== "Your business" ? profile.companyName : "your business"}.`}
                      </h2>
                      <p className="small muted" style={{ margin: 0 }}>
                        {matchedCount > 0
                          ? "We matched public businesses to your profile and saved them as candidates. Review the shortlist, promote the best fits to Pipeline, then prepare drafts for your approval."
                          : "Your business profile and tailored outbound playbook are saved. Find a starter shortlist matched to your profile, or review the profile first."}
                      </p>
                    </div>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      {matchedCount > 0 ? (
                        <button className="primary" type="button" onClick={() => setScreen("candidates")}>Review starter prospects</button>
                      ) : (
                        <button className="primary" type="button" disabled={findingProspects} onClick={() => void onFindProspects()}>
                          {findingProspects ? "Searching…" : "Find my first prospects"}
                        </button>
                      )}
                      <button className="ghost" type="button" onClick={() => setScreen("brand")}>Review business profile</button>
                    </div>
                  </div>
                );
              })()}

              <div className="fd-grid">
                <div className="card stat"><span className="label">Leads</span><span className="value">{stats?.leads ?? shownLeads.length}</span></div>
                <div className="card stat"><span className="label">Replied</span><span className="value">{stats?.replied ?? 12}</span></div>
                <div className="card stat"><span className="label">Emails sent</span><span className="value">{stats?.sentCount ?? sentCount}</span></div>
                <div className="card stat"><span className="label">Approved · not sent</span><span className="value">{stats?.approvedNotSent ?? approvedNotSentCount}</span></div>
                <div className="card stat"><span className="label">Needs approval</span><span className="value">{stats?.needsYou ?? needsApprovalCount}</span></div>
              </div>

                            {pipelineView === "board" && (() => {
                const stages = ["New", "Contacted", "Replied", "Call booked", "Won", "Lost", "Not now"];
                const stageTone = (stage: string) => stage === "Won" ? "good" : stage === "Lost" ? "warn" : stage === "Replied" || stage === "Call booked" ? "good" : stage === "Contacted" ? "info" : "neutral";
                return (
                  <div className="pipeline-board">
                    {stages.map((stage) => {
                      const items = orderedLeads.filter((lead) => lead.stage === stage);
                      return (
                        <div className="board-col" key={stage}>
                          <div className="board-head">
                            <b className="small">{stage}</b>
                            <Pill tone={stageTone(stage) as "neutral" | "good" | "warn" | "info"}>{items.length}</Pill>
                          </div>
                          {items.length === 0 && <span className="small muted" style={{ fontSize: 11 }}>No leads in this stage.</span>}
                          {items.map((lead) => (
                            <article
                              key={lead.id}
                              className={"board-card" + (selectedLeadId === lead.id ? " on" : "")}
                              onClick={() => setSelectedLeadId(lead.id)}
                            >
                              <b className="small">{lead.business}</b>
                              <span className="small muted">{[lead.category, lead.area].filter(Boolean).join(" · ") || "No category"}</span>
                              <span className="booking-line">
                                <span className={"score-chip score-chip--" + scoreTone(Number(lead.score) || 0)}>{Number(lead.score) || 0}</span>
                                {lead.source && <span>{lead.source}</span>}
                                {lead.emailStatus && <Pill tone="warn">{lead.emailStatus}</Pill>}
                              </span>
                              <select
                                className="g-select"
                                aria-label={"Move " + lead.business + " to stage"}
                                value={lead.stage}
                                onClick={(event) => event.stopPropagation()}
                                onChange={(event) => { event.stopPropagation(); void onMoveLeadStage(lead, event.target.value); }}
                              >
                                {stages.map((option) => <option key={option} value={option}>{option}</option>)}
                              </select>
                            </article>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {pipelineView === "list" && (
<div className="card col">
                <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                  <span className="kicker">Priority leads · scored</span>
                  <span className="small muted">{live ? "Tap a lead to see contact routes, persona and email status" : "Preview sample · sign in for live clients"}</span>
                </div>
                <div className="fd-table-wrap">
                  <table className="fd-table fd-table--leads">
                    <thead>
                      <tr><th>Business</th><th>Score</th><th>Category</th><th>Area</th><th>Email</th><th>Stage</th></tr>
                    </thead>
                    <tbody>
                      {leads && leads.length === 0 && (
                        <tr>
                          <td colSpan={6}>
                            <div className="empty">
                              No leads yet. Screen candidates or add one through the API.
                            </div>
                          </td>
                        </tr>
                      )}
                      {orderedLeads.map((lead) => {
                        const score = Number(lead.score) || 0;
                        const emailState = leadEmailState(lead, shownDrafts);
                        return (
                          <tr
                            key={lead.id}
                            onClick={() => setSelectedLeadId(lead.id)}
                            className={selectedLeadId === lead.id ? "row-on" : undefined}
                            style={{ cursor: "pointer" }}
                          >
                            <td>
                              <b>{lead.business}</b>
                              <div className="small muted">{lead.source ?? "—"}</div>
                            </td>
                            <td>
                              <span className={`score-chip score-chip--${scoreTone(score)}`}>{score}</span>
                            </td>
                            <td className="muted">{lead.category ?? "—"}</td>
                            <td className="muted">{lead.area ?? "—"}</td>
                            <td>
                              <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                                <Pill tone={emailState.tone}>{emailState.label}</Pill>
                                {lead.emailStatus && <Pill tone="warn">{lead.emailStatus}</Pill>}
                              </span>
                            </td>
                            <td>
                              <Pill tone={toneForStatus(lead.stage)}>{lead.stage}</Pill>
                              {lead.demoted && <Pill tone="warn">Demoted</Pill>}
                              {lead.escalated && <Pill tone="warn">Needs human</Pill>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

                            )}

{(() => {
                const lead = shownLeads.find((l) => l.id === selectedLeadId);
                if (!lead) return null;
                const recon = ((lead.qualificationJson ?? {}) as Record<string, unknown>).recon as Record<string, unknown> | undefined;
                const claims = Array.isArray(recon?.evidenceClaims)
                  ? recon!.evidenceClaims.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
                  : [];
                const persona = leadPersona(lead);
                const score = Number(lead.score) || 0;
                const emailState = leadEmailState(lead, shownDrafts);
                const leadDrafts = shownDrafts
                  .filter((d) => d.leadId === lead.id)
                  .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
                const latestDraft = leadDrafts[0];
                return (
                  <div className="card col" style={{ gap: 12 }}>
                    <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                      <div className="col" style={{ gap: 5 }}>
                        <span className="kicker">Lead detail</span>
                        <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <h3 style={{ margin: 0 }}>{lead.business}</h3>
                          <span className={`score-chip score-chip--${scoreTone(score)}`} title="Lead score (0–100): opportunity + readiness">
                            Score {score}
                          </span>
                        </div>
                      </div>
                      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                        <Pill tone={toneForStatus(lead.stage)}>{lead.stage}</Pill>
                        {lead.demoted && <Pill tone="warn">Demoted - not a target</Pill>}
                        {lead.escalated && <Pill tone="warn">Autopilot paused · {lead.escalationReason ?? "needs human"}</Pill>}
                        <Pill tone={emailState.tone}>{emailState.label}</Pill>
                      </div>
                    </div>

                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      <span className="persona-badge">{persona.label}</span>
                    </div>

                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      {lead.email ? <Pill tone="good">email · {lead.email}</Pill> : <Pill tone="warn">no email route</Pill>}
                      {lead.phone && <Pill tone="neutral">phone · {lead.phone}</Pill>}
                      {lead.website && (
                        <a className="small" href={lead.website} target="_blank" rel="noreferrer">{lead.website}</a>
                      )}
                    </div>
                    <span className="small muted">
                      {[lead.category, lead.area, lead.source].filter(Boolean).join(" · ") || "No category or area recorded"}
                      {lead.lastContactAt ? ` · last contact ${shortDate(lead.lastContactAt)}` : ""}
                    </span>

                    {claims.length > 0 && (
                      <div className="col" style={{ gap: 4 }}>
                        <span className="kicker">Recon evidence</span>
                        {claims.slice(0, 6).map((claim, index) => (
                          <span key={index} className="small">• {claim}</span>
                        ))}
                      </div>
                    )}

                    {lead.notes && (
                      <details>
                        <summary className="small muted">Notes</summary>
                        <p className="small" style={{ whiteSpace: "pre-wrap" }}>{lead.notes}</p>
                      </details>
                    )}

                    {dossierBusy && !leadDossier && <span className="small muted">Building research dossier and relationship memory…</span>}
                    {leadDossier && leadDossier.leadId === lead.id && (
                      <div className="card col" style={{ gap: 8 }}>
                        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                          <span className="kicker">Research dossier &amp; relationship memory</span>
                          <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                            <Pill tone="info">{leadDossier.citations.length} citation{leadDossier.citations.length === 1 ? "" : "s"}</Pill>
                            {leadDossier.relationship.lastIntent && (
                              <Pill tone="neutral">Last reply: {leadDossier.relationship.lastIntent.intent}{leadDossier.relationship.lastIntent.reason ? ` · ${leadDossier.relationship.lastIntent.reason}` : ""}</Pill>
                            )}
                          </span>
                        </div>
                        <span className="small">{leadDossier.summary}</span>
                        {leadDossier.buyingSignals.length > 0 && (
                          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                            {leadDossier.buyingSignals.slice(0, 5).map((signal) => <Pill key={signal} tone="good">{signal}</Pill>)}
                          </div>
                        )}
                        {leadDossier.verifiedFindings.length > 0 && (
                          <div className="col" style={{ gap: 3 }}>
                            <span className="kicker">Verified findings</span>
                            {leadDossier.verifiedFindings.slice(0, 5).map((finding) => (
                              <span key={`${finding.code}-${finding.citationId ?? ""}`} className="small">
                                <b>{finding.title}</b> — {finding.plainImpact}
                                {finding.citationId ? <span className="muted"> [{finding.citationId}]</span> : null}
                              </span>
                            ))}
                          </div>
                        )}
                        {leadDossier.citations.length > 0 && (
                          <details>
                            <summary className="small muted">Citations ({leadDossier.citations.length})</summary>
                            <div className="col" style={{ gap: 4, marginTop: 6 }}>
                              {leadDossier.citations.slice(0, 12).map((citation) => (
                                <span key={citation.id} className="small">
                                  <b>[{citation.id}]</b> {citation.label}: {citation.claim}
                                  {citation.url ? <> · <a href={citation.url} target="_blank" rel="noreferrer">source</a></> : null}
                                </span>
                              ))}
                            </div>
                          </details>
                        )}
                        <div className="col" style={{ gap: 4 }}>
                          <span className="kicker">Relationship memory</span>
                          <span className="small">{leadDossier.relationship.summary}</span>
                          {Object.keys(leadDossier.relationship.known).length > 0 && (
                            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                              {Object.entries(leadDossier.relationship.known).slice(0, 6).map(([key, value]) => (
                                <Pill key={key} tone="neutral">{key}: {value.length > 40 ? `${value.slice(0, 40)}…` : value}</Pill>
                              ))}
                            </div>
                          )}
                          {leadDossier.gaps.length > 0 && (
                            <details>
                              <summary className="small muted">Open questions &amp; gaps ({leadDossier.gaps.length})</summary>
                              <div className="col" style={{ gap: 2, marginTop: 4 }}>
                                {leadDossier.gaps.slice(0, 8).map((gap) => <span key={gap} className="small muted">• {gap}</span>)}
                              </div>
                            </details>
                          )}
                        </div>
                      </div>
                    )}

                    {latestDraft && (
                      <div className="draft-preview">
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                          <span className="kicker">Latest email draft</span>
                          <Pill tone={draftState(latestDraft).tone}>{draftState(latestDraft).label}</Pill>
                        </div>
                        <b className="small">{latestDraft.subject ?? "(no subject)"}</b>
                        <p className="small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{latestDraft.body}</p>
                        <span className="small muted">{draftState(latestDraft).detail}</span>
                      </div>
                    )}

                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      <button
                        className="primary"
                        type="button"
                        disabled={!live || draftingLeadId === lead.id || !lead.email}
                        onClick={() => void onDraftLead(lead)}
                      >
                        {draftingLeadId === lead.id ? "Drafting…" : latestDraft && ["pending", "approved"].includes(latestDraft.status) ? "Regenerate custom email" : "Draft custom email"}
                      </button>
                                            <button
                        className="ghost"
                        type="button"
                        disabled={!live || !lead.phone || channelDraftBusy === `${lead.id}:whatsapp`}
                        title={lead.phone ? "Create a grounded WhatsApp draft for manual sending" : "Add a phone / WhatsApp number first"}
                        onClick={() => void onDraftLeadChannel(lead, "whatsapp")}
                      >
                        {channelDraftBusy === `${lead.id}:whatsapp` ? "Drafting…" : "Draft WhatsApp"}
                      </button>
                      <button
                        className="ghost"
                        type="button"
                        disabled={!live || channelDraftBusy === `${lead.id}:linkedin`}
                        title="Create a grounded LinkedIn message for manual sending"
                        onClick={() => void onDraftLeadChannel(lead, "linkedin")}
                      >
                        {channelDraftBusy === `${lead.id}:linkedin` ? "Drafting…" : "Draft LinkedIn"}
                      </button>
<button
                        className="ghost"
                        type="button"
                        disabled={!live || demotingLeadId === lead.id}
                        onClick={() => void onSetTarget(lead, !lead.demoted)}
                      >
                        {demotingLeadId === lead.id ? "Saving..." : lead.demoted ? "Restore target" : "Demote target"}
                      </button>
                      {lead.escalated && (
                        <button
                          className="ghost"
                          type="button"
                          disabled={!live || resumingLeadId === lead.id}
                          onClick={() => void onResumeAutopilot(lead)}
                        >
                          {resumingLeadId === lead.id ? "Resuming..." : "Resume autopilot"}
                        </button>
                      )}
                      <button
                        className="ghost"
                        type="button"
                        onClick={() => {
                          setDraftFilter("action");
                          setScreen("approvals");
                        }}
                      >
                        Open Approvals{needsApprovalCount + approvedNotSentCount > 0 ? ` (${needsApprovalCount + approvedNotSentCount})` : ""}
                      </button>
                    </div>
                    <div className="card col" style={{ gap: 8 }}>
                      <span className="kicker">Quotation &amp; contract</span>
                      <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        <select
                          aria-label="Quotation package"
                          value={docPackage}
                          onChange={(event) => setDocPackage(event.target.value as typeof docPackage)}
                          disabled={!live || Boolean(docBusy)}
                        >
                          <option value="landing">Landing Page — KES 30,000</option>
                          <option value="starter">Presence Starter — KES 45,000</option>
                          <option value="growth">Business Growth — KES 75,000</option>
                        </select>
                        <select
                          aria-label="Care plan"
                          value={docCare}
                          onChange={(event) => setDocCare(event.target.value as typeof docCare)}
                          disabled={!live || Boolean(docBusy)}
                        >
                          <option value="auto">Care: recommended</option>
                          <option value="essential">Essential Care — KES 10,000/mo</option>
                          <option value="landing_lite">Landing Care Lite — KES 5,000/mo</option>
                          <option value="none">No monthly care</option>
                        </select>
                        <button
                          className="ghost"
                          type="button"
                          disabled={!live || Boolean(docBusy)}
                          onClick={() => void onGenerateDocument("quotation", lead)}
                        >
                          {docBusy === `quotation:${lead.id}` ? "Preparing…" : "Quotation (PDF)"}
                        </button>
                        <button
                          className="ghost"
                          type="button"
                          disabled={!live || Boolean(docBusy)}
                          onClick={() => void onGenerateDocument("contract", lead)}
                        >
                          {docBusy === `contract:${lead.id}` ? "Preparing…" : "Contract (PDF)"}
                        </button>
                      </div>
                      <span className="small muted">Guide rates are indicative and subjective to scope and the client&rsquo;s needs. The new tab opens print-ready so you can save or print a PDF.</span>
                    </div>
                    <div className="card col" style={{ gap: 10, border: "1px solid rgba(11,95,255,0.22)" }}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                        <div className="col" style={{ gap: 3 }}>
                          <span className="kicker">Closing workflow · portal, quote &amp; e-sign</span>
                          <b>{closing ? `${closing.quoteNumber} · ${closing.agreementNumber}` : "Not started yet"}</b>
                        </div>
                        {closing && (
                          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                            <Pill tone={closing.status === "signed" || closing.status === "won" ? "good" : closing.status === "lost" ? "warn" : "info"}>{closing.status.replace(/_/g, " ")}</Pill>
                            {closing.scopeConfirmedAt && <Pill tone="good">scope confirmed</Pill>}
                            {closing.signedAt && <Pill tone="good">signed {shortDate(closing.signedAt)}</Pill>}
                            {closing.portalTokenActive && <Pill tone="info">portal link active</Pill>}
                          </div>
                        )}
                      </div>
                      <span className="small muted">
                        Confirm the scope, then send the standard quotation and service agreement. The secure client portal lets the client upload logos/photos, read approved concept previews, view payment instructions and e-sign. Quotation and agreement emails are blocked until scope is confirmed. Contract wording still needs review by a Kenyan advocate before broad use.
                      </span>
                      <div className="fd-grid fd-grid--2" style={{ gap: 8 }}>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Package</span>
                          <select value={closingForm.packageKey} onChange={(e) => setClosingForm({ ...closingForm, packageKey: e.target.value })}>
                            <option value="landing">Landing Page — KES 30,000</option>
                            <option value="starter">Presence Starter — KES 45,000</option>
                            <option value="growth">Business Growth — KES 75,000</option>
                          </select>
                        </label>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Care plan</span>
                          <select value={closingForm.carePlan} onChange={(e) => setClosingForm({ ...closingForm, carePlan: e.target.value })}>
                            <option value="essential">Essential Care — KES 10,000/mo</option>
                            <option value="landing_lite">Landing Care Lite — KES 5,000/mo</option>
                            <option value="none">No monthly care</option>
                          </select>
                        </label>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Agreed fee override (KES, optional)</span>
                          <input type="number" min={0} value={closingForm.fee} onChange={(e) => setClosingForm({ ...closingForm, fee: e.target.value })} placeholder="Blank = guide rate for package" />
                        </label>
                        <div className="col" style={{ gap: 3, padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.12)" }}>
                          <span className="small muted">Payment schedule</span>
                          <b className="small">50% deposit to start · 50% on delivery</b>
                          <span className="small muted">Bank transfer or M-PESA only</span>
                        </div>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Timeline note</span>
                          <input value={closingForm.timelineWeeks} onChange={(e) => setClosingForm({ ...closingForm, timelineWeeks: e.target.value })} placeholder="e.g. 3–4 weeks" />
                        </label>
                      </div>
                      <label className="col" style={{ gap: 3 }}>
                        <span className="small muted">Bank transfer / M-PESA instructions shown in the client portal (never card numbers or PINs)</span>
                        <textarea rows={3} value={closingForm.paymentInstructions} onChange={(e) => setClosingForm({ ...closingForm, paymentInstructions: e.target.value })} placeholder="Bank name & account name, account number, M-PESA paybill/till number. 50% deposit to start, 50% on delivery." />
                      </label>
                      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                        <button className="ghost" type="button" disabled={!live || Boolean(closingBusy)} onClick={() => void onSaveClosing(lead)}>
                          {closingBusy === `save:${lead.id}` ? "Saving…" : closing ? "Save & regenerate docs" : "Start closing workflow"}
                        </button>
                        {!closing?.scopeConfirmedAt && (
                          <button className="primary" type="button" disabled={!live || Boolean(closingBusy)} onClick={() => void onConfirmClosing(lead, false)}>
                            {closingBusy === `confirm:${lead.id}` ? "Confirming…" : "Confirm scope"}
                          </button>
                        )}
                        <button className="ghost" type="button" disabled={!live || Boolean(closingBusy) || !lead.email} onClick={() => void onConfirmClosing(lead, true)}>
                          {closingBusy === `confirm-send:${lead.id}` ? "Sending…" : "Confirm scope & send quote"}
                        </button>
                        <button className="ghost" type="button" disabled={!live || Boolean(closingBusy)} onClick={() => void onIssueClosingPortal(lead)}>
                          {closingBusy === `portal:${lead.id}` ? "Issuing…" : "Issue client portal link"}
                        </button>
                        <button className="ghost" type="button" disabled={!live || Boolean(closingBusy) || !lead.email} onClick={() => void onSendClosing(lead, "assets")}>
                          {closingBusy === `send-assets:${lead.id}` ? "Sending…" : "Email asset request"}
                        </button>
                        <button className="ghost" type="button" disabled={!live || Boolean(closingBusy) || !lead.email || !closing?.scopeConfirmedAt} onClick={() => void onSendClosing(lead, "quote")}>
                          {closingBusy === `send-quote:${lead.id}` ? "Sending…" : "Email quotation"}
                        </button>
                        <button className="ghost" type="button" disabled={!live || Boolean(closingBusy) || !lead.email || !closing?.quoteSentAt} onClick={() => void onSendClosing(lead, "contract")}>
                          {closingBusy === `send-contract:${lead.id}` ? "Sending…" : "Email service agreement"}
                        </button>
                        <button className="ghost" type="button" disabled={!live || Boolean(closingBusy) || !lead.email} onClick={() => void onSendClosing(lead, "deposit")}>
                          {closingBusy === `send-deposit:${lead.id}` ? "Sending…" : "Email deposit instructions"}
                        </button>
                        {closing && closing.status !== "won" && closing.status !== "lost" && (
                          <>
                            <button className="ghost" type="button" disabled={!live || Boolean(closingBusy)} onClick={() => void onSetClosingStatus(lead, "won")}>{closingBusy === `status:${lead.id}` ? "Saving…" : "Mark won"}</button>
                            <button className="ghost" type="button" disabled={!live || Boolean(closingBusy)} onClick={() => void onSetClosingStatus(lead, "lost")}>Mark lost</button>
                          </>
                        )}
                      </div>
                      {closingPortalUrl && (
                        <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <span className="small muted">Client portal link:</span>
                          <a className="small" href={closingPortalUrl} target="_blank" rel="noreferrer">{closingPortalUrl}</a>
                        </div>
                      )}
                      {closing?.signedAt && (
                        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <span className="small">Signed electronically by <b>{closing.signedByName}</b> ({closing.signedByEmail}) on {shortDate(closing.signedAt)}. Signature evidence, IP and document hashes are stored in the audit log.</span>
                          {closingDocumentUrl(lead.id, "contract") && <a className="ghost" href={closingDocumentUrl(lead.id, "contract")!} target="_blank" rel="noreferrer" style={{ padding: "4px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", fontSize: 12 }}>Signed agreement</a>}
                          {closingDocumentUrl(lead.id, "quote") && <a className="ghost" href={closingDocumentUrl(lead.id, "quote")!} target="_blank" rel="noreferrer" style={{ padding: "4px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", fontSize: 12 }}>Signed quotation</a>}
                        </div>
                      )}
                      {closing?.audit && closing.audit.length > 0 && (
                        <details>
                          <summary className="small muted">Closing audit trail ({closing.audit.length})</summary>
                          <div className="col" style={{ gap: 2, marginTop: 4 }}>
                            {closing.audit.slice(-8).reverse().map((event, index) => (
                              <span key={`${event.at}-${index}`} className="small muted">{shortDate(event.at)} · {event.event} · {event.actor}</span>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                    {latestDraft && latestDraft.status === "approved" && (
                      <span className="small muted">This draft is approved but not sent yet. Open Approvals and press Send now.</span>
                    )}
                    {!lead.email && (
                      <span className="small muted">No email address is on file for this lead yet, so an email draft cannot be sent.</span>
                    )}
                  </div>
                );
              })()}
            </section>
          )}

          {screen === "candidates" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Candidates</span>
                  <h2>Recon Cards, screened and scored.</h2>
                </div>
                <span className="small muted">
                  {reconCards ? `${reconCards.length} of ${reconTotal || reconCards.length} loaded` : "Sign in to load"}
                </span>
              </div>

              {reconQueue && (
                <div className="card queue-card">
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                    <span className="kicker">Daily screening queue</span>
                    <span className="small muted">
                      {reconQueue.processed} / {reconQueue.inventoryTotal || "—"} checked · {reconQueue.remaining} remaining
                      {reconQueue.lastRunAt ? ` · last run ${shortDate(reconQueue.lastRunAt)}` : ""}
                    </span>
                  </div>
                  <div className="queue-bar" aria-hidden="true">
                    <i style={{ width: `${reconQueue.inventoryTotal ? Math.min(100, Math.round((reconQueue.processed / reconQueue.inventoryTotal) * 100)) : 0}%` }} />
                  </div>
                  <span className="small muted">
                    {reconQueue.lastRunAt
                      ? `Last batch: ${reconQueue.lastBatchSize} card(s). New candidates are screened daily; low scores do not block fresh discovery.`
                      : "No daily run reported yet. Run the daily screening script to start filling the queue."}
                  </span>
                </div>
              )}

                            {live && (
                <div className="card col" style={{ gap: 10 }}>
                  <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                    <div className="col" style={{ gap: 2 }}>
                      <span className="kicker">Hosted discovery queue · provider waterfall</span>
                      <b>Find fresh businesses without running anything on your PC.</b>
                      <span className="small muted">
                        Free-first providers (OpenStreetMap Overpass, then Google Places when configured) discover listings; the hosted worker screens public websites and imports grounded Recon Cards into this workspace.
                      </span>
                    </div>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      {(discoveryQueue?.providers ?? []).map((provider) => (
                        <Pill key={provider.id} tone={provider.configured ? "good" : "neutral"}>{provider.label}{provider.configured ? "" : " (not configured)"}</Pill>
                      ))}
                      {discoveryQueue && (
                        <Pill tone={discoveryQueue.counts.queued > 0 ? "info" : "neutral"}>
                          {discoveryQueue.counts.queued} queued · {discoveryQueue.counts.done} done
                        </Pill>
                      )}
                    </div>
                  </div>
                  <form className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }} onSubmit={(event) => { event.preventDefault(); void onQueueDiscovery(); }}>
                    <label className="col" style={{ gap: 3, minWidth: 190 }}>
                      <span className="small muted">Category</span>
                      <select value={discoveryCategory} onChange={(event) => setDiscoveryCategory(event.target.value)} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}>
                        {(discoveryQueue?.categories ?? [
                          { key: "dental", label: "Dental clinics" }, { key: "healthcare", label: "Clinics & healthcare" }, { key: "salon", label: "Salons, spas & barbers" },
                          { key: "restaurant", label: "Restaurants & cafés" }, { key: "hospitality", label: "Hotels & lodges" }, { key: "professional", label: "Professional services" },
                          { key: "property", label: "Property & real estate" }, { key: "hardware", label: "Hardware, furniture & interiors" }, { key: "education", label: "Schools & training" },
                          { key: "automotive", label: "Automotive & garages" }, { key: "pharmacy", label: "Pharmacies" },
                        ]).map((category) => <option key={category.key} value={category.key}>{category.label}</option>)}
                      </select>
                    </label>
                    <label className="col" style={{ gap: 3, minWidth: 190, flex: 1 }}>
                      <span className="small muted">Area / town (Kenya)</span>
                      <input
                        list="discovery-areas"
                        value={discoveryArea}
                        onChange={(event) => setDiscoveryArea(event.target.value)}
                        placeholder="Westlands, Nairobi, Mombasa..."
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      />
                      <datalist id="discovery-areas">
                        {(discoveryQueue?.areas ?? []).map((area) => <option key={area} value={area} />)}
                      </datalist>
                    </label>
                    <label className="col" style={{ gap: 3, width: 96 }}>
                      <span className="small muted">Cards</span>
                      <input type="number" min={1} max={10} value={discoveryLimit} onChange={(event) => setDiscoveryLimit(Math.max(1, Math.min(10, numberOrZero(event.target.value) || 6)))} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                    </label>
                    <button className="primary" type="submit" disabled={discoveryBusy || !live}>
                      {discoveryBusy ? "Queueing." : "Queue discovery"}
                    </button>
                  </form>
                  {(discoveryQueue?.jobs ?? []).length > 0 && (
                    <div className="col" style={{ gap: 4 }}>
                      {(discoveryQueue?.jobs ?? []).slice(0, 6).map((job) => (
                        <div key={job.id} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center", padding: "6px 8px", borderRadius: 8, background: "rgba(127,127,127,0.07)" }}>
                          <span className="small">
                            <b>{job.category}</b> in {job.area} · limit {job.limit}
                            {job.found != null ? ` · found ${job.found}, imported ${job.imported ?? 0}, screened ${job.screened ?? 0}` : ""}
                            {job.error ? ` · ${job.error}` : ""}
                          </span>
                          <span className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                            <Pill tone={job.status === "done" ? "good" : job.status === "failed" ? "warn" : job.status === "running" ? "info" : "neutral"}>{job.status}</Pill>
                            {job.status === "queued" && (
                              <button className="ghost" type="button" disabled={discoveryBusy} onClick={() => void onCancelDiscovery(job.id)} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Cancel</button>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <span className="small muted">
                    Hosted worker schedule: every two hours during work hours. Low-scoring cards stay in Candidates for review; nothing is promoted or messaged automatically by discovery.
                  </span>
                </div>
              )}

{live && (
                <div className="candidate-controls">
                  <form className="candidate-toolbar" onSubmit={onSearchCards}>
                    <input
                      type="search"
                      placeholder="Search candidates by name, category or area"
                      aria-label="Search candidates by business name"
                      value={cardSearch}
                      onChange={(event) => setCardSearch(event.target.value)}
                    />
                    <button className="ghost" type="submit" disabled={cardsBusy}>
                      {cardsBusy ? "Searching…" : "Search"}
                    </button>
                    {cardSearchApplied && (
                      <button className="ghost" type="button" onClick={() => void onClearCardSearch()} disabled={cardsBusy}>
                        Clear
                      </button>
                    )}
                    <button className="ghost" type="button" onClick={() => void onRefreshCards()} disabled={cardsBusy}>
                      Refresh
                    </button>
                    <button className="primary" type="button" onClick={() => void onFindProspects()} disabled={findingProspects || cardsBusy}>
                      {findingProspects ? "Searching…" : "Find prospects"}
                    </button>
                  </form>
                  <div className="candidate-toolbar">
                    <label className="sort-field">
                      <span className="small muted">Tier</span>
                      <select
                        aria-label="Filter candidates by account tier"
                        value={cardTier}
                        onChange={(event) => void onChangeTier(event.target.value as typeof cardTier)}
                        disabled={cardsBusy || Boolean(batchBusy)}
                      >
                        <option value="target">Target accounts</option>
                        <option value="all">All accounts</option>
                        <option value="enterprise">Enterprise</option>
                        <option value="core">Core mid-market</option>
                        <option value="high_ticket_local">High-ticket local</option>
                        <option value="small">Small</option>
                        <option value="micro">Micro</option>
                      </select>
                    </label>
                    <label className="sort-field">
                      <span className="small muted">Sort</span>
                      <select
                        aria-label="Sort candidates"
                        value={cardSort}
                        onChange={(event) => void onChangeSort(event.target.value as ReconCardSort)}
                        disabled={cardsBusy || Boolean(batchBusy)}
                      >
                        <option value="account">Target fit (account fit)</option>
                        <option value="contact">Best contact route</option>
                        <option value="opportunity">Best next (opportunity)</option>
                        <option value="gap">Highest need (gap)</option>
                        <option value="value">Biggest potential (value)</option>
                        <option value="recent">Newest screened</option>
                      </select>
                    </label>
                    <span className="candidate-spacer" />
                    <label className="sort-field">
                      <span className="small muted">Drafts</span>
                      <select
                        aria-label="Number of drafts to prepare"
                        value={batchCount}
                        onChange={(event) => setBatchCount(Number(event.target.value) || 10)}
                        disabled={Boolean(batchBusy)}
                      >
                        {[5, 10, 25].map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="ghost"
                      type="button"
                      onClick={() => void onPrepareDrafts(batchCount)}
                      disabled={Boolean(batchBusy) || cardsBusy || loadingMoreCards || !reconCards?.length}
                    >
                      {batchBusy ? "Preparing…" : `Prepare ${batchCount} drafts`}
                    </button>
                  </div>
                </div>
              )}

              {batchBusy && (
                <div className="card queue-card">
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                    <span className="kicker">Preparing drafts</span>
                    <span className="small muted">
                      {batchBusy.done} / {batchBusy.total} · {batchBusy.current}
                    </span>
                  </div>
                  <div className="queue-bar" aria-hidden="true">
                    <i style={{ width: `${batchBusy.total ? Math.round((batchBusy.done / batchBusy.total) * 100) : 0}%` }} />
                  </div>
                  <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span className="small muted">
                      Each draft is grounded in verified findings and lands in Approvals. Eligible sends can go automatically only when autopilot is enabled in Settings.
                    </span>
                    <button className="ghost" type="button" onClick={() => { batchCancelRef.current = true; }}>
                      Stop after this one
                    </button>
                  </div>
                </div>
              )}

              {loading && !reconCards && <div className="loading">Loading candidates…</div>}
              {!loading && !reconCards && (
                <div className="card"><div className="empty">Sign in with the API connected to load screened Recon Cards.</div></div>
              )}
              {reconCards && reconCards.length === 0 && (
                <div className="card col" style={{ gap: 10 }}>
                  {cardSearchApplied || reconTotal > 0 ? (
                    <div className="empty">
                      {cardSearchApplied
                        ? `No candidates match “${cardSearchApplied}”. Try a different name or clear the search.`
                        : "No candidates on this page."}
                    </div>
                  ) : (
                    <>
                      <div className="col" style={{ gap: 4 }}>
                        <b>No candidates yet.</b>
                        <span className="small muted">
                          Find starter prospects matched to your business profile, or relax the tier filter to see all saved candidates.
                        </span>
                      </div>
                      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                        <button className="primary" type="button" disabled={findingProspects} onClick={() => void onFindProspects()}>
                          {findingProspects ? "Searching…" : "Find prospects"}
                        </button>
                        {cardTier !== "all" && (
                          <button className="ghost" type="button" onClick={() => void onChangeTier("all")}>Show all tiers</button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {reconCards && reconCards.length > 0 && (() => {
                const chosen = reconCards.find((c) => c.id === selectedCardId) ?? reconCards[0];
                if (!chosen) return null;
                const now = Date.now();
                const measured = (chosen.card.evidence ?? []).filter(
                  (e) => e.method !== "overture_attr" && e.claim && (!e.expiresAt || Date.parse(e.expiresAt) > now)
                );
                const listing = (chosen.card.evidence ?? []).find((e) => e.method === "overture_attr" && e.kind === "identity");
                const site = chosen.card.recon?.site;
                const website = chosen.card.identity?.website || site?.finalUrl || site?.url || null;
                const emails = chosen.card.identity?.emails ?? [];
                const phone = chosen.card.identity?.phone?.e164 ?? null;
                const cardEmail = reconCardEmail(chosen);
                const idx = measured.slice(0, 8);
                const statScreened = reconStats?.screened ?? reconCards.filter((c) => c.status === "screened").length;
                const statTarget = reconStats?.targetAccounts ?? reconCards.filter((c) => ["enterprise", "core", "high_ticket_local"].includes(String(c.accountTier ?? ""))).length;
                const statHigh = reconStats?.highOpportunity ?? reconCards.filter((c) => c.scores.opportunity >= 90).length;
                const statGap = reconStats?.highGap ?? reconCards.filter((c) => c.scores.gap >= 30).length;
                const statPromoted = reconStats?.promoted ?? reconCards.filter((c) => c.status === "imported").length;
                return (
                  <>
                    <div className="fd-grid">
                      <div className="card stat"><span className="label">Screened</span><span className="value">{statScreened}</span></div>
                      <div className="card stat"><span className="label">Target accounts</span><span className="value">{statTarget}</span></div>
                      <div className="card stat"><span className="label">High opportunity 90+</span><span className="value">{statHigh}</span></div>
                      <div className="card stat"><span className="label">Need (gap 30+)</span><span className="value">{statGap}</span></div>
                      <div className="card stat"><span className="label">Promoted</span><span className="value">{statPromoted}</span></div>
                    </div>

                    <div className="chat-layout candidates-layout" data-pane={cardPane}>
                      <div className="card col candidates-list-card">
                        <span className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                          <span className="kicker">Shortlist · best next</span>
                          <span className="small muted">Need + reach + fit · value tie-breaker</span>
                        </span>
                        <div className="col" style={{ gap: 6, maxHeight: 620, overflowY: "auto" }}>
                          {reconCards.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              className={chosen.id === c.id ? "thread-btn on" : "thread-btn"}
                              onClick={() => openCard(c.id)}
                            >
                              <span className="row" style={{ justifyContent: "space-between" }}>
                                <b>{c.name}</b>
                                <Pill tone={c.status === "imported" ? "good" : c.scores.opportunity >= 90 ? "warn" : "info"}>{c.status}</Pill>
                              </span>
                              <span className="small muted">
                                {[c.categoryGroup, c.area].filter(Boolean).join(" ? ") || "?"} ? {accountTierLabel(c.accountTier)} (fit {c.accountFit ?? c.scores.accountFit ?? 0}) ? contact {c.contactQuality ?? c.scores.contactQuality ?? 0}{c.contactLabel ? ` (${c.contactLabel})` : ""} ? opportunity {c.scores.opportunity} ? gap {c.scores.gap}
                              </span>
                            </button>
                          ))}
                        </div>
                        {reconCards.length < reconTotal && (
                          <button className="ghost" type="button" disabled={loadingMoreCards} onClick={() => void onLoadMoreCards()}>
                            {loadingMoreCards ? "Loading…" : `Load more (${reconCards.length} of ${reconTotal})`}
                          </button>
                        )}
                      </div>

                      <div className="card col candidates-detail" style={{ gap: 14 }}>
                        <button type="button" className="ghost candidate-back" onClick={() => closeCard()}>
                          ← All candidates
                        </button>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                          <div className="col" style={{ gap: 4 }}>
                            <span className="kicker">{[chosen.categoryGroup, chosen.area].filter(Boolean).join(" · ") || "Recon Card"}</span>
                            <h3 style={{ margin: 0 }}>{chosen.name}</h3>
                          </div>
                          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                            <Pill tone={chosen.status === "imported" ? "good" : "neutral"}>{chosen.status === "imported" ? "In Pipeline" : "Screened"}</Pill>
                            <Pill tone={accountTierTone(chosen.accountTier)}>{accountTierLabel(chosen.accountTier)} ? fit {chosen.accountFit ?? chosen.scores.accountFit ?? 0}</Pill>
                            {chosen.offer && <Pill tone="info">{chosen.offer}</Pill>}
                            {chosen.channel && <Pill tone="neutral">{chosen.channel}</Pill>}
                          </div>
                        </div>

                        {chosen.summary && <p style={{ margin: 0 }}>{chosen.summary}</p>}
                        {chosen.card.recommendation?.rationale && (
                          <div className="card col" style={{ gap: 4 }}>
                            <span className="kicker">Recommended angle</span>
                            <span className="small">{chosen.card.recommendation.rationale}</span>
                          </div>
                        )}

                        <div className="col" style={{ gap: 10 }}>
                          {(chosen.scores.website ?? 0) > 0 && (
                            <ScoreBar label="Website quality (higher is better)" value={chosen.scores.website ?? 0} hint="Derived from conversion, discovery, trust, mobile and performance findings." />
                          )}
                          <ScoreBar label="Account fit (target tier)" value={chosen.accountFit ?? chosen.scores.accountFit ?? 0} hint="Public-proxy tier for established SME / mid-market fit: category tier 45 + digital investment 25 + establishment maturity 18 + location access 12. Not verified revenue or budget." />
                          <ScoreBar label="Contact route quality" value={chosen.contactQuality ?? chosen.scores.contactQuality ?? 0} hint={chosen.contactLabel ? `${chosen.contactLabel}. Website-observed/custom-domain/named inbox routes rank above free webmail and generic inboxes; not deliverability verification.` : "Website-observed/custom-domain/named inbox routes rank above free webmail and generic inboxes; not deliverability verification."} />
                          <ScoreBar label="Opportunity (who to work on next)" value={chosen.scores.opportunity} hint="55% need + 20% reachability + 15% fit + 10% confidence, with deal value only as a ±5 tie-breaker. Need = max(gap, 100 − website quality). Ordering aid only." />
                          <ScoreBar label="Deal value" value={chosen.scores.value} hint="Public proxies only: category, digital investment, maturity, access, location. Not a verified budget." />
                          <ScoreBar label="Presence" value={chosen.scores.presence} />
                          <ScoreBar label="Reach" value={chosen.scores.reach} hint="Profiles, listings, search, archive. Followers and reviews are not measured." />
                          <ScoreBar label="Gap" value={chosen.scores.gap} />
                          <ScoreBar label="Fit" value={chosen.scores.fit} />
                          <ScoreBar label="Confidence" value={chosen.scores.confidence} />
                        </div>

                        {(chosen.card.findings ?? []).length > 0 && (
                          <div className="col" style={{ gap: 8 }}>
                            <span className="kicker">What we found · all issues can coexist</span>
                            {(chosen.card.findings ?? []).slice(0, 6).map((f) => (
                              <div key={f.id} className={`finding-card finding-card--${String(f.severity)}`}>
                                <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                  <b className="small">{f.title}</b>
                                  <Pill tone={f.severity === "blocker" || f.severity === "high" ? "warn" : f.severity === "medium" ? "info" : "neutral"}>
                                    {f.severity} · {f.category}
                                  </Pill>
                                </div>
                                <span className="small">{f.plainImpact}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="col" style={{ gap: 6 }}>
                          <span className="kicker">Routes</span>
                          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                            {emails.map((email) => <Pill key={email} tone="neutral">email · {email}</Pill>)}
                            {phone && <Pill tone="neutral">phone · {phone}</Pill>}
                            {(chosen.card.identity?.socials ?? []).filter((s) => s.platform !== "whatsapp").slice(0, 6).map((s) => (
                              <a key={s.url} className="fd-pill fd-pill--neutral" href={s.url} target="_blank" rel="noreferrer">{s.platform}</a>
                            ))}
                            {website && <a className="small" href={website} target="_blank" rel="noreferrer">{website}</a>}
                          </div>
                        </div>

                        <div className="col" style={{ gap: 8 }}>
                          <span className="row" style={{ justifyContent: "space-between" }}>
                            <span className="kicker">Evidence</span>
                            <span className="small muted">Measured, with source and observation time</span>
                          </span>
                          {idx.length === 0 && (
                            <div className="small muted">
                              No current measurement evidence on this card. It may need a fresh recon run before outreach.
                            </div>
                          )}
                          {idx.map((e) => (
                            <div key={e.id} className="col" style={{ gap: 3 }}>
                              <span className="row" style={{ gap: 6 }}>
                                <Pill tone={e.kind === "gap" || e.kind === "risk" ? "warn" : "info"}>{e.kind}</Pill>
                                {typeof e.weight === "number" && e.weight > 0 && <Pill tone="neutral">weight {e.weight}</Pill>}
                                <span className="small muted">{e.method} · observed {shortDate(e.observedAt)}{e.expiresAt ? ` · expires ${shortDate(e.expiresAt)}` : ""}</span>
                              </span>
                              <span className="small">{e.claim}</span>
                              {e.sourceUrl && (
                                <a className="small" href={e.sourceUrl} target="_blank" rel="noreferrer">{e.sourceUrl}</a>
                              )}
                            </div>
                          ))}
                          {listing?.claim && (
                            <div className="col" style={{ gap: 3 }}>
                              <span className="row" style={{ gap: 6 }}>
                                <Pill tone="neutral">listing</Pill>
                                <span className="small muted">overture_attr · observed {shortDate(listing.observedAt)}</span>
                              </span>
                              <span className="small muted">{listing.claim}</span>
                            </div>
                          )}
                        </div>

                        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                          <span className="small muted" style={{ flex: "1 1 180px" }}>
                          <span className="small muted" style={{ flex: "1 1 180px" }}>{freeConceptGuidance(chosen)}</span>
                            {cardEmail
                              ? `Draft & review adds this candidate to Pipeline, then creates a pending draft in Approvals for ${cardEmail}. Nothing sends until you approve it.`
                              : "No email address is on file for this card. Promote it to Pipeline to add one."}
                          </span>
                          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                            <button
                              className="ghost"
                              type="button"
                              disabled={promotingId === chosen.cardId || draftingCardId === chosen.cardId || chosen.status === "imported"}
                              onClick={() => void onPromoteCard(chosen.cardId)}
                            >
                              {chosen.status === "imported"
                                ? "In Pipeline"
                                : promotingId === chosen.cardId
                                  ? "Promoting…"
                                  : "Promote to Pipeline"}
                            </button>
                            <button
                              className="primary"
                              type="button"
                              disabled={!live || draftingCardId === chosen.cardId || promotingId === chosen.cardId || !cardEmail}
                              onClick={() => void onDraftFromCard(chosen)}
                            >
                              {draftingCardId === chosen.cardId ? "Drafting…" : "Draft & review email"}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </section>
          )}

          {screen === "inbox" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Inbox</span>
                  <h2>Conversations, remembered.</h2>
                </div>
                <span className="small muted">{shownThreads.filter((t) => t.status === "needs_reply").length} need a reply</span>
              </div>

              <div className="card col" style={{ gap: 8 }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <div className="col" style={{ gap: 2 }}>
                    <span className="kicker">Social inbox</span>
                    <b className="small">Instagram, Facebook, Threads and TikTok messages and comments in one place</b>
                  </div>
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {(socialStudio?.inbox.filter((m) => m.status === "new").length ?? 0) > 0 && (
                      <Pill tone="warn">{socialStudio!.inbox.filter((m) => m.status === "new").length} new</Pill>
                    )}
                    <button className="ghost" type="button" onClick={() => { setSocialTab("inbox"); setScreen("social"); }}>
                      Open Social Studio
                    </button>
                  </div>
                </div>
                {socialStudio && socialStudio.inbox.length > 0 ? (
                  <div className="g-grid-2">
                    {socialStudio.inbox.slice(0, 4).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="g-card"
                        style={{ textAlign: "left", cursor: "pointer", color: "inherit" }}
                        onClick={() => { setSocialTab("inbox"); setScreen("social"); }}
                      >
                        <div className="g-row" style={{ justifyContent: "space-between" }}>
                          <b className="small">{item.fromName}</b>
                          <Pill tone={item.status === "new" ? "warn" : item.status === "drafted" ? "info" : "neutral"}>{item.platform} · {item.kind}</Pill>
                        </div>
                        <span className="small muted" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{item.text}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="small muted">No social messages yet. Connect channels or log a DM/comment in Social Studio to draft replies from your real services and hours.</span>
                )}
              </div>

              <div className="chat-layout">
                <div className="card col">
                  <span className="kicker">Threads</span>
                  {threads && threads.length === 0 && (
                    <div className="empty">No replies yet. When someone answers, the thread lands here.</div>
                  )}
                  {shownThreads.map((thread) => {
                    const lead = shownLeads.find((l) => l.id === thread.leadId);
                    return (
                      <button
                        key={thread.id}
                        type="button"
                        className={selectedThreadId === thread.id ? "thread-btn on" : "thread-btn"}
                        onClick={() => openThread(thread.id)}
                      >
                        <span className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                          <span className="row" style={{ gap: 6, alignItems: "center", minWidth: 0 }}>
                            <b>{lead?.business ?? thread.subject ?? thread.channel}</b>
                            {lead && (
                              <span className={`score-chip score-chip--${scoreTone(Number(lead.score) || 0)}`} title="Lead score">
                                {Number(lead.score) || 0}
                              </span>
                            )}
                          </span>
                          <Pill tone={toneForStatus(thread.status)}>{thread.status.replace("_", " ")}</Pill>
                        </span>
                        <span className="small muted">{thread.subject ?? thread.channel} · {thread.channel}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="card col">
                  {(() => {
                    const thread = shownThreads.find((t) => t.id === selectedThreadId);
                    const lead = thread ? shownLeads.find((l) => l.id === thread.leadId) : undefined;
                    const q = (lead?.qualificationJson ?? {}) as Record<string, unknown>;
                    const known = QUAL_FIELDS.filter((f) => String(q[f.key] ?? "").trim());
                    const missing = QUAL_FIELDS.filter((f) => !String(q[f.key] ?? "").trim());
                    const suggested = [...shownDrafts]
                      .filter((d) => d.status === "pending" && (d.threadId === selectedThreadId || d.leadId === lead?.id))
                      .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")))[0];
                    if (!thread) {
                      return (
                        <div className="empty">
                          Pick a conversation on the left. We will show what we know, what is still missing, and the suggested reply.
                        </div>
                      );
                    }
                    return (
                      <>
                        {lead && (
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                            <div className="col" style={{ gap: 4, minWidth: 0 }}>
                              <span className="kicker">Conversation · {thread.channel}</span>
                              <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                                <h3 style={{ margin: 0 }}>{lead.business}</h3>
                                <span className={`score-chip score-chip--${scoreTone(Number(lead.score) || 0)}`} title="Lead score">
                                  Score {Number(lead.score) || 0}
                                </span>
                              </div>
                              <span className="persona-badge">{leadPersona(lead).label}</span>
                            </div>
                            <Pill tone={toneForStatus(thread.status)}>{thread.status.replace("_", " ")}</Pill>
                          </div>
                        )}
                        <div className="chat">
                          {(messages ?? []).length === 0 && (
                            <p className="small muted">No messages in this thread yet. Outbound drafts appear in Approvals first.</p>
                          )}
                          {(messages ?? []).map((m) => (
                            <div key={m.id} className={m.direction === "inbound" ? "bubble in" : "bubble out"}>
                              {m.isAutomated && (
                                <span className="small muted" style={{ display: "block", marginBottom: 4, fontWeight: 700 }}>
                                  Automated {m.automationKind ? m.automationKind.replace(/_/g, " ") : "message"} · not a human reply
                                </span>
                              )}
                              <span style={{ whiteSpace: "pre-wrap" }}>{m.body}</span>
                            </div>
                          ))}
                        </div>
                        {lead && (() => {
                          const latestMessage = [...(messages ?? [])].sort((a, b) => String(a.sentAt ?? "").localeCompare(String(b.sentAt ?? ""))).slice(-1)[0];
                          if (!latestMessage?.isAutomated) return null;
                          return (
                            <div className="card col" style={{ gap: 4 }}>
                              <span className="kicker">No reply due</span>
                              <span className="small muted">
                                The latest inbound message is an automated acknowledgement / auto-reply (not a human response). It is kept here for transparency, is excluded from lead memory, and has not triggered a reply or draft.
                              </span>
                            </div>
                          );
                        })()}
                        {lead && (
                          <div className="memory-strip">
                            <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                              <span className="chip on">Lead score: {Number(lead.score) || 0}</span>
                              <span className="chip on">{leadPersona(lead).label}</span>
                            </div>
                            <span className="kicker">What we know</span>
                            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                              {known.length ? known.map((f) => <span key={f.key} className="chip on">{f.label}: {String(q[f.key])}</span>) : <span className="small muted">Nothing captured yet.</span>}
                            </div>
                            <span className="kicker" style={{ marginTop: 8 }}>Still need</span>
                            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                              {missing.length ? missing.map((f) => <span key={f.key} className="chip">{f.label}</span>) : <span className="small muted">Ready to book a call.</span>}
                            </div>
                          </div>
                        )}
                        {suggested ? (
                          <div className="col" style={{ gap: 8 }}>
                            <span className="kicker">Suggested reply · {suggested.agentId ?? "desk"}</span>
                            <p className="small" style={{ whiteSpace: "pre-wrap" }}>{suggested.body}</p>
                            <div className="row">
                              <button className="primary" type="button" onClick={() => onApprove(suggested)}>Approve draft</button>
                              <span className="fd-note">Approve here, then send it from Approvals.</span>
                            </div>
                          </div>
                        ) : (
                          <span className="fd-note">No suggested reply yet. Run the pipeline in Agents.</span>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            </section>
          )}

          {screen === "agents" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Agents</span>
                  <h2>Your team, on the follow-through.</h2>
                </div>
                <button className="primary" type="button" onClick={onRunPipeline} disabled={agentBusy || !live}>
                  {agentBusy ? "Running…" : "Run pipeline"}
                </button>
              </div>

              <div className="card col">
                <span className="kicker">How it works</span>
                <p className="small" style={{ margin: 0, lineHeight: 1.6 }}>
                  Reach finds businesses with a measurable gap. Reception asks one question at a time and remembers the answers.
                  Follow-up chases on day 3, 7 and 14 with something new to say. Eligible sends can be automatic only when autopilot is enabled in Settings; otherwise they wait for your approval.
                </p>
                {runs?.[0] && (
                  <span className="fd-note">Last run: {runs[0].outputJson?.summary ?? runs[0].status}</span>
                )}
              </div>

              <div className="card col" style={{ gap: 8 }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                  <div className="col" style={{ gap: 2 }}>
                    <span className="kicker">Quality evals · deterministic</span>
                    <b>Copy, critic QA, reply intent, grounding & dossier citations</b>
                  </div>
                  <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    {qualityEvals && (
                      <Pill tone={qualityEvals.failed === 0 ? "good" : "warn"}>{qualityEvals.passed}/{qualityEvals.total} passed · {qualityEvals.passRate}%</Pill>
                    )}
                    <button
                      className="ghost"
                      type="button"
                      disabled={!live || evalsBusy}
                      onClick={() => {
                        setEvalsBusy(true);
                        void runQualityEvals().then((result) => { setQualityEvals(result); setEvalsBusy(false); });
                      }}
                    >
                      {evalsBusy ? "Running." : "Run evals"}
                    </button>
                  </div>
                </div>
                {qualityEvals && (
                  <div className="col" style={{ gap: 4 }}>
                    {qualityEvals.cases.map((item) => (
                      <div key={item.id} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
                        <span className="small"><b>{item.passed ? "PASS" : "FAIL"}</b> · {item.name}</span>
                        <span className="small muted">{item.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
                {!qualityEvals && <span className="small muted">Eval harness runs on the API without a model key or database.</span>}
              </div>

              <div className="agents-layout">
                <div className="card col">
                  <span className="kicker">Needs qualification</span>
                  {(leads ?? []).filter((l) => !l.optOut).slice(0, 8).map((lead) => {
                    const q = (lead.qualificationJson ?? {}) as Record<string, unknown>;
                    const missing = QUAL_FIELDS.filter((f) => !String(q[f.key] ?? "").trim());
                    const next = missing[0];
                    const score = lead.score ?? 0;
                    return (
                      <div className="fd-thread" key={lead.id}>
                        <div className="row" style={{ justifyContent: "space-between" }}>
                          <b className="small">{lead.business}</b>
                          <Pill tone={score >= 60 ? "good" : score >= 30 ? "info" : "neutral"}>{score}</Pill>
                        </div>
                        <div className="scorebar"><i style={{ width: score + "%" }} /></div>
                        <span className="small muted">
                          {lead.stage} · {lead.email ?? lead.phone ?? "no contact route"}
                          {missing.length ? " · still need: " + missing.map((f) => f.label).join(", ") : " · ready to book"}
                        </span>
                        {next && (lead.email || lead.phone) && (
                          <div className="row" style={{ gap: 8, marginTop: 6 }}>
                            <input
                              placeholder={next.label}
                              value={qualAnswers[lead.id + ":" + next.key] ?? ""}
                              onChange={(e) => setQualAnswers((rows) => ({ ...rows, [lead.id + ":" + next.key]: e.target.value }))}
                              style={{ flex: 1, padding: "8px 10px" }}
                            />
                            <button className="ghost" type="button" onClick={() => onQualify(lead.id, next.key)} disabled={agentBusy}>
                              Save answer
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {leads && leads.length === 0 && (
                    <div className="empty">No leads yet. Import a screened batch with tools/prospect/import.mjs.</div>
                  )}
                </div>

                <div className="card col">
                  <span className="kicker">Recent runs</span>
                  {(runs ?? []).slice(0, 8).map((run) => (
                    <div className="fd-thread" key={run.id}>
                      <div className="row" style={{ justifyContent: "space-between" }}>
                        <b className="small">{run.agentId}</b>
                        <span className="small muted">{run.startedAt ? new Date(run.startedAt).toLocaleString() : ""}</span>
                      </div>
                      <span className="small muted">{run.outputJson?.summary ?? (run.inputJson?.kind ?? "run") + " · " + run.status}</span>
                    </div>
                  ))}
                  {(!runs || runs.length === 0) && (
                    <div className="empty">No runs yet. Press “Run pipeline” and the next questions will be drafted for approval.</div>
                  )}
                </div>
              </div>
            </section>
          )}

          {screen === "social" && (() => {
            const accounts = socialAccounts ?? [];
            const posts = socialPosts ?? [];
            const pendingPosts = posts.filter((post) => post.status === "pending_approval").length;
            const scheduledPosts = posts.filter((post) => post.status === "scheduled").length;
            const publishedPosts = posts.filter((post) => post.status === "published").length;
            const newInboxCount = socialStudio?.inbox.filter((item) => item.status === "new").length ?? 0;
            const newReviewCount = socialStudio?.reviews.filter((item) => item.status === "new").length ?? 0;
            const platforms = ["instagram", "facebook", "threads", "tiktok"];
            const formatNumber = (value: string) => value.replace(/(\d)(?=(\d{3})+(?!\d))/g, "$1,");
            return (
              <section className="col">
                <div className="page-header">
                  <div className="titles">
                    <span className="kicker">Social Studio</span>
                    <h2>Your social media assistant — grounded, approved, measured.</h2>
                  </div>
                  <span className="small muted">Instagram · Facebook · Threads · TikTok · nothing publishes without approval</span>
                </div>

                <div className="fd-grid">
                  <div className="card stat"><span className="label">Connected accounts</span><span className="value">{accounts.filter((account) => account.connected).length}</span></div>
                  <div className="card stat"><span className="label">Pending approval</span><span className="value">{pendingPosts}</span></div>
                  <div className="card stat"><span className="label">Scheduled</span><span className="value">{scheduledPosts}</span></div>
                  <div className="card stat"><span className="label">Published</span><span className="value">{publishedPosts}</span></div>
                  <div className="card stat"><span className="label">New messages</span><span className="value">{newInboxCount}</span></div>
                </div>

                <div className="studio-tabs" role="tablist" aria-label="Social Studio sections">
                  {([
                    ["compose", "Compose"],
                    ["calendar", "Content calendar"],
                    ["inbox", `Inbox${newInboxCount ? ` (${newInboxCount})` : ""}`],
                    ["reviews", `Reviews${newReviewCount ? ` (${newReviewCount})` : ""}`],
                    ["ads", "Ads planner"],
                  ] as const).map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={socialTab === key} className={"studio-tab" + (socialTab === key ? " on" : "")} onClick={() => setSocialTab(key)}>
                      {label}
                    </button>
                  ))}
                </div>

                {!live && (
                  <div className="notice notice--warn"><span>Sign in to use Social Studio. Preview data is not shown for social tools.</span></div>
                )}
                {!apiEnabled() && (
                  <div className="notice notice--warn"><span>This build has no API URL configured, so social tools cannot load.</span></div>
                )}

                {socialTab === "compose" && (
                  <div className="fd-split">
                    <div className="col" style={{ gap: 12 }}>
                      <div className="card col" style={{ gap: 10 }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="kicker">Compose</span>
                            <b>Write once, adapt per platform — grounded in your profile and Memory.</b>
                          </div>
                          <span className="small muted">{socialStudio?.businessName ? `Voice for ${socialStudio.businessName}` : "Add your Brand profile for better drafts"}</span>
                        </div>
                        <div className="g-grid-2">
                          <label className="g-label">
                            <span>Brief — what should this post say?</span>
                            <textarea className="g-textarea" rows={2} value={draftBrief} onChange={(event) => setDraftBrief(event.target.value)} placeholder="e.g. This week only: free consultation for first-time clients. Book via WhatsApp or the booking page." />
                          </label>
                          <div className="col" style={{ gap: 8 }}>
                            <label className="g-label">
                              <span>Call to action (optional)</span>
                              <input className="g-input" value={socialExtras.cta} onChange={(event) => setSocialExtras({ ...socialExtras, cta: event.target.value })} placeholder="e.g. Book a slot, Reply BOOK, Call us" />
                            </label>
                            <label className="g-label">
                              <span>Visual description if no media selected (optional)</span>
                              <input className="g-input" value={socialExtras.mediaDescription} onChange={(event) => setSocialExtras({ ...socialExtras, mediaDescription: event.target.value })} placeholder="e.g. 15s clip of clean folded towels on a counter" />
                            </label>
                          </div>
                        </div>
                        <div className="g-row">
                          <span className="small muted">Platforms (first selected is used for AI drafting):</span>
                          {platforms.map((platform) => (
                            <button
                              key={platform}
                              type="button"
                              className={`chip${postPlatforms.includes(platform) ? " on" : ""}`}
                              aria-pressed={postPlatforms.includes(platform)}
                              onClick={() => setPostPlatforms((rows) => rows.includes(platform) ? rows.filter((row) => row !== platform) : [...rows, platform])}
                            >
                              {platform}
                            </button>
                          ))}
                        </div>
                        <div className="g-row">
                          <button className="ghost" type="button" onClick={() => void onComposeSocialDraft()} disabled={!live || drafting || !draftBrief.trim()}>
                            {drafting ? "Drafting..." : `Draft with AI for ${postPlatforms[0] ?? "instagram"}`}
                          </button>
                          {postPlatforms.includes("tiktok") && <span className="small muted">TikTok drafts include HOOK / CAPTION / SHOTS.</span>}
                        </div>
                      </div>

                      <form className="card col" style={{ gap: 10 }} onSubmit={(event) => void onCreatePost(event)}>
                        <span className="kicker">Draft post</span>
                        <textarea
                          className="g-textarea"
                          rows={7}
                          value={postBody}
                          onChange={(event) => setPostBody(event.target.value)}
                          placeholder="Write or generate the post text. You can edit every line before saving."
                        />
                        <div className="g-row" style={{ justifyContent: "space-between" }}>
                          <span className="small muted">{postBody.trim().length} characters · selected platforms: {postPlatforms.join(", ") || "none"}</span>
                          <div className="g-row">
                            {postPlatforms.map((platform) => (
                              <span key={platform} className="small muted">{platform}</span>
                            ))}
                          </div>
                        </div>
                        {(socialSelectedMedia || postMedia.trim()) && (
                          <div className="g-card">
                            <div className="g-row" style={{ justifyContent: "space-between" }}>
                              <span className="kicker">Attached media</span>
                              <button className="ghost" type="button" onClick={() => { setSocialSelectedMedia(null); setPostMedia(""); }} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Clear</button>
                            </div>
                            <div className="g-row" style={{ alignItems: "flex-start" }}>
                              {socialSelectedMedia && (
                                socialSelectedMedia.mediaKind === "video"
                                  ? <video className="media-preview" src={socialSelectedMedia.url} muted loop controls playsInline />
                                  : <img className="media-preview" src={socialSelectedMedia.url} alt={socialSelectedMedia.alt || socialSelectedMedia.filename} />
                              )}
                              <div className="col" style={{ gap: 3 }}>
                                <span className="small">{socialSelectedMedia?.filename ?? postMedia.split("/").pop() ?? "Media URL"}</span>
                                <span className="small muted">{socialSelectedMedia ? `${socialSelectedMedia.mediaKind} · ${Math.round(socialSelectedMedia.sizeBytes / 1024)} KB` : "External media URL"}</span>
                                {socialSelectedMedia && !socialSelectedMedia.usableForPublish && <span className="small" style={{ color: "#ffb340" }}>PUBLIC_URL must be https for platforms to fetch this file.</span>}
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="g-grid-2">
                          <label className="g-label">
                            <span>Or paste a public media URL (image or MP4/WebM video)</span>
                            <input className="g-input" value={postMedia} onChange={(event) => { setPostMedia(event.target.value); if (event.target.value) setSocialSelectedMedia(null); }} placeholder="https://..." />
                          </label>
                          <label className="g-label">
                            <span>Schedule (optional — still needs approval, then publishes at this time)</span>
                            <input className="g-input" type="datetime-local" value={postWhen} onChange={(event) => setPostWhen(event.target.value)} />
                          </label>
                        </div>
                        <div className="g-row">
                          <button className="primary" type="submit" disabled={busy || !postBody.trim() || postPlatforms.length === 0}>
                            Save draft
                          </button>
                          <span className="small muted">Saved as draft. Submit → approve → publish. Nothing sends automatically here.</span>
                        </div>
                      </form>

                      <div className="card col" style={{ gap: 10 }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="kicker">Media library</span>
                            <b className="small">Upload photos or short video — optimised automatically</b>
                            <span className="small muted">Select a file to attach it to the post. Descriptions feed the AI draft. Media URLs are public capability links so Meta and TikTok can fetch them.</span>
                          </div>
                          <span className="small muted">{(socialStudio?.media.length ?? 0)} file{(socialStudio?.media.length ?? 0) === 1 ? "" : "s"}</span>
                        </div>
                        <div className="g-row g-row--end">
                          <label className="g-label" style={{ flex: 1, minWidth: 190 }}>
                            <span>Describe this upload (optional)</span>
                            <input className="g-input" value={socialMediaDesc} onChange={(event) => setSocialMediaDesc(event.target.value)} placeholder="e.g. Before/after balayage in natural light" />
                          </label>
                          <label className="ghost" style={{ display: "inline-flex", alignItems: "center", padding: "8px 12px", borderRadius: 10, border: "1px solid var(--border)", cursor: !live || socialBusy === "media" ? "not-allowed" : "pointer", fontSize: 12, opacity: !live || socialBusy === "media" ? 0.55 : 1 }}>
                            {socialBusy === "media" ? "Uploading..." : "Upload image / video"}
                            <input type="file" accept="image/png,image/jpeg,image/webp,image/avif,video/mp4,video/webm" multiple disabled={!live || socialBusy === "media"} onChange={(event) => void onUploadSocialMedia(event)} style={{ display: "none" }} />
                          </label>
                        </div>
                        {(socialStudio?.media.length ?? 0) > 0 ? (
                          <div className="media-grid">
                            {socialStudio!.media.map((item) => (
                              <div key={item.id} className={"media-card" + (socialSelectedMedia?.id === item.id ? " on" : "")}>
                                <button
                                  type="button"
                                  aria-label={`Use ${item.filename}`}
                                  onClick={() => { setSocialSelectedMedia(item); setPostMedia(item.url); setNotice(`Attached ${item.filename}.`); }}
                                  style={{ border: 0, padding: 0, background: "transparent", display: "block", width: "100%", cursor: "pointer" }}
                                >
                                  {item.mediaKind === "video" ? (
                                    <video className="media-thumb" src={item.url} muted loop playsInline preload="metadata" />
                                  ) : (
                                    <img className="media-thumb" src={item.url} alt={item.alt || item.filename} loading="lazy" />
                                  )}
                                </button>
                                <div className="media-meta">
                                  <span title={item.filename} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.filename}</span>
                                  <span>{item.mediaKind === "video" ? "video" : "image"}</span>
                                </div>
                                <button type="button" className="media-del" aria-label={`Delete ${item.filename}`} disabled={!live || socialBusy === `media:${item.id}`} onClick={() => void onDeleteSocialMedia(item)}>x</button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="small muted">No media yet. Upload a JPG, PNG, WebP, AVIF or MP4/WebM up to 8MB.</span>
                        )}
                      </div>

                      <div className="card col" style={{ gap: 10 }}>
                        <span className="kicker">Turn a concept into launch posts</span>
                        <span className="small muted">Uses the concept&apos;s own headline, services, owner-supplied highlights and contact details only. Free and deterministic — no model call needed.</span>
                        <div className="g-row g-row--end">
                          <label className="g-label" style={{ flex: 1, minWidth: 220 }}>
                            <span>Concept</span>
                            <select className="g-select full" value={socialExtras.fromConceptId} onChange={(event) => setSocialExtras({ ...socialExtras, fromConceptId: event.target.value })}>
                              <option value="">Choose a concept...</option>
                              {(socialStudio?.approvedConcepts ?? []).map((concept) => (
                                <option key={concept.id} value={concept.id}>{concept.business} — {concept.title.slice(0, 58)} ({concept.status})</option>
                              ))}
                            </select>
                          </label>
                          <button className="ghost" type="button" disabled={!live || !socialExtras.fromConceptId || socialBusy === "from-concept"} onClick={() => void onPostsFromConcept()}>
                            {socialBusy === "from-concept" ? "Drafting..." : "Draft launch posts"}
                          </button>
                        </div>
                        <div className="g-row">
                          {platforms.map((platform) => (
                            <label key={platform} className="g-row" style={{ gap: 4 }}>
                              <input
                                type="checkbox"
                                checked={socialExtras.conceptPlatforms.includes(platform)}
                                onChange={(event) => setSocialExtras({
                                  ...socialExtras,
                                  conceptPlatforms: event.target.checked
                                    ? [...new Set([...socialExtras.conceptPlatforms, platform])]
                                    : socialExtras.conceptPlatforms.filter((p) => p !== platform),
                                })}
                              />
                              <span className="small">{platform}</span>
                            </label>
                          ))}
                          <span className="small muted">Drafts appear in the queue on the right; attach media before approval.</span>
                        </div>
                      </div>
                    </div>

                    <div className="col" style={{ gap: 12 }}>
                      <div className="card col" style={{ gap: 10 }}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">Accounts &amp; connections</span>
                          <b>Use the business&apos;s own accounts. Tokens stay encrypted server-side.</b>
                          <span className="small muted">When several accounts are connected for one platform, publishing uses the most recently connected account. Reconnect if your account ever disconnects.</span>
                        </div>
                        <div className="oauth-grid">
                          <div className="g-card">
                            <b className="small">Facebook Page + Instagram</b>
                            <span className="small muted">One Meta login connects every Page you manage and any linked Instagram Business account.</span>
                            <button className="primary" type="button" disabled={!live || socialBusy === "oauth:meta"} onClick={() => void onStartOAuth("meta")}>
                              {socialBusy === "oauth:meta" ? "Opening..." : "Connect Facebook & Instagram"}
                            </button>
                            {!socialStudio?.oauth.meta.configured && (
                              <span className="small muted">Automatic connection isn't available yet. You can still connect with a manual token.</span>
                            )}
                          </div>
                          <div className="g-card">
                            <b className="small">TikTok</b>
                            <span className="small muted">Direct posts stay private until TikTok approves the app for public posting.</span>
                            <button className="primary" type="button" disabled={!live || socialBusy === "oauth:tiktok"} onClick={() => void onStartOAuth("tiktok")}>
                              {socialBusy === "oauth:tiktok" ? "Opening..." : "Connect TikTok"}
                            </button>
                            {!socialStudio?.oauth.tiktok.configured && (
                              <span className="small muted">Automatic connection isn't available yet. You can still connect with a manual token.</span>
                            )}
                          </div>
                        </div>

                        {accounts.length > 0 && (
                          <div className="col" style={{ gap: 6 }}>
                            {accounts.map((account) => (
                              <div key={account.id} className="g-row" style={{ justifyContent: "space-between", padding: "6px 9px", borderRadius: 9, background: "var(--surface-2)" }}>
                                <span className="small"><b>{account.platform}</b>{account.handle ? ` · ${account.handle}` : ""}</span>
                                <span className="g-row">
                                  <Pill tone={account.connected ? "good" : "warn"}>{account.connected ? "connected" : account.status}</Pill>
                                  <button className="ghost" type="button" disabled={!live || socialBusy === `disconnect:${account.id}`} onClick={() => void onDisconnectSocialAccount(account.id, `${account.platform} ${account.handle ?? ""}`.trim())} style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}>
                                    Disconnect
                                  </button>
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <details>
                          <summary className="small muted">Manual token connect (fallback)</summary>
                          <form className="col" style={{ gap: 8, marginTop: 8 }} onSubmit={onConnectAccount}>
                            <div className="g-grid-2">
                              <label className="g-label">
                                <span>Platform</span>
                                <select className="g-select" value={accountPlatform} onChange={(event) => setAccountPlatform(event.target.value)}>
                                  <option value="instagram">Instagram</option>
                                  <option value="facebook">Facebook page</option>
                                  <option value="threads">Threads</option>
                                  <option value="tiktok">TikTok</option>
                                </select>
                              </label>
                              <label className="g-label">
                                <span>Handle (optional)</span>
                                <input className="g-input" value={accountHandle} onChange={(event) => setAccountHandle(event.target.value)} placeholder="@handle" />
                              </label>
                              <label className="g-label">
                                <span>IG user id / Page id / TikTok open_id</span>
                                <input className="g-input" value={accountExternal} onChange={(event) => setAccountExternal(event.target.value)} placeholder="1784..." />
                              </label>
                              <label className="g-label">
                                <span>Access token</span>
                                <input className="g-input" type="password" value={accountToken} onChange={(event) => setAccountToken(event.target.value)} placeholder="Paste token — sealed before storage" autoComplete="off" />
                              </label>
                            </div>
                            <button className="ghost" type="submit" disabled={!live || accountBusy || !accountExternal.trim() || !accountToken.trim()}>
                              {accountBusy ? "Connecting..." : "Connect manually"}
                            </button>
                          </form>
                        </details>

                        {socialStudio && (
                          <details>
                            <summary className="small muted">Webhook URLs for DMs &amp; comments</summary>
                            <div className="col" style={{ gap: 4, marginTop: 8 }}>
                              <span className="small muted">Meta webhook URL: <code>{socialStudio.webhooks.meta}</code> (verify token configured: {socialStudio.webhooks.metaVerifyConfigured ? "yes" : "no — set META_WEBHOOK_VERIFY_TOKEN"})</span>
                              <span className="small muted">TikTok webhook URL: <code>{socialStudio.webhooks.tiktok}</code></span>
                              <span className="small muted">No webhook access yet? Log DMs/comments manually in the Inbox tab — the same reply assistant works.</span>
                            </div>
                          </details>
                        )}
                      </div>

                      <div className="col" style={{ gap: 10 }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end", gap: 8 }}>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="kicker">Approval queue</span>
                            <b className="small">{posts.length} post{posts.length === 1 ? "" : "s"}</b>
                          </div>
                          <button className="ghost" type="button" onClick={() => { setSocialTab("calendar"); }} style={{ minHeight: 30, padding: "3px 10px", fontSize: 12 }}>Plan more</button>
                        </div>
                        {posts.length === 0 && <div className="empty">Nothing queued yet. Write the first post on the left; it stays a draft until you approve it.</div>}
                        {posts.map((post) => (
                          <div className="card col" key={post.id} style={{ gap: 8 }}>
                            <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                              <Pill tone={toneForStatus(post.status)}>{post.status.replace(/_/g, " ")}</Pill>
                              <span className="small muted">{post.platforms.join(" · ")}</span>
                            </div>
                            {post.mediaUrl && (
                              /\.(mp4|webm)(\?|$)|kind=video/i.test(post.mediaUrl)
                                ? <video className="media-preview" src={post.mediaUrl} muted loop controls playsInline />
                                : <img className="media-preview" src={post.mediaUrl} alt="Post media" />
                            )}
                            <p className="g-copy" style={{ margin: 0 }}>{post.body}</p>
                            {post.scheduledAt && post.status === "scheduled" && <span className="small muted">Scheduled {new Date(post.scheduledAt).toLocaleString()}</span>}
                            {post.publishedAt && <span className="small muted">Published {new Date(post.publishedAt).toLocaleString()}</span>}
                            {post.status === "failed" && (
                              <span className="small" style={{ color: "#ffb340" }}>
                                {Object.entries(post.results ?? {}).map(([platform, result]) => `${platform}: ${result && typeof result === "object" && "error" in result ? String(result.error ?? "failed") : "failed"}`).join(" · ")}
                              </span>
                            )}
                            <div className="g-row">
                              {post.status === "draft" && (
                                <button className="ghost" type="button" onClick={() => void onPostAction(post.id, "submit")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Submit for approval</button>
                              )}
                              {(post.status === "draft" || post.status === "pending_approval") && (
                                <button className="primary" type="button" onClick={() => void onPostAction(post.id, "approve")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Approve</button>
                              )}
                              {["approved", "scheduled", "failed"].includes(post.status) && (
                                <button className="primary" type="button" onClick={() => void onPostAction(post.id, "publish")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Publish now</button>
                              )}
                              <a className="palette-btn" href={`https://x.com/intent/post?text=${encodeURIComponent(post.body)}`} target="_blank" rel="noreferrer">Open on X (manual)</a>
                              {post.status !== "published" && (
                                <span className="small muted">Instagram needs media; TikTok needs an MP4/WebM URL; missing channels report honestly.</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {socialTab === "calendar" && (
                  <div className="col" style={{ gap: 12 }}>
                    <div className="card col" style={{ gap: 10 }}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">Weekly content plan</span>
                          <b>Seven grounded post ideas for {socialStudio?.businessName || "your business"}</b>
                          <span className="small muted">Detected type: {socialStudio?.planKind ?? "general"} · Ideas use only your services, profile and facts. Edit or draft any item, then approve before publishing.</span>
                        </div>
                        <div className="g-row g-row--end">
                          <label className="g-label" style={{ minWidth: 150 }}>
                            <span>Start date (optional)</span>
                            <input className="g-input" type="date" value={socialExtras.planDate} onChange={(event) => setSocialExtras({ ...socialExtras, planDate: event.target.value })} />
                          </label>
                          <label className="g-label" style={{ minWidth: 190 }}>
                            <span>Weekly focus (optional)</span>
                            <input className="g-input" value={socialExtras.planFocus} onChange={(event) => setSocialExtras({ ...socialExtras, planFocus: event.target.value })} placeholder="e.g. weekend bookings, new service" />
                          </label>
                          <button className="primary" type="button" disabled={!live || socialBusy === "plan"} onClick={() => void onGenerateSocialPlan()}>
                            {socialBusy === "plan" ? "Planning..." : socialStudio?.plan.items.length ? "Regenerate plan" : "Generate weekly plan"}
                          </button>
                        </div>
                      </div>
                      {(socialStudio?.pillars ?? []).length > 0 && (
                        <div className="g-row">
                          <span className="small muted">Content pillars:</span>
                          {socialStudio!.pillars.map((pillar) => (
                            <span key={pillar.id} className="chip" title={pillar.description}>{pillar.label}</span>
                          ))}
                        </div>
                      )}
                    </div>

                    {(!socialStudio || socialStudio.plan.items.length === 0) && (
                      <div className="empty">No plan yet. Generate a weekly plan from your profile, services and opening hours — no model key needed.</div>
                    )}

                    <div className="g-grid-2">
                      {(socialStudio?.plan.items ?? []).map((item) => (
                        <article className="card col" key={item.id} style={{ gap: 8 }}>
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 6, flexWrap: "wrap" }}>
                            <div className="col" style={{ gap: 2 }}>
                              <span className="kicker">{item.dayLabel} · {item.date}</span>
                              <b>{item.pillar} <span className="small muted">· {item.format}</span></b>
                            </div>
                            <Pill tone={item.status === "posted" ? "good" : item.status === "drafted" ? "info" : item.status === "skipped" ? "warn" : "neutral"}>{item.status}</Pill>
                          </div>
                          <span className="small">{item.idea}</span>
                          <textarea
                            key={item.id + ":" + (item.caption.length > 0 ? item.caption.slice(0, 12) + item.caption.length : "empty")}
                            className="g-textarea"
                            rows={4}
                            defaultValue={item.caption}
                            onBlur={(event) => {
                              const next = event.target.value.trim();
                              if (next !== item.caption && next) void onUpdateSocialPlanItem(item, { caption: next });
                            }}
                          />
                          <div className="g-row" style={{ justifyContent: "space-between" }}>
                            <span className="small muted">Platforms: {item.platforms.join(", ")}</span>
                            <div className="g-row">
                              {item.status !== "skipped" && (
                                <button className="ghost" type="button" disabled={!live || socialBusy === `plan:${item.id}`} onClick={() => void onUpdateSocialPlanItem(item, { status: "skipped" })} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Skip</button>
                              )}
                              {item.status === "skipped" && (
                                <button className="ghost" type="button" disabled={!live || socialBusy === `plan:${item.id}`} onClick={() => void onUpdateSocialPlanItem(item, { status: "planned" })} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Restore</button>
                              )}
                              {item.status !== "posted" && !item.postId && (
                                <button className="primary" type="button" disabled={!live || socialBusy === `plan-draft:${item.id}`} onClick={() => void onDraftFromPlanItem(item)} style={{ minHeight: 28, padding: "3px 9px", fontSize: 11 }}>
                                  {socialBusy === `plan-draft:${item.id}` ? "Creating..." : "Draft as post"}
                                </button>
                              )}
                              {item.postId && <span className="small muted">Draft created</span>}
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {socialTab === "inbox" && (
                  <div className="col" style={{ gap: 12 }}>
                    <div className="fd-split">
                      <form className="card col" style={{ gap: 8 }} onSubmit={(event) => void onAddSocialInboxMessage(event)}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">Log a message</span>
                          <b>Paste a DM, comment or WhatsApp question to draft a grounded reply</b>
                          <span className="small muted">Webhooks fill this inbox automatically when configured. Manual logging works right now with no permissions.</span>
                        </div>
                        <div className="g-grid-2">
                          <label className="g-label">
                            <span>Platform</span>
                            <select className="g-select" value={socialInboxForm.platform} onChange={(event) => setSocialInboxForm({ ...socialInboxForm, platform: event.target.value })}>
                              {["instagram", "facebook", "threads", "tiktok", "whatsapp", "manual"].map((platform) => <option key={platform} value={platform}>{platform}</option>)}
                            </select>
                          </label>
                          <label className="g-label">
                            <span>Type</span>
                            <select className="g-select" value={socialInboxForm.kind} onChange={(event) => setSocialInboxForm({ ...socialInboxForm, kind: event.target.value as typeof socialInboxForm.kind })}>
                              <option value="dm">DM / message</option>
                              <option value="comment">Comment</option>
                              <option value="mention">Mention</option>
                              <option value="manual">Other</option>
                            </select>
                          </label>
                          <label className="g-label">
                            <span>From (name)</span>
                            <input className="g-input" value={socialInboxForm.fromName} onChange={(event) => setSocialInboxForm({ ...socialInboxForm, fromName: event.target.value })} placeholder="e.g. Ann W." />
                          </label>
                          <label className="g-label">
                            <span>Handle (optional)</span>
                            <input className="g-input" value={socialInboxForm.handle} onChange={(event) => setSocialInboxForm({ ...socialInboxForm, handle: event.target.value })} placeholder="@ann" />
                          </label>
                        </div>
                        <label className="g-label">
                          <span>Their message or comment</span>
                          <textarea className="g-textarea" rows={3} value={socialInboxForm.text} onChange={(event) => setSocialInboxForm({ ...socialInboxForm, text: event.target.value })} placeholder="e.g. How much for braids and do you have a slot on Saturday?" />
                        </label>
                        <div className="g-row">
                          <button className="primary" type="submit" disabled={!live || socialBusy === "inbox-add" || !socialInboxForm.text.trim()}>
                            {socialBusy === "inbox-add" ? "Saving..." : "Add to inbox"}
                          </button>
                        </div>
                      </form>

                      <div className="card col" style={{ gap: 8 }}>
                        <span className="kicker">How replies stay safe</span>
                        <span className="small muted">Reply drafts use only your Front Desk services, prices, hours, contact details, FAQ answers, Brand profile and Memory facts. They never send automatically: copy the draft into the app yourself, then mark it done. Convert genuine enquiries into Desk leads with one click.</span>
                        {socialStudio && (
                          <div className="col" style={{ gap: 4 }}>
                            <span className="small muted">Meta webhook: <code>{socialStudio.webhooks.meta}</code></span>
                            <span className="small muted">TikTok webhook: <code>{socialStudio.webhooks.tiktok}</code></span>
                          </div>
                        )}
                        <button className="ghost" type="button" onClick={() => { setFrontdeskTab("tools"); setScreen("frontdesk"); }} style={{ alignSelf: "flex-start" }}>Open Front Desk quick replies</button>
                      </div>
                    </div>

                    {(!socialStudio || socialStudio.inbox.length === 0) && <div className="empty">Inbox is empty. Add a message above, or connect webhooks so DMs and comments land here automatically.</div>}

                    <div className="col" style={{ gap: 10 }}>
                      {(socialStudio?.inbox ?? []).map((item) => (
                        <article className="card col" key={item.id} style={{ gap: 8 }}>
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 6, flexWrap: "wrap" }}>
                            <div className="col" style={{ gap: 2 }}>
                              <span className="kicker">{item.platform} · {item.kind} · {item.source === "webhook" ? "webhook" : "logged"} · {shortDate(item.createdAt)}</span>
                              <b>{item.fromName}{item.handle ? ` · ${item.handle}` : ""}</b>
                            </div>
                            <div className="g-row">
                              {item.leadId && <Pill tone="good">Lead created</Pill>}
                              <Pill tone={item.status === "new" ? "warn" : item.status === "drafted" ? "info" : item.status === "ignored" ? "neutral" : "good"}>{item.status}</Pill>
                            </div>
                          </div>
                          <p className="g-copy g-copy--quote" style={{ margin: 0 }}>{item.text}</p>
                          {item.permalink && <a className="small" href={item.permalink} target="_blank" rel="noreferrer">Open original</a>}
                          <textarea
                            key={item.id + ":" + (item.replyDraft?.length ?? 0)}
                            className="g-textarea"
                            rows={item.replyDraft ? 3 : 1}
                            defaultValue={item.replyDraft ?? ""}
                            placeholder="Reply draft will appear here. You can also write your own."
                            onBlur={(event) => {
                              const next = event.target.value.trim();
                              if (next && next !== (item.replyDraft ?? "")) void onUpdateInboxDraft(item, next);
                            }}
                          />
                          <div className="g-row">
                            <button className="primary" type="button" disabled={!live || socialBusy === `inbox-reply:${item.id}`} onClick={() => void onDraftInboxReply(item)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                              {socialBusy === `inbox-reply:${item.id}` ? "Drafting..." : item.replyDraft ? "Redraft with AI" : "Draft reply"}
                            </button>
                            {item.replyDraft && (
                              <button className="ghost" type="button" onClick={() => { void navigator.clipboard.writeText(item.replyDraft ?? "").then(() => setNotice("Reply copied. Paste it in the platform, then mark done.")).catch(() => setNotice("Could not copy automatically — select the reply text and copy it.")); }} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                                Copy reply
                              </button>
                            )}
                            {!item.leadId && (
                              <button className="ghost" type="button" disabled={!live || socialBusy === `inbox-lead:${item.id}`} onClick={() => void onConvertInboxLead(item)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                                {socialBusy === `inbox-lead:${item.id}` ? "Creating..." : "Create lead"}
                              </button>
                            )}
                            {item.status !== "done" && (
                              <button className="ghost" type="button" disabled={!live || socialBusy === `inbox:${item.id}`} onClick={() => void onInboxStatus(item, "done")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                                Mark done
                              </button>
                            )}
                            {item.status === "new" && (
                              <button className="ghost" type="button" disabled={!live || socialBusy === `inbox:${item.id}`} onClick={() => void onInboxStatus(item, "ignored")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                                Ignore
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {socialTab === "reviews" && (
                  <div className="col" style={{ gap: 12 }}>
                    <div className="fd-split">
                      <form className="card col" style={{ gap: 8 }} onSubmit={(event) => void onAddSocialReview(event)}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">Reviews assistant</span>
                          <b>Log a Google / Facebook / TikTok review and draft a calm, grounded reply</b>
                          <span className="small muted">Copy the reply onto the review platform yourself. Desk never auto-posts reviews or invents offers.</span>
                        </div>
                        <div className="g-grid-2">
                          <label className="g-label">
                            <span>Platform</span>
                            <select className="g-select" value={socialReviewForm.platform} onChange={(event) => setSocialReviewForm({ ...socialReviewForm, platform: event.target.value })}>
                              <option value="google">Google</option>
                              <option value="facebook">Facebook</option>
                              <option value="tiktok">TikTok</option>
                              <option value="other">Other</option>
                            </select>
                          </label>
                          <label className="g-label">
                            <span>Reviewer name</span>
                            <input className="g-input" value={socialReviewForm.author} onChange={(event) => setSocialReviewForm({ ...socialReviewForm, author: event.target.value })} placeholder="e.g. Ann W." />
                          </label>
                          <label className="g-label">
                            <span>Rating</span>
                            <select className="g-select" value={socialReviewForm.rating} onChange={(event) => setSocialReviewForm({ ...socialReviewForm, rating: Number(event.target.value) })}>
                              {[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} star{rating === 1 ? "" : "s"}</option>)}
                            </select>
                          </label>
                          <label className="g-label">
                            <span>Review date</span>
                            <input className="g-input" type="date" value={socialReviewForm.reviewedAt} onChange={(event) => setSocialReviewForm({ ...socialReviewForm, reviewedAt: event.target.value })} />
                          </label>
                        </div>
                        <label className="g-label">
                          <span>Review text</span>
                          <textarea className="g-textarea" rows={3} value={socialReviewForm.text} onChange={(event) => setSocialReviewForm({ ...socialReviewForm, text: event.target.value })} placeholder="Paste the review exactly as written." />
                        </label>
                        <button className="primary" type="submit" disabled={!live || socialBusy === "review-add" || !socialReviewForm.text.trim()}>
                          {socialBusy === "review-add" ? "Saving..." : "Add review"}
                        </button>
                      </form>

                      <form className="card col" style={{ gap: 8 }} onSubmit={(event) => void onCreateReviewRequest(event)}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">Ask for a review</span>
                          <b>Draft a personal request with your real review link</b>
                          <span className="small muted">Set your review link in Front Desk Setup. Nothing is sent automatically — open WhatsApp/Email/SMS, send it yourself, then mark it sent.</span>
                        </div>
                        <div className="g-grid-2">
                          <label className="g-label">
                            <span>Customer name</span>
                            <input className="g-input" value={socialReviewRequestForm.customerName} onChange={(event) => setSocialReviewRequestForm({ ...socialReviewRequestForm, customerName: event.target.value })} placeholder="e.g. Ann W." />
                          </label>
                          <label className="g-label">
                            <span>Service (optional)</span>
                            <input className="g-input" value={socialReviewRequestForm.service} onChange={(event) => setSocialReviewRequestForm({ ...socialReviewRequestForm, service: event.target.value })} placeholder="e.g. Haircut & styling" />
                          </label>
                          <label className="g-label">
                            <span>Phone / email</span>
                            <input className="g-input" value={socialReviewRequestForm.contact} onChange={(event) => setSocialReviewRequestForm({ ...socialReviewRequestForm, contact: event.target.value })} placeholder="+254... or email" />
                          </label>
                          <label className="g-label">
                            <span>Channel</span>
                            <select className="g-select" value={socialReviewRequestForm.channel} onChange={(event) => setSocialReviewRequestForm({ ...socialReviewRequestForm, channel: event.target.value as "whatsapp" | "email" })}>
                              <option value="whatsapp">WhatsApp / SMS</option>
                              <option value="email">Email</option>
                            </select>
                          </label>
                        </div>
                        <button className="primary" type="submit" disabled={!live || socialBusy === "review-request" || !socialReviewRequestForm.customerName.trim()}>
                          {socialBusy === "review-request" ? "Preparing..." : "Draft review request"}
                        </button>
                        {!socialStudio?.reviewLink && <span className="small muted">No review link set yet — add your Google/Facebook review URL in Front Desk Setup first.</span>}
                      </form>
                    </div>

                    <div className="col" style={{ gap: 10 }}>
                      <span className="kicker">Review queue ({(socialStudio?.reviews.length ?? 0)})</span>
                      {(!socialStudio || socialStudio.reviews.length === 0) && <div className="empty">No reviews logged yet. Add one above when a customer leaves feedback.</div>}
                      {(socialStudio?.reviews ?? []).map((review) => (
                        <article className="card col" key={review.id} style={{ gap: 8 }}>
                          <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                            <b>{review.author} <span className="small muted">· {review.platform} · {review.reviewedAt}</span></b>
                            <span className="g-row">
                              <Pill tone={review.rating >= 4 ? "good" : review.rating <= 2 ? "warn" : "neutral"}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</Pill>
                              <Pill tone={review.status === "replied" ? "good" : review.status === "drafted" ? "info" : review.status === "ignored" ? "neutral" : "warn"}>{review.status}</Pill>
                            </span>
                          </div>
                          <p className="g-copy g-copy--quote" style={{ margin: 0 }}>{review.text}</p>
                          <textarea
                            key={review.id + ":" + (review.replyDraft?.length ?? 0)}
                            className="g-textarea"
                            rows={review.replyDraft ? 3 : 1}
                            defaultValue={review.replyDraft ?? ""}
                            placeholder="Reply draft appears here after you press Draft reply."
                            onBlur={(event) => {
                              const next = event.target.value.trim();
                              if (next && next !== (review.replyDraft ?? "")) void updateSocialReview(review.id, { replyDraft: next }).then(() => refreshSocialStudio(false));
                            }}
                          />
                          <div className="g-row">
                            <button className="primary" type="button" disabled={!live || socialBusy === `review-reply:${review.id}`} onClick={() => void onDraftReviewReply(review)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                              {socialBusy === `review-reply:${review.id}` ? "Drafting..." : review.replyDraft ? "Redraft reply" : "Draft reply"}
                            </button>
                            {review.replyDraft && (
                              <button className="ghost" type="button" onClick={() => { void navigator.clipboard.writeText(review.replyDraft ?? "").then(() => setNotice("Review reply copied.")).catch(() => setNotice("Select and copy the reply manually.")); }} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Copy reply</button>
                            )}
                            {review.status !== "replied" && (
                              <button className="ghost" type="button" disabled={!live || socialBusy === `review:${review.id}`} onClick={() => void onReviewStatus(review, "replied")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Mark replied</button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>

                    <div className="col" style={{ gap: 10 }}>
                      <span className="kicker">Review requests ({(socialStudio?.reviewRequests.length ?? 0)})</span>
                      {(!socialStudio || socialStudio.reviewRequests.length === 0) && <span className="small muted">No review requests yet.</span>}
                      {(socialStudio?.reviewRequests ?? []).map((request) => (
                        <div className="g-card" key={request.id}>
                          <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                            <b className="small">{request.customerName} · {request.channel} {request.service ? `· ${request.service}` : ""}</b>
                            <Pill tone={request.status === "done" ? "good" : request.status === "sent" ? "info" : "neutral"}>{request.status}</Pill>
                          </div>
                          <p className="g-copy" style={{ margin: 0 }}>{request.message}</p>
                          <div className="g-row">
                            {(socialReviewRequestLinks[request.id] ?? []).map((link) => (
                              <a key={link.label} className="palette-btn" href={link.href} target="_blank" rel="noreferrer">{link.label}</a>
                            ))}
                            <button className="ghost" type="button" onClick={() => { void navigator.clipboard.writeText(request.message).then(() => setNotice("Review request message copied.")).catch(() => setNotice("Select and copy the message manually.")); }} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Copy message</button>
                            {request.status === "draft" && (
                              <button className="ghost" type="button" disabled={!live || socialBusy === `review-request:${request.id}`} onClick={() => void onReviewRequestStatus(request, "sent")} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Mark sent</button>
                            )}
                            {request.status !== "done" && (
                              <button className="ghost" type="button" disabled={!live || socialBusy === `review-request:${request.id}`} onClick={() => void onReviewRequestStatus(request, "done")} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Mark done</button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {socialTab === "ads" && (
                  <div className="col" style={{ gap: 12 }}>
                    <div className="notice">
                      <span>
                        Ads stay in your own ad account with your own payment method. Desk plans, enforces your budget guardrails and can create a <b>PAUSED</b> campaign shell only — it never activates ads, stores ad payment details or spends money.
                      </span>
                    </div>
                    <div className="fd-split">
                      <form className="card col" style={{ gap: 8 }} onSubmit={(event) => void onSaveAdsSettings(event)}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">Guardrails</span>
                          <b>Hard budget caps for this workspace</b>
                          <span className="small muted">Ready and pushed campaigns must fit inside the daily and monthly caps. Lowering a cap does not stop ads already running in Meta Ads Manager — use the kill switch there.</span>
                        </div>
                        <div className="g-grid-2">
                          <label className="g-label">
                            <span>Currency</span>
                            <input className="g-input" value={socialAdsSettings.currency} onChange={(event) => setSocialAdsSettings({ ...socialAdsSettings, currency: event.target.value })} placeholder="KES" />
                          </label>
                          <label className="g-label">
                            <span>Max active daily budget</span>
                            <input className="g-input" type="number" min={0} value={socialAdsSettings.maxDailyBudget} onChange={(event) => setSocialAdsSettings({ ...socialAdsSettings, maxDailyBudget: event.target.value })} />
                          </label>
                          <label className="g-label">
                            <span>Max monthly budget</span>
                            <input className="g-input" type="number" min={0} value={socialAdsSettings.maxMonthlyBudget} onChange={(event) => setSocialAdsSettings({ ...socialAdsSettings, maxMonthlyBudget: event.target.value })} />
                          </label>
                          <label className="g-label">
                            <span>Meta ad account ID (act_...) for paused push</span>
                            <input className="g-input" value={socialAdsSettings.metaAdAccountId} onChange={(event) => setSocialAdsSettings({ ...socialAdsSettings, metaAdAccountId: event.target.value })} placeholder="act_1234567890" />
                          </label>
                        </div>
                        <button className="ghost" type="submit" disabled={!live || socialBusy === "ads-settings"}>
                          {socialBusy === "ads-settings" ? "Saving..." : "Save guardrails"}
                        </button>
                      </form>

                      <form className="card col" style={{ gap: 8 }} onSubmit={(event) => void onCreateAd(event)}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">Plan a campaign</span>
                          <b>Local objective, audience, creative and budget</b>
                        </div>
                        <div className="g-grid-2">
                          <label className="g-label">
                            <span>Campaign name</span>
                            <input className="g-input" value={socialAdForm.name} onChange={(event) => setSocialAdForm({ ...socialAdForm, name: event.target.value })} placeholder="e.g. Weekend wash & fold offer" />
                          </label>
                          <label className="g-label">
                            <span>Objective</span>
                            <select className="g-select" value={socialAdForm.objective} onChange={(event) => setSocialAdForm({ ...socialAdForm, objective: event.target.value })}>
                              {(socialStudio?.adObjectives ?? []).map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                            </select>
                          </label>
                          <label className="g-label">
                            <span>Platform</span>
                            <select className="g-select" value={socialAdForm.platform} onChange={(event) => setSocialAdForm({ ...socialAdForm, platform: event.target.value })}>
                              <option value="meta">Meta (Facebook + Instagram)</option>
                              <option value="facebook">Facebook</option>
                              <option value="instagram">Instagram</option>
                              <option value="tiktok">TikTok (plan only)</option>
                            </select>
                          </label>
                          <label className="g-label">
                            <span>Use an existing post as creative (optional)</span>
                            <select className="g-select" value={socialAdForm.postId} onChange={(event) => setSocialAdForm({ ...socialAdForm, postId: event.target.value })}>
                              <option value="">Write custom creative below</option>
                              {posts.map((post) => <option key={post.id} value={post.id}>{post.status} · {post.body.slice(0, 48)}...</option>)}
                            </select>
                          </label>
                          <label className="g-label">
                            <span>Daily budget ({socialAdsSettings.currency})</span>
                            <input className="g-input" type="number" min={1} value={socialAdForm.dailyBudget} onChange={(event) => setSocialAdForm({ ...socialAdForm, dailyBudget: event.target.value })} />
                          </label>
                          <label className="g-label">
                            <span>Days</span>
                            <input className="g-input" type="number" min={1} max={365} value={socialAdForm.durationDays} onChange={(event) => setSocialAdForm({ ...socialAdForm, durationDays: event.target.value })} />
                          </label>
                          <label className="g-label">
                            <span>Location</span>
                            <input className="g-input" value={socialAdForm.location} onChange={(event) => setSocialAdForm({ ...socialAdForm, location: event.target.value })} placeholder="e.g. Westlands, Nairobi" />
                          </label>
                          <label className="g-label">
                            <span>Radius (km)</span>
                            <input className="g-input" type="number" min={1} max={80} value={socialAdForm.radiusKm} onChange={(event) => setSocialAdForm({ ...socialAdForm, radiusKm: event.target.value })} />
                          </label>
                          <label className="g-label">
                            <span>Age min / max</span>
                            <div className="g-row" style={{ flexWrap: "nowrap" }}>
                              <input className="g-input" type="number" min={13} max={65} value={socialAdForm.ageMin} onChange={(event) => setSocialAdForm({ ...socialAdForm, ageMin: event.target.value })} style={{ width: 80 }} />
                              <input className="g-input" type="number" min={13} max={65} value={socialAdForm.ageMax} onChange={(event) => setSocialAdForm({ ...socialAdForm, ageMax: event.target.value })} style={{ width: 80 }} />
                            </div>
                          </label>
                          <label className="g-label">
                            <span>Interests (comma separated)</span>
                            <input className="g-input" value={socialAdForm.interests} onChange={(event) => setSocialAdForm({ ...socialAdForm, interests: event.target.value })} placeholder="e.g. laundry, home cleaning, Airbnb hosts" />
                          </label>
                        </div>
                        <label className="g-label">
                          <span>Ad text / creative</span>
                          <textarea className="g-textarea" rows={2} value={socialAdForm.creativeBody} onChange={(event) => setSocialAdForm({ ...socialAdForm, creativeBody: event.target.value })} placeholder="What should the ad say? Use only real offers and facts." />
                        </label>
                        <div className="g-row">
                          <button className="primary" type="submit" disabled={!live || socialBusy === "ad-create"}>
                            {socialBusy === "ad-create" ? "Saving..." : "Save campaign draft"}
                          </button>
                          <span className="small muted">Draft only. Mark ready after review; push creates a paused shell in Meta.</span>
                        </div>
                      </form>
                    </div>

                    <div className="col" style={{ gap: 10 }}>
                      <span className="kicker">Campaigns ({(socialStudio?.ads.campaigns.length ?? 0)})</span>
                      {(!socialStudio || socialStudio.ads.campaigns.length === 0) && <div className="empty">No ad campaigns planned yet. Start with a small daily budget and one clear offer.</div>}
                      {(socialStudio?.ads.campaigns ?? []).map((campaign) => (
                        <article className="card col" key={campaign.id} style={{ gap: 8 }}>
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 6, flexWrap: "wrap" }}>
                            <div className="col" style={{ gap: 2 }}>
                              <span className="kicker">{campaign.platform} · {campaign.objective} · {campaign.durationDays} day{campaign.durationDays === 1 ? "" : "s"}</span>
                              <b>{campaign.name}</b>
                            </div>
                            <div className="g-row">
                              <Pill tone={campaign.status === "pushed_paused" ? "info" : campaign.status === "ready" ? "good" : campaign.status === "archived" ? "neutral" : "neutral"}>{campaign.status.replace("_", " ")}</Pill>
                              <Pill tone="neutral">{campaign.currency} {formatNumber(String(Math.round(campaign.dailyBudget)))}/day</Pill>
                            </div>
                          </div>
                          <div className="g-grid-3">
                            <span className="small muted">Audience: {campaign.audience.location || "location not set"} · {campaign.audience.ageMin}–{campaign.audience.ageMax}{campaign.audience.radiusKm ? ` · ${campaign.audience.radiusKm}km` : ""}</span>
                            <span className="small muted">Interests: {campaign.audience.interests.join(", ") || "broad"}</span>
                            <span className="small muted">Total cap: {campaign.currency} {formatNumber(String(Math.round(campaign.dailyBudget * campaign.durationDays)))}</span>
                          </div>
                          {campaign.creative.body && <p className="g-copy g-copy--quote" style={{ margin: 0 }}>{campaign.creative.body}</p>}
                          {campaign.creative.mediaUrl && <span className="small muted">Media: {campaign.creative.mediaUrl}</span>}
                          {campaign.notes && <span className="small muted">{campaign.notes}</span>}
                          {campaign.externalId && <span className="small muted">Meta campaign id: {campaign.externalId}</span>}
                          <div className="g-row">
                            {campaign.status === "draft" && (
                              <button className="primary" type="button" disabled={!live || socialBusy === `ad:${campaign.id}`} onClick={() => void onUpdateAd(campaign, { status: "ready" })} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Mark ready</button>
                            )}
                            {campaign.status === "ready" && (
                              <>
                                <button className="primary" type="button" disabled={!live || socialBusy === `ad-push:${campaign.id}`} onClick={() => void onPushAd(campaign)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                                  {socialBusy === `ad-push:${campaign.id}` ? "Pushing paused shell..." : "Push PAUSED to Meta"}
                                </button>
                                <button className="ghost" type="button" disabled={!live || socialBusy === `ad:${campaign.id}`} onClick={() => void onUpdateAd(campaign, { status: "draft" })} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Back to draft</button>
                              </>
                            )}
                            {campaign.status !== "archived" && (
                              <button className="ghost" type="button" disabled={!live || socialBusy === `ad:${campaign.id}`} onClick={() => void onUpdateAd(campaign, { status: "archived" })} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Archive</button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            );
          })()}

          {screen === "frontdesk" && (() => {
            const draft = frontdeskDraft;
            const activeServices = draft?.services.filter((service) => service.active) ?? [];
            const updateDraft = (patch: Partial<LocalConfigInfo>) => setFrontdeskDraft((prev) => (prev ? { ...prev, ...patch } : prev));
            const updateService = (id: string, patch: Partial<LocalServiceInfo>) => setFrontdeskDraft((prev) => prev ? { ...prev, services: prev.services.map((service) => service.id === id ? { ...service, ...patch } : service) } : prev);
            const addService = () => setFrontdeskDraft((prev) => prev ? {
              ...prev,
              services: [...prev.services, {
                id: `svc_new_${Math.random().toString(36).slice(2, 8)}`,
                name: "",
                description: "",
                price: "",
                durationMinutes: 30,
                kind: "service",
                active: true,
                cycleDays: null,
                depositPct: null,
              }],
            } : prev);
            const removeService = (id: string) => setFrontdeskDraft((prev) => prev ? { ...prev, services: prev.services.filter((service) => service.id !== id) } : prev);
            const updateFaq = (id: string, patch: Partial<LocalFaqInfo>) => setFrontdeskDraft((prev) => prev ? { ...prev, faq: prev.faq.map((item) => item.id === id ? { ...item, ...patch } : item) } : prev);
            const addFaq = () => setFrontdeskDraft((prev) => prev ? {
              ...prev,
              faq: [...prev.faq, { id: `faq_new_${Math.random().toString(36).slice(2, 8)}`, q: "", a: "" }],
            } : prev);
            const removeFaq = (id: string) => setFrontdeskDraft((prev) => prev ? { ...prev, faq: prev.faq.filter((item) => item.id !== id) } : prev);
            const updateHour = (day: keyof LocalConfigInfo["hours"], patch: { open?: string; close?: string; closed?: boolean }) => setFrontdeskDraft((prev) => prev ? {
              ...prev,
              hours: { ...prev.hours, [day]: { ...prev.hours[day], ...patch } },
            } : prev);
            const dayKeys: Array<{ key: keyof LocalConfigInfo["hours"]; label: string }> = [
              { key: "mon", label: "Monday" }, { key: "tue", label: "Tuesday" }, { key: "wed", label: "Wednesday" },
              { key: "thu", label: "Thursday" }, { key: "fri", label: "Friday" }, { key: "sat", label: "Saturday" }, { key: "sun", label: "Sunday" },
            ];
            return (
              <section className="col">
                <div className="page-header">
                  <div className="titles">
                    <span className="kicker">Front Desk</span>
                    <h2>Bookings, services and reminders for local service businesses.</h2>
                  </div>
                  <span className="small muted">Salons · laundromats · clinics · any service business or meeting booking</span>
                </div>

                <div className="studio-tabs" role="tablist" aria-label="Front Desk sections">
                  {([
                    ["bookings", "Bookings"],
                    ["setup", "Setup & services"],
                    ["customers", "Customers"],
                    ["tools", "Quick replies & tasks"],
                  ] as const).map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={frontdeskTab === key} className={"studio-tab" + (frontdeskTab === key ? " on" : "")} onClick={() => setFrontdeskTab(key)}>
                      {label}
                    </button>
                  ))}
                </div>

                {!live && <div className="notice notice--warn"><span>Sign in to use Front Desk. Live bookings and services load from your workspace.</span></div>}

                {frontdesk && draft && (
                  <div className="card col" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                      <div className="col" style={{ gap: 2 }}>
                        <span className="kicker">Public booking page</span>
                        <b>Share this link with customers — bookings flow straight into Desk and Leads</b>
                        <span className="small muted">Customers pick a service, choose an available time and get a reference. Nothing is confirmed or messaged automatically; you confirm in Desk and send reminders yourself.</span>
                      </div>
                      <div className="g-row">
                        <button className="ghost" type="button" onClick={() => { void navigator.clipboard.writeText(frontdesk.publicUrl).then(() => setNotice("Booking link copied.")).catch(() => setNotice("Copy the booking link manually.")); }}>Copy link</button>
                        <a className="ghost" href={frontdesk.publicUrl} target="_blank" rel="noreferrer" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid var(--border)", fontSize: 12 }}>Open page</a>
                        <button className="ghost" type="button" disabled={frontdeskBusy === "token"} onClick={() => void onRegenerateBookingToken()}>{frontdeskBusy === "token" ? "Regenerating..." : "New link"}</button>
                      </div>
                    </div>
                    <input className="g-input full" readOnly value={frontdesk.publicUrl} aria-label="Public booking page URL" />
                  </div>
                )}

                {frontdeskMessage && (
                  <div className="card col g-card--accent" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <b>{frontdeskMessage.title}</b>
                      <div className="g-row">
                        <button className="ghost" type="button" onClick={() => { void navigator.clipboard.writeText(frontdeskMessage.text).then(() => setNotice("Message copied.")).catch(() => setNotice("Select and copy the message manually.")); }}>Copy message</button>
                        <button className="ghost" type="button" onClick={() => setFrontdeskMessage(null)}>Close</button>
                      </div>
                    </div>
                    <p className="g-copy g-copy--quote" style={{ margin: 0 }}>{frontdeskMessage.text}</p>
                    <div className="link-row">
                      {frontdeskMessage.links.length === 0 && <span className="small muted">Add a phone number or email in Setup so WhatsApp / SMS / Email links appear.</span>}
                      {frontdeskMessage.links.map((link) => (
                        <a key={link.label} className="palette-btn" href={link.href} target="_blank" rel="noreferrer">{link.label}</a>
                      ))}
                      <span className="small muted">Nothing was sent. Open the channel, send it yourself, then mark it sent.</span>
                    </div>
                  </div>
                )}

                {frontdeskTab === "bookings" && (
                  <>
                    {!frontdesk && <div className="empty">No Front Desk data loaded yet. Sign in or finish setup to see bookings.</div>}
                    {frontdesk && draft && (
                      <>
                        <div className="fd-grid">
                          <div className="card stat"><span className="label">Today</span><span className="value">{frontdesk.counts.today}</span></div>
                          <div className="card stat"><span className="label">Upcoming</span><span className="value">{frontdesk.counts.upcoming}</span></div>
                          <div className="card stat"><span className="label">Customers</span><span className="value">{frontdesk.counts.customers}</span></div>
                          <div className="card stat"><span className="label">Open tasks</span><span className="value">{frontdesk.counts.openTasks}</span></div>
                        </div>

                        <div className="fd-split">
                          <div className="col" style={{ gap: 10 }}>
                            <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                              <span className="kicker">Upcoming appointments</span>
                              <span className="small muted">{frontdesk.upcoming.length} scheduled</span>
                            </div>
                            {frontdesk.upcoming.length === 0 && (
                              <div className="empty">No upcoming bookings yet. Share your booking page or add a manual booking on the right.</div>
                            )}
                            {frontdesk.upcoming.map((booking) => (
                              <article className="card col" key={booking.id} style={{ gap: 8 }}>
                                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                                  <div className="col" style={{ gap: 2 }}>
                                    <b>{booking.customerName} <span className="small muted">· {booking.serviceName}</span></b>
                                    <span className="small">{booking.date} at {booking.time} · {booking.durationMinutes} min · ref {booking.ref}{booking.kind === "meeting" ? " · meeting" : ""}</span>
                                    <span className="small muted">{[booking.phone, booking.email].filter(Boolean).join(" · ") || "No contact details"}</span>
                                  </div>
                                  <div className="g-row">
                                    <Pill tone={booking.status === "confirmed" ? "good" : booking.status === "pending" ? "warn" : "neutral"}>{booking.status.replace("_", " ")}</Pill>
                                    {booking.reminderSentAt && <Pill tone="info">reminder logged</Pill>}
                                  </div>
                                </div>
                                {booking.notes && <span className="small muted">Notes: {booking.notes}</span>}
                                <div className="g-row">
                                  {booking.status === "pending" && (
                                    <button className="primary" type="button" disabled={!live || frontdeskBusy === `booking:${booking.id}`} onClick={() => void onBookingStatus(booking, "confirmed")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Confirm</button>
                                  )}
                                  {["pending", "confirmed"].includes(booking.status) && (
                                    <button className="ghost" type="button" disabled={!live || frontdeskBusy === `booking:${booking.id}`} onClick={() => void onBookingStatus(booking, "completed")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Complete</button>
                                  )}
                                  <button className="ghost" type="button" disabled={!live || frontdeskBusy === `reminder:${booking.id}`} onClick={() => void onBookingReminder(booking)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                                    {frontdeskBusy === `reminder:${booking.id}` ? "Preparing..." : "Reminder draft"}
                                  </button>
                                  {!booking.reminderSentAt && (
                                    <button className="ghost" type="button" disabled={!live || frontdeskBusy === `reminder-sent:${booking.id}`} onClick={() => void onMarkReminderSent(booking)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Mark reminder sent</button>
                                  )}
                                  <button className="ghost" type="button" disabled={!live || frontdeskBusy === `booking:${booking.id}`} onClick={() => void onBookingStatus(booking, "cancelled")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>Cancel</button>
                                  <button className="ghost" type="button" disabled={!live || frontdeskBusy === `booking:${booking.id}`} onClick={() => void onBookingStatus(booking, "no_show")} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>No-show</button>
                                </div>
                              </article>
                            ))}
                          </div>

                          <div className="col" style={{ gap: 10 }}>
                            <form className="card col" style={{ gap: 8 }} onSubmit={(event) => void onCreateFrontdeskBooking(event)}>
                              <div className="col" style={{ gap: 2 }}>
                                <span className="kicker">Add a booking manually</span>
                                <b>Phone-in, walk-in or WhatsApp appointment</b>
                              </div>
                              <div className="g-grid-2">
                                <label className="g-label">
                                  <span>Service</span>
                                  <select className="g-select" value={frontdeskBookingForm.serviceId} onChange={(event) => setFrontdeskBookingForm({ ...frontdeskBookingForm, serviceId: event.target.value })}>
                                    <option value="">Choose a service...</option>
                                    {activeServices.map((service) => <option key={service.id} value={service.id}>{service.name} · {service.durationMinutes} min{service.price ? ` · ${service.price}` : ""}</option>)}
                                  </select>
                                </label>
                                <label className="g-label">
                                  <span>Customer name</span>
                                  <input className="g-input" value={frontdeskBookingForm.customerName} onChange={(event) => setFrontdeskBookingForm({ ...frontdeskBookingForm, customerName: event.target.value })} placeholder="Full name" />
                                </label>
                                <label className="g-label">
                                  <span>Date</span>
                                  <input className="g-input" type="date" value={frontdeskBookingForm.date} min={frontdesk.today} onChange={(event) => setFrontdeskBookingForm({ ...frontdeskBookingForm, date: event.target.value })} />
                                </label>
                                <label className="g-label">
                                  <span>Time (24h EAT, e.g. 10:30)</span>
                                  <input className="g-input" value={frontdeskBookingForm.time} onChange={(event) => setFrontdeskBookingForm({ ...frontdeskBookingForm, time: event.target.value })} placeholder="09:30" />
                                </label>
                                <label className="g-label">
                                  <span>Phone</span>
                                  <input className="g-input" value={frontdeskBookingForm.phone} onChange={(event) => setFrontdeskBookingForm({ ...frontdeskBookingForm, phone: event.target.value })} placeholder="+254..." />
                                </label>
                                <label className="g-label">
                                  <span>Email (optional)</span>
                                  <input className="g-input" value={frontdeskBookingForm.email} onChange={(event) => setFrontdeskBookingForm({ ...frontdeskBookingForm, email: event.target.value })} placeholder="name@example.com" />
                                </label>
                              </div>
                              <label className="g-label">
                                <span>Notes</span>
                                <input className="g-input" value={frontdeskBookingForm.notes} onChange={(event) => setFrontdeskBookingForm({ ...frontdeskBookingForm, notes: event.target.value })} placeholder="Anything the team should know" />
                              </label>
                              <label className="row" style={{ gap: 6, alignItems: "center" }}>
                                <input type="checkbox" checked={frontdeskBookingForm.override} onChange={(event) => setFrontdeskBookingForm({ ...frontdeskBookingForm, override: event.target.checked })} />
                                <span className="small muted">Override availability (book outside normal slots)</span>
                              </label>
                              <button className="primary" type="submit" disabled={!live || frontdeskBusy === "booking-create" || activeServices.length === 0}>
                                {frontdeskBusy === "booking-create" ? "Saving..." : "Add booking"}
                              </button>
                              {activeServices.length === 0 && <span className="small muted">Add or activate at least one service in Setup first.</span>}
                            </form>

                            <form className="card col" style={{ gap: 8 }} onSubmit={(event) => void onCreateTask(event)}>
                              <div className="col" style={{ gap: 2 }}>
                                <span className="kicker">Tasks &amp; follow-ups</span>
                                <b>Reminders that appear on Today</b>
                              </div>
                              <div className="g-row g-row--end">
                                <label className="g-label" style={{ flex: 1, minWidth: 150 }}>
                                  <span>Task</span>
                                  <input className="g-input" value={frontdeskTaskForm.title} onChange={(event) => setFrontdeskTaskForm({ ...frontdeskTaskForm, title: event.target.value })} placeholder="e.g. Call Ann about Saturday slot" />
                                </label>
                                <label className="g-label" style={{ minWidth: 130 }}>
                                  <span>Due</span>
                                  <input className="g-input" type="date" value={frontdeskTaskForm.dueDate} onChange={(event) => setFrontdeskTaskForm({ ...frontdeskTaskForm, dueDate: event.target.value })} />
                                </label>
                                <button className="ghost" type="submit" disabled={!live || frontdeskBusy === "task-create" || !frontdeskTaskForm.title.trim()}>Add task</button>
                              </div>
                              <div className="col" style={{ gap: 4 }}>
                                {frontdesk.tasks.filter((task) => !task.done).length === 0 && <span className="small muted">No open tasks.</span>}
                                {frontdesk.tasks.map((task) => (
                                  <div key={task.id} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", padding: "6px 8px", borderRadius: 9, background: "var(--surface-2)" }}>
                                    <label className="row" style={{ gap: 7, alignItems: "center" }}>
                                      <input type="checkbox" checked={task.done} disabled={!live || frontdeskBusy === `task:${task.id}`} onChange={() => void onToggleTask(task)} />
                                      <span className="small" style={{ textDecoration: task.done ? "line-through" : undefined, opacity: task.done ? 0.55 : 1 }}>{task.title}{task.dueDate ? ` · due ${task.dueDate}` : ""}</span>
                                    </label>
                                    <button className="ghost" type="button" disabled={!live || frontdeskBusy === `task-del:${task.id}`} onClick={() => void onDeleteTask(task)} style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}>Delete</button>
                                  </div>
                                ))}
                              </div>
                            </form>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}

                {frontdeskTab === "setup" && frontdesk && draft && (
                  <div className="col" style={{ gap: 12 }}>
                    <div className="card col" style={{ gap: 8 }}>
                      <div className="col" style={{ gap: 2 }}>
                        <span className="kicker">Start from a playbook</span>
                        <b>Seed a service menu, hours and FAQ questions for your kind of business</b>
                        <span className="small muted">Templates only seed names, durations and hours — never prices, claims or reviews. Set your own prices and write FAQ answers, then save.</span>
                      </div>
                      <div className="g-grid-2">
                        {frontdesk.templates.map((template) => (
                          <div key={template.key} className="g-card">
                            <b className="small">{template.label}{frontdesk.suggestedTemplate === template.key ? " (suggested)" : ""}</b>
                            <span className="small muted">{template.description}</span>
                            <span className="small muted">{template.services.length} sample services · {template.faqQuestions.length} FAQ questions</span>
                            <button className="ghost" type="button" disabled={!live || Boolean(frontdeskBusy)} onClick={() => void onSaveFrontdeskConfig(template.key)} style={{ alignSelf: "flex-start" }}>
                              {frontdeskBusy === `template:${template.key}` ? "Applying..." : `Apply ${template.label}`}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="card col" style={{ gap: 10 }}>
                      <span className="kicker">Business details</span>
                      <div className="g-grid-2">
                        <label className="g-label"><span>Business name (shown on booking page)</span><input className="g-input" value={draft.displayName} onChange={(event) => updateDraft({ displayName: event.target.value })} placeholder="e.g. Tidy Touch Salon" /></label>
                        <label className="g-label"><span>Category</span><input className="g-input" value={draft.category} onChange={(event) => updateDraft({ category: event.target.value })} placeholder="e.g. Salon & beauty / Laundry & dry cleaning" /></label>
                        <label className="g-label"><span>Phone</span><input className="g-input" value={draft.phone} onChange={(event) => updateDraft({ phone: event.target.value })} placeholder="+254..." /></label>
                        <label className="g-label"><span>WhatsApp number</span><input className="g-input" value={draft.whatsapp} onChange={(event) => updateDraft({ whatsapp: event.target.value })} placeholder="+254..." /></label>
                        <label className="g-label"><span>Email</span><input className="g-input" value={draft.email} onChange={(event) => updateDraft({ email: event.target.value })} placeholder="hello@business.co.ke" /></label>
                        <label className="g-label"><span>Review link (Google / Facebook)</span><input className="g-input" value={draft.reviewLink} onChange={(event) => updateDraft({ reviewLink: event.target.value })} placeholder="https://g.page/r/.../review" /></label>
                        <label className="g-label"><span>Address</span><input className="g-input" value={draft.address} onChange={(event) => updateDraft({ address: event.target.value })} placeholder="Street, area, town" /></label>
                        <label className="g-label"><span>Map link (optional)</span><input className="g-input" value={draft.mapUrl} onChange={(event) => updateDraft({ mapUrl: event.target.value })} placeholder="https://maps.google.com/..." /></label>
                      </div>
                      <label className="g-label"><span>Tagline (hero headline)</span><input className="g-input" value={draft.tagline} onChange={(event) => updateDraft({ tagline: event.target.value })} placeholder="e.g. Fresh laundry, folded and delivered on time." /></label>
                      <label className="g-label"><span>About (short paragraph)</span><textarea className="g-textarea" rows={3} value={draft.about} onChange={(event) => updateDraft({ about: event.target.value })} placeholder="What you do, who you serve, pickup/delivery area, anything customers should know." /></label>
                    </div>

                    <div className="card col" style={{ gap: 10 }}>
                      <span className="kicker">Opening hours &amp; booking rules (East Africa Time)</span>
                      <div className="hours-grid">
                        {dayKeys.map(({ key, label }) => (
                          <div className="hours-row-edit" key={key}>
                            <span className="day-label">{label}</span>
                            <input className="g-input" type="time" value={draft.hours[key].open} disabled={draft.hours[key].closed} onChange={(event) => updateHour(key, { open: event.target.value })} aria-label={`${label} opening time`} />
                            <input className="g-input" type="time" value={draft.hours[key].close} disabled={draft.hours[key].closed} onChange={(event) => updateHour(key, { close: event.target.value })} aria-label={`${label} closing time`} />
                            <label className="row" style={{ gap: 4, alignItems: "center" }}>
                              <input type="checkbox" checked={draft.hours[key].closed} onChange={(event) => updateHour(key, { closed: event.target.checked })} />
                              <span className="small muted">Closed</span>
                            </label>
                          </div>
                        ))}
                      </div>
                      <div className="g-grid-3">
                        <label className="g-label"><span>Slot step (minutes)</span><input className="g-input" type="number" min={10} max={240} value={draft.slotStepMinutes} onChange={(event) => updateDraft({ slotStepMinutes: numberOrZero(event.target.value) })} /></label>
                        <label className="g-label"><span>Buffer between bookings (min)</span><input className="g-input" type="number" min={0} max={240} value={draft.bufferMinutes} onChange={(event) => updateDraft({ bufferMinutes: numberOrZero(event.target.value) })} /></label>
                        <label className="g-label"><span>Capacity per slot</span><input className="g-input" type="number" min={1} max={20} value={draft.capacity} onChange={(event) => updateDraft({ capacity: numberOrZero(event.target.value) })} /></label>
                        <label className="g-label"><span>Minimum notice (hours)</span><input className="g-input" type="number" min={0} max={336} value={draft.leadTimeHours} onChange={(event) => updateDraft({ leadTimeHours: numberOrZero(event.target.value) })} /></label>
                        <label className="g-label"><span>Book up to (days ahead)</span><input className="g-input" type="number" min={1} max={180} value={draft.maxDaysAhead} onChange={(event) => updateDraft({ maxDaysAhead: numberOrZero(event.target.value) })} /></label>
                        <label className="g-label"><span>Currency label</span><input className="g-input" value={draft.currency} onChange={(event) => updateDraft({ currency: event.target.value })} placeholder="KES" /></label>
                      </div>
                    </div>

                    <div className="card col" style={{ gap: 10 }}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">Services &amp; meeting types</span>
                          <span className="small muted">Use a service for appointments (cut, wash &amp; fold, check-up). Use a meeting type for B2B discovery calls — bookings there update the lead stage to Call booked.</span>
                        </div>
                        <button className="ghost" type="button" onClick={addService}>Add service</button>
                      </div>
                      {draft.services.length === 0 && <span className="small muted">No services yet. Apply a template above or add your first service.</span>}
                      {draft.services.map((service) => (
                        <div className="g-card" key={service.id}>
                          <div className="g-grid-3">
                            <label className="g-label" style={{ gridColumn: "1 / -1" }}><span>Name</span><input className="g-input" value={service.name} onChange={(event) => updateService(service.id, { name: event.target.value })} placeholder="e.g. Haircut & styling / Wash & fold pickup / Discovery call" /></label>
                            <label className="g-label" style={{ gridColumn: "1 / -1" }}><span>Description</span><input className="g-input" value={service.description} onChange={(event) => updateService(service.id, { description: event.target.value })} placeholder="What is included" /></label>
                            <label className="g-label"><span>Price label (optional)</span><input className="g-input" value={service.price} onChange={(event) => updateService(service.id, { price: event.target.value })} placeholder="e.g. KES 1,500 or From KES 2,000" /></label>
                            <label className="g-label"><span>Duration (minutes)</span><input className="g-input" type="number" min={10} max={720} value={service.durationMinutes} onChange={(event) => updateService(service.id, { durationMinutes: numberOrZero(event.target.value) })} /></label>
                            <label className="g-label"><span>Type</span>
                              <select className="g-select" value={service.kind} onChange={(event) => updateService(service.id, { kind: event.target.value === "meeting" ? "meeting" : "service" })}>
                                <option value="service">Service appointment</option>
                                <option value="meeting">Meeting / discovery call</option>
                              </select>
                            </label>
                            <label className="g-label"><span>Rebook cycle (days, optional)</span><input className="g-input" type="number" min={1} max={730} value={service.cycleDays ?? ""} onChange={(event) => updateService(service.id, { cycleDays: event.target.value ? numberOrZero(event.target.value) : null })} placeholder="e.g. 28 for haircuts" /></label>
                            <label className="g-label"><span>Deposit % (optional)</span><input className="g-input" type="number" min={0} max={100} value={service.depositPct ?? ""} onChange={(event) => updateService(service.id, { depositPct: event.target.value ? numberOrZero(event.target.value) : null })} placeholder="e.g. 50" /></label>
                          </div>
                          <div className="g-row" style={{ justifyContent: "space-between" }}>
                            <label className="row" style={{ gap: 6, alignItems: "center" }}>
                              <input type="checkbox" checked={service.active} onChange={(event) => updateService(service.id, { active: event.target.checked })} />
                              <span className="small">Active (visible on booking page)</span>
                            </label>
                            <button className="ghost" type="button" onClick={() => removeService(service.id)} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Remove</button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="card col" style={{ gap: 10 }}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <div className="col" style={{ gap: 2 }}>
                          <span className="kicker">FAQ &amp; quick reply facts</span>
                          <span className="small muted">Answered questions appear on your public booking page and feed quick replies. Leave an answer empty to answer it later.</span>
                        </div>
                        <button className="ghost" type="button" onClick={addFaq}>Add question</button>
                      </div>
                      {draft.faq.map((item) => (
                        <div className="g-card" key={item.id}>
                          <div className="g-grid-2">
                            <label className="g-label"><span>Question</span><input className="g-input" value={item.q} onChange={(event) => updateFaq(item.id, { q: event.target.value })} placeholder="e.g. Do I need to book in advance?" /></label>
                            <label className="g-label"><span>Answer</span><textarea className="g-textarea" rows={2} value={item.a} onChange={(event) => updateFaq(item.id, { a: event.target.value })} placeholder="Write your real answer — only facts you can stand behind." /></label>
                          </div>
                          <button className="ghost" type="button" onClick={() => removeFaq(item.id)} style={{ alignSelf: "flex-start", minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Remove</button>
                        </div>
                      ))}
                    </div>

                    <div className="g-row">
                      <button className="primary" type="button" disabled={!live || frontdeskBusy === "save-config"} onClick={() => void onSaveFrontdeskConfig()}>
                        {frontdeskBusy === "save-config" ? "Saving..." : "Save Front Desk setup"}
                      </button>
                      <span className="small muted">The public booking page updates immediately after saving.</span>
                    </div>
                  </div>
                )}

                {frontdeskTab === "customers" && frontdesk && (
                  <div className="col" style={{ gap: 10 }}>
                    {frontdesk.customers.length === 0 && <div className="empty">No customers yet. Public and manual bookings automatically build your customer list.</div>}
                    {frontdesk.customers.map((customer) => (
                      <article className="card col" key={customer.id} style={{ gap: 8 }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                          <div className="col" style={{ gap: 2 }}>
                            <b>{customer.name}</b>
                            <span className="small muted">{customer.totalBookings} booking{customer.totalBookings === 1 ? "" : "s"}{customer.lastVisitDate ? ` · last completed ${customer.lastVisitDate}` : ""} · {[customer.phone, customer.email].filter(Boolean).join(" · ") || "no contact"}</span>
                          </div>
                          <div className="g-row">
                            <button className="ghost" type="button" disabled={!live || frontdeskBusy === `rebook:${customer.id}`} onClick={() => void onRebookCustomer(customer)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                              {frontdeskBusy === `rebook:${customer.id}` ? "Preparing..." : "Rebooking message"}
                            </button>
                            <button className="ghost" type="button" onClick={() => { setSocialReviewRequestForm({ customerName: customer.name, contact: customer.phone || customer.email, channel: customer.email && !customer.phone ? "email" : "whatsapp", service: "" }); setSocialTab("reviews"); setScreen("social"); }} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>
                              Ask for review
                            </button>
                          </div>
                        </div>
                        <label className="g-label">
                          <span>Private notes (allergies, preferences, regulars — visible only to your team)</span>
                          <textarea
                            className="g-textarea"
                            rows={2}
                            value={frontdeskCustomerNote?.id === customer.id ? frontdeskCustomerNote.notes : customer.notes}
                            onChange={(event) => setFrontdeskCustomerNote({ id: customer.id, notes: event.target.value })}
                            placeholder="e.g. Prefers Saturday mornings, sensitive scalp, pays by M-PESA"
                          />
                        </label>
                        <div className="g-row">
                          <button className="ghost" type="button" disabled={!live || frontdeskBusy === `customer:${customer.id}`} onClick={() => void onSaveCustomerNote(customer)} style={{ minHeight: 28, padding: "2px 9px", fontSize: 11 }}>
                            {frontdeskBusy === `customer:${customer.id}` ? "Saving..." : "Save note"}
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                {frontdeskTab === "tools" && (
                  <div className="fd-split">
                    <div className="card col" style={{ gap: 8 }}>
                      <div className="col" style={{ gap: 2 }}>
                        <span className="kicker">Quick reply for WhatsApp / calls</span>
                        <b>Paste a customer question — get an answer built only from your Front Desk facts</b>
                        <span className="small muted">Uses your services, prices you entered, hours, FAQ answers, address and contact details. Nothing is invented and nothing is sent.</span>
                      </div>
                      <textarea className="g-textarea" rows={3} value={frontdeskQuickQuestion} onChange={(event) => setFrontdeskQuickQuestion(event.target.value)} placeholder="e.g. How much for a wash and fold pickup in Kilimani and are you open on Sunday?" />
                      <div className="g-row">
                        <button className="primary" type="button" disabled={!live || frontdeskBusy === "quick-reply" || !frontdeskQuickQuestion.trim()} onClick={() => void onQuickReply()}>
                          {frontdeskBusy === "quick-reply" ? "Drafting..." : "Draft quick reply"}
                        </button>
                      </div>
                      {frontdeskQuickResult && (
                        <div className="g-card g-card--accent">
                          <p className="g-copy" style={{ margin: 0 }}>{frontdeskQuickResult.reply}</p>
                          <div className="g-row">
                            <button className="ghost" type="button" onClick={() => { void navigator.clipboard.writeText(frontdeskQuickResult.reply).then(() => setNotice("Quick reply copied.")).catch(() => setNotice("Select and copy the reply manually.")); }} style={{ minHeight: 28, padding: "2px 9px", fontSize: 11 }}>Copy reply</button>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="col" style={{ gap: 10 }}>
                      <div className="card col" style={{ gap: 8 }}>
                        <span className="kicker">Local growth loop</span>
                        <b className="small">From first enquiry to repeat customer</b>
                        <div className="col" style={{ gap: 6 }}>
                          <span className="small muted">1. Share your booking page (Bookings tab) on WhatsApp status, Instagram bio and Google Business Profile.</span>
                          <span className="small muted">2. Every booking creates or links a lead; use Front Desk to confirm and reminder drafts to reduce no-shows.</span>
                          <span className="small muted">3. After the visit, mark the booking completed and send a review request from Social Studio → Reviews.</span>
                          <span className="small muted">4. Use Rebooking message in Customers to bring regulars back, and Social Studio → Calendar for weekly content.</span>
                          <span className="small muted">5. Use Concept Studio to publish a matching website with a real enquiry form; enquiries create leads automatically.</span>
                        </div>
                        <div className="g-row">
                          <button className="ghost" type="button" onClick={() => { setSocialTab("reviews"); setScreen("social"); }}>Open Reviews assistant</button>
                          <button className="ghost" type="button" onClick={() => { setSocialTab("calendar"); setScreen("social"); }}>Open content calendar</button>
                        </div>
                      </div>
                      {frontdesk && frontdesk.past.length > 0 && (
                        <div className="card col" style={{ gap: 6 }}>
                          <span className="kicker">Recent past bookings</span>
                          {frontdesk.past.slice(0, 8).map((booking) => (
                            <div key={booking.id} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                              <span className="small">{booking.date} {booking.time} · {booking.customerName} · {booking.serviceName}</span>
                              <Pill tone={booking.status === "completed" ? "good" : booking.status === "cancelled" || booking.status === "no_show" ? "warn" : "neutral"}>{booking.status.replace("_", " ")}</Pill>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            );
          })()}

          {screen === "media" && (() => {
            const assets = mediaStudio?.assets ?? [];
            const providers = mediaStudio?.providers ?? [];
            const jobs = mediaStudio?.jobs ?? [];
            const arrivals = mediaStudio?.arrivals ?? [];
            const availableProviders = providers.filter((provider) => provider.capabilities.includes(mediaJobForm.kind) && provider.connected);
            const selectedProvider = providers.find((provider) => provider.provider === mediaJobForm.provider) ?? null;
            const modesForKind = (mediaStudio?.modes ?? []).filter((mode) => mode.kind === mediaJobForm.kind);
            const currentArrival: ArrivalProjectInfo | null = arrivalResult?.arrival ?? (arrivalEditingId ? arrivals.find((item) => item.id === arrivalEditingId) ?? null : null);
            const arrivalPublic = arrivalResult?.publicUrl ?? currentArrival?.publicUrl ?? "";
            const arrivalStoryboard = arrivalResult?.storyboard ?? currentArrival?.storyboard ?? null;
            const arrivalMaps = arrivalResult?.mapsUrl ?? currentArrival?.mapsUrl ?? "";
            const offerResults = mediaLastAssets.length ? mediaLastAssets : assets.filter((asset) => asset.filename.startsWith("offer-")).slice(0, 8);
            const playableAssets = mediaLastAssets.length ? mediaLastAssets : assets.filter((asset) => asset.library === "generated").slice(0, 8);
            return (
              <section className="col">
                <div className="page-header">
                  <div className="titles">
                    <span className="kicker">Media Studio</span>
                    <h2>Product shots, ad creatives and arrival films — with your own model keys.</h2>
                  </div>
                  <span className="small muted">BYOK image + video · free local offer cards &amp; OpenStreetMap route pages</span>
                </div>

                <div className="studio-tabs" role="tablist" aria-label="Media Studio sections">
                  {([
                    ["generate", "Image & video"],
                    ["offercards", "Offer cards (free)"],
                    ["arrival", "How to find us"],
                    ["library", `Library${assets.length ? ` (${assets.length})` : ""}`],
                    ["providers", `Providers${providers.filter((p) => p.connected).length ? ` (${providers.filter((p) => p.connected).length})` : ""}`],
                  ] as const).map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={mediaTab === key} className={"studio-tab" + (mediaTab === key ? " on" : "")} onClick={() => setMediaTab(key)}>
                      {label}
                    </button>
                  ))}
                </div>

                {!live && <div className="notice notice--warn"><span>Sign in to use Media Studio. Generated media, keys and arrival pages are workspace data.</span></div>}

                {mediaTab === "generate" && (
                  <>
                    <div className="notice">
                      <span>
                        Media generation uses <b>your own provider key</b> and is billed by that provider to your account. Nothing runs automatically, nothing retries a paid call, and generated files are saved only when the provider returns them. No key yet? Use <b>Offer cards (free)</b> and the <b>Library</b> meanwhile.
                      </span>
                    </div>
                    <div className="fd-split">
                      <form className="card col" style={{ gap: 10 }} onSubmit={(event) => void onGenerateMediaJob(event)}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="kicker">Generate image or video</span>
                            <b className="small">Upload or pick a real product/place photo, describe the result, keep the subject faithful.</b>
                          </div>
                        </div>
                        {availableProviders.length === 0 && (
                          <div className="g-card g-card--accent">
                            <span className="small">No connected provider supports {mediaJobForm.kind} yet.</span>
                            <button className="ghost" type="button" onClick={() => setMediaTab("providers")} style={{ alignSelf: "flex-start" }}>Add a BYOK media key</button>
                            <span className="small muted">Tip: Google Gemini or OpenAI Images for images; fal.ai or Replicate for video (choose a model id).</span>
                          </div>
                        )}
                        <div className="g-grid-3">
                          <label className="g-label">
                            <span>Output</span>
                            <select
                              className="g-select"
                              value={mediaJobForm.kind}
                              onChange={(event) => {
                                const kind = event.target.value as "image" | "video";
                                const nextProviders = providers.filter((provider) => provider.capabilities.includes(kind) && provider.connected);
                                const nextModes = (mediaStudio?.modes ?? []).filter((mode) => mode.kind === kind);
                                setMediaJobForm({
                                  ...mediaJobForm,
                                  kind,
                                  provider: nextProviders.some((p) => p.provider === mediaJobForm.provider) ? mediaJobForm.provider : nextProviders[0]?.provider ?? mediaJobForm.provider,
                                  mode: nextModes.some((m) => m.key === mediaJobForm.mode) ? mediaJobForm.mode : nextModes[0]?.key ?? mediaJobForm.mode,
                                  model: "",
                                  aspectRatio: kind === "video" ? "9:16" : mediaJobForm.aspectRatio,
                                });
                              }}
                            >
                              <option value="image">Image</option>
                              <option value="video">Video clip</option>
                            </select>
                          </label>
                          <label className="g-label">
                            <span>Provider (BYOK)</span>
                            <select
                              className="g-select"
                              value={mediaJobForm.provider}
                              onChange={(event) => setMediaJobForm({ ...mediaJobForm, provider: event.target.value, model: "" })}
                            >
                              {providers.filter((provider) => provider.capabilities.includes(mediaJobForm.kind)).map((provider) => (
                                <option key={provider.provider} value={provider.provider}>{provider.provider}{provider.connected ? " · connected" : " · not connected"}</option>
                              ))}
                            </select>
                          </label>
                          <label className="g-label">
                            <span>What is this for?</span>
                            <select
                              className="g-select"
                              value={mediaJobForm.mode}
                              onChange={(event) => setMediaJobForm({ ...mediaJobForm, mode: event.target.value })}
                            >
                              {modesForKind.map((mode) => <option key={mode.key} value={mode.key}>{mode.label}</option>)}
                            </select>
                          </label>
                        </div>
                        <div className="g-grid-3">
                          <label className="g-label">
                            <span>Model id (blank = provider default)</span>
                            <input
                              className="g-input"
                              value={mediaJobForm.model}
                              onChange={(event) => setMediaJobForm({ ...mediaJobForm, model: event.target.value })}
                              placeholder={selectedProvider?.modelId || selectedProvider?.defaultModel || selectedProvider?.modelHint || "e.g. fal-ai/flux/dev"}
                            />
                          </label>
                          <label className="g-label">
                            <span>Aspect ratio</span>
                            <select className="g-select" value={mediaJobForm.aspectRatio} onChange={(event) => setMediaJobForm({ ...mediaJobForm, aspectRatio: event.target.value })}>
                              <option value="1:1">Square 1:1</option>
                              <option value="4:5">Portrait 4:5</option>
                              <option value="9:16">Story / Reel 9:16</option>
                              <option value="16:9">Landscape 16:9</option>
                              <option value="3:2">Photo 3:2</option>
                            </select>
                          </label>
                          {mediaJobForm.kind === "video" ? (
                            <label className="g-label">
                              <span>Duration (seconds, 1–30)</span>
                              <input className="g-input" type="number" min={1} max={30} value={mediaJobForm.durationSeconds} onChange={(event) => setMediaJobForm({ ...mediaJobForm, durationSeconds: event.target.value })} />
                            </label>
                          ) : (
                            <label className="g-label">
                              <span>Short description (saved with file)</span>
                              <input className="g-input" value={mediaJobForm.description} onChange={(event) => setMediaJobForm({ ...mediaJobForm, description: event.target.value })} placeholder="e.g. Coffee bag studio hero" />
                            </label>
                          )}
                        </div>
                        <label className="g-label">
                          <span>Prompt / brief — what should the result look like?</span>
                          <textarea
                            className="g-textarea"
                            rows={4}
                            value={mediaJobForm.prompt}
                            onChange={(event) => setMediaJobForm({ ...mediaJobForm, prompt: event.target.value })}
                            placeholder="e.g. Transform this phone photo into a premium studio product shot on a warm stone counter, soft window light, gentle contact shadow, keep label and packaging exactly."
                          />
                        </label>
                        {mediaJobForm.kind === "video" && (
                          <label className="g-label">
                            <span>Short description (saved with video)</span>
                            <input className="g-input" value={mediaJobForm.description} onChange={(event) => setMediaJobForm({ ...mediaJobForm, description: event.target.value })} placeholder="e.g. Entrance reveal clip" />
                          </label>
                        )}
                        <div className="col" style={{ gap: 5 }}>
                          <span className="small muted">Reference photos/video from the library (up to 6; click to select). For video, pick the real entrance/interior/product photo.</span>
                          <MediaPicker
                            assets={assets}
                            selected={mediaJobForm.sourceAssetIds}
                            onChange={(ids) => setMediaJobForm({ ...mediaJobForm, sourceAssetIds: ids.slice(0, 6) })}
                            limit={18}
                          />
                          {mediaJobForm.sourceAssetIds.length > 0 && <span className="small muted">{mediaJobForm.sourceAssetIds.length} source asset{mediaJobForm.sourceAssetIds.length === 1 ? "" : "s"} selected. fal/Replicate models receive signed public URLs, so PUBLIC_URL must be https in production.</span>}
                        </div>
                        <details>
                          <summary className="small muted">Advanced: provider-specific input overrides (JSON)</summary>
                          <textarea
                            className="g-textarea"
                            rows={3}
                            value={mediaJobForm.providerInput}
                            onChange={(event) => setMediaJobForm({ ...mediaJobForm, providerInput: event.target.value })}
                            placeholder='{"seed": 42, "negative_prompt": "blurry"}'
                            style={{ marginTop: 8 }}
                          />
                          <span className="small muted">Merged over the default input for your chosen model (useful for model-specific fields like seed, guidance_scale, image_url, etc.).</span>
                        </details>
                        <div className="g-row">
                          <button className="primary" type="submit" disabled={!live || mediaBusy === "generate" || availableProviders.length === 0}>
                            {mediaBusy === "generate" ? "Sending to provider..." : `Generate ${mediaJobForm.kind} with ${mediaJobForm.provider}`}
                          </button>
                          <span className="small muted">Uses your provider key and quota. Keys never leave the encrypted server vault.</span>
                        </div>
                      </form>

                      <div className="col" style={{ gap: 10 }}>
                        {mediaLastJob && (
                          <div className="card col" style={{ gap: 8, borderColor: mediaLastJob.status === "failed" ? "rgba(255,120,80,.4)" : "var(--border)" }}>
                            <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                              <span className="kicker">Latest job</span>
                              <Pill tone={mediaLastJob.status === "completed" ? "good" : mediaLastJob.status === "failed" ? "warn" : "info"}>{mediaLastJob.status}</Pill>
                            </div>
                            <span className="small">{mediaLastJob.kind} · {mediaLastJob.mode} · {mediaLastJob.provider}/{mediaLastJob.model || "default"}</span>
                            {mediaLastJob.error && <span className="small" style={{ color: "#ffb340" }}>{mediaLastJob.error}</span>}
                            {["queued", "running"].includes(mediaLastJob.status) && (
                              <button className="primary" type="button" disabled={!live || mediaBusy === `poll:${mediaLastJob.id}`} onClick={() => void onPollMediaJob(mediaLastJob)} style={{ alignSelf: "flex-start" }}>
                                {mediaBusy === `poll:${mediaLastJob.id}` ? "Checking..." : "Check status"}
                              </button>
                            )}
                          </div>
                        )}
                        {playableAssets.length > 0 && (
                          <div className="card col" style={{ gap: 8 }}>
                            <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                              <span className="kicker">Latest generated media</span>
                              <button className="ghost" type="button" onClick={() => setMediaTab("library")} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Open library</button>
                            </div>
                            <div className="g-grid-2">
                              {playableAssets.slice(0, 6).map((asset) => (
                                <div key={asset.id} className="g-card" style={{ gap: 6 }}>
                                  {asset.mediaKind === "video" ? (
                                    <video className="media-preview" src={asset.url} controls muted loop playsInline />
                                  ) : (
                                    <img className="media-preview" src={asset.url} alt={asset.alt || asset.description || asset.filename} loading="lazy" />
                                  )}
                                  <span className="small muted">{asset.filename}</span>
                                  <span className="g-row">
                                    <a className="palette-btn" href={asset.url} target="_blank" rel="noreferrer">Open</a>
                                    <button className="palette-btn" type="button" onClick={() => mediaCopy(asset.url, "Media URL")}>Copy URL</button>
                                  </span>
                                </div>
                              ))}
                            </div>
                            <span className="small muted">Generated media is saved in your shared library and appears in Concept Studio assets and Social Studio media.</span>
                          </div>
                        )}
                        <div className="card col" style={{ gap: 8 }}>
                          <span className="kicker">Recent generation jobs</span>
                          {jobs.length === 0 && <span className="small muted">No generation jobs yet.</span>}
                          {jobs.slice(0, 8).map((job) => (
                            <div key={job.id} className="g-card" style={{ gap: 4 }}>
                              <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                                <b className="small">{job.kind} · {job.mode} · {job.provider}</b>
                                <Pill tone={job.status === "completed" ? "good" : job.status === "failed" ? "warn" : "info"}>{job.status}</Pill>
                              </div>
                              <span className="small muted">{job.model || "default model"} · {shortDate(job.createdAt)}</span>
                              {job.error && <span className="small" style={{ color: "#ffb340" }}>{job.error}</span>}
                              <div className="g-row">
                                {["queued", "running"].includes(job.status) && (
                                  <button className="ghost" type="button" disabled={!live || mediaBusy === `poll:${job.id}`} onClick={() => void onPollMediaJob(job)} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>
                                    {mediaBusy === `poll:${job.id}` ? "Checking..." : "Check status"}
                                  </button>
                                )}
                                {job.assetId && (
                                  <button
                                    className="ghost"
                                    type="button"
                                    style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}
                                    onClick={() => {
                                      const asset = assets.find((item) => item.id === job.assetId);
                                      if (asset) { setMediaLastAssets([asset]); setMediaLastJob(job); }
                                    }}
                                  >
                                    Preview
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {mediaTab === "offercards" && (
                  <div className="fd-split">
                    <form className="card col" style={{ gap: 10 }} onSubmit={(event) => void onGenerateOfferCards(event)}>
                      <div className="col" style={{ gap: 2 }}>
                        <span className="kicker">Free local offer cards</span>
                        <b>Turn a real product or place photo into polished social ad cards — no AI key needed.</b>
                        <span className="small muted">Composited locally with sharp: real photo, gradient scrim, headline, badge, CTA and optional logo. Nothing is invented; every word comes from you. Saves square / portrait / story / landscape WebPs.</span>
                      </div>
                      <div className="col" style={{ gap: 5 }}>
                        <span className="small muted">Background photo (required)</span>
                        <MediaPicker assets={assets} selected={offerForm.assetId ? [offerForm.assetId] : []} onChange={(ids) => setOfferForm({ ...offerForm, assetId: ids[0] ?? "" })} multiple={false} imagesOnly />
                      </div>
                      <div className="col" style={{ gap: 5 }}>
                        <span className="small muted">Logo (optional)</span>
                        <MediaPicker assets={assets.filter((asset) => asset.id !== offerForm.assetId)} selected={offerForm.logoAssetId ? [offerForm.logoAssetId] : []} onChange={(ids) => setOfferForm({ ...offerForm, logoAssetId: ids[0] ?? "" })} multiple={false} imagesOnly limit={10} />
                      </div>
                      <div className="g-grid-2">
                        <label className="g-label" style={{ gridColumn: "1 / -1" }}>
                          <span>Headline *</span>
                          <input className="g-input" value={offerForm.headline} onChange={(event) => setOfferForm({ ...offerForm, headline: event.target.value })} placeholder="e.g. Fresh laundry, folded and delivered" maxLength={140} />
                        </label>
                        <label className="g-label" style={{ gridColumn: "1 / -1" }}>
                          <span>Subline</span>
                          <input className="g-input" value={offerForm.subline} onChange={(event) => setOfferForm({ ...offerForm, subline: event.target.value })} placeholder="e.g. Free pickup in Westlands" maxLength={200} />
                        </label>
                        <label className="g-label">
                          <span>Offer badge (top right — only real offers)</span>
                          <input className="g-input" value={offerForm.offer} onChange={(event) => setOfferForm({ ...offerForm, offer: event.target.value })} placeholder="e.g. 20% off this week" maxLength={80} />
                        </label>
                        <label className="g-label">
                          <span>Small badge (optional alt)</span>
                          <input className="g-input" value={offerForm.badge} onChange={(event) => setOfferForm({ ...offerForm, badge: event.target.value })} placeholder="e.g. New opening" maxLength={80} />
                        </label>
                        <label className="g-label">
                          <span>Call to action</span>
                          <input className="g-input" value={offerForm.cta} onChange={(event) => setOfferForm({ ...offerForm, cta: event.target.value })} placeholder="Book now" maxLength={80} />
                        </label>
                        <label className="g-label">
                          <span>Theme</span>
                          <select className="g-select" value={offerForm.theme} onChange={(event) => setOfferForm({ ...offerForm, theme: event.target.value })}>
                            {(mediaStudio?.offerThemes ?? []).map((theme) => <option key={theme.key} value={theme.key}>{theme.label}</option>)}
                          </select>
                        </label>
                      </div>
                      <div className="col" style={{ gap: 4 }}>
                        <span className="small muted">Formats</span>
                        <div className="g-row">
                          {(mediaStudio?.offerFormats ?? []).map((format) => (
                            <label key={format.key} className="g-row" style={{ gap: 5 }}>
                              <input
                                type="checkbox"
                                checked={offerForm.formats.includes(format.key)}
                                onChange={(event) => setOfferForm({
                                  ...offerForm,
                                  formats: event.target.checked ? [...offerForm.formats, format.key] : offerForm.formats.filter((key) => key !== format.key),
                                })}
                              />
                              <span className="small">{format.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div className="g-row">
                        <button className="primary" type="submit" disabled={!live || mediaBusy === "offercards" || !offerForm.assetId || !offerForm.headline.trim()}>
                          {mediaBusy === "offercards" ? "Designing cards..." : "Create offer cards (free)"}
                        </button>
                        <span className="small muted">No model call, no cost. Saved to shared library.</span>
                      </div>
                    </form>
                    <div className="card col" style={{ gap: 10 }}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                        <span className="kicker">Cards</span>
                        <button className="ghost" type="button" onClick={() => setMediaTab("library")} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Library</button>
                      </div>
                      {offerResults.length === 0 && <span className="small muted">No offer cards yet. Pick a photo, write your real offer, and create cards for free.</span>}
                      <div className="g-grid-2">
                        {offerResults.map((asset) => (
                          <div key={asset.id} className="g-card" style={{ gap: 6 }}>
                            <img className="media-preview" src={asset.url} alt={asset.alt || asset.description || asset.filename} loading="lazy" />
                            <span className="small muted">{asset.filename}</span>
                            <span className="g-row">
                              <a className="palette-btn" href={asset.url} target="_blank" rel="noreferrer">Open</a>
                              <button className="palette-btn" type="button" onClick={() => mediaCopy(asset.url, "Card URL")}>Copy URL</button>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {mediaTab === "arrival" && (
                  <div className="col" style={{ gap: 12 }}>
                    <div className="notice">
                      <span>
                        Borrowing the route-first storytelling of Google Earth/Street View arrival videos and real-estate walkthroughs: enter the business location + a starting landmark + real entrance/interior photos. Desk geocodes and routes with free OpenStreetMap/OSRM data (attributed) and builds an animated <b>How to find us</b> page. Nothing about the address or photos is invented; if routing fails, directions still open in Google Maps. Use the generated shot prompts with any video model in the Generate tab to create AI clips from your real photos.
                      </span>
                    </div>
                    <div className="fd-split">
                      <form className="card col" style={{ gap: 10 }} onSubmit={(event) => void onBuildArrival(event)}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="kicker">{arrivalEditingId ? "Edit arrival page" : "New arrival page"}</span>
                            <b className="small">From the nearest landmark to your door, then inside.</b>
                          </div>
                          {arrivalEditingId && (
                            <button className="ghost" type="button" onClick={resetArrivalForm} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>New page</button>
                          )}
                        </div>
                        <div className="g-grid-2">
                          <label className="g-label">
                            <span>Business name</span>
                            <input className="g-input" value={arrivalForm.businessName} onChange={(event) => setArrivalForm({ ...arrivalForm, businessName: event.target.value })} placeholder="e.g. Tidy Touch Salon" />
                          </label>
                          <label className="g-label">
                            <span>Tagline / short welcome</span>
                            <input className="g-input" value={arrivalForm.tagline} onChange={(event) => setArrivalForm({ ...arrivalForm, tagline: event.target.value })} placeholder="Calm hair care in Westlands" />
                          </label>
                          <label className="g-label" style={{ gridColumn: "1 / -1" }}>
                            <span>Business address / place name * (shown on page + maps fallback)</span>
                            <input className="g-input" value={arrivalForm.address} onChange={(event) => setArrivalForm({ ...arrivalForm, address: event.target.value })} placeholder="e.g. Mpaka Road, Westlands, Nairobi" />
                          </label>
                          <label className="g-label">
                            <span>Destination search override (optional)</span>
                            <input className="g-input" value={arrivalForm.destinationQuery} onChange={(event) => setArrivalForm({ ...arrivalForm, destinationQuery: event.target.value })} placeholder="Defaults to the address above" />
                          </label>
                          <label className="g-label">
                            <span>Starting landmark / junction (for route animation)</span>
                            <input className="g-input" value={arrivalForm.originQuery} onChange={(event) => setArrivalForm({ ...arrivalForm, originQuery: event.target.value })} placeholder="e.g. Westlands Roundabout, Nairobi" />
                          </label>
                          <label className="g-label">
                            <span>Phone</span>
                            <input className="g-input" value={arrivalForm.phone} onChange={(event) => setArrivalForm({ ...arrivalForm, phone: event.target.value })} placeholder="+254..." />
                          </label>
                          <label className="g-label">
                            <span>WhatsApp</span>
                            <input className="g-input" value={arrivalForm.whatsapp} onChange={(event) => setArrivalForm({ ...arrivalForm, whatsapp: event.target.value })} placeholder="+254..." />
                          </label>
                          <label className="g-label">
                            <span>Email</span>
                            <input className="g-input" value={arrivalForm.email} onChange={(event) => setArrivalForm({ ...arrivalForm, email: event.target.value })} placeholder="hello@business.co.ke" />
                          </label>
                          <label className="g-label">
                            <span>Booking / order link (https)</span>
                            <input className="g-input" value={arrivalForm.bookingUrl} onChange={(event) => setArrivalForm({ ...arrivalForm, bookingUrl: event.target.value })} placeholder="https://..." />
                          </label>
                          <label className="g-label" style={{ gridColumn: "1 / -1" }}>
                            <span>Custom map link override (optional — defaults to Google Maps directions)</span>
                            <input className="g-input" value={arrivalForm.mapUrl} onChange={(event) => setArrivalForm({ ...arrivalForm, mapUrl: event.target.value })} placeholder="https://maps.google.com/..." />
                          </label>
                        </div>
                        <div className="col" style={{ gap: 5 }}>
                          <span className="small muted">Entrance photo or short clip (shown as “The real entrance”)</span>
                          <MediaPicker assets={assets} selected={arrivalForm.entranceAssetId ? [arrivalForm.entranceAssetId] : []} onChange={(ids) => setArrivalForm({ ...arrivalForm, entranceAssetId: ids[0] ?? "" })} multiple={false} limit={18} />
                        </div>
                        <div className="col" style={{ gap: 5 }}>
                          <span className="small muted">Interior photos (up to 6 — click to select)</span>
                          <MediaPicker assets={assets.filter((asset) => asset.id !== arrivalForm.entranceAssetId)} selected={arrivalForm.interiorAssetIds} onChange={(ids) => setArrivalForm({ ...arrivalForm, interiorAssetIds: ids.slice(0, 6) })} limit={18} imagesOnly />
                        </div>
                        <div className="g-grid-2">
                          <div className="col" style={{ gap: 5 }}>
                            <span className="small muted">Logo (optional)</span>
                            <MediaPicker assets={assets.filter((asset) => asset.id !== arrivalForm.entranceAssetId && !arrivalForm.interiorAssetIds.includes(asset.id))} selected={arrivalForm.logoAssetId ? [arrivalForm.logoAssetId] : []} onChange={(ids) => setArrivalForm({ ...arrivalForm, logoAssetId: ids[0] ?? "" })} multiple={false} imagesOnly limit={6} />
                          </div>
                          <label className="g-label">
                            <span>Optional arrival film clip (MP4/WebM from generate job)</span>
                            <select className="g-select" value={arrivalForm.videoAssetId} onChange={(event) => setArrivalForm({ ...arrivalForm, videoAssetId: event.target.value })}>
                              <option value="">No clip</option>
                              {assets.filter((asset) => asset.mediaKind === "video").map((asset) => <option key={asset.id} value={asset.id}>{asset.filename}</option>)}
                            </select>
                          </label>
                        </div>
                        <div className="g-row">
                          <button className="primary" type="submit" disabled={!live || mediaBusy === "arrival" || (!arrivalForm.address.trim() && !arrivalForm.destinationQuery.trim())}>
                            {mediaBusy === "arrival" ? "Building page & routing..." : arrivalEditingId ? "Update arrival page" : "Build arrival page"}
                          </button>
                          <span className="small muted">Geocoding/routing uses free OpenStreetMap services and may take a few seconds.</span>
                        </div>
                        <details>
                          <summary className="small muted">Free vs AI arrival video — how to use this</summary>
                          <div className="col" style={{ gap: 6, marginTop: 8 }}>
                            <span className="small muted">The shareable /visit link is a self-contained animated route + real photo tour you can post now. For AI video: open the shot prompts on the right, go to <b>Image &amp; video</b>, choose a video provider (BYOK), attach that shot&apos;s source photo and paste the prompt (mode: Photo → cinematic video). Assemble the clips in your editor. Never fake the street or signage — use real photos as reference.</span>
                          </div>
                        </details>
                      </form>

                      <div className="col" style={{ gap: 10 }}>
                        {arrivalResult && (
                          <div className="card col" style={{ gap: 8 }}>
                            <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <span className="kicker">Shareable arrival page</span>
                              <Pill tone={arrivalResult.arrival.route?.status === "ok" ? "good" : "warn"}>{arrivalResult.arrival.route?.status === "ok" ? "Route ready" : "Address only"}</Pill>
                            </div>
                            <div className="g-row">
                              <input className="g-input" style={{ flex: 1, minWidth: 190 }} readOnly value={arrivalPublic} aria-label="Arrival page URL" />
                              <button className="ghost" type="button" onClick={() => mediaCopy(arrivalPublic, "Arrival link")}>Copy link</button>
                              <a className="palette-btn" href={arrivalPublic} target="_blank" rel="noreferrer">Open page</a>
                            </div>
                            {arrivalMaps && <a className="small" href={arrivalMaps} target="_blank" rel="noreferrer">Open directions in Google Maps</a>}
                            {arrivalResult.arrival.route?.status === "ok" ? (
                              <div className="col" style={{ gap: 4 }}>
                                <span className="small"><b>{arrivalResult.arrival.route.distanceMeters >= 1000 ? `${(arrivalResult.arrival.route.distanceMeters / 1000).toFixed(1)} km` : `${arrivalResult.arrival.route.distanceMeters} m`}</b> · about {Math.max(1, Math.round(arrivalResult.arrival.route.durationSeconds / 60))} min drive · from {arrivalResult.arrival.origin?.label ?? arrivalResult.arrival.originQuery}</span>
                                <ol className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
                                  {arrivalResult.arrival.route.steps.slice(0, 8).map((step, index) => <li key={index}>{step.instruction}</li>)}
                                </ol>
                                <span className="small muted">{arrivalResult.arrival.route.attribution}</span>
                              </div>
                            ) : (
                              <span className="small" style={{ color: "#ffb340" }}>Route preview unavailable{arrivalResult.arrival.routeError ? ` (${arrivalResult.arrival.routeError})` : ""}. Add a starting landmark or retry; visitors still get the address + Google Maps directions.</span>
                            )}
                            {arrivalResult.note && <span className="small muted">{arrivalResult.note}</span>}
                          </div>
                        )}

                        {arrivalStoryboard && (
                          <div className="card col" style={{ gap: 8 }}>
                            <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <div className="col" style={{ gap: 1 }}>
                                <span className="kicker">AI video storyboard</span>
                                <span className="small muted">{arrivalStoryboard.totalSeconds}s · {arrivalStoryboard.aspectRatio} · {arrivalStoryboard.routeSummary}</span>
                              </div>
                              <button
                                className="ghost"
                                type="button"
                                onClick={() => mediaCopy(arrivalStoryboard.shots.map((shot) => `# ${shot.title} (${shot.durationSeconds}s)\nSource: ${shot.sourceAssetId ?? "text only"}\nOn-screen: ${shot.onScreenText}\nPrompt: ${shot.prompt}`).join("\n\n"), "Storyboard prompts")}
                                style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}
                              >
                                Copy all prompts
                              </button>
                            </div>
                            {arrivalStoryboard.shots.map((shot) => (
                              <div key={shot.id} className="g-card" style={{ gap: 4 }}>
                                <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                                  <b className="small">{shot.title} <span className="small muted">· {shot.durationSeconds}s</span></b>
                                  <span className="small muted">{shot.sourceAssetId ? "needs source photo" : "text only"}</span>
                                </div>
                                <span className="small muted">{shot.camera}{shot.onScreenText ? ` · on-screen: ${shot.onScreenText}` : ""}</span>
                                <span className="small">{shot.prompt}</span>
                                <button className="ghost" type="button" onClick={() => mediaCopy(shot.prompt, `${shot.title} prompt`)} style={{ alignSelf: "flex-start", minHeight: 26, padding: "2px 8px", fontSize: 11 }}>Copy prompt</button>
                              </div>
                            ))}
                            <span className="small muted">{arrivalStoryboard.workflowNote}</span>
                          </div>
                        )}

                        <div className="card col" style={{ gap: 8 }}>
                          <span className="kicker">Saved arrival pages ({arrivals.length})</span>
                          {arrivals.length === 0 && <span className="small muted">No arrival pages yet. Create one on the left.</span>}
                          {arrivals.map((project) => (
                            <div key={project.id} className="g-card" style={{ gap: 6 }}>
                              <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 6, flexWrap: "wrap" }}>
                                <div className="col" style={{ gap: 1 }}>
                                  <b className="small">{project.businessName}</b>
                                  <span className="small muted">{project.address || "No address"}{project.originQuery ? ` · from ${project.originQuery}` : ""}</span>
                                </div>
                                <Pill tone={project.route?.status === "ok" ? "good" : "warn"}>{project.route?.status === "ok" ? "routed" : "address only"}</Pill>
                              </div>
                              {project.publicUrl && (
                                <div className="g-row">
                                  <a className="palette-btn" href={project.publicUrl} target="_blank" rel="noreferrer">Open page</a>
                                  <button className="palette-btn" type="button" onClick={() => mediaCopy(project.publicUrl!, "Arrival link")}>Copy link</button>
                                </div>
                              )}
                              <div className="g-row">
                                <button className="ghost" type="button" onClick={() => onEditArrival(project)} style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}>Edit</button>
                                <button className="ghost" type="button" disabled={!live || mediaBusy === `arrival-route:${project.id}`} onClick={() => void onRecomputeArrival(project)} style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}>
                                  {mediaBusy === `arrival-route:${project.id}` ? "Routing..." : "Recompute route"}
                                </button>
                                <button className="ghost" type="button" disabled={!live || mediaBusy === `arrival-del:${project.id}`} onClick={() => void onDeleteArrival(project)} style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}>Delete</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {mediaTab === "library" && (
                  <div className="col" style={{ gap: 10 }}>
                    <div className="card col" style={{ gap: 8 }}>
                      <div className="col" style={{ gap: 2 }}>
                        <span className="kicker">Upload source photos &amp; short video</span>
                        <b>Real pictures of your product, place, entrance and interior power generation, offer cards and arrival pages.</b>
                        <span className="small muted">Images are optimised to WebP (max 1600px); video accepts MP4/WebM up to 8MB. Add a description so AI drafts and pages can caption them accurately.</span>
                      </div>
                      <div className="g-row g-row--end">
                        <label className="g-label" style={{ flex: 1, minWidth: 220 }}>
                          <span>Description (optional)</span>
                          <input className="g-input" value={mediaUploadDesc} onChange={(event) => setMediaUploadDesc(event.target.value)} placeholder="e.g. Front entrance on Mpaka Road / coffee bag label" />
                        </label>
                        <label className="ghost" style={{ display: "inline-flex", alignItems: "center", padding: "8px 12px", borderRadius: 10, border: "1px solid var(--border)", cursor: !live || mediaBusy === "upload" ? "not-allowed" : "pointer", fontSize: 12, opacity: !live || mediaBusy === "upload" ? 0.55 : 1 }}>
                          {mediaBusy === "upload" ? "Uploading..." : "Upload image / video"}
                          <input type="file" accept="image/png,image/jpeg,image/webp,image/avif,video/mp4,video/webm" multiple disabled={!live || mediaBusy === "upload"} onChange={(event) => void onUploadMediaAssets(event)} style={{ display: "none" }} />
                        </label>
                      </div>
                    </div>
                    <div className="card col" style={{ gap: 10 }}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span className="kicker">Workspace media library ({assets.length})</span>
                        <span className="small muted">Generated &amp; offer card assets are also available in Concept Studio and Social Studio.</span>
                      </div>
                      {assets.length === 0 && <span className="small muted">No media yet. Upload a product photo or entrance picture to get started.</span>}
                      <div className="media-grid">
                        {assets.map((asset) => (
                          <div key={asset.id} className="g-card" style={{ gap: 6, padding: 8 }}>
                            <a href={asset.url} target="_blank" rel="noreferrer" style={{ display: "block", borderRadius: 10, overflow: "hidden", background: "#000" }}>
                              {asset.mediaKind === "video" ? (
                                <video className="media-thumb" src={asset.url} muted loop playsInline preload="metadata" style={{ height: 110 }} />
                              ) : (
                                <img className="media-thumb" src={asset.url} alt={asset.alt || asset.description || asset.filename} loading="lazy" style={{ height: 110 }} />
                              )}
                            </a>
                            <b className="small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={asset.filename}>{asset.filename}</b>
                            <span className="small muted">{asset.library} · {asset.mediaKind}{asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ""}</span>
                            {asset.description && <span className="small muted" title={asset.description} style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{asset.description}</span>}
                            <div className="g-row">
                              <button className="palette-btn" type="button" onClick={() => mediaCopy(asset.url, "Media URL")}>Copy URL</button>
                              <button className="palette-btn" type="button" disabled={!live || mediaBusy === `asset:${asset.id}`} onClick={() => void onDeleteMediaAsset(asset)}>Delete</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {mediaTab === "providers" && (
                  <div className="col" style={{ gap: 12 }}>
                    <div className="notice">
                      <span>
                        Bring your own image/video model keys (BYOK). Keys are sealed with AES-256-GCM server-side and never returned or logged. Usage is billed by each provider to your own account — Desk never stores card details and never charges you for generation. Free tools (offer cards, arrival pages) work with no keys.
                      </span>
                    </div>
                    <div className="g-grid-2">
                      {providers.map((provider) => (
                        <div key={provider.provider} className="g-card">
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                            <div className="col" style={{ gap: 2 }}>
                              <b>{provider.label}</b>
                              <span className="g-row">
                                {provider.capabilities.map((capability) => <Pill key={capability} tone="neutral">{capability}</Pill>)}
                                <Pill tone={provider.connected ? "good" : "neutral"}>{provider.connected ? "Connected" : "Not connected"}</Pill>
                              </span>
                            </div>
                            {provider.connected && (
                              <button className="ghost" type="button" disabled={!live || mediaBusy === `provider-del:${provider.provider}`} onClick={() => void onDeleteMediaProvider(provider.provider, provider.label)} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>
                                Remove key
                              </button>
                            )}
                          </div>
                          <span className="small muted">{provider.notes}</span>
                          {provider.connected && (
                            <span className="small muted">Model: {provider.modelId || provider.defaultModel || "(per request)"}{provider.baseUrl ? ` · ${provider.baseUrl}` : ""}</span>
                          )}
                          <span className="small muted">Key hint: {provider.keyHint} · Model hint: {provider.modelHint}</span>
                        </div>
                      ))}
                    </div>
                    <form className="card col" style={{ gap: 10 }} onSubmit={(event) => void onSaveMediaProvider(event)}>
                      <div className="col" style={{ gap: 2 }}>
                        <span className="kicker">Add or replace a media key</span>
                        <b>Owner / admin only</b>
                      </div>
                      <div className="g-grid-2">
                        <label className="g-label">
                          <span>Provider</span>
                          <select
                            className="g-select"
                            value={mediaProviderForm.provider}
                            onChange={(event) => {
                              const provider = event.target.value;
                              const def = providers.find((item) => item.provider === provider);
                              setMediaProviderForm({ ...mediaProviderForm, provider, modelId: def?.defaultModel ?? "", baseUrl: "" });
                            }}
                          >
                            {providers.map((provider) => <option key={provider.provider} value={provider.provider}>{provider.label}</option>)}
                          </select>
                        </label>
                        <label className="g-label">
                          <span>Default / model id{["fal", "replicate"].includes(mediaProviderForm.provider) ? " (required)" : " (optional)"}</span>
                          <input className="g-input" value={mediaProviderForm.modelId} onChange={(event) => setMediaProviderForm({ ...mediaProviderForm, modelId: event.target.value })} placeholder={providers.find((p) => p.provider === mediaProviderForm.provider)?.modelHint ?? ""} />
                        </label>
                        {mediaProviderForm.provider === "openai" && (
                          <label className="g-label" style={{ gridColumn: "1 / -1" }}>
                            <span>Base URL (optional — leave blank for https://api.openai.com/v1)</span>
                            <input className="g-input" value={mediaProviderForm.baseUrl} onChange={(event) => setMediaProviderForm({ ...mediaProviderForm, baseUrl: event.target.value })} placeholder="https://api.openai.com/v1" />
                          </label>
                        )}
                        <label className="g-label" style={{ gridColumn: "1 / -1" }}>
                          <span>API key (stored encrypted, never shown again)</span>
                          <input className="g-input" type="password" value={mediaProviderForm.secret} onChange={(event) => setMediaProviderForm({ ...mediaProviderForm, secret: event.target.value })} placeholder={providers.find((p) => p.provider === mediaProviderForm.provider)?.keyHint ?? "Paste key"} autoComplete="off" />
                        </label>
                      </div>
                      <div className="g-row">
                        <button className="primary" type="submit" disabled={!live || mediaBusy === "provider-save" || !mediaProviderForm.secret.trim()}>
                          {mediaBusy === "provider-save" ? "Sealing..." : "Save media key"}
                        </button>
                        <span className="small muted">You can override the model id per generation request in the Generate tab.</span>
                      </div>
                    </form>
                  </div>
                )}
              </section>
            );
          })()}

          {screen === "memory" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Memory</span>
                  <h2>What the agents may say.</h2>
                </div>
                <span className="small muted">{facts?.length ?? 0} facts</span>
              </div>

              <div className="card col">
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <span className="kicker">Daily check-in</span>
                  <button className="primary" type="button" onClick={onRunHeartbeat} disabled={memoryBusy}>
                    {memoryBusy ? "Checking…" : "Run check-in"}
                  </button>
                </div>
                <span className="fd-note">Deterministic: counts come from the database, not a model.</span>
                {notes?.[0] ? (
                  <pre style={{ whiteSpace: "pre-wrap", margin: 0, font: "inherit" }}>{notes[0].body}</pre>
                ) : (
                  <span className="small muted">No note yet. Run a check-in.</span>
                )}
              </div>

              <div className="card col" style={{ gap: 8 }}>
                <span className="kicker">Search memory · hybrid retrieval</span>
                <form className="row" style={{ gap: 8, flexWrap: "wrap" }} onSubmit={onSearchMemory}>
                  <input
                    value={memoryQuery}
                    onChange={(event) => setMemoryQuery(event.target.value)}
                    placeholder="e.g. dentist Westlands, pricing rules, warm tone, payment terms"
                    style={{ flex: "1 1 260px", padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                  />
                  <button className="primary" type="submit" disabled={!live || memorySearching || !memoryQuery.trim()}>
                    {memorySearching ? "Searching." : "Search memory"}
                  </button>
                </form>
                <span className="small muted">65% hashed-embedding cosine + 35% lexical overlap across workspace facts, daily notes and lead dossiers. Tenant-scoped; no external embedding API.</span>
                {memoryResults && (
                  <div className="col" style={{ gap: 6 }}>
                    {memoryIndexed && (
                      <span className="small muted">Indexed {memoryIndexed.total} items · {memoryIndexed.facts} facts · {memoryIndexed.notes} notes · {memoryIndexed.leads} leads</span>
                    )}
                    {memoryResults.length === 0 && <span className="small muted">No memory matches for that query.</span>}
                    {memoryResults.map((result) => (
                      <div key={`${result.kind}-${result.id}`} className="fd-thread">
                        <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                          <b className="small">{result.title}</b>
                          <span className="row" style={{ gap: 5 }}>
                            <Pill tone="info">{result.kind}</Pill>
                            <Pill tone="neutral">score {result.score.toFixed(2)}</Pill>
                          </span>
                        </div>
                        <span className="small muted">{result.text.length > 280 ? `${result.text.slice(0, 280)}…` : result.text}</span>
                        {result.matchedTerms.length > 0 && (
                          <span className="small muted">Matched: {result.matchedTerms.join(", ")}</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="memory-layout">
              <div className="card col">
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <span className="kicker">Company facts</span>
                  <button className="primary" type="button" onClick={onSeedMemory} disabled={memoryBusy}>
                    {memoryBusy ? "Loading…" : "Load MEDYSPACE defaults"}
                  </button>
                </div>
                <span className="fd-note">
                  Idempotent: pressing it again updates the canonical rows instead of duplicating them.
                </span>
                {(!facts || facts.length === 0) && (
                  <div className="empty">
                    No facts yet. Load the MEDYSPACE defaults, or add the first fact on the right.
                  </div>
                )}
                {["fact", "proof", "rule", "voice"].map((kind) => {
                  const rows = (facts ?? []).filter((fact) => fact.kind === kind);
                  if (rows.length === 0) return null;
                  return (
                    <div className="col" key={kind} style={{ gap: 8, marginTop: 12 }}>
                      <span className="kicker">{kind}</span>
                      {rows.map((fact) => (
                        <div className="fd-thread" key={fact.id}>
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                            <b className="small">{fact.title}</b>
                            <button className="ghost" type="button" onClick={() => onDeleteFact(fact.id)}>
                              Remove
                            </button>
                          </div>
                          <span className="small muted">{fact.body}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>

              <div className="card col">
                <span className="kicker">Add a fact</span>
                <form className="col" style={{ gap: 8 }} onSubmit={onCreateFact}>
                  <select
                    value={factKind}
                    onChange={(event) => setFactKind(event.target.value)}
                    style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                  >
                    <option value="fact">Fact</option>
                    <option value="proof">Proof</option>
                    <option value="rule">Rule</option>
                    <option value="voice">Voice</option>
                  </select>
                  <input
                    placeholder="Title"
                    value={factTitle}
                    onChange={(event) => setFactTitle(event.target.value)}
                    style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                  />
                  <textarea
                    rows={3}
                    placeholder="What is true, in one short paragraph"
                    value={factBody}
                    onChange={(event) => setFactBody(event.target.value)}
                    style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", font: "inherit" }}
                  />
                  <button className="primary" type="submit" disabled={!factTitle.trim() || !factBody.trim()}>
                    Save fact
                  </button>
                </form>
              </div>
              </div>
            </section>
          )}

          {screen === "campaigns" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Campaigns &amp; analytics</span>
                  <h2>What is reaching people — and what is landing.</h2>
                </div>
                <div className="actions">
                  <button className="primary" type="button" onClick={() => setScreen("candidates")}>Find prospects</button>
                </div>
              </div>

              {!analytics && (
                <div className="card"><div className="empty">Sign in to load campaign analytics.</div></div>
              )}

              {analytics && (
                <>
                  <div className="fd-grid">
                    <div className="card stat"><span className="label">Leads</span><span className="value">{analytics.leads.total}</span><span className="small muted">{analytics.leads.contacted} contacted</span></div>
                    <div className="card stat"><span className="label">Sent</span><span className="value">{analytics.drafts.sent}</span><span className="small muted">{analytics.drafts.autoSent} auto-sent</span></div>
                    <div className="card stat"><span className="label">Delivered</span><span className="value">{analytics.rates.deliveryRatePct}%</span><span className="small muted">{analytics.drafts.delivered} delivered</span></div>
                    <div className="card stat"><span className="label">Replies</span><span className="value">{analytics.leads.replied}</span><span className="small muted">{analytics.rates.replyRatePct}% of sent</span></div>
                    <div className="card stat"><span className="label">Meetings</span><span className="value">{analytics.leads.meetings}</span><span className="small muted">{analytics.rates.positiveReplyRatePct}% of sent</span></div>
                    <div className="card stat"><span className="label">Reply → meeting</span><span className="value">{analytics.conversion?.replyToMeetingPct ?? analytics.rates.meetingRatePct}%</span><span className="small muted">{analytics.leads.meetings} of {analytics.leads.replied} replies</span></div>
                    <div className="card stat"><span className="label">Bounced</span><span className="value">{analytics.rates.bounceRatePct}%</span><span className="small muted">{analytics.drafts.bounced} of {analytics.drafts.sent}</span></div>
                  </div>

                  <div className="fd-split">
                    <div className="card col" style={{ gap: 10 }}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                        <div className="col" style={{ gap: 3 }}>
                          <span className="kicker">Deliverability</span>
                          <b>{analytics.deliverability.label}</b>
                        </div>
                        <Pill tone={analytics.deliverability.status === "healthy" ? "good" : analytics.deliverability.status === "watch" ? "warn" : analytics.deliverability.status === "critical" ? "warn" : "neutral"}>
                          {analytics.deliverability.status.replace("_", " ")}
                        </Pill>
                      </div>
                      <span className="small muted">{analytics.deliverability.recommendation}</span>
                      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                        <Pill tone="neutral">Approval rate {analytics.rates.approvalRatePct}%</Pill>
                        <Pill tone="neutral">Contact → reply {analytics.conversion?.contactToReplyPct ?? 0}%</Pill>
                        <Pill tone="neutral">Reply → meeting {analytics.conversion?.replyToMeetingPct ?? analytics.rates.meetingRatePct}%</Pill>
                        <Pill tone="neutral">Meeting → won {analytics.conversion?.meetingToWonPct ?? 0}%</Pill>
                        <Pill tone="neutral">Reply → won {analytics.conversion?.replyToWonPct ?? 0}%</Pill>
                        <Pill tone="neutral">Pending {analytics.drafts.pending}</Pill>
                        <Pill tone="neutral">Delayed {analytics.drafts.delayed}</Pill>
                        <Pill tone="neutral">Failed {analytics.drafts.failed}</Pill>
                      </div>
                      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                        <Pill tone="neutral">Median first reply: {analytics.velocity?.medianHoursToFirstReply != null ? `${analytics.velocity.medianHoursToFirstReply}h` : "—"}</Pill>
                        <Pill tone="neutral">Median meeting: {analytics.velocity?.medianDaysToMeeting != null ? `${analytics.velocity.medianDaysToMeeting}d` : "—"}</Pill>
                        <Pill tone="neutral">Median won: {analytics.velocity?.medianDaysToWon != null ? `${analytics.velocity.medianDaysToWon}d` : "—"}</Pill>
                      </div>
                      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                        <button className="ghost" type="button" onClick={() => setScreen("settings")}>Sending settings</button>
                        <button className="ghost" type="button" onClick={() => setScreen("approvals")}>Review drafts</button>
                      </div>
                    </div>

                    <div className="card col" style={{ gap: 8 }}>
                      <span className="kicker">Last 14 days</span>
                      <div className="analytics-bars">
                        {analytics.daily.map((day) => {
                          const max = Math.max(1, ...analytics.daily.map((d) => d.sent));
                          return (
                            <div className="analytics-day" key={day.date} title={`${day.date}: ${day.sent} sent · ${day.delivered} delivered · ${day.bounced} bounced`}>
                              <span className="analytics-bar"><i style={{ height: `${Math.max(4, Math.round((day.sent / max) * 100))}%` }} /></span>
                              <span>{day.date.slice(8)}</span>
                            </div>
                          );
                        })}
                      </div>
                      <span className="small muted">Daily new + follow-up sends. Bounce count included in tooltip.</span>
                    </div>
                  </div>

                  <div className="card col" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <div className="col" style={{ gap: 2 }}>
                        <span className="kicker">Draft mix</span>
                        <b>New outreach · follow-ups · replies</b>
                      </div>
                      <Pill tone="neutral">{analytics.inbox.needsReply} thread{analytics.inbox.needsReply === 1 ? "" : "s"} need reply</Pill>
                    </div>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      <Pill tone="info">New {analytics.drafts.byKind.new}</Pill>
                      <Pill tone="neutral">Follow-ups {analytics.drafts.byKind.follow_up}</Pill>
                      <Pill tone="good">Replies {analytics.drafts.byKind.reply}</Pill>
                      <Pill tone="neutral">Rejected {analytics.drafts.rejected}</Pill>
                      {Object.entries(analytics.drafts.byChannel ?? {}).map(([channel, count]) => (
                        <Pill key={channel} tone="neutral">{channelLabel(channel)} {count}</Pill>
                      ))}
                    </div>
                    {analytics.replyIntents && analytics.replyIntents.total > 0 && (
                      <div className="col" style={{ gap: 5 }}>
                        <span className="small muted">Reply intent mix ({analytics.replyIntents.total} human replies; automated replies excluded)</span>
                        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                          <Pill tone="good">Positive {analytics.replyIntents.positive}</Pill>
                          <Pill tone="info">Questions {analytics.replyIntents.question}</Pill>
                          <Pill tone="good">Commit {analytics.replyIntents.commit}</Pill>
                          <Pill tone="neutral">Later {analytics.replyIntents.later}</Pill>
                          <Pill tone="warn">Not interested {analytics.replyIntents.not_interested}</Pill>
                          <Pill tone="warn">Opt-out {analytics.replyIntents.opt_out}</Pill>
                          <Pill tone="warn">Escalated {analytics.replyIntents.escalate}</Pill>
                          <Pill tone="neutral">Neutral {analytics.replyIntents.neutral}</Pill>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

              <div className="card col">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div className="col" style={{ gap: 2 }}>
                    <b>Outreach sequence</b>
                    <span className="small muted">Follow-ups 3, 7 and 14 days after the previous send; replies interrupt the sequence.</span>
                  </div>
                  <Pill tone="good">Active</Pill>
                </div>
                <div className="fd-sequence">
                  {SEQUENCE.map((step) => (
                    <div className="fd-step" key={step.day}>
                      <span className="fd-step__day">{step.day}</span>
                      <div className="col" style={{ gap: 2 }}>
                        <b>{step.title}</b>
                        <span className="small muted">{step.channel}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {screen === "approvals" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Approvals</span>
                  <h2>Every message, one clear step at a time.</h2>
                </div>
              </div>

              <div className="approval-summary">
                <button type="button" className={`summary-tile${draftFilter === "pending" ? " on" : ""}`} onClick={() => setDraftFilter("pending")}>
                  <span className="summary-label">Needs approval</span>
                  <span className="summary-value">{needsApprovalCount}</span>
                  <span className="summary-hint">Not sent yet</span>
                </button>
                <button type="button" className={`summary-tile${draftFilter === "approved" ? " on" : ""}`} onClick={() => setDraftFilter("approved")}>
                  <span className="summary-label">Approved · not sent</span>
                  <span className="summary-value">{approvedNotSentCount}</span>
                  <span className="summary-hint">Press Send now</span>
                </button>
                <button type="button" className={`summary-tile${draftFilter === "sent" ? " on" : ""}`} onClick={() => setDraftFilter("sent")}>
                  <span className="summary-label">Sent</span>
                  <span className="summary-value">{sentCount}</span>
                  <span className="summary-hint">Delivered updates below</span>
                </button>
              </div>

              {live && approvedNotSentCount > 0 && (
                <div className="notice notice--warn">
                  <span>{approvedNotSentCount} approved draft{approvedNotSentCount === 1 ? "" : "s"} {approvedNotSentCount === 1 ? "has" : "have"} NOT been sent yet. Open {approvedNotSentCount === 1 ? "it" : "them"} and press Send now.</span>
                </div>
              )}
              {onHoldCount > 0 && (
                <div className="notice notice--warn">
                  <span>
                    {onHoldCount} draft{onHoldCount === 1 ? " is" : "s are"} on hold because the channel is not connected or the lead has no email address. They cannot be sent.
                  </span>
                </div>
              )}

              <div className="filter-tabs" role="tablist" aria-label="Draft filters">
                {([
                  ["action", "Needs action", needsApprovalCount + approvedNotSentCount],
                  ["pending", "Pending", needsApprovalCount],
                  ["approved", "Approved", approvedNotSentCount],
                  ["sent", "Sent", sentCount],
                ] as Array<[typeof draftFilter, string, number]>).map(([value, label, count]) => (
                  <button
                    key={value}
                    type="button"
                    className={draftFilter === value ? "filter-tab on" : "filter-tab"}
                    onClick={() => setDraftFilter(value)}
                  >
                    {label} <span className="filter-count">{count}</span>
                  </button>
                ))}
                {onHoldCount > 0 && (
                  <button
                    type="button"
                    className={draftFilter === "hold" ? "filter-tab on" : "filter-tab"}
                    onClick={() => setDraftFilter("hold")}
                  >
                    On hold <span className="filter-count">{onHoldCount}</span>
                  </button>
                )}
                <button
                  type="button"
                  className={draftFilter === "all" ? "filter-tab on" : "filter-tab"}
                  onClick={() => setDraftFilter("all")}
                >
                  All <span className="filter-count">{shownDrafts.length}</span>
                </button>
              </div>

              <div className="filter-tabs filter-tabs--type" role="tablist" aria-label="Draft types: new outreach vs follow-ups">
                <button
                  type="button"
                  className={draftKindFilter === "all" ? "filter-tab on" : "filter-tab"}
                  onClick={() => setDraftKindFilter("all")}
                >
                  All types <span className="filter-count">{statusFilteredDrafts.length}</span>
                </button>
                <button
                  type="button"
                  className={draftKindFilter === "new" ? "filter-tab on" : "filter-tab"}
                  onClick={() => setDraftKindFilter("new")}
                >
                  New <span className="filter-count">{draftKindCounts.new}</span>
                </button>
                <button
                  type="button"
                  className={draftKindFilter === "follow_up" ? "filter-tab on" : "filter-tab"}
                  onClick={() => setDraftKindFilter("follow_up")}
                >
                  Follow-ups <span className="filter-count">{draftKindCounts.follow_up}</span>
                </button>
                {(draftKindCounts.reply > 0 || draftKindFilter === "reply") && (
                  <button
                    type="button"
                    className={draftKindFilter === "reply" ? "filter-tab on" : "filter-tab"}
                    onClick={() => setDraftKindFilter("reply")}
                  >
                    Replies <span className="filter-count">{draftKindCounts.reply}</span>
                  </button>
                )}
              </div>

              <div className="fd-grid fd-grid--2">
                {filteredDrafts.length === 0 && (
                  <div className="empty">
                    {draftKindFilter !== "all" && statusFilteredDrafts.length > 0
                      ? `No ${draftKindFilter === "follow_up" ? "follow-up" : draftKindFilter === "reply" ? "reply" : "new"} drafts in this view.`
                      : draftFilter === "sent"
                        ? "Nothing has been sent yet."
                        : draftFilter === "approved"
                          ? "No drafts are waiting to send."
                          : draftFilter === "hold"
                            ? "Nothing on hold."
                            : "Nothing waiting. New drafts land here before anything can send."}
                  </div>
                )}
                {filteredDrafts.map((draft) => {
                  const ctx = draftContext(draft);
                  const lead = ctx.lead;
                  const kind = draftKindOf(draft);
                  const scores = draftLeadScores(lead);
                  const editing = editingDraftId === draft.id;
                  const confirming = confirmSendDraftId === draft.id;
                  const manual = ctx.manual;
                  const manualUrl = manual ? manualChannelActionUrl(draft, lead) : null;
                  const review = draftReviews[draft.id];
                  const onHold = !ctx.actionable && draft.status !== "sent" && draft.status !== "rejected";
                  const baseState = draftState(draft);
                  const state: { label: string; tone: Tone; detail: string } = onHold
                    ? {
                        label: ctx.connected ? `Needs ${recipientFieldLabel(draft.channel)}` : `On hold · ${channelLabel(draft.channel)} not connected`,
                        tone: "warn",
                        detail: ctx.connected ? `This lead has no ${recipientFieldLabel(draft.channel)} on file.` : `${channelLabel(draft.channel)} is not connected.`,
                      }
                    : manual && draft.status === "pending"
                      ? { label: "Manual send · ready", tone: "warn", detail: `Open ${channelLabel(draft.channel)}, send it yourself, then press Mark sent.` }
                      : manual && draft.status === "approved"
                        ? { label: "Approved · send then mark sent", tone: "info", detail: "Approved for manual sending. Nothing has been sent yet." }
                        : baseState;
                  return (
                    <article className={`card col draft-card draft-card--${state.tone}`} key={draft.id}>
                      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                        <div className="col" style={{ gap: 2, minWidth: 0 }}>
                          <span className="kicker">{draftKindLabel(kind)} · {roleLabel(draft.agentId)} · {channelLabel(draft.channel)}</span>
                          <span className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                            <b>{lead?.business ?? "Draft message"}</b>
                            <span
                              className={`score-chip score-chip--${scoreTone(scores.potential)}`}
                              title="Potential — lead opportunity score (0–100), same ranking as Candidates"
                            >
                              Potential {scores.potential}
                            </span>
                            {scores.gap != null && (
                              <span
                                className={`score-chip score-chip--${scoreTone(scores.gap)}`}
                                title="Gap score (0–100) — how much measured need was found"
                              >
                                Gap {scores.gap}
                              </span>
                            )}
                          </span>
                          {lead && <span className="persona-badge" style={{ fontSize: 10, padding: "3px 8px", alignSelf: "flex-start" }}>{leadPersona(lead).label}</span>}
                          {ctx.recipient ? (
                            <span className="small muted">To {ctx.recipient} · {ctx.channel === "email" ? emailRouteLabel(ctx.recipient) : `${channelLabel(ctx.channel)} (manual send)`}</span>
                          ) : (
                            <span className="small" style={{ color: "#ffb340" }}>No {recipientFieldLabel(draft.channel)} on file</span>
                          )}
                        </div>
                        <Pill tone={state.tone}>{state.label}</Pill>
                      </div>

                      {editing ? (
                        <div className="col" style={{ gap: 8 }}>
                          <div className="copilot-box">
                            <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <span className="kicker">Copilot · rewrite this email</span>
                              <span className="small muted">Applies to the fields below — nothing sends until you save, approve and confirm (unless autopilot is enabled and eligible).</span>
                            </div>
                            <textarea
                              value={copilotInstruction}
                              onChange={(e) => setCopilotInstruction(e.target.value)}
                              rows={2}
                              placeholder="Tell the copilot what to change. e.g. 'Make it warmer and shorter. Offer a free check of how they show up on Google — but do not claim an SEO problem.'"
                              style={{ resize: "vertical" }}
                            />
                            <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                              {[
                                "Make it warmer and more human",
                                "Shorten it and sharpen the ask",
                                "Add a free homepage concept offer",
                                "Add a search visibility check offer",
                                "Make it less salesy",
                              ].map((prompt) => (
                                <button
                                  key={prompt}
                                  type="button"
                                  className="copilot-chip"
                                  onClick={() => setCopilotInstruction(prompt)}
                                >
                                  {prompt}
                                </button>
                              ))}
                              <button
                                className="primary copilot-ask"
                                type="button"
                                disabled={!live || copilotBusyId === draft.id || !copilotInstruction.trim()}
                                onClick={() => void onCopilotRevise(draft)}
                              >
                                {copilotBusyId === draft.id ? "Thinking…" : "Ask copilot"}
                              </button>
                            </div>
                          </div>
                          <input
                            value={editSubject}
                            onChange={(e) => setEditSubject(e.target.value)}
                            placeholder="Subject"
                          />
                          <textarea
                            value={editBody}
                            onChange={(e) => setEditBody(e.target.value)}
                            rows={9}
                            style={{ resize: "vertical" }}
                          />
                          <div className="row" style={{ gap: 8 }}>
                            <button className="primary" type="button" disabled={savingDraftId === draft.id} onClick={() => void onSaveDraft(draft)}>
                              {savingDraftId === draft.id ? "Saving…" : "Save changes"}
                            </button>
                            <button className="ghost" type="button" onClick={() => setEditingDraftId(null)}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <span className="draft-subject">{draft.subject ?? "(no subject)"}</span>
                          <p className="draft-body">{draft.body}</p>
                        </>
                      )}

                      {!editing && onHold && (
                        <div className="draft-state draft-state--warn">
                          {!ctx.connected
                            ? `${channelLabel(draft.channel)} is not connected yet, so this draft cannot be sent. It is on hold.`
                            : `This lead has no ${recipientFieldLabel(draft.channel)} on file yet, so this draft cannot be sent.`}
                        </div>
                      )}
                      {!editing && !onHold && !manual && draft.status === "pending" && !confirming && (
                        <div className="draft-state draft-state--warn">Not sent yet. Choose <b>Approve &amp; send</b> to deliver it now, or <b>Approve only</b> to keep it on hold.</div>
                      )}
                      {!editing && !onHold && manual && draft.status !== "sent" && draft.status !== "rejected" && (
                        <div className="draft-state draft-state--info">
                          Manual-assist channel. Copy or open {channelLabel(draft.channel)}, send the message yourself, then press <b>Mark sent</b>. Nothing sends automatically for this channel.
                        </div>
                      )}
                      {!editing && !onHold && !manual && draft.status === "pending" && confirming && (
                        <div className="draft-state draft-state--info">
                          Send this email to <b>{ctx.recipient ?? "the recipient"}</b> now? It goes out immediately and cannot be undone.
                        </div>
                      )}
                      {!editing && !onHold && !manual && draft.status === "approved" && (
                        <div className="draft-state draft-state--info">Approved - <b>not sent yet</b>. Press Send now to deliver it.</div>
                      )}
                      {!editing && draft.status === "sent" && (
                        <div className="draft-state draft-state--good">
                          {state.detail} {draft.reviewedAt ? `· ${shortDate(draft.reviewedAt)}` : ""}
                        </div>
                      )}

                      {onHold ? (
                        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                          <span className="small muted">No send action is available until this draft has a connected channel and a recipient.</span>
                        </div>
                      ) : manual ? (
                        <div className="col" style={{ gap: 8 }}>
                          {draft.status !== "sent" && draft.status !== "rejected" && !editing && (
                            <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                              {manualUrl && (
                                <a className="primary" href={manualUrl} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>
                                  Open {channelLabel(draft.channel)}
                                </a>
                              )}
                              <button
                                className="ghost"
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(`${draft.subject ? `${draft.subject}\n\n` : ""}${draft.body}`);
                                  setNotice(`Copied the ${channelLabel(draft.channel)} message for ${lead?.business ?? "the lead"}.`);
                                }}
                              >
                                Copy message
                              </button>
                              <button
                                className="primary"
                                type="button"
                                disabled={!live || manualSendingDraftId === draft.id}
                                onClick={() => void onMarkDraftSent(draft)}
                              >
                                {manualSendingDraftId === draft.id ? "Marking sent." : "Mark sent"}
                              </button>
                            </div>
                          )}
                          {draft.status === "sent" && <span className="small muted">Sent manually on {channelLabel(draft.channel)} and logged in the conversation.</span>}
                        </div>
                      ) : confirming && draft.status === "pending" && !editing ? (
                        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                          <button
                            className="primary send-now"
                            type="button"
                            disabled={!live || sendingDraftId === draft.id}
                            onClick={() => void onApproveAndSend(draft)}
                          >
                            {sendingDraftId === draft.id ? "Sending." : "Confirm & send"}
                          </button>
                          <button
                            className="ghost"
                            type="button"
                            disabled={sendingDraftId === draft.id}
                            onClick={() => setConfirmSendDraftId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                          {draft.status === "pending" && (
                            <>
                              <button
                                className="primary send-now"
                                type="button"
                                disabled={!live || editing || sendingDraftId === draft.id}
                                onClick={() => setConfirmSendDraftId(draft.id)}
                              >
                                Approve &amp; send
                              </button>
                              <button
                                className="ghost"
                                type="button"
                                disabled={!live || editing || sendingDraftId === draft.id}
                                onClick={() => void onApprove(draft)}
                              >
                                Approve only
                              </button>
                            </>
                          )}
                          {draft.status === "approved" && (
                            <button
                              className="primary send-now"
                              type="button"
                              disabled={!live || editing || sendingDraftId === draft.id}
                              onClick={() => void onSend(draft)}
                            >
                              {sendingDraftId === draft.id ? "Sending." : "Send now"}
                            </button>
                          )}
                          {draft.status !== "sent" && !editing && (
                            <button
                              className="ghost"
                              type="button"
                              disabled={!live || sendingDraftId === draft.id}
                              onClick={() => void onStartEditDraft(draft)}
                            >
                              Edit message
                            </button>
                          )}
                          {draft.status === "sent" && <span className="small muted">No further action needed.</span>}
                        </div>
                      )}
                      {!editing && manual && draft.status !== "sent" && draft.status !== "rejected" && (
                        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                          <button
                            className="ghost"
                            type="button"
                            disabled={!live || sendingDraftId === draft.id}
                            onClick={() => void onStartEditDraft(draft)}
                          >
                            Edit message
                          </button>
                        </div>
                      )}
                      {!editing && draft.status !== "rejected" && (
                        <div className="col" style={{ gap: 6 }}>
                          <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                            <button
                              className="ghost"
                              type="button"
                              disabled={!live || reviewingDraftId === draft.id}
                              onClick={() => void onReviewDraft(draft)}
                              style={{ minHeight: 34, padding: "5px 10px", fontSize: 12 }}
                            >
                              {reviewingDraftId === draft.id ? "Checking QA." : review ? "Re-run QA check" : "QA check"}
                            </button>
                            {review && (
                              <Pill tone={review.ok ? "good" : "warn"}>
                                QA {review.ok ? "passed" : "blocked"} · {review.score}/100
                              </Pill>
                            )}
                          </div>
                          {review && (
                            <div className="col" style={{ gap: 3, padding: "8px 10px", borderRadius: 10, border: "1px solid rgba(127,127,127,0.18)" }}>
                              <span className="small muted">{review.summary} · {review.wordCount} words</span>
                              {review.issues.slice(0, 4).map((issue, index) => (
                                <span key={`${issue.code}-${index}`} className="small" style={{ color: issue.severity === "block" ? "#ff7a7a" : undefined }}>
                                  {issue.severity === "block" ? "Block" : issue.severity === "warn" ? "Note" : "Info"} · {issue.message}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {!editing && confirmDeleteDraftId === draft.id && (
                        <div className="draft-state draft-state--warn col" style={{ gap: 8 }}>
                          <span>Delete this draft permanently? Nothing was sent, and this cannot be undone.</span>
                          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                            <button className="primary" type="button" disabled={deletingDraftId === draft.id} onClick={() => void onDeleteDraft(draft)}>
                              {deletingDraftId === draft.id ? "Deleting..." : "Confirm delete"}
                            </button>
                            <button className="ghost" type="button" onClick={() => setConfirmDeleteDraftId(null)}>Cancel</button>
                          </div>
                        </div>
                      )}
                      {!editing && confirmDeleteDraftId !== draft.id && draft.status !== "sent" && (
                        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <button
                            className="ghost"
                            type="button"
                            disabled={!live || deletingDraftId === draft.id}
                            onClick={() => setConfirmDeleteDraftId(draft.id)}
                            style={{ minHeight: 38, padding: "6px 12px", fontSize: 12 }}
                          >
                            Delete draft
                          </button>
                          {lead && (
                            <button
                              className="ghost"
                              type="button"
                              disabled={!live || demotingLeadId === lead.id}
                              onClick={() => void onSetTarget(lead, !lead.demoted)}
                              style={{ minHeight: 38, padding: "6px 12px", fontSize: 12 }}
                            >
                              {demotingLeadId === lead.id ? "Saving..." : lead.demoted ? "Restore client target" : "Demote client"}
                            </button>
                          )}
                          {lead?.demoted && <span className="small muted">Not a target - automatic drafting and follow-ups skip this client.</span>}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
              <span className="fd-note">
                {live
                  ? autopilot?.policy.mode === "manual"
                    ? "Ranked by potential, then gap. Every draft still waits for your approval and confirmation. Nothing sends automatically."
                    : `Autopilot (${autopilot?.policy.mode === "canary" ? "canary" : "on"}) may auto-send eligible outreach, replies and due follow-ups within the policy limits. Anything escalated or over caps stays here for you; concepts are never auto-sent.`
                  : "Preview only — sign in to use the approval queue."}
              </span>
            </section>
          )}

          {screen === "concepts" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Concept Studio</span>
                  <h2>Standalone concept studio. Bespoke websites that feel like days of craft — with chat revisions and full export.</h2>
                </div>
                <span className="small muted">Standalone tool · light + dark modes · owner-approved · nothing auto-sends</span>
              </div>

              <div className="fd-split">
                <div className="card col" style={{ gap: 10 }}>
                  <span className="kicker">Standalone concept studio</span>
                  <b>Lead / candidate / custom brief → direction, memory, copy → cinematic preview → chat revision → export</b>
                  <span className="small muted">
                    Works on its own without the screen pipeline: start from a lead, a screened candidate or your own details, descriptions, photos and video. Every concept ships with engineered light and dark palettes and a toggle; the client chooses.
                  </span>
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {([["lead", "From a lead"], ["candidate", "From a candidate"], ["custom", "Custom design"]] as const).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={conceptSource === mode ? "primary" : "ghost"}
                        onClick={() => setConceptSource(mode)}
                        disabled={conceptBusy}
                        style={{ minHeight: 34, padding: "5px 12px", fontSize: 12 }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {conceptSource === "lead" && (
                    <label className="col" style={{ gap: 4 }}>
                      <span className="small muted">Lead</span>
                      <select
                        value={conceptLeadId}
                        onChange={(event) => setConceptLeadId(event.target.value)}
                        disabled={!live || conceptBusy}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      >
                        <option value="">Choose a lead.</option>
                        {[...(leads ?? [])].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).map((lead) => (
                          <option key={lead.id} value={lead.id}>
                            {lead.business} · {lead.category ?? "-"} · {lead.area ?? "-"} · {lead.stage}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {conceptSource === "candidate" && (
                    <label className="col" style={{ gap: 4 }}>
                      <span className="small muted">Screened candidate card (no need to promote to Leads first)</span>
                      <select
                        value={conceptCardId}
                        onChange={(event) => setConceptCardId(event.target.value)}
                        disabled={!live || conceptBusy}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      >
                        <option value="">Choose a candidate.</option>
                        {(reconCards ?? []).map((card) => (
                          <option key={card.id} value={card.cardId || card.id}>
                            {card.name} · {card.categoryGroup ?? "-"} · {card.area ?? "-"} · opportunity {card.scores?.opportunity ?? 0}
                          </option>
                        ))}
                      </select>
                      {!reconCards?.length && <span className="small muted">No candidates loaded yet. You can also start from custom design.</span>}
                    </label>
                  )}
                  {conceptSource === "custom" && (
                    <div className="col" style={{ gap: 8 }}>
                      <span className="small muted">Custom design brief — enter details manually and upload your own images, video and descriptions. No lead or candidate needed.</span>
                      <div className="fd-grid fd-grid--2" style={{ gap: 8 }}>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Business name *</span>
                          <input value={conceptCustom.business} onChange={(event) => setConceptCustom({ ...conceptCustom, business: event.target.value })} placeholder="e.g. Vimak Dental Centre" disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                        </label>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Category / industry</span>
                          <input value={conceptCustom.category} onChange={(event) => setConceptCustom({ ...conceptCustom, category: event.target.value })} placeholder="e.g. dental, hospitality, automotive" disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                        </label>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">City / area</span>
                          <input value={conceptCustom.city} onChange={(event) => setConceptCustom({ ...conceptCustom, city: event.target.value })} placeholder="e.g. Westlands, Nairobi" disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                        </label>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Website (optional)</span>
                          <input value={conceptCustom.website} onChange={(event) => setConceptCustom({ ...conceptCustom, website: event.target.value })} placeholder="https://..." disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                        </label>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Email (optional)</span>
                          <input value={conceptCustom.email} onChange={(event) => setConceptCustom({ ...conceptCustom, email: event.target.value })} placeholder="hello@business.co.ke" disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                        </label>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Phone / WhatsApp (optional)</span>
                          <input value={conceptCustom.phone} onChange={(event) => setConceptCustom({ ...conceptCustom, phone: event.target.value })} placeholder="+254..." disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                        </label>
                      </div>
                      <label className="col" style={{ gap: 3 }}>
                        <span className="small muted">Short description (what the business does, what makes it special)</span>
                        <textarea rows={2} value={conceptCustom.description} onChange={(event) => setConceptCustom({ ...conceptCustom, description: event.target.value })} placeholder="A calm family dental clinic in Westlands focused on gentle care and clear pricing conversations." disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", resize: "vertical" }} />
                      </label>
                      <div className="fd-grid fd-grid--2" style={{ gap: 8 }}>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Services (comma or line separated)</span>
                          <textarea rows={2} value={conceptCustom.services} onChange={(event) => setConceptCustom({ ...conceptCustom, services: event.target.value })} placeholder="Check-ups, implants, whitening" disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", resize: "vertical" }} />
                        </label>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Audience (comma or line separated)</span>
                          <textarea rows={2} value={conceptCustom.audience} onChange={(event) => setConceptCustom({ ...conceptCustom, audience: event.target.value })} placeholder="Families, young professionals, schools" disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", resize: "vertical" }} />
                        </label>
                      </div>
                      <div className="fd-grid fd-grid--2" style={{ gap: 8 }}>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Tags / keywords (memory)</span>
                          <input value={conceptCustom.tags} onChange={(event) => setConceptCustom({ ...conceptCustom, tags: event.target.value })} placeholder="family dental, implants, calm care" disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                        </label>
                        <label className="col" style={{ gap: 3 }}>
                          <span className="small muted">Summary / positioning (optional)</span>
                          <input value={conceptCustom.summary} onChange={(event) => setConceptCustom({ ...conceptCustom, summary: event.target.value })} placeholder="Premium, calm, local dental studio" disabled={conceptBusy} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                        </label>
                      </div>
                    </div>
                  )}
                  {(() => {
                    const visibleAssets = (conceptAssets ?? []).filter((asset) => conceptSource === "lead" ? asset.leadId === conceptLeadId : !asset.leadId);
                    const canUpload = live && !assetBusy && (conceptSource !== "lead" || Boolean(conceptLeadId));
                    return (
                      <div className="col" style={{ gap: 6 }}>
                        <span className="small muted">Images, video &amp; descriptions (validated, optimised and embedded into the preview)</span>
                        <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          <select aria-label="Asset kind" value={assetKind} onChange={(event) => setAssetKind(event.target.value)} style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}>
                            <option value="photo">Photo</option>
                            <option value="logo">Logo</option>
                            <option value="brand">Brand mark</option>
                            <option value="video">Short video (MP4/WebM)</option>
                          </select>
                          <select aria-label="Asset role" value={assetRole} onChange={(event) => setAssetRole(event.target.value)} style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}>
                            <option value="gallery">Gallery</option>
                            <option value="hero">Hero</option>
                            <option value="product">Product</option>
                            <option value="team">Team</option>
                            <option value="space">Space / venue</option>
                            <option value="before_after">Before / after</option>
                            <option value="video">Video</option>
                            <option value="other">Other</option>
                          </select>
                          <input value={assetDescription} onChange={(event) => setAssetDescription(event.target.value)} placeholder="Describe the image/video (applies to this upload)" disabled={assetBusy} style={{ flex: "1 1 190px", minWidth: 160, padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                          <label className="ghost" style={{ display: "inline-flex", alignItems: "center", padding: "7px 12px", borderRadius: 8, cursor: canUpload ? "pointer" : "not-allowed", border: "1px solid rgba(0,0,0,0.15)", fontSize: 12, opacity: canUpload ? 1 : 0.55 }}>
                            {assetBusy ? "Uploading." : "Upload assets"}
                            <input type="file" accept="image/png,image/jpeg,image/webp,image/avif,video/mp4,video/webm" multiple disabled={!canUpload} onChange={(event) => void onUploadConceptAssets(event)} style={{ display: "none" }} />
                          </label>
                        </div>
                        <span className="small muted">
                          {conceptSource === "lead" ? (conceptLeadId ? `${visibleAssets.length} asset${visibleAssets.length === 1 ? "" : "s"} ready for this lead` : "Choose a lead, or switch to custom design to upload without a lead") : `${visibleAssets.length} studio asset${visibleAssets.length === 1 ? "" : "s"} uploaded · tick the ones to use`}
                        </span>
                        {visibleAssets.length > 0 && (
                          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                            {visibleAssets.map((asset) => {
                              const url = conceptAssetUrl(asset.id);
                              const warnings = asset.validationJson?.warnings ?? [];
                              const roleValue = asset.validationJson?.role ?? (asset.kind === "logo" ? "logo" : asset.kind === "video" ? "video" : "gallery");
                              return (
                                <div key={asset.id} className="col" style={{ gap: 4, width: 208, padding: 6, borderRadius: 10, border: "1px solid rgba(127,127,127,0.22)" }}>
                                  <div style={{ position: "relative", width: "100%", height: 108, borderRadius: 8, overflow: "hidden", background: "rgba(127,127,127,0.12)" }}>
                                    {url ? (asset.kind === "video" || String(asset.mimeType ?? "").startsWith("video/") ? <video src={url} muted loop playsInline controls style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <img src={url} alt={asset.validationJson?.description || asset.filename} style={{ width: "100%", height: "100%", objectFit: asset.kind === "logo" || asset.kind === "brand" ? "contain" : "cover" }} />) : null}
                                    {conceptSource !== "lead" && (
                                      <label style={{ position: "absolute", left: 4, top: 4, display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 5px", borderRadius: 6, background: "rgba(0,0,0,0.62)", color: "#fff", fontSize: 10, cursor: "pointer" }}>
                                        <input
                                          type="checkbox"
                                          checked={conceptAssetSelection.includes(asset.id)}
                                          onChange={(event) => setConceptAssetSelection((prev) => event.target.checked ? [...new Set([...prev, asset.id])] : prev.filter((id) => id !== asset.id))}
                                        />
                                        Use
                                      </label>
                                    )}
                                    <button
                                      type="button"
                                      aria-label={`Delete ${asset.filename}`}
                                      disabled={deletingAssetId === asset.id}
                                      onClick={() => void onDeleteConceptAsset(asset)}
                                      style={{ position: "absolute", top: 3, right: 3, width: 20, height: 20, borderRadius: 999, border: 0, background: "rgba(0,0,0,0.65)", color: "#fff", fontSize: 11, lineHeight: "20px", cursor: "pointer", padding: 0 }}
                                    >
                                      ×
                                    </button>
                                  </div>
                                  <div className="row" style={{ gap: 4, alignItems: "center", flexWrap: "wrap" }}>
                                    <select
                                      aria-label={`Role for ${asset.filename}`}
                                      value={roleValue}
                                      disabled={assetMetaBusyId === asset.id}
                                      onChange={(event) => void onUpdateConceptAssetMeta(asset, { role: event.target.value })}
                                      style={{ padding: "4px 6px", borderRadius: 7, border: "1px solid rgba(0,0,0,0.15)", fontSize: 11 }}
                                    >
                                      {["hero", "gallery", "logo", "brand", "video", "photo", "team", "product", "space", "before_after", "other"].map((role) => <option key={role} value={role}>{role}</option>)}
                                    </select>
                                    <span className="small muted" style={{ fontSize: 10 }}>{asset.kind === "video" ? `${Math.round((asset.sizeBytes || 0) / 1024)}KB` : `${asset.width ?? "?"}×${asset.height ?? "?"}`}</span>
                                    {warnings.length > 0 && <span className="small" style={{ fontSize: 10, color: "#ffb340" }} title={warnings.join(" ")}>Soft</span>}
                                  </div>
                                  <input
                                    key={`${asset.id}:${asset.validationJson?.description ?? ""}`}
                                    defaultValue={asset.validationJson?.description ?? ""}
                                    placeholder="Describe this visual for the designer…"
                                    disabled={assetMetaBusyId === asset.id}
                                    onBlur={(event) => {
                                      const value = event.target.value.trim();
                                      if (value !== (asset.validationJson?.description ?? "")) void onUpdateConceptAssetMeta(asset, { description: value });
                                    }}
                                    style={{ width: "100%", padding: "5px 6px", borderRadius: 7, border: "1px solid rgba(0,0,0,0.15)", fontSize: 11 }}
                                  />
                                  <span className="small muted" style={{ fontSize: 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={asset.filename}>{asset.filename}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    <label className="col" style={{ gap: 4, minWidth: 130 }}>
                      <span className="small muted">Tier</span>
                      <select
                        value={conceptTier}
                        onChange={(event) => setConceptTier(event.target.value as "signature" | "flagship")}
                        disabled={!live || conceptBusy}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      >
                        <option value="signature">Signature concept</option>
                        <option value="flagship">Bespoke flagship</option>
                      </select>
                    </label>
                    <label className="col" style={{ gap: 4, minWidth: 190, flex: 1 }}>
                      <span className="small muted">Art direction</span>
                      <select
                        value={conceptDirection}
                        onChange={(event) => setConceptDirection(event.target.value)}
                        disabled={!live || conceptBusy}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      >
                        <option value="auto">Auto · memory-aware</option>
                        {(conceptSystem?.directions ?? []).map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                      </select>
                    </label>
                    <label className="col" style={{ gap: 4, minWidth: 170 }}>
                      <span className="small muted">Signature moment</span>
                      <select
                        value={conceptMoment}
                        onChange={(event) => setConceptMoment(event.target.value)}
                        disabled={!live || conceptBusy}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      >
                        <option value="auto">Auto · differ from past</option>
                        {(conceptSystem?.moments ?? []).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    <label className="col" style={{ gap: 4, minWidth: 170 }}>
                      <span className="small muted">Default mode (client can always toggle)</span>
                      <select
                        value={conceptThemeDefault}
                        onChange={(event) => setConceptThemeDefault(event.target.value as "auto" | "paper" | "dark")}
                        disabled={!live || conceptBusy}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      >
                        <option value="auto">Auto (direction default)</option>
                        <option value="paper">Start light / paper</option>
                        <option value="dark">Start dark</option>
                      </select>
                    </label>
                    <label className="col" style={{ gap: 4, flex: 1, minWidth: 180 }}>
                      <span className="small muted">Mood / feel for the website</span>
                      <input
                        value={conceptMood}
                        onChange={(event) => setConceptMood(event.target.value)}
                        placeholder="e.g. cinematic, calm, warm, premium, confident"
                        disabled={!live || conceptBusy}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      />
                    </label>
                  </div>
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    <label className="col" style={{ gap: 4, flex: 1, minWidth: 200 }}>
                      <span className="small muted">Brief tags (comma or newline separated - used for project memory)</span>
                      <input
                        value={conceptTags}
                        onChange={(event) => setConceptTags(event.target.value)}
                        placeholder="family dental, implants, calm care"
                        disabled={!live || conceptBusy}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      />
                    </label>
                    <label className="col" style={{ gap: 4, flex: 1, minWidth: 220 }}>
                      <span className="small muted">Proof points / highlights (one per line: <code>value | label</code>, only true facts)</span>
                      <textarea
                        rows={2}
                        value={conceptHighlights}
                        onChange={(event) => setConceptHighlights(event.target.value)}
                        placeholder={"40%+ | Fuel saving versus petrol\nKEBS | Licensed conversion centre"}
                        disabled={!live || conceptBusy}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", resize: "vertical" }}
                      />
                    </label>
                  </div>
                  <label className="col" style={{ gap: 4 }}>
                    <span className="small muted">Brief notes / positioning details (optional)</span>
                    <textarea
                      rows={2}
                      value={conceptBriefNotes}
                      onChange={(event) => setConceptBriefNotes(event.target.value)}
                      placeholder="Positioning, audience, must-include services, preferences, things to avoid."
                      disabled={!live || conceptBusy}
                      style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", resize: "vertical" }}
                    />
                  </label>
                  {conceptSystem?.qualityBenchmarks?.length ? (
                    <span className="small muted">
                      Quality bar references (craft ambition only, never copied): {conceptSystem.qualityBenchmarks.map((benchmark) => `${benchmark.label} (${benchmark.url})`).join(" · ")}.
                    </span>
                  ) : null}
                  <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <button className="primary" type="button" disabled={!live || conceptBusy} onClick={() => void onGenerateConcept()}>
                      {conceptBusy ? "Directing concept…" : "Build interactive concept preview"}
                    </button>
                    <label className="row" style={{ gap: 5, alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={conceptPreferFree}
                        onChange={(event) => setConceptPreferFree(event.target.checked)}
                      />
                      <span className="small">Prefer best free model (auto-scan if stale)</span>
                    </label>
                    <span className="small muted">Draft preview → QA → approval → publish or share. Nothing is sent to the lead automatically.</span>
                  </div>
                </div>

                <div className="card col" style={{ gap: 10 }}>
                  <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
                    <div className="col" style={{ gap: 3 }}>
                      <span className="kicker">UI/UX model scoreboard</span>
                      <b>Best measured model per task</b>
                    </div>
                    <Pill tone={(conceptModels?.health?.configuredProviders?.length ?? 0) > 0 ? "good" : "warn"}>
                      {conceptModels?.configuredProviderCount ?? 0} provider{(conceptModels?.configuredProviderCount ?? 0) === 1 ? "" : "s"} connected
                    </Pill>
                  </div>
                  <span className="small muted">
                    Ranking uses measured UI/UX score, then reliability and sample count, above reliability ≥ 60 and accessibility ≥ 65 floors.
                    Unscored tasks fall back to a configured provider unranked.
                  </span>
                  <div className="col" style={{ gap: 4 }}>
                    {Object.entries(conceptModels?.selections ?? {}).map(([task, sel]) => (
                      <div className="row" key={task} style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                        <span className="small mono">{task}</span>
                        <span className="small">
                          {sel.provider && sel.model ? `${sel.provider} / ${sel.model}` : "no provider"}
                          {" · "}
                          <span className="muted">{sel.reason === "scoreboard" ? `UI/UX ${sel.uiUxScore}` : sel.reason.replace(/_/g, " ")}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                  <form className="col" style={{ gap: 8 }} onSubmit={(event) => void onSaveConceptScore(event)}>
                    <span className="kicker">Add / update benchmark score</span>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      <label className="col" style={{ gap: 3, flex: 1, minWidth: 150 }}>
                        <span className="small muted">Task</span>
                        <select
                          value={scoreForm.task}
                          onChange={(event) => setScoreForm({ ...scoreForm, task: event.target.value })}
                          style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                        >
                          {(conceptModels?.tasks ?? conceptSystem?.tasks ?? []).map((task) => <option key={task} value={task}>{task}</option>)}
                        </select>
                      </label>
                      <label className="col" style={{ gap: 3, minWidth: 110 }}>
                        <span className="small muted">Provider</span>
                        <select
                          value={scoreForm.provider}
                          onChange={(event) => {
                            const provider = event.target.value;
                            const configured = (conceptModels?.providers ?? []).find((p) => p.provider === provider);
                            setScoreForm({ ...scoreForm, provider, model: configured?.defaultModel ?? scoreForm.model });
                          }}
                          style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                        >
                          {[...new Set(["groq", "gemini", "openrouter", ...(conceptModels?.providers ?? []).filter((p) => p.provider !== "bai").map((p) => p.provider)])].map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                      </label>
                      <label className="col" style={{ gap: 3, flex: 1, minWidth: 170 }}>
                        <span className="small muted">Model id</span>
                        <input
                          value={scoreForm.model}
                          onChange={(event) => setScoreForm({ ...scoreForm, model: event.target.value })}
                          placeholder="provider model id"
                          style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                        />
                      </label>
                    </div>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      {([
                        ["uiUxScore", "UI/UX"],
                        ["reliabilityScore", "Reliability"],
                        ["accessibilityScore", "A11y"],
                        ["performanceScore", "Perf"],
                        ["responsivenessScore", "Mobile"],
                        ["sampleCount", "Samples"],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="col" style={{ gap: 3, width: 86 }}>
                          <span className="small muted">{label}</span>
                          <input
                            type="number"
                            min={0}
                            max={key === "sampleCount" ? 1000 : 100}
                            value={scoreForm[key]}
                            onChange={(event) => setScoreForm({ ...scoreForm, [key]: numberOrZero(event.target.value) })}
                            style={{ padding: "7px 8px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <input
                        value={scoreForm.notes}
                        onChange={(event) => setScoreForm({ ...scoreForm, notes: event.target.value })}
                        placeholder="Evaluator version or rationale (optional)"
                        style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", flex: 1, minWidth: 180 }}
                      />
                      <button className="primary" type="submit" disabled={!live || scoreBusy}>
                        {scoreBusy ? "Saving…" : "Save score"}
                      </button>
                    </div>
                  </form>
                  {(conceptModels?.scores ?? []).length > 0 && (
                    <details>
                      <summary className="small muted">Saved scores ({conceptModels?.scores?.length})</summary>
                      <div className="col" style={{ gap: 4, marginTop: 8 }}>
                        {(conceptModels?.scores ?? []).slice(0, 12).map((score) => (
                          <div className="row" key={score.id ?? `${score.task}-${score.provider}-${score.model}`} style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                            <span className="small">
                              <span className="mono">{score.task}</span> · {score.provider}/{score.model} · UI/UX {score.uiUxScore} · {score.sampleCount} sample{score.sampleCount === 1 ? "" : "s"}
                            </span>
                            <button className="ghost" type="button" onClick={() => onEditConceptScore(score)} style={{ minHeight: 30, padding: "3px 9px", fontSize: 11 }}>
                              Edit
                            </button>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              </div>

              <div className="col" style={{ gap: 10 }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end", gap: 8, flexWrap: "wrap" }}>
                  <div className="col" style={{ gap: 2 }}>
                    <span className="kicker">Concept memory & approval</span>
                    <b>Every preview, its routing, similarity checks and QA in one place</b>
                  </div>
                  <span className="small muted">{(conceptProjects ?? []).length} concept{(conceptProjects ?? []).length === 1 ? "" : "s"}</span>
                </div>
                {!live && <div className="empty">Sign in to generate and review concept previews.</div>}
                {live && (conceptProjects ?? []).length === 0 && (
                  <div className="empty">No concepts yet. Choose a lead, candidate or custom brief above and build the first interactive preview.</div>
                )}
                <div className="fd-grid fd-grid--2">
                  {(conceptProjects ?? []).map((project) => {
                    const modelJson = (project.modelRoutingJson ?? {}) as Record<string, unknown>;
                    const tasks = (modelJson.tasks ?? {}) as Record<string, { provider?: string; model?: string; uiUxScore?: number | null; reason?: string }>;
                    const copyRoute = tasks["concept.copy"];
                    const memory = (project.memoryJson ?? {}) as Record<string, unknown>;
                    const diff = (memory.differentiation ?? {}) as Record<string, unknown>;
                    const qaChecks = project.qaJson?.checks ?? [];
                    const failedChecks = qaChecks.filter((c) => !c.passed);
                    const approved = project.status === "approved";
                    const rejected = project.status === "rejected";
                    return (
                      <article className="card col" key={project.id} style={{ gap: 10 }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                          <div className="col" style={{ gap: 2, minWidth: 0 }}>
                            <span className="kicker">{project.tier === "flagship" ? "Bespoke flagship concept" : "Signature concept"} · {project.business}</span>
                            <b>{project.title}</b>
                            <span className="small muted">
                              {[project.category, project.city].filter(Boolean).join(" · ") || "No category/city"} · {project.createdAt ? shortDate(project.createdAt) : ""}
                            </span>
                          </div>
                          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                            <Pill tone={approved ? "good" : rejected ? "warn" : "info"}>
                              {approved ? "Approved to share" : rejected ? "Rejected" : "Draft · needs review"}
                            </Pill>
                            <Pill tone={project.qaJson?.passed ? "good" : "warn"}>
                              QA {project.qaJson?.passed ? "passed" : `${failedChecks.length} issue${failedChecks.length === 1 ? "" : "s"}`}
                            </Pill>
                          </div>
                        </div>
                        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                          <Pill tone="neutral">{project.artDirectionLabel ?? project.artDirection}</Pill>
                          <Pill tone="neutral">{project.signatureMomentLabel ?? project.signatureMoment}</Pill>
                        </div>
                        <span className="small">
                          Copy model: {copyRoute?.provider && copyRoute?.model
                            ? `${copyRoute.provider}/${copyRoute.model}${copyRoute.uiUxScore != null ? ` · UI/UX ${copyRoute.uiUxScore}` : " · unranked fallback"}`
                            : "deterministic fallback"}
                        </span>
                        {diff.nearestBusiness ? (
                          <span className="small muted">
                            Nearest memory: {String(diff.nearestBusiness)} ({String(diff.nearestSimilarity ?? "?")}% similar) · separated from its direction/moment pair.
                          </span>
                        ) : null}
                        {failedChecks.length > 0 && (
                          <span className="small" style={{ color: "#ffb340" }}>
                            QA notes: {failedChecks.map((c) => c.label).join(", ")}
                          </span>
                        )}
                        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                          <button className="primary" type="button" disabled={!live || !project.hasPreview} onClick={() => onOpenConceptPreview(project)}>
                            Open interactive preview ↗
                          </button>
                          <button
                            className="ghost"
                            type="button"
                            disabled={!live || conceptApprovingId === project.id || approved}
                            onClick={() => void onApproveConcept(project, true)}
                          >
                            {conceptApprovingId === project.id ? "Saving…" : approved ? "Approved" : "Approve concept"}
                          </button>
                          {!rejected && (
                            <button
                              className="ghost"
                              type="button"
                              disabled={!live || conceptApprovingId === project.id}
                              onClick={() => void onApproveConcept(project, false)}
                            >
                              {approved ? "Revoke approval" : "Reject"}
                            </button>
                          )}
                        </div>
                        {approved && (
                          <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                            <button className="ghost" type="button" disabled={!live || conceptShareBusy === project.id} onClick={() => void onIssueConceptShareLink(project)}>
                              {conceptShareBusy === project.id ? "Creating link…" : project.shareLinkActive ? "Regenerate client preview link" : "Create client preview link"}
                            </button>
                            {project.shareLinkActive && (
                              <>
                                <Pill tone="good">Share link active{project.shareLinkExpiresAt ? ` · expires ${shortDate(project.shareLinkExpiresAt)}` : ""}</Pill>
                                <button className="ghost" type="button" disabled={!live || conceptShareBusy === project.id} onClick={() => void onRevokeConceptShareLink(project)}>Revoke link</button>
                              </>
                            )}
                            {conceptShareLinks[project.id] && (
                              <a className="small" href={conceptShareLinks[project.id]} target="_blank" rel="noreferrer">{conceptShareLinks[project.id]}</a>
                            )}
                          </div>
                        )}
                                                <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <button className="ghost" type="button" disabled={!live || !project.hasPreview} onClick={() => onExportConcept(project, "zip")}>
                            Export project (.zip)
                          </button>
                          <button className="ghost" type="button" disabled={!live || !project.hasPreview} onClick={() => onExportConcept(project, "html")}>
                            Export HTML
                          </button>
                          <span className="small muted">ZIP: HTML, copy, tokens, brief, QA, assets and revision snapshots.</span>
                        </div>
                        <div className="g-card" style={{ gap: 8 }}>
                          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                            <div className="col" style={{ gap: 2 }}>
                              <span className="kicker">Live website</span>
                              <span className="small muted">Publish an approved concept as a live page with a real enquiry form. Enquiries land in Leads automatically. Publish never shares the page until you send the link.</span>
                            </div>
                            <div className="g-row">
                              {project.site?.status === "live" ? (
                                <Pill tone="good">Live</Pill>
                              ) : approved ? (
                                <button className="ghost" type="button" disabled={!live || conceptBusy} onClick={() => void onPublishConcept(project)}>
                                  {conceptBusy ? "Working..." : "Publish live site"}
                                </button>
                              ) : (
                                <Pill tone="warn">Approve first to publish</Pill>
                              )}
                              <button className="ghost" type="button" disabled={!live || conceptBusy} onClick={() => conceptCopyEditId === project.id ? setConceptCopyEditId(null) : openConceptCopyEditor(project)}>
                                {conceptCopyEditId === project.id ? "Close editor" : "Edit copy & contact"}
                              </button>
                            </div>
                          </div>
                          {project.site?.status === "live" && (() => {
                            const url = project.site?.url || conceptSiteLinks[project.id] || `${apiUrl()}/sites/${project.site?.slug ?? ""}`;
                            return (
                              <div className="g-row">
                                <input className="g-input" style={{ flex: 1, minWidth: 210 }} readOnly value={url} aria-label="Live website URL" />
                                <button className="ghost" type="button" onClick={() => { void navigator.clipboard.writeText(url).then(() => setNotice("Live website link copied.")).catch(() => setNotice("Copy the site link manually.")); }}>Copy link</button>
                                <a className="palette-btn" href={url} target="_blank" rel="noreferrer">Open site</a>
                                <button className="ghost" type="button" disabled={!live || conceptBusy} onClick={() => void onUnpublishConcept(project)}>Unpublish</button>
                              </div>
                            );
                          })()}
                          {project.site && project.site.status !== "live" && (
                            <span className="small muted">Unpublished. Publish again to reuse the same slug ({project.site.slug}).</span>
                          )}
                          {conceptCopyEditId === project.id && (
                            <div className="col" style={{ gap: 8, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                              <span className="kicker">Quick copy &amp; contact edit</span>
                              <div className="g-grid-2">
                                <label className="g-label"><span>Business name</span><input className="g-input" value={conceptCopyBrief.business} onChange={(event) => setConceptCopyBrief({ ...conceptCopyBrief, business: event.target.value })} /></label>
                                <label className="g-label"><span>Category</span><input className="g-input" value={conceptCopyBrief.category} onChange={(event) => setConceptCopyBrief({ ...conceptCopyBrief, category: event.target.value })} /></label>
                                <label className="g-label"><span>City / area</span><input className="g-input" value={conceptCopyBrief.city} onChange={(event) => setConceptCopyBrief({ ...conceptCopyBrief, city: event.target.value })} /></label>
                                <label className="g-label"><span>Email</span><input className="g-input" value={conceptCopyBrief.email} onChange={(event) => setConceptCopyBrief({ ...conceptCopyBrief, email: event.target.value })} /></label>
                                <label className="g-label"><span>Phone / WhatsApp</span><input className="g-input" value={conceptCopyBrief.phone} onChange={(event) => setConceptCopyBrief({ ...conceptCopyBrief, phone: event.target.value })} /></label>
                                <label className="g-label"><span>Website (optional)</span><input className="g-input" value={conceptCopyBrief.website} onChange={(event) => setConceptCopyBrief({ ...conceptCopyBrief, website: event.target.value })} /></label>
                              </div>
                              <div className="g-grid-2">
                                {([
                                  ["eyebrow", "Eyebrow"],
                                  ["headline", "Headline"],
                                  ["headlineAccent", "Headline accent"],
                                  ["subheadline", "Subheadline"],
                                  ["primaryCta", "Primary button"],
                                  ["secondaryCta", "Secondary button"],
                                  ["statementTitle", "Story title"],
                                  ["servicesTitle", "Services title"],
                                  ["servicesIntro", "Services intro"],
                                  ["approachTitle", "Approach title"],
                                  ["approachIntro", "Approach intro"],
                                  ["closingTitle", "Closing title"],
                                ] as const).map(([key, label]) => (
                                  <label key={key} className="g-label">
                                    <span>{label}</span>
                                    <input className="g-input" value={conceptCopyEdit[key] ?? ""} onChange={(event) => setConceptCopyEdit({ ...conceptCopyEdit, [key]: event.target.value })} />
                                  </label>
                                ))}
                              </div>
                              <div className="g-grid-2">
                                <label className="g-label"><span>Story paragraph</span><textarea className="g-textarea" rows={2} value={conceptCopyEdit.statementBody ?? ""} onChange={(event) => setConceptCopyEdit({ ...conceptCopyEdit, statementBody: event.target.value })} /></label>
                                <label className="g-label"><span>Closing paragraph</span><textarea className="g-textarea" rows={2} value={conceptCopyEdit.closingBody ?? ""} onChange={(event) => setConceptCopyEdit({ ...conceptCopyEdit, closingBody: event.target.value })} /></label>
                              </div>
                              <div className="col" style={{ gap: 6 }}>
                                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                                  <span className="small muted">Services (at least 3)</span>
                                  <button className="ghost" type="button" onClick={() => setConceptCopyServices([...conceptCopyServices, { title: "", body: "" }])} style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}>Add service</button>
                                </div>
                                {conceptCopyServices.map((service, index) => (
                                  <div className="g-row" key={index}>
                                    <input className="g-input" style={{ width: 170 }} value={service.title} placeholder="Service title" onChange={(event) => setConceptCopyServices(conceptCopyServices.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} />
                                    <input className="g-input" style={{ flex: 1, minWidth: 180 }} value={service.body} placeholder="One clear sentence" onChange={(event) => setConceptCopyServices(conceptCopyServices.map((item, i) => i === index ? { ...item, body: event.target.value } : item))} />
                                    <button className="ghost" type="button" onClick={() => setConceptCopyServices(conceptCopyServices.filter((_, i) => i !== index))} style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}>Remove</button>
                                  </div>
                                ))}
                              </div>
                              <div className="col" style={{ gap: 6 }}>
                                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                                  <span className="small muted">Approach steps (at least 3)</span>
                                  <button className="ghost" type="button" onClick={() => setConceptCopyApproach([...conceptCopyApproach, { title: "", body: "" }])} style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}>Add step</button>
                                </div>
                                {conceptCopyApproach.map((step, index) => (
                                  <div className="g-row" key={index}>
                                    <input className="g-input" style={{ width: 170 }} value={step.title} placeholder="Step title" onChange={(event) => setConceptCopyApproach(conceptCopyApproach.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} />
                                    <input className="g-input" style={{ flex: 1, minWidth: 180 }} value={step.body} placeholder="What happens" onChange={(event) => setConceptCopyApproach(conceptCopyApproach.map((item, i) => i === index ? { ...item, body: event.target.value } : item))} />
                                    <button className="ghost" type="button" onClick={() => setConceptCopyApproach(conceptCopyApproach.filter((_, i) => i !== index))} style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}>Remove</button>
                                  </div>
                                ))}
                              </div>
                              <div className="g-row">
                                <button className="primary" type="button" disabled={!live || conceptBusy} onClick={() => void onSaveConceptCopy(project)}>
                                  {conceptBusy ? "Saving..." : "Save copy & rebuild preview"}
                                </button>
                                <button className="ghost" type="button" onClick={() => setConceptCopyEditId(null)}>Cancel</button>
                                <span className="small muted">Runs QA again and marks the concept as a draft needing approval. A live site reflects the new copy immediately.</span>
                              </div>
                            </div>
                          )}
                        </div>
                        {(() => {
                          const feedback = (project.feedbackJson ?? {}) as Record<string, unknown>;
                          const conversation = Array.isArray(feedback.conversation)
                            ? (feedback.conversation as Array<Record<string, unknown>>).filter((message) => typeof message.content === "string")
                            : [];
                          return (
                            <div className="col" style={{ gap: 6, padding: 10, borderRadius: 10, border: "1px solid rgba(11,95,255,0.22)" }}>
                              <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                                <span className="kicker">Revise in chat</span>
                                <span className="small muted">Talk to the studio about copy, mood, art direction, theme or tier. Each change snapshots the previous version.</span>
                              </div>
                              {conversation.length > 0 ? (
                                <div className="col" style={{ gap: 4, maxHeight: 220, overflowY: "auto" }}>
                                  {conversation.slice(-8).map((message, index) => {
                                    const isUser = message.role === "user";
                                    return (
                                      <div
                                        key={index}
                                        className="small"
                                        style={{
                                          alignSelf: isUser ? "flex-end" : "flex-start",
                                          maxWidth: "92%",
                                          padding: "6px 9px",
                                          borderRadius: 10,
                                          background: isUser ? "rgba(11,95,255,0.12)" : "rgba(127,127,127,0.12)",
                                          whiteSpace: "pre-wrap",
                                        }}
                                      >
                                        <b>{isUser ? "You" : "Studio"}:</b> {String(message.content ?? "")}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <span className="small muted">Try: “Make it more cinematic and premium, like a film.” or “Warmer and calmer — use the organic direction.”</span>
                              )}
                              <textarea
                                rows={2}
                                value={conceptChatInputs[project.id] ?? ""}
                                onChange={(event) => setConceptChatInputs((prev) => ({ ...prev, [project.id]: event.target.value }))}
                                placeholder="Describe what to change… e.g. shorter hero, stronger CTA, warmer tone, switch to dark by default, show the uploaded photos more prominently."
                                style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)", resize: "vertical" }}
                              />
                              <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                                {(conceptSystem?.revisionChat?.suggestions ?? [
                                  "Make it feel more cinematic and premium, like a film",
                                  "Warmer, calmer and more human",
                                  "Sharpen the hero: shorter headline, stronger call to action",
                                  "Switch to a bold energetic direction with product-stage energy",
                                  "Make it flagship: full-bleed hero and richer motion",
                                ]).slice(0, 5).map((suggestion) => (
                                  <button
                                    key={suggestion}
                                    type="button"
                                    className="copilot-chip"
                                    onClick={() => setConceptChatInputs((prev) => ({ ...prev, [project.id]: suggestion }))}
                                  >
                                    {suggestion}
                                  </button>
                                ))}
                              </div>
                              <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                                <button
                                  className="primary"
                                  type="button"
                                  disabled={!live || conceptChatBusyId === project.id || !(conceptChatInputs[project.id] ?? "").trim()}
                                  onClick={() => void onChatConcept(project)}
                                >
                                  {conceptChatBusyId === project.id ? "Updating concept…" : "Send to studio"}
                                </button>
                                <button className="ghost" type="button" disabled={!live || Boolean(conceptRevisionBusy)} onClick={() => void onLoadConceptRevisions(project)}>
                                  {conceptRevisionBusy === `history:${project.id}` ? "Loading history." : "Version history"}
                                </button>
                                <span className="small muted">Creates a new unapproved draft. Never auto-shares.</span>
                              </div>
                            </div>
                          );
                        })()}
{conceptRevisions[project.id] && (
                          <div className="col" style={{ gap: 4 }}>
                            <span className="kicker">Version history</span>
                            {conceptRevisions[project.id]!.length === 0 ? (
                              <span className="small muted">No saved revisions yet. Revising the concept saves the current version here first.</span>
                            ) : (
                              conceptRevisions[project.id]!.map((rev) => {
                                const previewUrl = conceptRevisionPreviewUrl(project.id, rev.version);
                                return (
                                  <div key={rev.id} className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                                    <span className="small">
                                      <b>v{rev.version}</b> · {rev.title}
                                      {rev.instruction ? ` — ${rev.instruction.slice(0, 100)}` : rev.reason ? ` — ${rev.reason.replace(/_/g, " ")}` : ""}
                                      {rev.createdAt ? ` · ${shortDate(rev.createdAt)}` : ""}
                                    </span>
                                    <span className="row" style={{ gap: 6 }}>
                                      {rev.hasPreview && previewUrl && <a className="small" href={previewUrl} target="_blank" rel="noreferrer">Preview</a>}
                                      <button className="ghost" type="button" disabled={!live || Boolean(conceptRevisionBusy)} onClick={() => void onRestoreRevision(project, rev.version)} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>
                                        {conceptRevisionBusy === `restore:${project.id}:${rev.version}` ? "Restoring…" : "Restore"}
                                      </button>
                                    </span>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                        <span className="small muted">
                          {approved
                            ? "Approved for sharing only — nothing was sent. Share the preview link manually with the lead when ready."
                            : "Review the preview; approve before sharing. Concepts never auto-send."}
                        </span>
                      </article>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {screen === "models" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Model Intelligence</span>
                  <h2>Discover providers, verify access, benchmark and rank by task.</h2>
                </div>
                <span className="small muted">Workspace-aware rankings · evidence first</span>
              </div>

              {miOverview && (
                <>
                  <div className="fd-grid fd-grid--4">
                    <div className="card stat"><span className="label">Providers ready</span><span className="value">{miOverview.summary.readyProviders} / {miOverview.summary.providers}</span><span className="small muted">{miOverview.summary.needsCredentialsProviders} need credentials</span></div>
                    <div className="card stat"><span className="label">Discovered models</span><span className="value">{miOverview.summary.discoveredModels}</span><span className="small muted">{miOverview.summary.activeEndpoints} live endpoints</span></div>
                    <div className="card stat"><span className="label">Free-access endpoints</span><span className="value">{miOverview.summary.freeAccessModels}</span><span className="small muted">{miOverview.summary.limitedFreeModels} limited · {miOverview.summary.permanentFreeModels} quota · {miOverview.summary.trialCreditModels} trial</span></div>
                    <div className="card stat"><span className="label">Benchmark qualified</span><span className="value">{miOverview.summary.benchmarkQualifiedModels}</span><span className="small muted">≥3 samples, eligible</span></div>
                  </div>

                  <div className="card col" style={{ gap: 10 }}>
                    <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                      <div className="col" style={{ gap: 3 }}>
                        <span className="kicker">Automated discovery</span>
                        <b>OpenRouter · Groq · Gemini · Mistral · Cloudflare · GitHub Models · Cerebras · SambaNova · Together · Fireworks · DeepInfra · Novita · NVIDIA · Nebius</b>
                        <span className="small muted">
                          Catalogues are normalised and deduplicated into provider-specific endpoints. Missing keys are shown as needs credentials — never treated as free or available.
                          Free classification is explicit: permanent quota, limited free tier, trial credits, paid only or unknown.
                        </span>
                      </div>
                      <button className="primary" type="button" disabled={!live || miBusy} onClick={() => void onRunModelDiscovery()}>
                        {miBusy ? "Scanning providers…" : "Run discovery now"}
                      </button>
                    </div>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      <Pill tone="info">Scheduled discovery every 6 hours</Pill>
                      <Pill tone="neutral">{miOverview.summary.openWeightModels} open-weight endpoints</Pill>
                      <Pill tone="neutral">{miOverview.summary.unknownFreeAccessModels} free status unknown</Pill>
                      {miOverview.summary.lastDiscoveryAt && <span className="small muted">Last discovery {shortDate(miOverview.summary.lastDiscoveryAt)}</span>}
                    </div>
                    <div className="fd-grid fd-grid--2">
                      {miOverview.providers.map((provider) => (
                        <div className="card col" key={provider.key} style={{ gap: 6 }}>
                          <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
                            <div className="col" style={{ gap: 2 }}>
                              <b>{provider.name}</b>
                              <span className="small muted">{provider.category} · {provider.discoveryMethod?.replace(/_/g, " ")}</span>
                            </div>
                            <Pill tone={provider.status === "ready" ? "good" : provider.status === "needs_credentials" ? "warn" : provider.status === "error" ? "warn" : "neutral"}>
                              {provider.status.replace(/_/g, " ")}
                            </Pill>
                          </div>
                          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                            <Pill tone="neutral">{provider.summary.models} models</Pill>
                            <Pill tone={provider.summary.free > 0 ? "good" : "neutral"}>{provider.summary.free} free/trial</Pill>
                            {provider.summary.unknown > 0 && <Pill tone="warn">{provider.summary.unknown} unknown access</Pill>}
                          </div>
                          <span className="small muted">{provider.freeAccessSummary}</span>
                          {(() => {
                            const probe = (provider.metadataJson ?? {}).liveProbe as { ok?: boolean; model?: string | null; error?: string | null; checkedAt?: string } | null | undefined;
                            if (!probe) return null;
                            return (
                              <span className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                                <Pill tone={probe.ok ? "good" : "warn"}>{probe.ok ? "live probe ok" : "live probe failed"}</Pill>
                                <span className="small muted">{probe.ok ? (probe.model ?? "") : String(probe.error ?? "free access unverified").slice(0, 120)}</span>
                              </span>
                            );
                          })()}
                          {provider.lastError && <span className="small" style={{ color: "#ffb340" }}>{provider.lastError}</span>}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="card col" style={{ gap: 10 }}>
                    <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
                      <div className="col" style={{ gap: 3 }}>
                        <span className="kicker">Task-aware rankings</span>
                        <b>Best measured model for the job — not one universal winner</b>
                      </div>
                      {(() => {
                        const tasks = [...new Set(miOverview.rankings.map((r) => r.task))];
                        const activeTask = tasks.includes(miTask) ? miTask : (tasks[0] ?? "ui_ux");
                        return (
                          <>
                          <label className="col" style={{ gap: 3, minWidth: 220 }}>
                            <span className="small muted">Task profile</span>
                            <select
                              value={activeTask}
                              onChange={(event) => setMiTask(event.target.value)}
                              style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                            >
                              {(tasks.length ? tasks : [miTask]).map((task) => <option key={task} value={task}>{task}</option>)}
                            </select>
                          </label>
                          <button className="primary" type="button" disabled={!live || miFreeBusy} onClick={() => void onFindBestFreeModel(activeTask)}>
                            {miFreeBusy ? "Scanning free models…" : "Find best free model"}
                          </button>
                          </>
                        );
                      })()}
                    </div>
                    {(() => {
                      const tasks = [...new Set(miOverview.rankings.map((r) => r.task))];
                      const activeTask = tasks.includes(miTask) ? miTask : (tasks[0] ?? "ui_ux");
                      const rows = miOverview.rankings.filter((r) => r.task === activeTask).slice(0, 14);
                      return rows.length ? (
                        <div className="fd-table-wrap">
                          <table className="fd-table">
                            <thead><tr><th>#</th><th>Provider / model</th><th>Score</th><th>Confidence</th><th>Samples</th><th>Status</th><th>Why</th></tr></thead>
                            <tbody>
                              {rows.map((row) => {
                                const expl = (row.explanationJson ?? {}) as Record<string, unknown>;
                                const comps = (expl.components ?? {}) as Record<string, number>;
                                return (
                                  <tr key={row.id}>
                                    <td><b>{row.rank}</b></td>
                                    <td><b>{row.providerKey}</b> / {row.modelId}</td>
                                    <td><span className={`score-chip score-chip--${scoreTone(row.overallScore)}`}>{row.overallScore}</span></td>
                                    <td className="small muted">{row.confidenceLow}–{row.confidenceHigh}</td>
                                    <td className="small">{row.sampleCount}{row.failures ? ` · ${row.failures} fail` : ""}</td>
                                    <td>
                                      <span className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                                        {!row.eligible && <Pill tone="warn">ineligible</Pill>}
                                        {row.provisional && <Pill tone="warn">provisional</Pill>}
                                        {row.eligible && !row.provisional && <Pill tone="good">qualified</Pill>}
                                      </span>
                                    </td>
                                    <td className="small muted">{Object.entries(comps).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(" · ")}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="empty">No rankings yet. Run the concept benchmark or ingest benchmark runs to create task evidence.</div>
                      );
                    })()}
                    <span className="small muted">
                      Scores apply task-specific weights, gate critical failures, penalise repeated failures and widen confidence intervals for sparse samples. Provisional = fewer than 3 completed samples.
                    </span>
                  </div>

                  <div className="card col" style={{ gap: 10 }}>
                    <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
                      <div className="col" style={{ gap: 3 }}>
                        <span className="kicker">Model weights &amp; coding evidence</span>
                        <b>Parameter counts are crawled and sourced, never guessed from model names</b>
                        <span className="small muted">
                          Official model-card figures compared with live Hugging Face safetensors totals. Independent benchmark scores are marked *; vendor-reported scores are labelled. GLM-5.3 is currently the largest and strongest coding open-weight model in the free shortlist.
                        </span>
                      </div>
                      <button className="primary" type="button" disabled={!live || miWeightsBusy} onClick={() => void onCrawlModelWeights()}>
                        {miWeightsBusy ? "Crawling weights…" : "Crawl weights now"}
                      </button>
                    </div>
                    {(() => {
                      const seen = new Set<string>();
                      const rows = (miOverview.weightedModels ?? []).filter((row) => {
                        const spec = (row.weightSpecJson ?? {}) as Record<string, unknown>;
                        if (spec.utilityOnly === true) return false;
                        const key = String(spec.specKey ?? row.canonicalId);
                        if (seen.has(key)) return false;
                        seen.add(key);
                        return true;
                      });
                      if (!rows.length) return <div className="empty">No weight specs yet. Run discovery or “Crawl weights now”.</div>;
                      const fmtB = (n: unknown) => (n == null ? "—" : `${Number(n).toLocaleString("en-US", { maximumFractionDigits: 1 })}B`);
                      return (
                        <div className="fd-table-wrap">
                          <table className="fd-table">
                            <thead><tr><th>Model</th><th>Total / active</th><th>Context</th><th>Licence</th><th>Coding evidence</th><th>Source</th></tr></thead>
                            <tbody>
                              {rows.slice(0, 20).map((row) => {
                                const spec = (row.weightSpecJson ?? {}) as Record<string, unknown>;
                                const hf = (spec.hfCrawl ?? {}) as Record<string, unknown>;
                                const evidence = Array.isArray(spec.codingEvidence) ? (spec.codingEvidence as Array<Record<string, unknown>>) : [];
                                const scored = evidence.filter((e) => e.score != null);
                                return (
                                  <tr key={row.id}>
                                    <td>
                                      <b>{String(spec.displayName ?? row.name)}</b>
                                      <div className="small muted mono">{row.canonicalId}</div>
                                      {row.freeAccessType === "limited_free_tier" && <Pill tone="info">free tier</Pill>}
                                    </td>
                                    <td className="small">
                                      <b>{fmtB(row.parametersTotal)}</b> / {fmtB(row.parametersActive)}
                                      {hf.hfParametersTotal != null && <div className="small muted">HF: {fmtB(hf.hfParametersTotal)}</div>}
                                    </td>
                                    <td className="small">{row.contextWindow ? `${Math.round(row.contextWindow / 1000)}k` : "—"}</td>
                                    <td className="small muted">{row.license || "—"}</td>
                                    <td className="small muted">
                                      {scored.length
                                        ? scored.slice(0, 3).map((e) => `${e.benchmark} ${e.score}${e.unit ?? ""}${e.status === "independent" ? "*" : ""}`).join(" · ")
                                        : String(evidence[0]?.note ?? spec.notes ?? "not published")}
                                    </td>
                                    <td className="small">
                                      {row.weightSourceUrl ? <a href={row.weightSourceUrl} target="_blank" rel="noreferrer">model card</a> : "—"}
                                      {typeof hf.error === "string" && <div className="small muted">HF error: {hf.error}</div>}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      );
                    })()}
                    <span className="small muted">* independent evaluation. Benchmarks differ by harness and effort, so compare within a row-set rather than mixing vendor and independent numbers.</span>
                  </div>

                  <div className="card col" style={{ gap: 10 }}>
                    <div className="col" style={{ gap: 3 }}>
                      <span className="kicker">Discovered model catalogue</span>
                      <b>{miOverview.models.total} matching endpoint{miOverview.models.total === 1 ? "" : "s"}</b>
                    </div>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <label className="col" style={{ gap: 3, minWidth: 150 }}>
                        <span className="small muted">Provider</span>
                        <select
                          value={miProvider}
                          onChange={(event) => setMiProvider(event.target.value)}
                          style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                        >
                          <option value="">All providers</option>
                          {miOverview.providers.filter((p) => p.summary.models > 0).map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                        </select>
                      </label>
                      <label className="col" style={{ gap: 3, minWidth: 150 }}>
                        <span className="small muted">Capability</span>
                        <select
                          value={miCapability}
                          onChange={(event) => setMiCapability(event.target.value)}
                          style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                        >
                          <option value="">Any capability</option>
                          {["chat", "vision", "tools", "reasoning", "structured_output", "long_context", "audio", "video"].map((c) => <option key={c} value={c}>{c.replace(/_/g, " ")}</option>)}
                        </select>
                      </label>
                      <label className="col" style={{ gap: 3, minWidth: 190, flex: 1 }}>
                        <span className="small muted">Search model / canonical id</span>
                        <input
                          value={miQuery}
                          onChange={(event) => setMiQuery(event.target.value)}
                          placeholder="e.g. gpt-oss, qwen, deepseek"
                          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void onApplyModelFilters(); } }}
                          style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                        />
                      </label>
                      <label className="row" style={{ gap: 4, alignItems: "center" }}>
                        <input type="checkbox" checked={miFreeOnly} onChange={(event) => setMiFreeOnly(event.target.checked)} />
                        <span className="small">Free / trial only</span>
                      </label>
                      <label className="row" style={{ gap: 4, alignItems: "center" }}>
                        <input type="checkbox" checked={miOpenWeight} onChange={(event) => setMiOpenWeight(event.target.checked)} />
                        <span className="small">Open-weight only</span>
                      </label>
                      <button className="primary" type="button" disabled={!live || miLoading} onClick={() => void onApplyModelFilters()}>
                        {miLoading ? "Filtering…" : "Apply filters"}
                      </button>
                    </div>
                    <div className="fd-table-wrap">
                      <table className="fd-table">
                        <thead><tr><th>Model</th><th>Provider</th><th>Free access</th><th>Weights</th><th>Context</th><th>Open weight</th><th>Capabilities</th><th>Price / M</th></tr></thead>
                        <tbody>
                          {miOverview.models.items.map((model) => {
                            const pricing = (model.pricingJson ?? {}) as Record<string, unknown>;
                            const priceBits = [
                              pricing.inputPerMillion != null ? `$${pricing.inputPerMillion} in` : "",
                              pricing.outputPerMillion != null ? `$${pricing.outputPerMillion} out` : "",
                            ].filter(Boolean).join(" / ");
                            return (
                              <tr key={model.id}>
                                <td><b>{model.name || model.modelId}</b><div className="small muted mono">{model.canonicalId}</div></td>
                                <td>{model.providerKey}</td>
                                <td>
                                  <Pill tone={model.freeAccessType === "permanent_free_quota" ? "good" : model.freeAccessType === "limited_free_tier" ? "info" : model.freeAccessType === "trial_credits" ? "warn" : model.freeAccessType === "paid_only" ? "neutral" : "warn"}>
                                    {model.freeAccessType.replace(/_/g, " ")}
                                  </Pill>
                                </td>
                                <td className="small">{model.parametersTotal != null ? `${Number(model.parametersTotal).toLocaleString("en-US", { maximumFractionDigits: 1 })}B${model.parametersActive && model.parametersActive !== model.parametersTotal ? ` / ${Number(model.parametersActive).toLocaleString("en-US", { maximumFractionDigits: 1 })}B active` : ""}` : "—"}</td>
                                <td className="small">{model.contextWindow ? `${Math.round(model.contextWindow / 1000)}k` : "—"}</td>
                                <td className="small">{model.openWeight === true ? "Yes" : model.openWeight === false ? "No" : "—"}</td>
                                <td className="small muted">{(model.capabilities ?? []).slice(0, 5).join(", ") || "—"}</td>
                                <td className="small muted">{priceBits || "—"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <span className="small muted">Showing {miOverview.models.total ? miOffset + 1 : 0}–{Math.min(miOffset + miOverview.models.limit, miOverview.models.total)} of {miOverview.models.total}</span>
                      <div className="row" style={{ gap: 8 }}>
                        <button className="ghost" type="button" disabled={miLoading || miOffset <= 0} onClick={() => void refreshModelIntelligence(Math.max(0, miOffset - 100))}>Previous</button>
                        <button className="ghost" type="button" disabled={miLoading || miOffset + 100 >= miOverview.models.total} onClick={() => void refreshModelIntelligence(miOffset + 100)}>Next</button>
                      </div>
                    </div>
                  </div>
                </>
              )}
              {!miOverview && <div className="empty">Sign in to load provider discovery intelligence.</div>}
            </section>
          )}

          {screen === "brand" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Brand &amp; Playbooks</span>
                  <h2>Tell Desk what you sell and who buys it.</h2>
                </div>
                <span className="small muted">{profile?.persisted ? "Profile saved" : "Not saved yet"}</span>
              </div>

              <div className="card col" style={{ gap: 12 }}>
                <span className="kicker">1 · Start from your website</span>
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <input
                    value={websiteInput}
                    onChange={(e) => setWebsiteInput(e.target.value)}
                    placeholder="yourcompany.com"
                    style={{ flex: "1 1 220px" }}
                  />
                  <button className="primary" type="button" disabled={brandBusy || !live} onClick={() => void onProfileFromWebsite()}>
                    {brandBusy ? "Reading…" : "Draft profile from website"}
                  </button>
                </div>
                <span className="small muted">AI reads your public site and fills the profile below. It only uses what the site actually says — review and edit before saving.</span>
              </div>

              <div className="card col" style={{ gap: 10 }}>
                <span className="kicker">2 · Business profile</span>
                <div className="fd-grid fd-grid--2" style={{ gap: 10 }}>
                  <label className="col" style={{ gap: 4 }}>
                    <span className="small muted">Company name</span>
                    <input value={profileForm.companyName} onChange={(e) => setProfileForm({ ...profileForm, companyName: e.target.value })} placeholder="e.g. Larksilk" />
                  </label>
                  <label className="col" style={{ gap: 4 }}>
                    <span className="small muted">Website</span>
                    <input value={profileForm.website} onChange={(e) => setProfileForm({ ...profileForm, website: e.target.value })} placeholder="https://example.com" />
                  </label>
                </div>
                <label className="col" style={{ gap: 4 }}>
                  <span className="small muted">What the company does (one or two plain sentences)</span>
                  <textarea rows={2} value={profileForm.description} onChange={(e) => setProfileForm({ ...profileForm, description: e.target.value })} placeholder="We supply contract-grade furniture to hotels and restaurants." />
                </label>
                <div className="fd-grid fd-grid--2" style={{ gap: 10 }}>
                  <label className="col" style={{ gap: 4 }}>
                    <span className="small muted">What you sell (one per line)</span>
                    <textarea rows={3} value={profileForm.whatWeSell} onChange={(e) => setProfileForm({ ...profileForm, whatWeSell: e.target.value })} placeholder="Custom hotel furniture&#10;Outdoor dining sets" />
                  </label>
                  <label className="col" style={{ gap: 4 }}>
                    <span className="small muted">Offers / next steps (one per line)</span>
                    <textarea rows={3} value={profileForm.offers} onChange={(e) => setProfileForm({ ...profileForm, offers: e.target.value })} placeholder="Free samples box&#10;Room-by-room project quote" />
                  </label>
                </div>
                <div className="fd-grid fd-grid--2" style={{ gap: 10 }}>
                  <label className="col" style={{ gap: 4 }}>
                    <span className="small muted">Who you serve (comma or line separated)</span>
                    <textarea rows={2} value={profileForm.targetCustomers} onChange={(e) => setProfileForm({ ...profileForm, targetCustomers: e.target.value })} placeholder="Boutique hotels, lodges, restaurants" />
                  </label>
                  <label className="col" style={{ gap: 4 }}>
                    <span className="small muted">Proof (one per line)</span>
                    <textarea rows={2} value={profileForm.proof} onChange={(e) => setProfileForm({ ...profileForm, proof: e.target.value })} placeholder="45 years in business&#10;Projects delivered in Nairobi" />
                  </label>
                </div>
                <div className="fd-grid fd-grid--2" style={{ gap: 10 }}>
                  <label className="col" style={{ gap: 4 }}>
                    <span className="small muted">Signature (one line per row)</span>
                    <textarea rows={3} value={profileForm.signature} onChange={(e) => setProfileForm({ ...profileForm, signature: e.target.value })} placeholder={"Your name\nCompany\nwebsite.co.ke"} />
                  </label>
                  <div className="col" style={{ gap: 8 }}>
                    <label className="col" style={{ gap: 4 }}>
                      <span className="small muted">Reply-to / sender email</span>
                      <input value={profileForm.senderEmail} onChange={(e) => setProfileForm({ ...profileForm, senderEmail: e.target.value })} placeholder="you@yourcompany.com" />
                    </label>
                    <label className="col" style={{ gap: 4 }}>
                      <span className="small muted">Booking link (optional)</span>
                      <input value={profileForm.bookingLink} onChange={(e) => setProfileForm({ ...profileForm, bookingLink: e.target.value })} placeholder="https://cal.com/..." />
                    </label>
                  </div>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button className="primary" type="button" disabled={brandBusy || !live || !profileForm.companyName.trim()} onClick={() => void onSaveProfile()}>
                    {brandBusy ? "Saving…" : "Save profile"}
                  </button>
                  <span className="small muted">Saved profile updates company memory used by drafting, copilot and follow-ups.</span>
                </div>
              </div>

              <div className="card col" style={{ gap: 10 }}>
                <span className="kicker">3 · Screening playbook</span>
                <span className="small muted">
                  A playbook defines who to target, what to check, and which offer to pitch. Active:
                  {" "}
                  <b>{playbooks?.find((p) => p.active)?.name ?? "none yet"}</b>
                </span>
                <div className="fd-grid fd-grid--2">
                  {(templates ?? []).map((template) => {
                    const active = Boolean(playbooks?.some((p) => p.active && p.template === template.id));
                    return (
                      <div className="card col" key={template.id} style={{ gap: 8 }}>
                        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                          <div className="col" style={{ gap: 2 }}>
                            <b>{template.name}</b>
                            <span className="small muted">{template.description}</span>
                          </div>
                          {active ? <Pill tone="good">Active</Pill> : null}
                        </div>
                        <p className="small" style={{ margin: 0 }}>{template.summary}</p>
                        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                          {(template.segments ?? []).slice(0, 4).map((s) => <span className="chip" key={s.name}>{s.name}</span>)}
                        </div>
                        <span className="small muted">Checks: {(template.probes ?? []).map((p) => p.label).join(" · ")}</span>
                        <div className="row">
                          {active ? (
                            <span className="small muted">This playbook governs screening and offer selection.</span>
                          ) : (
                            <button className="primary" type="button" disabled={brandBusy || !live} onClick={() => void onUseTemplate(template.id)}>
                              Use this template
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {screen === "settings" && (
            <section className="col">
              <div className="page-header">
                <div className="titles">
                  <span className="kicker">Settings</span>
                  <h2>The voice and the channels.</h2>
                </div>
              </div>

              <div className="card col" style={{ gap: 12 }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                  <div className="col" style={{ gap: 3 }}>
                    <span className="kicker">Sending identity &amp; domain health</span>
                    <b>Who your emails come from</b>
                    <span className="small muted">
                      Used for outbound email from this workspace. A custom From address must be on a domain verified in Resend. SPF, DKIM, DMARC and MX are checked live for the sending domain.
                    </span>
                  </div>
                  <Pill tone={sendingHealth?.health === "healthy" ? "good" : sendingHealth?.health === "watch" ? "warn" : "neutral"}>
                    {sendingHealth ? `${sendingHealth.score}/100 · ${sendingHealth.health}` : "Checking domain"}
                  </Pill>
                </div>
                <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                  {([
                    ["fromName", "From name", "e.g. MEDYSPACE"],
                    ["fromEmail", "From address (Resend-verified)", "hello@yourdomain.co.ke"],
                    ["replyTo", "Reply-to address", "hello@yourdomain.co.ke"],
                    ["sendingDomain", "Sending domain", "yourdomain.co.ke"],
                    ["physicalAddress", "Postal / business address (optional)", "Street, town"],
                  ] as const).map(([key, label, placeholder]) => (
                    <label key={key} className="col" style={{ gap: 4, minWidth: key === "physicalAddress" ? 220 : 170, flex: key === "physicalAddress" ? 1 : undefined }}>
                      <span className="small muted">{label}</span>
                      <input
                        value={sendingForm[key]}
                        onChange={(event) => setSendingForm({ ...sendingForm, [key]: event.target.value })}
                        placeholder={placeholder}
                        autoComplete="off"
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      />
                    </label>
                  ))}
                </div>
                {sendingHealth && (
                  <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    {(["spf", "dkim", "dmarc", "mx"] as const).map((key) => (
                      <Pill key={key} tone={sendingHealth[key].status === "pass" ? "good" : "warn"}>
                        {key.toUpperCase()} · {sendingHealth[key].status}
                      </Pill>
                    ))}
                    <span className="small muted">Checked {shortDate(sendingHealth.checkedAt)} · {sendingHealth.domain}</span>
                  </div>
                )}
                <div className="col" style={{ gap: 8, padding: "10px 12px", borderRadius: 10, border: "1px solid rgba(127,127,127,0.18)" }}>
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                    <div className="col" style={{ gap: 2 }}>
                      <span className="kicker">Mailboxes &amp; warmup</span>
                      <span className="small muted">Optional rotation pool of verified From addresses with per-mailbox daily caps. If the pool is empty the primary identity sends. Warmup ramps each mailbox from its start date.</span>
                    </div>
                    <label className="row" style={{ gap: 5, alignItems: "center" }}>
                      <input type="checkbox" checked={sendingWarmup.enabled} onChange={(e) => setSendingWarmup({ ...sendingWarmup, enabled: e.target.checked })} />
                      <span className="small">Warmup enabled</span>
                    </label>
                  </div>
                  {sendingMailboxes.length > 0 && (
                    <div className="col" style={{ gap: 6 }}>
                      {sendingMailboxes.map((mailbox) => (
                        <div key={mailbox.id} className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center", padding: "6px 8px", borderRadius: 8, background: "rgba(127,127,127,0.08)" }}>
                          <label className="row" style={{ gap: 5, alignItems: "center" }}>
                            <input type="checkbox" checked={mailbox.active} onChange={(e) => onUpdateMailbox(mailbox.id, { active: e.target.checked })} />
                            <span className="small"><b>{mailbox.name}</b> &lt;{mailbox.fromEmail}&gt;</span>
                          </label>
                          <label className="row" style={{ gap: 4, alignItems: "center" }}>
                            <span className="small muted">Cap</span>
                            <input type="number" min={1} max={500} value={mailbox.dailyCap} onChange={(e) => onUpdateMailbox(mailbox.id, { dailyCap: numberOrZero(e.target.value) })} style={{ width: 64, padding: "4px 6px" }} />
                            <span className="small muted">today {mailbox.todayUsed ?? 0}/{mailbox.todayCap ?? mailbox.dailyCap}</span>
                          </label>
                          <button className="ghost" type="button" onClick={() => onRemoveMailbox(mailbox.id)} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Remove</button>
                        </div>
                      ))}
                    </div>
                  )}
                  <form className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }} onSubmit={onAddMailbox}>
                    <label className="col" style={{ gap: 3, minWidth: 150 }}><span className="small muted">From name</span><input value={mailboxForm.name} onChange={(e) => setMailboxForm({ ...mailboxForm, name: e.target.value })} placeholder="e.g. Tidy Touch" style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} /></label>
                    <label className="col" style={{ gap: 3, minWidth: 190 }}><span className="small muted">From email (Resend-verified)</span><input value={mailboxForm.fromEmail} onChange={(e) => setMailboxForm({ ...mailboxForm, fromEmail: e.target.value })} placeholder="hello@yourdomain.co.ke" style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} /></label>
                    <label className="col" style={{ gap: 3, minWidth: 170 }}><span className="small muted">Reply-to (optional)</span><input value={mailboxForm.replyTo} onChange={(e) => setMailboxForm({ ...mailboxForm, replyTo: e.target.value })} placeholder="same as From" style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} /></label>
                    <label className="col" style={{ gap: 3, width: 86 }}><span className="small muted">Daily cap</span><input type="number" min={1} max={500} value={mailboxForm.dailyCap} onChange={(e) => setMailboxForm({ ...mailboxForm, dailyCap: numberOrZero(e.target.value) })} style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} /></label>
                    <button className="ghost" type="submit" disabled={!live}>Add mailbox</button>
                  </form>
                  <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
                    <label className="col" style={{ gap: 3, width: 130 }}><span className="small muted">Warmup start</span><input type="date" value={sendingWarmup.startDate} onChange={(e) => setSendingWarmup({ ...sendingWarmup, startDate: e.target.value })} style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} /></label>
                    <label className="col" style={{ gap: 3, width: 110 }}><span className="small muted">Start cap / day</span><input type="number" min={1} max={500} value={sendingWarmup.initialDailyCap} onChange={(e) => setSendingWarmup({ ...sendingWarmup, initialDailyCap: numberOrZero(e.target.value) })} style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} /></label>
                    <label className="col" style={{ gap: 3, width: 110 }}><span className="small muted">Adds / day</span><input type="number" min={0} max={200} value={sendingWarmup.incrementPerDay} onChange={(e) => setSendingWarmup({ ...sendingWarmup, incrementPerDay: numberOrZero(e.target.value) })} style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} /></label>
                    <label className="col" style={{ gap: 3, width: 110 }}><span className="small muted">Max / day</span><input type="number" min={1} max={1000} value={sendingWarmup.maxDailyCap} onChange={(e) => setSendingWarmup({ ...sendingWarmup, maxDailyCap: numberOrZero(e.target.value) })} style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} /></label>
                    <span className="small muted">Warmup and caps apply per mailbox when the autopilot or manual email send picks a sender.</span>
                  </div>
                </div>
                <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <button className="primary" type="button" disabled={!live || sendingBusy} onClick={() => void onSaveSendingIdentity()}>
                    {sendingBusy ? "Saving…" : "Save sending identity"}
                  </button>
                  {sendingMessage && <span className="small muted">{sendingMessage}</span>}
                  {!live && <span className="small muted">Sign in to edit sending settings.</span>}
                  {sendingIdentity?.fromEmail && <span className="small muted">Current: {sendingIdentity.fromName} &lt;{sendingIdentity.fromEmail}&gt;</span>}
                </div>
              </div>

              <div className="card col" style={{ gap: 12 }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                  <div className="col" style={{ gap: 3 }}>
                    <span className="kicker">Your AI keys ? BYOK</span>
                    <b>Bring your own model keys</b>
                    <span className="small muted">
                      Use your own Groq, Google Gemini, OpenRouter or OpenAI-compatible key. Keys are encrypted server-side (AES-256-GCM), never shown again, and tried before managed keys for this workspace&apos;s drafting. Only owners and admins can add or remove keys.
                    </span>
                  </div>
                  <Pill tone={providerConnections && providerConnections.length ? "good" : "neutral"}>
                    {providerConnections ? `${providerConnections.length} connected` : "Managed keys"}
                  </Pill>
                </div>

                {(providerConnections ?? []).map((conn) => (
                  <div key={conn.id} className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "9px 11px", borderRadius: 10, border: "1px solid rgba(127,127,127,0.18)" }}>
                    <div className="col" style={{ gap: 2 }}>
                      <b className="small">{conn.provider}{conn.modelId ? ` ? ${conn.modelId}` : " ? default model"}</b>
                      <span className="small muted">
                        BYOK ? {conn.hasKey ? "encrypted key stored" : "no key"}{conn.baseUrl ? ` ? ${conn.baseUrl}` : ""}
                      </span>
                    </div>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      <Pill tone={conn.hasKey ? "good" : "warn"}>{conn.hasKey ? "Ready" : "Incomplete"}</Pill>
                      <button className="ghost" type="button" style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }} disabled={byokTestingId === conn.id} onClick={() => void onTestProviderKey(conn.id)}>
                        {byokTestingId === conn.id ? "Testing?" : "Test key"}
                      </button>
                      <button className="ghost" type="button" style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }} onClick={() => void onDeleteProviderKey(conn.id, conn.provider)}>
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
                {(!providerConnections || providerConnections.length === 0) && (
                  <span className="small muted">No workspace keys yet. Drafting uses managed platform keys.</span>
                )}

                <form className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }} onSubmit={onSaveProviderKey}>
                  <label className="col" style={{ gap: 4, minWidth: 170 }}>
                    <span className="small muted">Provider</span>
                    <select value={byokProvider} onChange={(event) => setByokProvider(event.target.value)} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}>
                      <option value="groq">Groq</option>
                      <option value="openrouter">OpenRouter</option>
                      <option value="gemini">Google Gemini</option>
                      <option value="openai-compat">OpenAI-compatible endpoint</option>
                    </select>
                  </label>
                  {byokProvider === "openai-compat" && (
                    <label className="col" style={{ gap: 4, minWidth: 230, flex: 1 }}>
                      <span className="small muted">Base URL</span>
                      <input value={byokBaseUrl} onChange={(event) => setByokBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" required style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                    </label>
                  )}
                  <label className="col" style={{ gap: 4, minWidth: 190 }}>
                    <span className="small muted">Model {byokProvider === "openai-compat" ? "(required)" : "(optional)"}</span>
                    <input value={byokModel} onChange={(event) => setByokModel(event.target.value)} placeholder={byokProvider === "openai-compat" ? "model-id" : "uses provider default"} required={byokProvider === "openai-compat"} autoComplete="off" style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                  </label>
                  <label className="col" style={{ gap: 4, minWidth: 250, flex: 1 }}>
                    <span className="small muted">API key</span>
                    <input type="password" value={byokSecret} onChange={(event) => setByokSecret(event.target.value)} placeholder="Paste key ? stored encrypted, never returned" autoComplete="off" required style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }} />
                  </label>
                  <button className="primary" type="submit" disabled={!live || byokBusy}>
                    {byokBusy ? "Saving?" : "Save key"}
                  </button>
                </form>
                {byokMessage && <span className="small">{byokMessage}</span>}
                {!live && <span className="small muted">Sign in to manage your workspace keys.</span>}
              </div>

              {autopilotForm && (
                <div className="card col" style={{ gap: 12 }}>
                  <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                    <div className="col" style={{ gap: 3 }}>
                      <span className="kicker">Autopilot</span>
                      <b>Policy-governed outreach and replies</b>
                      <span className="small muted">
                        Eligible target leads can receive grounded first-touch emails, replies and due follow-ups automatically.
                        Concepts, legal/contract changes and anything sensitive still need a human. Start in canary or manual until the reply quality is proven.
                      </span>
                    </div>
                    <Pill tone={autopilotForm.mode === "manual" ? "warn" : autopilotForm.mode === "canary" ? "info" : "good"}>
                      {modeLabel(autopilotForm.mode)}
                    </Pill>
                  </div>

                  <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span className="small muted">
                      Quick presets: Max reach = 30 new + 20 follow-ups + 50 replies/day, every day 08:00–20:00 EAT, enterprise/core/high-ticket/small tiers (scheduler still paces about one outreach per 15 minutes). Choose Mode + Save to activate.
                    </span>
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      <button
                        className="ghost"
                        type="button"
                        onClick={() => setAutopilotForm({ ...autopilotForm, ...AUTOPILOT_REACH_PRESET, allowedTiers: [...(AUTOPILOT_REACH_PRESET.allowedTiers ?? [])], allowedCountries: [...(AUTOPILOT_REACH_PRESET.allowedCountries ?? [])] })}
                      >
                        Max-reach preset
                      </button>
                      <button
                        className="ghost"
                        type="button"
                        onClick={() => setAutopilotForm({ ...autopilotForm, ...AUTOPILOT_WARMUP_PRESET, allowedTiers: [...(AUTOPILOT_WARMUP_PRESET.allowedTiers ?? [])], allowedCountries: [...(AUTOPILOT_WARMUP_PRESET.allowedCountries ?? [])] })}
                      >
                        Warmup preset
                      </button>
                    </div>
                  </div>

                  <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                    <label className="col" style={{ gap: 4, minWidth: 220 }}>
                      <span className="small muted">Mode</span>
                      <select
                        value={autopilotForm.mode}
                        onChange={(event) => setAutopilotForm({ ...autopilotForm, mode: event.target.value as AutopilotPolicy["mode"] })}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      >
                        <option value="manual">Manual — approve every send</option>
                        <option value="canary">Canary — auto-send a small daily batch</option>
                        <option value="autopilot">Autopilot — auto-send within daily caps</option>
                      </select>
                    </label>
                    {([
                      ["dailyOutreachCap", "New outreach cap / day"],
                      ["dailyFollowupCap", "Follow-up cap / day"],
                      ["dailyReplyCap", "Reply cap / day"],
                      ["minOpportunity", "Min opportunity"],
                      ["minConfidence", "Min confidence"],
                      ["minContactQuality", "Min contact quality"],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="col" style={{ gap: 4, width: 130 }}>
                        <span className="small muted">{label}</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={Number((autopilotForm as unknown as Record<string, unknown>)[key] ?? 0)}
                          onChange={(event) => setAutopilotForm({ ...autopilotForm, [key]: numberOrZero(event.target.value) })}
                          style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                        />
                      </label>
                    ))}
                  </div>

                  {autopilotForm.mode === "canary" && (
                    <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                      {([
                        ["canaryOutreachCap", "Canary new cap / day"],
                        ["canaryFollowupCap", "Canary follow-up cap / day"],
                        ["canaryReplyCap", "Canary reply cap / day"],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="col" style={{ gap: 4, width: 160 }}>
                          <span className="small muted">{label}</span>
                          <input
                            type="number"
                            min={0}
                            max={50}
                            value={Number((autopilotForm as unknown as Record<string, unknown>)[key] ?? 0)}
                            onChange={(event) => setAutopilotForm({ ...autopilotForm, [key]: numberOrZero(event.target.value) })}
                            style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                          />
                        </label>
                      ))}
                    </div>
                  )}

                  <div className="row" style={{ gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
                    <div className="col" style={{ gap: 4 }}>
                      <span className="small muted">Auto-send tiers</span>
                      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
                        {([
                          ["core", "Core mid-market"],
                          ["high_ticket_local", "High-ticket local"],
                          ["enterprise", "Enterprise"],
                          ["small", "Small"],
                          ["micro", "Micro"],
                        ] as const).map(([tier, label]) => (
                          <label key={tier} className="row" style={{ gap: 4, alignItems: "center" }}>
                            <input
                              type="checkbox"
                              checked={autopilotForm.allowedTiers.includes(tier)}
                              onChange={(event) => setAutopilotForm({
                                ...autopilotForm,
                                allowedTiers: event.target.checked
                                  ? [...new Set([...autopilotForm.allowedTiers, tier])]
                                  : autopilotForm.allowedTiers.filter((t) => t !== tier),
                              })}
                            />
                            <span className="small">{label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <label className="col" style={{ gap: 4, minWidth: 170 }}>
                      <span className="small muted">Allowed countries (ISO, comma-separated)</span>
                      <input
                        value={autopilotForm.allowedCountries.join(", ")}
                        onChange={(event) => setAutopilotForm({
                          ...autopilotForm,
                          allowedCountries: event.target.value.split(/[\s,]+/).map((v) => v.trim().toUpperCase()).filter(Boolean),
                        })}
                        placeholder="KE"
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      />
                    </label>
                    <label className="col" style={{ gap: 4, width: 120 }}>
                      <span className="small muted">Quiet from (0–23)</span>
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={autopilotForm.quietStartHour}
                        onChange={(event) => setAutopilotForm({ ...autopilotForm, quietStartHour: numberOrZero(event.target.value) })}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      />
                    </label>
                    <label className="col" style={{ gap: 4, width: 120 }}>
                      <span className="small muted">Quiet to (0–23)</span>
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={autopilotForm.quietEndHour}
                        onChange={(event) => setAutopilotForm({ ...autopilotForm, quietEndHour: numberOrZero(event.target.value) })}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      />
                    </label>
                    <label className="row" style={{ gap: 4, alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={autopilotForm.autoFollowUps}
                        onChange={(event) => setAutopilotForm({ ...autopilotForm, autoFollowUps: event.target.checked })}
                      />
                      <span className="small">Auto follow-ups (3/7/14 days)</span>
                    </label>
                    <label className="row" style={{ gap: 4, alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={autopilotForm.weekdaysOnly}
                        onChange={(event) => setAutopilotForm({ ...autopilotForm, weekdaysOnly: event.target.checked })}
                      />
                      <span className="small">Weekdays only</span>
                    </label>
                  </div>

                  <span className="small muted">
                    Quiet hours use the workspace offset (UTC+{Math.round(autopilotForm.timezoneOffsetMinutes / 60)}). Every cold/follow-up email is screened for valid syntax, business-domain match, safe role inbox and MX/mailbox verification before sending; generic role inboxes without website proof stay unsent. Local businesses without a verified email contact should be reached by phone or WhatsApp. Enterprise, small and micro tiers stay human-reviewed by default.
                    Safety rules: opt-outs, demotions and suppressed emails stop at once; legal, negotiation, complaints, AI-identity questions, contract edits, procurement and closing requests escalate to you.
                    Concepts and non-standard contracts are never auto-sent.
                  </span>

                  {autopilot && (
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      <Pill tone="info">Today · {autopilot.activity.date}</Pill>
                      <Pill tone="neutral">{autopilot.activity.sentToday.new} new auto-sent</Pill>
                      <Pill tone="neutral">{autopilot.activity.sentToday.reply} replies auto-sent</Pill>
                      <Pill tone="neutral">{autopilot.activity.sentToday.follow_up} follow-ups auto-sent</Pill>
                    </div>
                  )}

                  <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <button className="primary" type="button" disabled={!live || autopilotBusy} onClick={() => void onSaveAutopilot()}>
                      {autopilotBusy ? "Saving…" : "Save autopilot policy"}
                    </button>
                    <button className="ghost" type="button" disabled={!live || agentBusy} onClick={() => void onRunPipeline()}>
                      {agentBusy ? "Running…" : "Run pipeline + autopilot now"}
                    </button>
                    <span className="small muted">
                      {autopilotForm.mode === "manual"
                        ? "Manual mode: no automatic send."
                        : `Caps: ${autopilotForm.mode === "canary" ? Math.min(autopilotForm.dailyOutreachCap, autopilotForm.canaryOutreachCap) : autopilotForm.dailyOutreachCap} new, ${autopilotForm.mode === "canary" ? Math.min(autopilotForm.dailyFollowupCap, autopilotForm.canaryFollowupCap) : autopilotForm.dailyFollowupCap} follow-ups, ${autopilotForm.mode === "canary" ? Math.min(autopilotForm.dailyReplyCap, autopilotForm.canaryReplyCap) : autopilotForm.dailyReplyCap} replies per local day.`}
                    </span>
                  </div>

                  {live && (leads ?? []).filter((lead) => lead.escalated).length > 0 && (
                    <div className="col" style={{ gap: 6 }}>
                      <span className="kicker">Escalated · waiting for you</span>
                      {(leads ?? []).filter((lead) => lead.escalated).slice(0, 8).map((lead) => (
                        <div className="row" key={lead.id} style={{ justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span className="small">
                            <b>{lead.business}</b> · {lead.escalationReason ?? "needs human review"}
                          </span>
                          <button
                            className="ghost"
                            type="button"
                            disabled={resumingLeadId === lead.id}
                            onClick={() => void onResumeAutopilot(lead)}
                            style={{ minHeight: 34, padding: "4px 10px", fontSize: 12 }}
                          >
                            {resumingLeadId === lead.id ? "Resuming…" : "Resume autopilot"}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {autopilot && autopilot.activity.recentDrafts.length > 0 && (
                    <div className="col" style={{ gap: 6 }}>
                      <span className="kicker">Recent auto-sent</span>
                      {autopilot.activity.recentDrafts.slice(0, 6).map((item) => (
                        <div className="row" key={item.id} style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                          <span className="small">
                            <b>{item.business ?? "Lead"}</b> · {item.kind === "reply" ? "reply" : item.kind === "follow_up" ? "follow-up" : "new outreach"} · {item.subject ?? "(no subject)"}
                          </span>
                          <span className="small muted">{item.reviewedAt ? shortDate(item.reviewedAt) : ""} · {item.deliveryStatus ?? item.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="fd-split">
                <div className="card col">
                  <span className="kicker">Persona</span>
                  <b>MEDYSPACE voice</b>
                  <span className="small muted">Direct, warm, specific. Sound human, never pretend to be human.</span>
                  <ul className="fd-rules">
                    <li>One specific detail per message</li>
                    <li>One ask per message</li>
                    <li>No “I hope this finds you well”</li>
                    <li>No invented claims or urgency</li>
                    <li>Escalate pricing and complaints to a human</li>
                  </ul>
                </div>

                <div className="card col">
                  <span className="kicker">Connection</span>
                  {!apiEnabled() && <span className="small muted">API URL is not configured for this build.</span>}
                  {apiEnabled() && !getToken() && (
                    <form className="col" onSubmit={onSignIn} style={{ gap: 8 }}>
                      <span className="small muted">Sign in to load live Desk data.</span>
                      <input
                        type="email"
                        required
                        placeholder="you@medyspace.co.ke"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      />
                      <input
                        type="password"
                        required
                        autoComplete="current-password"
                        placeholder="Password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                      />
                      <button className="primary" type="submit" disabled={busy}>
                        {busy ? "Connecting…" : "Connect"}
                      </button>
                    </form>
                  )}
                  {apiEnabled() && getToken() && (
                    <div className="col" style={{ gap: 8 }}>
                      <Pill tone="good">Connected</Pill>
                      <button
                        className="ghost"
                        type="button"
                        onClick={signOutToLogin}
                      >
                        Sign out
                      </button>
                    </div>
                  )}

                  <span className="kicker" style={{ marginTop: 12 }}>Channels</span>
                  {(socialAccounts ?? []).map((account) => (
                    <div className="row" key={account.id} style={{ justifyContent: "space-between" }}>
                      <span className="small">
                        {account.platform}
                        {account.handle ? ` · @${account.handle}` : ""}
                      </span>
                      <Pill tone={account.connected ? "good" : "warn"}>
                        {account.connected ? "connected" : account.status}
                      </Pill>
                    </div>
                  ))}
                  {(!socialAccounts || socialAccounts.length === 0) && (
                    <span className="small muted">No accounts connected yet.</span>
                  )}

                  <form className="col" style={{ gap: 8, marginTop: 8 }} onSubmit={onConnectAccount}>
                    <select
                      value={accountPlatform}
                      onChange={(event) => setAccountPlatform(event.target.value)}
                      style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                    >
                      <option value="instagram">Instagram</option>
                      <option value="facebook">Facebook page</option>
                      <option value="threads">Threads</option>
                      <option value="tiktok">TikTok</option>
                    </select>
                    <input
                      placeholder="Handle (optional)"
                      value={accountHandle}
                      onChange={(event) => setAccountHandle(event.target.value)}
                      style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                    />
                    <input
                      placeholder="IG user id / Page id / TikTok open_id"
                      value={accountExternal}
                      onChange={(event) => setAccountExternal(event.target.value)}
                      style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                    />
                    <input
                      type="password"
                      placeholder="Access token"
                      value={accountToken}
                      onChange={(event) => setAccountToken(event.target.value)}
                      style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.15)" }}
                    />
                    <button
                      className="primary"
                      type="submit"
                      disabled={accountBusy || !accountExternal.trim() || !accountToken.trim()}
                    >
                      {accountBusy ? "Connecting…" : "Connect channel"}
                    </button>
                  </form>
                  <span className="fd-note">
                    Tokens are sealed before storage and never returned by the API.
                  </span>
                </div>
              </div>

              <div className="card col" style={{ gap: 10 }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                  <div className="col" style={{ gap: 3 }}>
                    <span className="kicker">Suppression list</span>
                    <b>Never email these addresses again</b>
                    <span className="small muted">Bounces and complaints are added automatically from Resend webhooks. You can also add an address manually if someone asked not to be contacted or you know it is invalid. Matching leads are marked and open email drafts are rejected.</span>
                  </div>
                  <Pill tone={suppressions.length > 0 ? "warn" : "neutral"}>{suppressions.length} suppressed</Pill>
                </div>
                <form className="g-row g-row--end" onSubmit={(event) => void onAddSuppression(event)}>
                  <label className="g-label" style={{ flex: 1, minWidth: 230 }}>
                    <span>Email address</span>
                    <input className="g-input" type="email" value={suppressionEmail} onChange={(event) => setSuppressionEmail(event.target.value)} placeholder="name@example.com" autoComplete="off" />
                  </label>
                  <button className="ghost" type="submit" disabled={!live || suppressionBusy || !suppressionEmail.trim()}>
                    {suppressionBusy ? "Saving..." : "Suppress address"}
                  </button>
                </form>
                {suppressions.length === 0 && <span className="small muted">No suppressed addresses. This is a good sign.</span>}
                {suppressions.length > 0 && (
                  <div className="col" style={{ gap: 5, maxHeight: 240, overflowY: "auto" }}>
                    {suppressions.map((item) => (
                      <div key={item.id} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", padding: "7px 9px", borderRadius: 9, background: "var(--surface-2)" }}>
                        <div className="col" style={{ gap: 1 }}>
                          <span className="small"><b>{item.email}</b></span>
                          <span className="small muted">{item.reason} · {item.createdAt ? shortDate(item.createdAt) : ""}</span>
                        </div>
                        <button className="ghost" type="button" disabled={!live || suppressionBusy} onClick={() => void onDeleteSuppression(item)} style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }}>Remove</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card col" style={{ gap: 10 }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                  <div className="col" style={{ gap: 3 }}>
                    <span className="kicker">Your data</span>
                    <b>Export everything in this workspace</b>
                    <span className="small muted">Download a JSON file with your profile, workspace policy (sending, Front Desk, Social Studio), leads, threads and messages, drafts, social posts, concepts, assets metadata, playbooks and suppressions. API keys and binary files are never included. Use Concept Studio ZIP export for full concept files and assets.</span>
                  </div>
                  <button className="primary" type="button" disabled={!live || exportBusy} onClick={() => void onExportWorkspace()}>
                    {exportBusy ? "Preparing export..." : "Download workspace JSON"}
                  </button>
                </div>
                <span className="small muted">Your data belongs to you. Nothing is shared with anyone else; external AI providers only receive the context needed for the request you trigger.</span>
              </div>
            </section>
          )}

          <footer className="fd-footer small muted">
            {APP_NAME} Desk · v0.1.0 · {live ? "live data" : "preview data"}
          </footer>
        </div>
      </main>
      {paletteOpen && (() => {
        const navItems = NAV_GROUPS.flatMap((group) => group.items.map((item) => ({
          label: item.label,
          hint: item.hint,
          group: group.label,
          run: () => setScreen(item.id),
        })));
        const quickActions = [
          { label: "Open Growth OS checkup", hint: "Growth · Score, next actions & inbox", group: "Action", run: () => { setScreen("growth"); setGrowthTab("overview"); } },
          { label: "Edit Business Truth", hint: "Growth OS · one source of truth", group: "Action", run: () => { setScreen("growth"); setGrowthTab("truth"); } },
          { label: "Google visibility checklist & numbers", hint: "Growth OS · Visibility", group: "Action", run: () => { setScreen("growth"); setGrowthTab("visibility"); } },
          { label: "Attribution & UTM link builder", hint: "Growth OS · Source-to-booking", group: "Action", run: () => { setScreen("growth"); setGrowthTab("attribution"); } },
          { label: "Generate product shot or video", hint: "Media Studio · Image & video", group: "Action", run: () => { setScreen("media"); setMediaTab("generate"); } },
          { label: "Create free offer cards", hint: "Media Studio · Offer cards", group: "Action", run: () => { setScreen("media"); setMediaTab("offercards"); } },
          { label: "Build a how-to-find-us arrival page", hint: "Media Studio · How to find us", group: "Action", run: () => { setScreen("media"); setMediaTab("arrival"); } },
          { label: "Social inbox — draft a reply", hint: "Social Studio · Inbox", group: "Action", run: () => { setScreen("social"); setSocialTab("inbox"); } },
          { label: "Generate weekly content plan", hint: "Social Studio · Content calendar", group: "Action", run: () => { setScreen("social"); setSocialTab("calendar"); } },
          { label: "Plan an ad campaign", hint: "Social Studio · Ads planner", group: "Action", run: () => { setScreen("social"); setSocialTab("ads"); } },
          { label: "Public booking page", hint: "Front Desk · Bookings", group: "Action", run: () => { setScreen("frontdesk"); setFrontdeskTab("bookings"); } },
          { label: "Edit services, hours & FAQ", hint: "Front Desk · Setup", group: "Action", run: () => { setScreen("frontdesk"); setFrontdeskTab("setup"); } },
          { label: "Import leads from CSV", hint: "Leads · Import", group: "Action", run: () => { setScreen("pipeline"); setImportOpen(true); } },
          { label: "Publish a live website", hint: "Concept Studio", group: "Action", run: () => setScreen("concepts") },
        ];
        const query = paletteQuery.trim().toLowerCase();
        const all = [...quickActions, ...navItems];
        const filtered = (query ? all.filter((item) => `${item.label} ${item.hint} ${item.group}`.toLowerCase().includes(query)) : all).slice(0, 18);
        return (
          <div className="palette-backdrop" onClick={() => setPaletteOpen(false)}>
            <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onClick={(event) => event.stopPropagation()}>
              <input
                autoFocus
                value={paletteQuery}
                onChange={(event) => setPaletteQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && filtered[0]) {
                    event.preventDefault();
                    filtered[0].run();
                    setPaletteOpen(false);
                    setPaletteQuery("");
                  }
                }}
                placeholder="Jump to a screen or action..."
                aria-label="Search screens and actions"
              />
              <div className="palette-list">
                {filtered.length === 0 && <span className="small muted" style={{ padding: 10 }}>No matches. Try "social", "booking", "import" or "concept".</span>}
                {filtered.map((item, index) => (
                  <button
                    key={item.group + ":" + item.label}
                    type="button"
                    className="palette-item"
                    onClick={() => { item.run(); setPaletteOpen(false); setPaletteQuery(""); if (item.label === "Front Desk" || item.label === "Social Studio" || item.label === "Concept Studio") { /* screen already set by run */ } }}
                  >
                    <span className="col" style={{ gap: 1 }}>
                      <b className="small">{item.label}</b>
                      <span className="small muted">{item.hint}</span>
                    </span>
                    <span className="small muted">{index === 0 && query ? "Enter" : item.group}</span>
                  </button>
                ))}
              </div>
              <span className="small muted">Ctrl / Cmd + K opens this anywhere · Esc closes</span>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
