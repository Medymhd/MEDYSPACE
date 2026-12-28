/**
 * Research dossier with citations for a lead.
 *
 * Compiles only stored, sourced facts: recon evidence, findings with source
 * URLs, formation of contact routes, workspace facts and the relationship
 * timeline. The dossier makes it explicit where each claim came from and what
 * is still unknown, so drafting can ground on evidence instead of vibes.
 */
import { asRecord, asString, evidenceFromLead, findingsFromRecon, offerFromRecon, type LeadLike } from "./leadContext.js";
import { buildRelationshipMemory, type MemoryDraft, type MemoryMessage, type MemoryThread, type RelationshipMemory } from "./relationshipMemory.js";

export interface DossierCitation {
  id: string;
  kind: "website" | "recon_evidence" | "recon_finding" | "listing" | "memory" | "relationship" | "qualification";
  label: string;
  url?: string | null;
  claim: string;
  observedAt?: string | null;
}

export interface DossierEvidenceItem {
  claim: string;
  citationId: string | null;
  sourceUrl?: string | null;
  observedAt?: string | null;
}

export interface DossierFindingItem {
  code: string;
  title: string;
  severity: string;
  plainImpact: string;
  sourceUrl?: string | null;
  citationId: string | null;
}

export interface ResearchDossier {
  leadId: string;
  business: string;
  generatedAt: string;
  summary: string;
  identity: {
    category: string | null;
    area: string | null;
    website: string | null;
    contactName: string | null;
    email: string | null;
    phone: string | null;
    source: string | null;
    stage: string;
    emailStatus: string | null;
    accountTier: string | null;
    opportunity: number | null;
    confidence: number | null;
    contactQuality: number | null;
    offer: string | null;
    rationale: string | null;
  };
  verifiedFindings: DossierFindingItem[];
  evidence: DossierEvidenceItem[];
  contactRoutes: Array<{ kind: string; value: string; quality: string; observed: boolean }>;
  buyingSignals: string[];
  knownFacts: Array<{ key: string; value: string }>;
  gaps: string[];
  citations: DossierCitation[];
  relationship: RelationshipMemory;
}

