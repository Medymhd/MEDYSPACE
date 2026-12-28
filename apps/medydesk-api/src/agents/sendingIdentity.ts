/**
 * Per-workspace sending identity, mailbox pool, warmup and sending-domain DNS health.
 *
 * Stored in Workspace.policyJson.sending so no schema migration is required.
 * The default identity remains the platform sender until a workspace saves its
 * own from name / reply-to / physical address. Custom From addresses must be
 * verified in Resend; the health check reports SPF, DKIM, DMARC and MX state.
 *
 * Mailboxes are optional: when none are configured the primary identity sends
 * every message. When several mailboxes are configured, sends rotate across
 * active mailboxes that are still under their daily cap (including optional
 * warmup). Usage counters are kept per UTC day in the same policy JSON blob.
 */
import { createHash } from "node:crypto";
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

export interface SendingMailbox {
  id: string;
  name: string;
  fromEmail: string;
  replyTo: string;
  dailyCap: number;
  active: boolean;
}

export interface WarmupSettings {
  enabled: boolean;
  /** UTC calendar day the warmup ramp starts, YYYY-MM-DD. */
  startDate: string;
  initialDailyCap: number;
  incrementPerDay: number;
  maxDailyCap: number;
}

export interface SendingUsage {
  /** UTC calendar day these counters belong to, YYYY-MM-DD. */
  date: string;
  counts: Record<string, number>;
}

export interface SendingConfig {
  identity: SendingIdentity;
  mailboxes: SendingMailbox[];
  warmup: WarmupSettings;
  usage: SendingUsage;
}

export interface MailboxStatus extends SendingMailbox {
  todayUsed: number;
  todayCap: number;
}

export interface MailboxSelection {
  mailbox: SendingMailbox | null;
  capped: boolean;
  cap?: number;
  used?: number;
}

export interface SelectedSender {
  identity: SendingIdentity;
  mailbox: SendingMailbox | null;
  capped: boolean;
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

function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function defaultWarmupSettings(now = new Date()): WarmupSettings {
  return {
    enabled: false,
    startDate: utcDay(now),
    initialDailyCap: 5,
    incrementPerDay: 5,
    maxDailyCap: 30,
  };
}

export function normaliseWarmupSettings(input: unknown, base: WarmupSettings): WarmupSettings {
  const raw = policyObject(input);
  const startCandidate = typeof raw.startDate === "string" ? raw.startDate.trim().slice(0, 10) : "";
  const startValid = /^\d{4}-\d{2}-\d{2}$/.test(startCandidate) && Number.isFinite(Date.parse(`${startCandidate}T00:00:00Z`));
  const initialDailyCap = clampInt(raw.initialDailyCap, 1, 500, base.initialDailyCap);
  const incrementPerDay = clampInt(raw.incrementPerDay, 0, 200, base.incrementPerDay);
  const maxDailyCap = Math.max(initialDailyCap, clampInt(raw.maxDailyCap, 1, 1000, base.maxDailyCap));
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : base.enabled,
    startDate: startValid ? startCandidate : base.startDate,
    initialDailyCap,
    incrementPerDay,
    maxDailyCap,
  };
}

function mailboxId(email: string): string {
  return `mb_${createHash("sha1").update(email).digest("hex").slice(0, 10)}`;
}

