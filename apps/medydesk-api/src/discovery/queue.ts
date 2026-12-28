/**
 * Hosted discovery queue.
 *
 * Stored in Workspace.policyJson.discovery (no schema migration) so it works
 * the moment the database is reachable. Any workspace can enqueue category +
 * area jobs; the Cloudflare keepalive worker calls the authenticated tick
 * endpoint on a schedule, which claims one queued job, runs the provider
 * waterfall, screens websites, and imports grounded Recon Cards for that
 * workspace. No local PC or task scheduler is required.
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { DISCOVERY_CATEGORIES, discoveryAreaList, discoveryCategoryList, matchDiscoveryCategory } from "./catalog.js";
import { buildDiscoveryCard, screenDiscoveryCandidates } from "./cards.js";
import {
  DISCOVERY_PROVIDERS,
  resolveDiscoveryArea,
  runProviderWaterfall,
  type ProviderAttempt,
  type ResolvedArea,
} from "./providers.js";

export type DiscoveryJobStatus = "queued" | "running" | "done" | "failed";

export interface DiscoveryJob {
  id: string;
  category: string;
  area: string;
  limit: number;
  status: DiscoveryJobStatus;
  attempts: number;
  createdBy?: string | null;
  createdAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  found?: number;
  imported?: number;
  screened?: number;
  providers?: ProviderAttempt[];
  error?: string | null;
}

interface RawDiscoveryState {
  jobs: DiscoveryJob[];
  updatedAt: string | null;
}

const MAX_JOBS = 40;
const MAX_QUEUED = 20;
const MAX_LIMIT = 10;

function policyObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown, max = 200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normaliseJob(raw: unknown): DiscoveryJob | null {
  const row = policyObject(raw);
  const id = str(row.id, 80);
  const def = matchDiscoveryCategory(str(row.category, 80));
  const area = str(row.area, 80);
  if (!id || !def || !area) return null;
  const statusRaw = str(row.status, 20);
  const status: DiscoveryJobStatus = ["queued", "running", "done", "failed"].includes(statusRaw) ? (statusRaw as DiscoveryJobStatus) : "queued";
  const limit = Math.max(1, Math.min(MAX_LIMIT, Math.round(Number(row.limit) || 6)));
  return {
    id,
    category: def.key,
    area,
    limit,
    status,
    attempts: Math.max(0, Math.round(Number(row.attempts) || 0)),
    createdBy: str(row.createdBy, 80) || null,
    createdAt: str(row.createdAt, 40) || new Date().toISOString(),
    startedAt: str(row.startedAt, 40) || null,
    finishedAt: str(row.finishedAt, 40) || null,
    ...(row.found != null ? { found: Math.max(0, Math.round(Number(row.found) || 0)) } : {}),
    ...(row.imported != null ? { imported: Math.max(0, Math.round(Number(row.imported) || 0)) } : {}),
    ...(row.screened != null ? { screened: Math.max(0, Math.round(Number(row.screened) || 0)) } : {}),
    ...(Array.isArray(row.providers) ? { providers: row.providers.slice(0, 6) as ProviderAttempt[] } : {}),
    error: str(row.error, 300) || null,
  };
}

export async function loadDiscoveryJobs(db: PrismaClient, workspaceId: string): Promise<DiscoveryJob[]> {
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } }).catch(() => null);
  const policy = policyObject(workspace?.policyJson);
  const state = policyObject(policy.discovery);
  const rawJobs = Array.isArray(state.jobs) ? state.jobs : [];
  return rawJobs.map(normaliseJob).filter((job): job is DiscoveryJob => Boolean(job)).slice(0, MAX_JOBS);
}

async function writeDiscoveryJobs(db: PrismaClient, workspaceId: string, jobs: DiscoveryJob[]): Promise<void> {
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } });
  if (!workspace) throw new Error("workspace_not_found");
  const policy = policyObject(workspace.policyJson);
  const trimmed = [
    ...jobs.filter((job) => job.status === "queued" || job.status === "running"),
    ...jobs
      .filter((job) => job.status !== "queued" && job.status !== "running")
      .sort((a, b) => String(b.finishedAt ?? b.createdAt).localeCompare(String(a.finishedAt ?? a.createdAt)))
      .slice(0, Math.max(0, MAX_JOBS - 20)),
  ].slice(0, MAX_JOBS);
  await db.workspace.update({
    where: { id: workspaceId },
    data: {
      policyJson: {
        ...policy,
        discovery: { jobs: trimmed, updatedAt: new Date().toISOString() },
      } as never,
    },
  });
}

export async function getDiscoveryQueue(db: PrismaClient, workspaceId: string) {
  const jobs = await loadDiscoveryJobs(db, workspaceId);
  const env = process.env as Record<string, string | undefined>;
  return {
    workspaceId,
    counts: {
      queued: jobs.filter((job) => job.status === "queued").length,
      running: jobs.filter((job) => job.status === "running").length,
      done: jobs.filter((job) => job.status === "done").length,
      failed: jobs.filter((job) => job.status === "failed").length,
    },
    jobs: [...jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 25),
    providers: DISCOVERY_PROVIDERS.map((provider) => ({
      id: provider.id,
      label: provider.label,
      configured: provider.available(env),
    })),
    categories: discoveryCategoryList(),
    areas: discoveryAreaList(),
    note: "Hosted discovery runs from the scheduled worker. Screened cards are imported into this workspace only.",
  };
}

export async function enqueueDiscoveryJobs(
  db: PrismaClient,
  workspaceId: string,
  requests: Array<{ category?: unknown; area?: unknown; limit?: unknown }>,
  opts: { createdBy?: string | null } = {},
): Promise<{ queued: DiscoveryJob[]; skipped: Array<{ reason: string; category?: string; area?: string }>; totalQueued: number }> {
  const existing = await loadDiscoveryJobs(db, workspaceId);
  const activeCount = existing.filter((job) => job.status === "queued" || job.status === "running").length;
  const existingKeys = new Set(existing.filter((job) => job.status === "queued" || job.status === "running").map((job) => `${job.category}:${job.area.toLowerCase()}`));
  const queued: DiscoveryJob[] = [];
  const skipped: Array<{ reason: string; category?: string; area?: string }> = [];
  const nowIso = new Date().toISOString();
  let active = activeCount;
  for (const raw of requests.slice(0, 12)) {
    const categoryInput = str(raw.category, 80);
    const area = str(raw.area, 80);
    const def = categoryInput ? matchDiscoveryCategory(categoryInput) : null;
    if (!def) {
      skipped.push({ reason: "unsupported_category", category: categoryInput });
      continue;
    }
    if (!area) {
      skipped.push({ reason: "area_required", category: def.key });
      continue;
    }
    const key = `${def.key}:${area.toLowerCase()}`;
    if (existingKeys.has(key)) {
      skipped.push({ reason: "already_queued", category: def.key, area });
      continue;
    }
    if (active >= MAX_QUEUED) {
      skipped.push({ reason: "queue_full", category: def.key, area });
      continue;
    }
    const limit = Math.max(1, Math.min(MAX_LIMIT, Math.round(Number(raw.limit) || 6)));
    const job: DiscoveryJob = {
      id: `dj_${randomUUID().slice(0, 10)}`,
      category: def.key,
      area,
      limit,
      status: "queued",
      attempts: 0,
      createdBy: opts.createdBy ?? null,
      createdAt: nowIso,
    };
    queued.push(job);
    existingKeys.add(key);
    active += 1;
  }
  if (queued.length) await writeDiscoveryJobs(db, workspaceId, [...existing, ...queued]);
  return { queued, skipped, totalQueued: active };
}

export async function cancelDiscoveryJob(db: PrismaClient, workspaceId: string, jobId: string): Promise<boolean> {
  const existing = await loadDiscoveryJobs(db, workspaceId);
  const target = existing.find((job) => job.id === jobId);
  if (!target || target.status !== "queued") return false;
  await writeDiscoveryJobs(db, workspaceId, existing.filter((job) => job.id !== jobId));
  return true;
}

async function claimJob(db: PrismaClient, workspaceId: string, jobs: DiscoveryJob[], jobId: string): Promise<DiscoveryJob | null> {
  const index = jobs.findIndex((job) => job.id === jobId && job.status === "queued");
  if (index === -1) return null;
  const claimed: DiscoveryJob = {
    ...jobs[index]!,
    status: "running",
    attempts: jobs[index]!.attempts + 1,
    startedAt: new Date().toISOString(),
    error: null,
  };
  const next = jobs.map((job, i) => (i === index ? claimed : job));
  await writeDiscoveryJobs(db, workspaceId, next);
  return claimed;
}

async function finishJob(db: PrismaClient, workspaceId: string, jobs: DiscoveryJob[], jobId: string, patch: Partial<DiscoveryJob>): Promise<DiscoveryJob> {
  const next = jobs.map((job) => (job.id === jobId ? { ...job, ...patch, finishedAt: new Date().toISOString() } : job));
  await writeDiscoveryJobs(db, workspaceId, next);
  return next.find((job) => job.id === jobId)!;
}

export interface DiscoveryTickResult {
  processed: boolean;
  reason?: string;
  workspaceId?: string;
  job?: DiscoveryJob;
  found?: number;
  imported?: number;
  screened?: number;
  attempts?: ProviderAttempt[];
}

async function processJob(
  db: PrismaClient,
  workspaceId: string,
  jobs: DiscoveryJob[],
  job: DiscoveryJob,
  opts: { fetchImpl?: typeof fetch; now?: Date; geocoder?: (area: string) => Promise<ResolvedArea | null> },
): Promise<DiscoveryTickResult> {
  const def = DISCOVERY_CATEGORIES[job.category];
  if (!def) {
    const failed = await finishJob(db, workspaceId, jobs, job.id, { status: "failed", error: "unsupported_category" });
    return { processed: true, workspaceId, job: failed };
  }
  try {
    const area = await resolveDiscoveryArea(job.area, {
      fetchImpl: opts.fetchImpl,
      ...(opts.geocoder ? { geocoder: opts.geocoder } : {}),
    });
    if (!area) throw new Error("unknown_area");
    const waterfall = await runProviderWaterfall(
      DISCOVERY_PROVIDERS,
      { category: def.key, area: area.label, limit: job.limit },
      area,
      { limit: job.limit, fetchImpl: opts.fetchImpl, now: opts.now, env: process.env as Record<string, string | undefined> },
    );
    const providerSucceeded = waterfall.attempts.some((attempt) => attempt.ok);
    if (!waterfall.candidates.length && !providerSucceeded) {
      const error = waterfall.attempts.map((attempt) => `${attempt.provider}:${attempt.error ?? "failed"}`).join("; ").slice(0, 280) || "providers_unavailable";
      const failed = await finishJob(db, workspaceId, jobs, job.id, {
        status: "failed", providers: waterfall.attempts, found: 0, imported: 0, screened: 0, error,
      });
      return { processed: true, workspaceId, job: failed, found: 0, imported: 0, screened: 0, attempts: waterfall.attempts };
    }
    const now = opts.now ?? new Date();
    const screenedCandidates = await screenDiscoveryCandidates(waterfall.candidates, {
      fetchImpl: opts.fetchImpl,
      timeoutMs: 5500,
      concurrency: 4,
      observedAt: now.toISOString(),
    });
    let imported = 0;
    let screened = 0;
    for (const item of screenedCandidates) {
      if (item.screening) screened += 1;
      const built = buildDiscoveryCard(item.candidate, item.screening, { now });
      const { workspaceId: _ws, status: _status, ...rowFields } = built.row as typeof built.row & { workspaceId?: string; status?: string };
      const existing = await db.reconCard.findUnique({
        where: { workspaceId_cardId: { workspaceId, cardId: built.cardId } },
        select: { status: true },
      }).catch(() => null);
      if (existing) {
        await db.reconCard.update({
          where: { workspaceId_cardId: { workspaceId, cardId: built.cardId } },
          data: {
            name: built.row.name,
            categoryGroup: built.row.categoryGroup,
            area: built.row.area,
            summary: built.row.summary,
            offer: built.row.offer,
            channel: built.row.channel,
            presence: built.row.presence,
            reach: built.row.reach,
            gap: built.row.gap,
            fit: built.row.fit,
            value: built.row.value,
            priority: built.row.priority,
            opportunity: built.row.opportunity,
            accountFit: built.row.accountFit,
            accountTier: built.row.accountTier,
            contactQuality: built.row.contactQuality,
            contactLabel: built.row.contactLabel,
            confidence: built.row.confidence,
            cardJson: built.row.cardJson as never,
            observedAt: built.row.observedAt,
          },
        });
      } else {
        await db.reconCard.create({
          data: {
            workspaceId,
            ...rowFields,
            cardJson: built.row.cardJson as never,
          } as never,
        });
        imported += 1;
      }
    }
    const done = await finishJob(db, workspaceId, jobs, job.id, {
      status: "done",
      found: waterfall.candidates.length,
      imported,
      screened,
      providers: waterfall.attempts,
      error: null,
    });
    return { processed: true, workspaceId, job: done, found: waterfall.candidates.length, imported, screened, attempts: waterfall.attempts };
  } catch (error) {
    const failed = await finishJob(db, workspaceId, jobs, job.id, {
      status: "failed",
      error: String((error as Error)?.message ?? error).slice(0, 280),
    });
    return { processed: true, workspaceId, job: failed };
  }
}

/** Process the next queued discovery job from any workspace (or one target workspace). */
export async function processDiscoveryTick(
  db: PrismaClient,
  opts: { workspaceId?: string; fetchImpl?: typeof fetch; now?: Date; geocoder?: (area: string) => Promise<ResolvedArea | null> } = {},
): Promise<DiscoveryTickResult> {
  let candidates: Array<{ workspaceId: string; job: DiscoveryJob; jobs: DiscoveryJob[] }> = [];
  if (opts.workspaceId) {
    const jobs = await loadDiscoveryJobs(db, opts.workspaceId);
    const job = jobs.find((item) => item.status === "queued");
    if (job) candidates = [{ workspaceId: opts.workspaceId, job, jobs }];
  } else {
    const workspaces = await db.workspace.findMany({ select: { id: true, policyJson: true }, take: 200 });
    for (const workspace of workspaces) {
      const policy = policyObject(workspace.policyJson);
      const state = policyObject(policy.discovery);
      const rawJobs = Array.isArray(state.jobs) ? state.jobs : [];
      const jobs = rawJobs.map(normaliseJob).filter((job): job is DiscoveryJob => Boolean(job));
      const job = jobs.find((item) => item.status === "queued");
      if (job) {
        candidates.push({ workspaceId: workspace.id, job, jobs });
        if (candidates.length >= 5) break;
      }
    }
  }
  if (!candidates.length) return { processed: false, reason: "queue_empty" };
  for (const entry of candidates) {
    const claimed = await claimJob(db, entry.workspaceId, entry.jobs, entry.job.id);
    if (!claimed) continue;
    return processJob(db, entry.workspaceId, entry.jobs, claimed, opts);
  }
  return { processed: false, reason: "queue_empty" };
}
