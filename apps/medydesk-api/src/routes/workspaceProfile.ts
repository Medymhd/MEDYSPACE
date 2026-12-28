import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import {
  createPlaybookFromTemplate,
  draftProfileFromWebsite,
  listPlaybooks,
  loadProfile,
  normaliseProfile,
  saveProfile,
  templateList,
} from "../agents/profile.js";
import { mergeTruthFromProfile } from "../growth/truth.js";

type Json = Record<string, unknown>;

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}

function queryOf(req: FastifyRequest): Json {
  const query = (req.query ?? {}) as unknown;
  return typeof query === "object" && query !== null ? (query as Json) : {};
}

function workspaceOf(req: FastifyRequest, body: Json = {}): string {
  const query = queryOf(req);
  if (typeof query.workspaceId === "string" && query.workspaceId.trim()) return query.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}

export function workspaceProfileRoutes(app: FastifyInstance, db: PrismaClient): void {
  app.get("/v1/agents/profile", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const profile = await loadProfile(db, workspaceId);
    return reply.send({ profile });
  });

  app.put("/v1/agents/profile", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (body.companyName !== undefined && !String(body.companyName).trim()) {
      return reply.status(400).send({ error: "companyName required" });
    }
    const profile = await saveProfile(db, workspaceId, body);
    await mergeTruthFromProfile(db, workspaceId, profile).catch(() => null);
    return reply.send({ profile });
  });

  app.post("/v1/agents/profile/from-website", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const website = typeof body.website === "string" ? body.website.trim() : "";
    if (!website) return reply.status(400).send({ error: "website required" });
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId } }).catch(() => null);
    try {
      const drafted = await draftProfileFromWebsite(website, workspace?.name ?? "Your company");
      return reply.send(drafted);
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      if (message === "invalid_url") return reply.status(400).send({ error: "invalid_url" });
      return reply.status(502).send({ error: "website_fetch_failed", detail: message.slice(0, 160) });
    }
  });

  app.get("/v1/agents/playbook-templates", async (_req, reply) => {
    return reply.send({ templates: templateList() });
  });

  app.get("/v1/agents/playbooks", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await listPlaybooks(db, workspaceId);
    return reply.send({
      playbooks: rows.map((row) => ({
        id: row.id,
        name: row.name,
        template: row.template,
        description: row.description,
        active: row.active,
        config: row.configJson,
        updatedAt: row.updatedAt,
      })),
    });
  });

  app.post("/v1/agents/playbooks/from-template", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const templateId = typeof body.templateId === "string" ? body.templateId.trim() : "";
    if (!templateId) return reply.status(400).send({ error: "templateId required" });
    const activate = body.activate !== false;
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : undefined;
    try {
      const row = await createPlaybookFromTemplate(db, workspaceId, templateId, { activate, name });
      return reply.send({ playbook: { id: row.id, name: row.name, template: row.template, description: row.description, active: row.active, config: row.configJson, updatedAt: row.updatedAt } });
    } catch (e) {
      if (String((e as Error)?.message ?? "").includes("unknown_template")) {
        return reply.status(404).send({ error: "unknown_template" });
      }
      return reply.status(500).send({ error: "playbook_create_failed" });
    }
  });

  app.patch("/v1/agents/playbooks/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = typeof (req.params as { id?: string })?.id === "string" ? String((req.params as { id?: string }).id) : "";
    const row = await db.workspacePlaybook.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "playbook_not_found" });
    const data: Json = {};
    if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
    if (typeof body.description === "string") data.description = body.description.trim();
    if (typeof body.active === "boolean") {
      if (body.active) await db.workspacePlaybook.updateMany({ where: { workspaceId, active: true }, data: { active: false } });
      data.active = body.active;
    }
    if (body.config && typeof body.config === "object") data.configJson = body.config as never;
    if (Object.keys(data).length === 0) return reply.status(400).send({ error: "nothing_to_update" });
    const updated = await db.workspacePlaybook.update({ where: { id: row.id }, data: data as never });
    return reply.send({ playbook: { id: updated.id, name: updated.name, template: updated.template, description: updated.description, active: updated.active, config: updated.configJson, updatedAt: updated.updatedAt } });
  });

  app.delete("/v1/agents/playbooks/:id", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string })?.id ?? "");
    const row = await db.workspacePlaybook.findFirst({ where: { id, workspaceId } });
    if (!row) return reply.status(404).send({ error: "playbook_not_found" });
    await db.workspacePlaybook.delete({ where: { id: row.id } });
    return reply.send({ ok: true });
  });
}