export function normaliseMailboxes(input: unknown, identity: SendingIdentity): SendingMailbox[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: SendingMailbox[] = [];
  for (const item of input.slice(0, 12)) {
    const row = policyObject(item);
    const email = String(row.fromEmail ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    const replyCandidate = String(row.replyTo ?? "").trim().toLowerCase();
    const replyTo = EMAIL_RE.test(replyCandidate) ? replyCandidate : email;
    const name = typeof row.name === "string" && row.name.trim() ? row.name.trim().slice(0, 80) : identity.fromName;
    const idRaw = typeof row.id === "string" ? row.id.trim().slice(0, 60) : "";
    const id = /^[a-zA-Z0-9_-]{3,60}$/.test(idRaw) ? idRaw : mailboxId(email);
    out.push({
      id,
      name,
      fromEmail: email,
      replyTo,
      dailyCap: clampInt(row.dailyCap, 1, 500, 30),
      active: typeof row.active === "boolean" ? row.active : true,
    });
  }
  return out;
}

function normaliseUsage(value: unknown, today: string): SendingUsage {
  const raw = policyObject(value);
  if (raw.date !== today) return { date: today, counts: {} };
  const rawCounts = policyObject(raw.counts);
  const counts: Record<string, number> = {};
  for (const [key, rawCount] of Object.entries(rawCounts)) {
    const email = key.trim().toLowerCase();
    const count = Math.max(0, Math.round(Number(rawCount) || 0));
    if (email && count > 0) counts[email] = count;
  }
  return { date: today, counts };
}

export function normaliseSendingConfig(
  input: Record<string, unknown>,
  baseIdentity: SendingIdentity = defaultSendingIdentity(),
  now = new Date(),
): SendingConfig {
  const identity = normaliseSendingIdentity(input, baseIdentity);
  const warmup = normaliseWarmupSettings(input.warmup, defaultWarmupSettings(now));
  const mailboxes = normaliseMailboxes(input.mailboxes, identity);
  const usage = normaliseUsage(input.usage, utcDay(now));
  return { identity, mailboxes, warmup, usage };
}

/** Days elapsed since warmup start (0 on the first day, never negative). */
export function warmupDayIndex(warmup: WarmupSettings, now = new Date()): number {
  const start = Date.parse(`${warmup.startDate}T00:00:00Z`);
  if (!Number.isFinite(start)) return 0;
  const today = Date.parse(`${utcDay(now)}T00:00:00Z`);
  return Math.max(0, Math.floor((today - start) / 86_400_000));
}

export function warmupCap(warmup: WarmupSettings, now = new Date()): number {
  if (!warmup.enabled) return warmup.maxDailyCap;
  const ramp = warmup.initialDailyCap + warmupDayIndex(warmup, now) * warmup.incrementPerDay;
  return Math.max(1, Math.min(warmup.maxDailyCap, ramp));
}

/** Effective daily cap for one mailbox, honouring both its own limit and warmup. */
export function mailboxDailyCap(mailbox: Pick<SendingMailbox, "dailyCap">, warmup: WarmupSettings, now = new Date()): number {
  if (!warmup.enabled) return Math.max(1, Math.min(500, mailbox.dailyCap));
  return Math.max(1, Math.min(mailbox.dailyCap, warmup.maxDailyCap, warmupCap(warmup, now)));
}

function rotationRank(seed: string): number {
  return parseInt(createHash("sha1").update(seed).digest("hex").slice(0, 8), 16);
}

/**
 * Pure mailbox selection: active mailboxes under their effective daily cap,
 * least-used first, with a stable per-day rotation order as the tie-breaker.
 * Returns `{ mailbox: null, capped: false }` when no mailbox pool exists, and
 * `{ mailbox: null, capped: true }` when a pool exists but every mailbox is full.
 */
export function selectSendingMailbox(config: SendingConfig, now = new Date()): MailboxSelection {
  const active = config.mailboxes.filter((m) => m.active);
  if (!active.length) return { mailbox: null, capped: false };
  const today = utcDay(now);
  const usage = config.usage.date === today ? config.usage.counts : {};
  const pool = active.map((mailbox) => ({
    mailbox,
    cap: mailboxDailyCap(mailbox, config.warmup, now),
    used: Math.max(0, Math.round(Number(usage[mailbox.fromEmail] ?? 0))),
  }));
  const available = pool.filter((entry) => entry.used < entry.cap);
  if (!available.length) {
    return {
      mailbox: null,
      capped: true,
      cap: Math.max(...pool.map((entry) => entry.cap)),
      used: Math.min(...pool.map((entry) => entry.used)),
    };
  }
  available.sort((a, b) => {
    if (a.used !== b.used) return a.used - b.used;
    const aRank = rotationRank(`${a.mailbox.fromEmail}:${today}`);
    const bRank = rotationRank(`${b.mailbox.fromEmail}:${today}`);
    if (aRank !== bRank) return aRank - bRank;
    return a.mailbox.fromEmail.localeCompare(b.mailbox.fromEmail);
  });
  const pick = available[0]!;
  return { mailbox: pick.mailbox, capped: false, cap: pick.cap, used: pick.used };
}

export function identityForMailbox(base: SendingIdentity, mailbox: SendingMailbox): SendingIdentity {
  return {
    ...base,
    fromName: mailbox.name || base.fromName,
    fromEmail: mailbox.fromEmail,
    replyTo: mailbox.replyTo || mailbox.fromEmail,
    sendingDomain: mailbox.fromEmail.split("@")[1] ?? base.sendingDomain,
  };
}

export function mailboxStatuses(config: SendingConfig, now = new Date()): MailboxStatus[] {
  const today = utcDay(now);
  const usage = config.usage.date === today ? config.usage.counts : {};
  return config.mailboxes.map((mailbox) => ({
    ...mailbox,
    todayUsed: Math.max(0, Math.round(Number(usage[mailbox.fromEmail] ?? 0))),
    todayCap: mailboxDailyCap(mailbox, config.warmup, now),
  }));
}

export async function loadSendingConfig(db: PrismaClient, workspaceId: string): Promise<SendingConfig> {
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } }).catch(() => null);
  const sending = policyObject(policyObject(workspace?.policyJson).sending);
  return normaliseSendingConfig(sending, defaultSendingIdentity());
}