function validUrl(raw: unknown): string | null {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function hostnameOf(raw: string | null | undefined): string {
  if (!raw) return "";
  try {
    return new URL(raw).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function buildResearchDossier(input: {
  lead: LeadLike & { id: string; stage?: string | null; emailStatus?: string | null; optOut?: boolean | null; demoted?: boolean | null; escalated?: boolean | null; escalationReason?: string | null };
  reconCard?: unknown;
  facts?: Array<{ kind: string; title: string; body: string; source?: string | null }>;
  threads?: MemoryThread[];
  messages?: MemoryMessage[];
  drafts?: MemoryDraft[];
  playbook?: Parameters<typeof offerFromRecon>[2];
  now?: Date;
}): ResearchDossier {
  const { lead } = input;
  const now = input.now ?? new Date();
  const qualification = asRecord(lead.qualificationJson);
  const recon = asRecord(qualification.recon);
  const card = asRecord(input.reconCard);
  const rawEvidence = evidenceFromLead(lead, recon);
  const findings = findingsFromRecon(recon);
  const { offer, rationale } = offerFromRecon(recon, findings, input.playbook ?? null);
  const relationship = buildRelationshipMemory({
    lead,
    threads: input.threads ?? [],
    messages: input.messages ?? [],
    drafts: input.drafts ?? [],
    now,
  });

  const citations: DossierCitation[] = [];
  const addCitation = (citation: Omit<DossierCitation, "id">): DossierCitation => {
    const next = { ...citation, id: `c${citations.length + 1}` };
    citations.push(next);
    return next;
  };

  const website = validUrl(lead.website) ?? validUrl(asRecord(card.identity).website) ?? null;
  const websiteHost = hostnameOf(website);
  const websiteCitation = website
    ? addCitation({
        kind: "website",
        label: websiteHost || "Business website",
        url: website,
        claim: `Business website on file: ${websiteHost || website}`,
        observedAt: null,
      })
    : null;

  // Prefer card-level evidence with source URLs when available.
  const cardEvidence = Array.isArray(card.evidence) ? card.evidence.map(asRecord) : [];
  const evidence: DossierEvidenceItem[] = [];
  const seenClaims = new Set<string>();
  for (const item of cardEvidence.slice(0, 12)) {
    const claim = asString(item.claim);
    if (!claim || seenClaims.has(claim.toLowerCase())) continue;
    seenClaims.add(claim.toLowerCase());
    const sourceUrl = validUrl(item.sourceUrl) ?? null;
    const method = asString(item.method);
    const observedAt = asString(item.observedAt) || asString(item.retrievedAt) || null;
    const citation = addCitation({
      kind: sourceUrl ? "listing" : "recon_evidence",
      label: method === "overture_attr" ? "Public listing" : sourceUrl ? hostnameOf(sourceUrl) || "Public page" : "Recon evidence",
      url: sourceUrl,
      claim,
      observedAt,
    });
    evidence.push({ claim, citationId: citation.id, sourceUrl, observedAt });
  }
  for (const claim of rawEvidence) {
    if (seenClaims.has(claim.toLowerCase())) continue;
    seenClaims.add(claim.toLowerCase());
    const citation = addCitation({
      kind: websiteCitation ? "website" : "listing",
      label: websiteCitation ? websiteHost : "Screening evidence",
      url: website,
      claim,
      observedAt: asString(recon.promotedAt) || null,
    });
    evidence.push({ claim, citationId: citation.id, sourceUrl: website, observedAt: citation.observedAt ?? null });
  }

  const reconFindingRows = Array.isArray(recon.findings) ? recon.findings.map(asRecord) : [];
  const verifiedFindings: DossierFindingItem[] = findings.map((finding) => {
    const sourceUrl = validUrl((finding as { sourceUrl?: unknown }).sourceUrl)
      ?? validUrl(reconFindingRows.find((row) => asString(row.code) === finding.code)?.sourceUrl)
      ?? null;
    const claim = finding.plainImpact || finding.claim || finding.title || finding.code || "Observed finding";
    const citation = addCitation({
      kind: "recon_finding",
      label: finding.title || finding.code || "Measured finding",
      url: sourceUrl,
      claim,
      observedAt: asString(recon.promotedAt) || null,
    });
    return {
      code: finding.code ?? "",
      title: finding.title ?? finding.code ?? "Finding",
      severity: finding.severity ?? "info",
      plainImpact: claim,
      sourceUrl,
      citationId: citation.id,
    };
  });

  const contacts = Array.isArray(card.contacts) ? card.contacts.map(asRecord) : [];
  const contactRoutes: ResearchDossier["contactRoutes"] = [];
  if (lead.email) {
    const formatRoute = String(lead.email).toLowerCase();
    const observed = contacts.some((contact) =>
      asString(contact.type) === "email" &&
      asString(contact.value).toLowerCase() === formatRoute &&
      ["site_fetch", "observed", "verified"].includes(asString(contact.verified) || asString(contact.source)),
    );
    contactRoutes.push({
      kind: "email",
      value: lead.email,
      quality: lead.emailStatus ? `email status: ${lead.emailStatus}` : observed ? "observed on business website" : "from listing / profile",
      observed,
    });
  }
  if (lead.phone) contactRoutes.push({ kind: "phone", value: lead.phone, quality: "phone / WhatsApp route", observed: contacts.some((c) => asString(c.type) === "phone") || Boolean(lead.phone) });
  if (website) contactRoutes.push({ kind: "website", value: website, quality: "public website", observed: true });
  const linkedinUrl = validUrl(qualification.linkedinUrl);
  if (linkedinUrl) contactRoutes.push({ kind: "linkedin", value: linkedinUrl, quality: "LinkedIn profile on file", observed: true });

  const factCitations: DossierCitation[] = [];
  for (const fact of (input.facts ?? []).slice(0, 8)) {
    const url = validUrl(fact.source);
    const citation = addCitation({
      kind: "memory",
      label: `Workspace ${fact.kind}: ${fact.title}`,
      url,
      claim: fact.body.slice(0, 300),
      observedAt: null,
    });
    factCitations.push(citation);
    void url;
  }

  const knownFacts = Object.entries(relationship.known).map(([key, value]) => ({ key, value }));
  for (const fact of knownFacts.slice(0, 12)) {
    addCitation({
      kind: "qualification",
      label: `Qualification field: ${fact.key}`,
      claim: `${fact.key}: ${fact.value.slice(0, 240)}`,
      observedAt: null,
    });
  }

  const buyingSignals: string[] = [];
  const opportunity = Number(recon.opportunity);
  const gap = Number(recon.gap);
  const confidence = Number(recon.confidence);
  const contactQuality = Number(recon.contactQuality);
  if (Number.isFinite(opportunity) && opportunity >= 80) buyingSignals.push(`High public-proxy opportunity score (${Math.round(opportunity)}/100).`);
  if (Number.isFinite(gap) && gap >= 50) buyingSignals.push(`Large measured gap between current presence and customer expectations (${Math.round(gap)}/100).`);
  if (Number.isFinite(contactQuality) && contactQuality >= 55) buyingSignals.push("Usable direct contact route identified.");
  if (Array.isArray(recon.findings) && recon.findings.length > 0) buyingSignals.push(`${recon.findings.length} measured website finding${recon.findings.length === 1 ? "" : "s"} on record.`);
  if (relationship.lastIntent && ["positive", "question", "commit"].includes(relationship.lastIntent.intent)) {
    buyingSignals.push(`Latest human reply is ${relationship.lastIntent.intent}.`);
  }
  if (knownFacts.some((fact) => fact.key === "timeline" || fact.key === "need")) buyingSignals.push("Prospect has shared need/timeline details.");

  const gaps: string[] = [];
  for (const question of relationship.openQuestions) gaps.push(question);
  if (!lead.email) gaps.push("No email address on file.");
  if (!lead.phone) gaps.push("No phone / WhatsApp number on file.");
  if (!findings.length) gaps.push("No measured website findings recorded yet; avoid claiming specific website problems.");
  if (Number.isFinite(confidence) && confidence < 50) gaps.push("Screening confidence is below 50; verify facts before sending.");

  const tier = asString(recon.accountTier) || null;
  const summaryParts = [
    `${lead.business}${lead.category ? ` (${lead.category})` : ""}${lead.area ? ` in ${lead.area}` : ""}.`,
    Number.isFinite(opportunity) ? `Opportunity ${Math.round(opportunity)}/100${tier ? ` · ${tier.replace(/_/g, " ")} tier` : ""}.` : "",
    verifiedFindings.length ? `${verifiedFindings.length} verified finding${verifiedFindings.length === 1 ? "" : "s"} with ${citations.length} citation${citations.length === 1 ? "" : "s"}.` : "No verified findings yet.",
    evidence.length ? `Top evidence: ${evidence[0]!.claim}` : "",
  ];

  return {
    leadId: lead.id,
    business: lead.business,
    generatedAt: now.toISOString(),
    summary: summaryParts.filter(Boolean).join(" "),
    identity: {
      category: lead.category ?? null,
      area: lead.area ?? null,
      website,
      contactName: lead.contactName ?? null,
      email: lead.email ?? null,
      phone: lead.phone ?? null,
      source: lead.source ?? null,
      stage: String(lead.stage ?? "New"),
      emailStatus: lead.emailStatus ?? null,
      accountTier: tier,
      opportunity: Number.isFinite(opportunity) ? Math.round(opportunity) : null,
      confidence: Number.isFinite(confidence) ? Math.round(confidence) : null,
      contactQuality: Number.isFinite(contactQuality) ? Math.round(contactQuality) : null,
      offer,
      rationale,
    },
    verifiedFindings,
    evidence,
    contactRoutes,
    buyingSignals,
    knownFacts,
    gaps,
    citations,
    relationship,
  };
}
