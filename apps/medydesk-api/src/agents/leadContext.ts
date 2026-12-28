/**
 * Shared lead grounding context used by drafting, channel messages, review
 * and research dossier endpoints. Everything here is read-only and derives
 * only from what is already stored on the lead + workspace profile.
 */
import type { PrismaClient } from "@prisma/client";
import { detectPersona, type Persona } from "./persona.js";
import { loadActivePlaybook, loadProfile, type BusinessProfile, type PlaybookConfig } from "./profile.js";
import type { OutreachFact, OutreachFinding, OutreachInput } from "./outreach.js";

type Json = Record<string, unknown>;

export function asRecord(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

export function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export interface LeadLike {
  id: string;
  workspaceId?: string;
  business: string;
  contactName?: string | null;
  category?: string | null;
  area?: string | null;
  source?: string | null;
  stage?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  notes?: string | null;
  score?: number | null;
  qualificationJson?: unknown;
  emailStatus?: string | null;
  lastContactAt?: Date | string | null;
  createdAt?: Date | string | null;
}

export interface LeadContext {
  qualification: Json;
  recon: Json;
  evidence: string[];
  findings: OutreachFinding[];
  offer: string | null;
  rationale: string | null;
  summary: string | null;
  persona: Persona;
  profile: BusinessProfile;
  playbook: PlaybookConfig | null;
  facts: OutreachFact[];
  input: OutreachInput;
}

export function findingsFromRecon(recon: Json): OutreachFinding[] {
  if (!Array.isArray(recon.findings)) return [];
  return recon.findings
    .filter((item): item is Json => typeof item === "object" && item !== null)
    .map((item) => ({
      code: asString(item.code) || undefined,
      title: asString(item.title) || undefined,
      category: asString(item.category) || undefined,
      severity: asString(item.severity) || undefined,
      plainImpact: asString(item.plainImpact) || undefined,
      claim: asString(item.claim) || undefined,
    }))
    .filter((item) => Object.values(item).some(Boolean));
}

export function evidenceFromLead(lead: LeadLike, recon: Json): string[] {
  if (Array.isArray(recon.evidenceClaims)) {
    return recon.evidenceClaims.filter((claim): claim is string => typeof claim === "string" && claim.trim().length > 0).slice(0, 8);
  }
  return String(lead.notes ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•]\s*/, "").trim())
    .filter((line) => line.length > 24)
    .slice(0, 5);
}

export function offerFromRecon(
  recon: Json,
  findings: OutreachFinding[],
  playbook: PlaybookConfig | null,
): { offer: string | null; rationale: string | null } {
  let offer = asString(recon.offer) || null;
  let rationale = asString(recon.rationale) || null;
  if (!offer && playbook?.offerRules && findings.length) {
    const codes = findings.map((finding) => finding.code).filter((code): code is string => Boolean(code));
    const rule = playbook.offerRules.find((item) => item.when?.some((code) => codes.includes(code)));
    if (rule) {
      offer = rule.offer;
      rationale = rationale ?? rule.pitch;
    }
  }
  return { offer, rationale };
}

export async function buildLeadContext(db: PrismaClient, workspaceId: string, lead: LeadLike): Promise<LeadContext> {
  const qualification = asRecord(lead.qualificationJson);
  const recon = asRecord(qualification.recon);
  const evidence = evidenceFromLead(lead, recon);
  const findings = findingsFromRecon(recon);
  const [profile, activePlaybook, factRows] = await Promise.all([
    loadProfile(db, workspaceId),
    loadActivePlaybook(db, workspaceId),
    db.workspaceFact.findMany({
      where: { workspaceId, active: true },
      orderBy: [{ kind: "asc" }, { title: "asc" }],
      take: 40,
    }),
  ]);
  const playbook = activePlaybook?.config ?? null;
  const { offer, rationale } = offerFromRecon(recon, findings, playbook);
  const facts: OutreachFact[] = factRows.map((fact) => ({ kind: fact.kind, title: fact.title, body: fact.body }));
  const persona = detectPersona({
    text: [asString(qualification.lastMessage), asString(qualification.personaReply)].filter(Boolean).join("\n"),
    email: lead.email ?? null,
  });
  const opportunity = Number(recon.opportunity);
  const websiteScore = Number(recon.websiteScore);
  const input: OutreachInput = {
    business: lead.business,
    contactName: lead.contactName ?? null,
    category: lead.category ?? null,
    area: lead.area ?? null,
    website: lead.website ?? null,
    evidence,
    findings,
    offer,
    channel: "email",
    rationale,
    summary: asString(recon.summary) || null,
    persona,
    company: {
      name: profile.companyName,
      description: profile.description,
      offers: profile.offers,
      website: profile.website,
      signature: profile.signature,
    },
    facts,
    opportunityScore: recon.opportunity != null && Number.isFinite(opportunity) ? opportunity : lead.score ?? null,
    websiteScore: recon.websiteScore != null && Number.isFinite(websiteScore) ? websiteScore : null,
    accountTier: asString(recon.accountTier) || null,
  };
  return { qualification, recon, evidence, findings, offer, rationale, summary: input.summary ?? null, persona, profile, playbook, facts, input };
}
