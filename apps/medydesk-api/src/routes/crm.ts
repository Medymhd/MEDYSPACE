/**
 * CRM support routes: CSV lead import, suppression list management and a
 * full workspace data export. Everything is workspace-scoped.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { suppressEmail } from "../agents/suppression.js";
import { assertRole } from "./workspaces.js";
import {
  filterNewLeads,
  leadDedupeKeys,
  mapRowsToLeads,
  normaliseImportRows,
  parseCsv,
  type ImportedLeadRow,
  type ImportSkip,
} from "../desk/csv.js";

type Json = Record<string, unknown>;

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Json) : {};
}

function queryOf(req: FastifyRequest): Json {
  const query = (req.query ?? {}) as unknown;
  return typeof query === "object" && query !== null ? (query as Json) : {};
}

function workspaceOf(req: FastifyRequest, body: Json = {}): string {
  const q = queryOf(req);
  if (typeof q.workspaceId === "string" && q.workspaceId.trim()) return q.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}

function str(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function jsonSafe(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) out[key] = jsonSafe(entry);
    return out;
  }
  return value;
}

export function crmRoutes(app: FastifyInstance, db: PrismaClient): void {
  /** Import leads from CSV text or an array of row objects. Dedupes against existing leads. */
  app.post("/v1/desk/leads/import", { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const csv = typeof body.csv === "string" ? body.csv : "";
    const rawRows = Array.isArray(body.rows) ? body.rows.filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null) : null;
    if (!csv.trim() && (!rawRows || !rawRows.length)) {
      return reply.status(400).send({ error: "csv_or_rows_required", hint: "Paste CSV text, upload a .csv file or pass rows." });
    }
    if (csv.length > 1_500_000) return reply.status(413).send({ error: "csv_too_large", hint: "Keep imports under about 1,000 rows per batch." });
    const parsed = rawRows && rawRows.length
      ? normaliseImportRows(rawRows)
      : mapRowsToLeads(parseCsv(csv, csv.includes("\t") && !csv.includes(",") ? "\t" : csv.split("\n")[0]?.includes(";") && !csv.split("\n")[0]?.includes(",") ? ";" : ","));
    const existing = await db.deskLead.findMany({
      where: { workspaceId },
      select: { business: true, area: true, email: true, phone: true, website: true },
      take: 20000,
    });
    const existingKeys = new Set<string>();
    for (const lead of existing) for (const key of leadDedupeKeys(lead)) existingKeys.add(key);
    const { fresh, duplicates } = filterNewLeads(parsed.leads, existingKeys);
    const source = str(body.source, 80) || "Import";
    const errors: ImportSkip[] = [...parsed.errors];
    let imported = 0;
    for (let i = 0; i < fresh.length; i += 25) {
      const batch = fresh.slice(i, i + 25);
      const results = await Promise.all(
        batch.map(async (lead) => {
          try {
            const row = lead as ImportedLeadRow & { rowNumber: number };
            await db.deskLead.create({
              data: {
                workspaceId,
                business: row.business,
                category: row.category,
                area: row.area,
                contactName: row.contactName,
                email: row.email,
                phone: row.phone,
                website: row.website,
                source: row.source || source,
                notes: row.notes,
                stage: "New",
                qualificationJson: { imported: { via: "csv", row: row.rowNumber } } as never,
              },
            });
            return true;
          } catch {
            errors.push({ row: lead.rowNumber, reason: "save_failed", business: lead.business });
            return false;
          }
        }),
      );
      imported += results.filter(Boolean).length;
    }
    return reply.status(201).send({
      imported,
      skipped: duplicates.length + errors.length,
      duplicates: duplicates.slice(0, 50),
      errors: errors.slice(0, 50),
      totalRows: parsed.leads.length + parsed.errors.length,
      note: imported
        ? `${imported} lead${imported === 1 ? "" : "s"} imported. Nothing was contacted; new leads start in the New stage.`
        : "No new leads were imported. Every row was either a duplicate or missing a business name.",
    });
  });

  app.get("/v1/desk/suppressions", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.emailSuppression.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return reply.send({ suppressions: rows.map(jsonSafe) });
  });

  app.post("/v1/desk/suppressions", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const allowed = await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]);
    if (!allowed) return reply.status(403).send({ error: "owner or admin required" });
    const email = str(body.email, 200).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply.status(400).send({ error: "valid email required" });
    const result = await suppressEmail(db, { workspaceId, email, reason: "suppressed", providerMessageId: null });
    const row = await db.emailSuppression.findUnique({ where: { workspaceId_email: { workspaceId, email } } });
    return reply.status(201).send({
      suppression: row ? jsonSafe(row) : null,
      ...result,
      note: "Address suppressed. Matching leads are marked and open email drafts are rejected. Remove from this list only if the address is valid again.",
    });
  });

  app.delete("/v1/desk/suppressions/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const allowed = await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]);
    if (!allowed) return reply.status(403).send({ error: "owner or admin required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const result = await db.emailSuppression.deleteMany({ where: { id, workspaceId } });
    if (!result.count) return reply.status(404).send({ error: "suppression_not_found" });
    return reply.send({ ok: true });
  });

  /** Plain JSON export of the workspace's Desk data for privacy/ownership. */
  app.get("/v1/desk/workspace-export", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) return reply.status(404).send({ error: "workspace_not_found" });
    const [profile, leads, threads, drafts, socialPosts, socialAccounts, conceptProjects, conceptAssets, playbooks, suppressions, runs] = await Promise.all([
      db.workspaceProfile.findUnique({ where: { workspaceId } }).catch(() => null),
      db.deskLead.findMany({ where: { workspaceId }, take: 5000 }).catch(() => []),
      db.deskThread.findMany({ where: { workspaceId }, orderBy: { lastActivityAt: "desc" }, take: 500 }).catch(() => []),
      db.deskDraft.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 2000 }).catch(() => []),
      db.socialPost.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 1000 }).catch(() => []),
      db.socialAccount.findMany({ where: { workspaceId }, select: { id: true, platform: true, handle: true, externalId: true, status: true, tokenExpiry: true, createdAt: true, updatedAt: true } }).catch(() => []),
      db.conceptProject.findMany({
        where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 300,
        select: {
          id: true, leadId: true, business: true, category: true, city: true, title: true, artDirection: true, signatureMoment: true,
          tier: true, status: true, shareStatus: true, briefJson: true, copyJson: true, tokensJson: true, qaJson: true, feedbackJson: true,
          storyboardJson: true, modelRoutingJson: true, memoryJson: true, createdAt: true, updatedAt: true, approvedAt: true,
        },
      }).catch(() => []),
      db.conceptAsset.findMany({
        where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 500,
        select: { id: true, kind: true, filename: true, mimeType: true, sizeBytes: true, width: true, height: true, validationJson: true, projectId: true, leadId: true, createdAt: true },
      }).catch(() => []),
      db.workspacePlaybook.findMany({ where: { workspaceId } }).catch(() => []),
      db.emailSuppression.findMany({ where: { workspaceId }, take: 1000 }).catch(() => []),
      db.agentRun.findMany({ where: { workspaceId }, orderBy: { startedAt: "desc" }, take: 200 }).catch(() => []),
    ]);
    const threadIds = threads.map((t) => t.id);
    const messages = threadIds.length
      ? await db.deskMessage.findMany({ where: { threadId: { in: threadIds } }, orderBy: { sentAt: "asc" }, take: 5000 }).catch(() => [])
      : [];
    const exportedAt = new Date().toISOString();
    const payload = jsonSafe({
      export: { product: "MEDYSPACE Desk", exportedAt, workspaceId, note: "Includes workspace data stored in Desk. Binary files are listed in conceptAssets metadata; use Concept Studio ZIP export for full concept files. API keys are never included." },
      workspace: { id: workspace.id, name: workspace.name, plan: workspace.plan, policyJson: workspace.policyJson, createdAt: workspace.createdAt },
      profile,
      leads,
      threads,
      messages,
      drafts,
      socialPosts,
      socialAccounts,
      conceptProjects,
      conceptAssets,
      playbooks,
      suppressions,
      agentRuns: runs,
    });
    const filename = `medyspace-desk-export-${workspaceId.slice(0, 8)}-${exportedAt.slice(0, 10)}.json`;
    return reply
      .header("content-type", "application/json; charset=utf-8")
      .header("content-disposition", `attachment; filename="${filename}"`)
      .header("cache-control", "no-store")
      .send(JSON.stringify(payload, null, 2));
  });
}
