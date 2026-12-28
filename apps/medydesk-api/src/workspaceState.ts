/**
 * Small helpers for the schema-free workspace JSON store.
 *
 * Features added after the Neon free-plan pause keep their state in
 * Workspace.policyJson (or other existing JSON columns) so they work the
 * moment the database returns without a migration. Every helper does an
 * explicit read-modify-write of the policy object so unrelated sections
 * (sending, discovery, autopilot settings, ...) are preserved.
 */
import type { PrismaClient } from "@prisma/client";

export type Json = Record<string, unknown>;

export function asJsonObject(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

export function cleanText(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function cleanStringList(value: unknown, maxItems = 24, maxLength = 200): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[\n,;]/)
      : [];
  return raw
    .map((item) => cleanText(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

export async function loadWorkspacePolicy(db: PrismaClient, workspaceId: string): Promise<Json> {
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } }).catch(() => null);
  return asJsonObject(workspace?.policyJson);
}

// Serialize policy JSON read-modify-write operations per workspace within the
// API process so concurrent events, notifications and feature state never
// clobber each other's sections.
const policyQueues = new Map<string, Promise<unknown>>();

function enqueuePolicy<T>(workspaceId: string, task: () => Promise<T>): Promise<T> {
  const previous = policyQueues.get(workspaceId) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.catch(() => null);
  policyQueues.set(workspaceId, tail);
  void tail.finally(() => {
    if (policyQueues.get(workspaceId) === tail) policyQueues.delete(workspaceId);
  });
  return run;
}

export function savePolicySection(
  db: PrismaClient,
  workspaceId: string,
  key: string,
  value: unknown,
): Promise<Json> {
  return enqueuePolicy(workspaceId, async () => {
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } });
    if (!workspace) throw new Error("workspace_not_found");
    const policy = asJsonObject(workspace.policyJson);
    const next = { ...policy, [key]: value };
    await db.workspace.update({ where: { id: workspaceId }, data: { policyJson: next as never } });
    return next;
  });
}

export function updatePolicySection<T>(
  db: PrismaClient,
  workspaceId: string,
  key: string,
  updater: (current: unknown) => T | Promise<T>,
): Promise<T> {
  return enqueuePolicy(workspaceId, async () => {
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } });
    if (!workspace) throw new Error("workspace_not_found");
    const policy = asJsonObject(workspace.policyJson);
    const value = await updater(policy[key]);
    const next = { ...policy, [key]: value };
    await db.workspace.update({ where: { id: workspaceId }, data: { policyJson: next as never } });
    return value;
  });
}

/** Queued multi-section/whole-policy mutation; returns the updater's result. */
export function updateWorkspacePolicy<T>(
  db: PrismaClient,
  workspaceId: string,
  updater: (policy: Json) => { policy: Json; result: T } | Promise<{ policy: Json; result: T }>,
): Promise<T> {
  return enqueuePolicy(workspaceId, async () => {
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } });
    if (!workspace) throw new Error("workspace_not_found");
    const policy = asJsonObject(workspace.policyJson);
    const { policy: next, result } = await updater(policy);
    await db.workspace.update({ where: { id: workspaceId }, data: { policyJson: next as never } });
    return result;
  });
}

export interface WorkspaceNotification {
  id: string;
  kind: string;
  title: string;
  detail: string;
  href?: string;
  createdAt: string;
  read?: boolean;
}

/** Append a notification to the workspace's plain-language activity feed. */
export async function pushWorkspaceNotification(
  db: PrismaClient,
  workspaceId: string,
  input: { id?: string; kind: string; title: string; detail: string; href?: string },
): Promise<WorkspaceNotification | null> {
  try {
    const item: WorkspaceNotification = {
      id: input.id ?? `nt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      kind: input.kind,
      title: input.title.slice(0, 160),
      detail: input.detail.slice(0, 400),
      ...(input.href ? { href: input.href } : {}),
      createdAt: new Date().toISOString(),
    };
    await updatePolicySection<WorkspaceNotification[]>(db, workspaceId, "notifications", (current) => {
      const list = Array.isArray(current) ? (current as WorkspaceNotification[]) : [];
      return [item, ...list].slice(0, 60);
    });
    return item;
  } catch {
    return null;
  }
}

export function emailLooksValid(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim());
}

export function phoneDigits(value: string): string {
  return String(value ?? "").replace(/[^\d+]/g, "");
}

/** Normalise a Kenyan or international phone number to digits for wa.me links. */
export function whatsappNumber(value: string | null | undefined): string {
  let digits = String(value ?? "").replace(/[^\d]/g, "");
  if (digits.startsWith("0") && digits.length >= 9) digits = `254${digits.slice(1)}`;
  return digits;
}
