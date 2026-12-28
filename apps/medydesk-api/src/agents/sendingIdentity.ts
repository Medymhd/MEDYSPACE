/**
 * Per-workspace sending identity + sending-domain DNS health.
 *
 * Stored in Workspace.policyJson.sending so no schema migration is required.
 * The default identity remains the platform sender until a workspace saves its
 * own from name / reply-to / physical address. Custom From addresses must be
 * verified in Resend; the health check reports SPF, DKIM, DMARC and MX state.
 */
import { resolveMx, resolveTxt } from "node:dns/promises";
import type { PrismaClient } from "@prisma/client";
import { env } from "../env.js";

export interface SendingIdentity {
  fromName: string;
  fromEmail: string;
  replyTo: string;
  physicalAddress: string;
  sendingDomain: string;
}

export interface DomainHealthCheck {
  status: "pass" | "missing";
  value: string;
}

export interface DomainHealth {
  domain: string;
  spf: DomainHealthCheck;
  dkim: DomainHealthCheck;
  dmarc: DomainHealthCheck & { policy?: string };
  mx: DomainHealthCheck;
  score: number;
  health: "healthy" | "watch" | "missing";
  checkedAt: string;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function parseAddressHeader(raw: string): { name: string; email: string } {
  const value = String(raw ?? "").trim();
  const angle = value.match(/^(.*)<([^>]+)>$/);
  if (angle) {
    return {
      name: (angle[1] ?? "").trim().replace(/^"|"$/g, ""),
      email: (angle[2] ?? "").trim().toLowerCase(),
    };
  }
  return { name: "", email: value.toLowerCase() };
}

export function defaultSendingIdentity(): SendingIdentity {
  const parsed = parseAddressHeader(env.emailFrom);
  const fromEmail = EMAIL_RE.test(parsed.email) ? parsed.email : "hello@medyspace.co.ke";
  const replyTo = EMAIL_RE.test(env.emailReplyTo) ? env.emailReplyTo : fromEmail;
  return {
    fromName: parsed.name || "MEDYSPACE",
    fromEmail,
    replyTo,
    physicalAddress: "",
    sendingDomain: fromEmail.split("@")[1] ?? "medyspace.co.ke",
  };
}

export function normaliseSendingIdentity(input: Record<string, unknown>, base: SendingIdentity): SendingIdentity {
  const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const fromName = str(input.fromName, 80) || base.fromName;
  const candidateFrom = str(input.fromEmail, 200).toLowerCase();
  const fromEmail = EMAIL_RE.test(candidateFrom) ? candidateFrom : base.fromEmail;
  const candidateReply = str(input.replyTo, 200).toLowerCase();
  const replyTo = EMAIL_RE.test(candidateReply) ? candidateReply : fromEmail;
  const physicalAddress = str(input.physicalAddress, 240);
  const candidateDomain = str(input.sendingDomain, 180).toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  const sendingDomain = /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidateDomain)
    ? candidateDomain
    : fromEmail.split("@")[1] ?? base.sendingDomain;
  return { fromName, fromEmail, replyTo, physicalAddress, sendingDomain };
}

function policyObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function loadSendingIdentity(db: PrismaClient, workspaceId: string): Promise<SendingIdentity> {
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } }).catch(() => null);
  const sending = policyObject(policyObject(workspace?.policyJson).sending);
  return normaliseSendingIdentity(sending, defaultSendingIdentity());
}

export async function saveSendingIdentity(db: PrismaClient, workspaceId: string, input: Record<string, unknown>): Promise<SendingIdentity> {
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } });
  if (!workspace) throw new Error("workspace_not_found");
  const policy = policyObject(workspace.policyJson);
  const currentSending = policyObject(policy.sending);
  const next = normaliseSendingIdentity(input, normaliseSendingIdentity(currentSending, defaultSendingIdentity()));
  await db.workspace.update({
    where: { id: workspaceId },
    data: { policyJson: { ...policy, sending: next } as never },
  });
  return next;
}

export function buildFromHeader(identity: SendingIdentity): string {
  return identity.fromName ? `${identity.fromName} <${identity.fromEmail}>` : identity.fromEmail;
}

/** Append the workspace postal identity when configured, once. */
export function appendComplianceFooter(body: string, identity: SendingIdentity): string {
  const text = String(body ?? "");
  if (!identity.physicalAddress) return text;
  if (text.toLowerCase().includes(identity.physicalAddress.toLowerCase())) return text;
  const line = [identity.fromName, identity.physicalAddress].filter(Boolean).join(" · ");
  return `${text.trimEnd()}\n${line}`;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function textRecords(name: string): Promise<string[]> {
  try {
    const rows = await withTimeout(resolveTxt(name), 3000, [] as string[][]);
    return rows.map((parts) => parts.join(""));
  } catch {
    return [];
  }
}

export async function checkDomainHealth(rawDomain: string): Promise<DomainHealth> {
  const domain = String(rawDomain ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  const checkedAt = new Date().toISOString();
  const empty: DomainHealthCheck = { status: "missing", value: "" };
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    return {
      domain,
      spf: empty,
      dkim: empty,
      dmarc: empty,
      mx: empty,
      score: 0,
      health: "missing",
      checkedAt,
    };
  }
  const [rootTxt, sendTxt, dkimTxt, dmarcTxt, mxRecords] = await Promise.all([
    textRecords(domain),
    textRecords(`send.${domain}`),
    textRecords(`resend._domainkey.${domain}`),
    textRecords(`_dmarc.${domain}`),
    withTimeout(resolveMx(domain).catch(() => []), 3000, [] as Array<{ exchange: string; priority: number }>),
  ]);

  const spfRecord = [...sendTxt, ...rootTxt].find((record) => /^v=spf1\b/i.test(record));
  const spf: DomainHealthCheck = spfRecord
    ? { status: "pass", value: spfRecord.slice(0, 200) }
    : { status: "missing", value: "" };

  const dkimRecord = dkimTxt.find((record) => /v=DKIM1|(?:^|;)\s*p=/i.test(record));
  const dkim: DomainHealthCheck = dkimRecord
    ? { status: "pass", value: "DKIM key published (resend._domainkey)" }
    : { status: "missing", value: "" };

  const dmarcRecord = dmarcTxt.find((record) => /^v=DMARC1\b/i.test(record));
  const policyMatch = dmarcRecord?.match(/\bp=([a-z]+)/i);
  const dmarcCheck: DomainHealthCheck & { policy?: string } = dmarcRecord
    ? { status: "pass", value: dmarcRecord.slice(0, 200), ...(policyMatch?.[1] ? { policy: policyMatch[1].toLowerCase() } : {}) }
    : { status: "missing", value: "" };

  const mx: DomainHealthCheck = mxRecords.length
    ? { status: "pass", value: mxRecords.map((r) => r.exchange).filter(Boolean).slice(0, 3).join(", ") }
    : { status: "missing", value: "" };

  const score = (spf.status === "pass" ? 25 : 0) + (dkim.status === "pass" ? 30 : 0) + (dmarcCheck.status === "pass" ? 25 : 0) + (mx.status === "pass" ? 20 : 0);
  return {
    domain,
    spf,
    dkim,
    dmarc: dmarcCheck,
    mx,
    score,
    health: score >= 80 ? "healthy" : score >= 45 ? "watch" : "missing",
    checkedAt,
  };
}