export async function saveSendingConfig(
  db: PrismaClient,
  workspaceId: string,
  input: Record<string, unknown>,
): Promise<SendingConfig> {
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } });
  if (!workspace) throw new Error("workspace_not_found");
  const policy = policyObject(workspace.policyJson);
  const rawCurrent = policyObject(policy.sending);
  const baseIdentity = normaliseSendingIdentity(rawCurrent, defaultSendingIdentity());
  const mergedRaw: Record<string, unknown> = { ...rawCurrent };
  for (const key of ["fromName", "fromEmail", "replyTo", "physicalAddress", "sendingDomain"] as const) {
    if (input[key] !== undefined) mergedRaw[key] = input[key];
  }
  if (input.mailboxes !== undefined) mergedRaw.mailboxes = input.mailboxes;
  if (input.warmup !== undefined) mergedRaw.warmup = input.warmup;
  const current = normaliseSendingConfig(rawCurrent, defaultSendingIdentity());
  const next = normaliseSendingConfig(mergedRaw, baseIdentity);
  // Preserve today's counter through a settings save; reset only on a new day.
  const usage = normaliseUsage(current.usage, utcDay(new Date()));
  const stored = {
    ...next.identity,
    mailboxes: next.mailboxes,
    warmup: next.warmup,
    usage,
  };
  await db.workspace.update({
    where: { id: workspaceId },
    data: { policyJson: { ...policy, sending: stored } as never },
  });
  return { ...next, usage };
}

export async function saveSendingIdentity(
  db: PrismaClient,
  workspaceId: string,
  input: Record<string, unknown>,
): Promise<SendingIdentity> {
  return (await saveSendingConfig(db, workspaceId, input)).identity;
}

export async function loadSendingIdentity(db: PrismaClient, workspaceId: string): Promise<SendingIdentity> {
  return (await loadSendingConfig(db, workspaceId)).identity;
}

/** Resolve which identity should send next; never returns a capped mailbox. */
export async function selectSendingSender(db: PrismaClient, workspaceId: string, now = new Date()): Promise<SelectedSender> {
  const config = await loadSendingConfig(db, workspaceId);
  const selection = selectSendingMailbox(config, now);
  if (selection.capped) return { identity: config.identity, mailbox: null, capped: true };
  if (!selection.mailbox) return { identity: config.identity, mailbox: null, capped: false };
  return { identity: identityForMailbox(config.identity, selection.mailbox), mailbox: selection.mailbox, capped: false };
}

/** Increment the per-day counter for a mailbox after a successful send. */
export async function recordSendingUse(
  db: PrismaClient,
  workspaceId: string,
  fromEmail: string,
  now = new Date(),
): Promise<void> {
  const email = String(fromEmail ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return;
  try {
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } });
    if (!workspace) return;
    const policy = policyObject(workspace.policyJson);
    const rawSending = policyObject(policy.sending);
    const today = utcDay(now);
    const usage = normaliseUsage(rawSending.usage, today);
    usage.counts[email] = (usage.counts[email] ?? 0) + 1;
    await db.workspace.update({
      where: { id: workspaceId },
      data: { policyJson: { ...policy, sending: { ...rawSending, usage } } as never },
    });
  } catch {
    // Accounting must never fail a message that was already accepted by the provider.
  }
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
