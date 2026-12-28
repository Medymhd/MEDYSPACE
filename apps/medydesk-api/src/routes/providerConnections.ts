import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { secretBox } from "../secrets.js";
import { writeAudit } from "../audit.js";
import { assertRole } from "./workspaces.js";
import { env } from "../env.js";

type Json = Record<string, unknown>;

const PROVIDERS = new Set(["groq", "gemini", "openrouter", "openai-compat"]);
const PROVIDER_BASE: Record<string, string> = {
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}

function workspaceOf(req: FastifyRequest, body: Json = {}): string {
  const q = (req.query ?? {}) as Json;
  if (typeof q.workspaceId === "string" && q.workspaceId.trim()) return q.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}

function text(value: unknown, max = 400): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeBaseUrl(raw: unknown): string | null {
  const value = text(raw, 500);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function view(row: Record<string, unknown>) {
  const meta = (typeof row.metadataJson === "object" && row.metadataJson ? row.metadataJson : {}) as Json;
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    provider: row.provider,
    authMode: row.authMode,
    status: row.status,
    hasKey: Boolean(row.secretRef),
    modelId: typeof meta.modelId === "string" ? meta.modelId : null,
    baseUrl: typeof meta.baseUrl === "string" ? meta.baseUrl : null,
    capabilities: Array.isArray(row.capabilities) ? row.capabilities : [],
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt ?? null,
  };
}

function defaultModel(provider: string, meta: Json): string {
  if (typeof meta.modelId === "string" && meta.modelId.trim()) return meta.modelId.trim();
  if (provider === "groq") return env.groqModel;
  if (provider === "gemini") return env.geminiModel;
  if (provider === "openrouter") return env.openrouterModel;
  return "";
}

export function providerConnectionRoutes(app: FastifyInstance, db: PrismaClient): void {
  /** List workspace BYOK connections (keys are never returned). */
  app.get("/v1/provider-connections", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.providerConnection.findMany({
      where: { workspaceId, NOT: { provider: { startsWith: "media_" } } },
      orderBy: { createdAt: "desc" },
    });
    return reply.send({ connections: rows.map((row) => view(row as unknown as Record<string, unknown>)) });
  });

  /** Save or replace a workspace-owned provider key, sealed with AES-256-GCM. */
  app.post("/v1/provider-connections", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!(await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]))) {
      return reply.status(403).send({ error: "owner_or_admin_required" });
    }
    const provider = text(body.provider, 40).toLowerCase();
    if (!PROVIDERS.has(provider)) {
      return reply.status(400).send({ error: "unsupported_provider", hint: "Use groq, gemini, openrouter or openai-compat." });
    }
    const secret = text(body.secret, 600);
    if (secret.length < 8) {
      return reply.status(400).send({ error: "secret_required", hint: "Paste the provider API key (at least 8 characters)." });
    }
    const modelId = text(body.modelId, 160);
    let baseUrl: string | null = null;
    if (provider === "openai-compat") {
      baseUrl = normalizeBaseUrl(body.baseUrl);
      if (!baseUrl) return reply.status(400).send({ error: "base_url_invalid", hint: "Enter a valid http(s) OpenAI-compatible base URL." });
      if (!modelId) return reply.status(400).send({ error: "model_required", hint: "Enter the model ID for this endpoint." });
    }
    const sealed = secretBox.seal(secret);
    const existing = await db.providerConnection.findFirst({
      where: { workspaceId, provider },
      orderBy: { createdAt: "desc" },
    });
    const metadata = {
      ...(modelId ? { modelId } : {}),
      ...(baseUrl ? { baseUrl } : {}),
    };
    const row = existing
      ? await db.providerConnection.update({
          where: { id: existing.id },
          data: { secretRef: sealed.sealed, authMode: "byok", status: "active", metadataJson: metadata as never },
        })
      : await db.providerConnection.create({
          data: {
            workspaceId,
            provider,
            authMode: "byok",
            secretRef: sealed.sealed,
            status: "active",
            capabilities: (provider === "gemini" ? ["chat", "structured_output"] : ["chat", "structured_output", "streaming"]) as never,
            metadataJson: metadata as never,
          },
        });
    await writeAudit(db, {
      workspaceId,
      actorType: "user",
      actorId: req.user!.userId,
      eventType: existing ? "provider.key_rotated" : "provider.connected",
      resourceType: "provider_connection",
      resourceId: row.id,
      metadataJson: { provider },
    });
    return reply.status(existing ? 200 : 201).send({ connection: view(row as unknown as Record<string, unknown>) });
  });

  /** One-token connectivity test for a saved BYOK connection. */
  app.post("/v1/provider-connections/:id/test", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    const id = String((req.params as { id?: string })?.id ?? "");
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!(await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]))) {
      return reply.status(403).send({ error: "owner_or_admin_required" });
    }
    const conn = await db.providerConnection.findFirst({ where: { id, workspaceId } });
    if (!conn) return reply.status(404).send({ error: "connection_not_found" });
    if (!conn.secretRef) return reply.status(400).send({ error: "connection_has_no_key" });
    let secret: string;
    try {
      secret = secretBox.open(conn.secretRef);
    } catch {
      return reply.status(400).send({ error: "secret_unreadable", hint: "Remove and save this key again." });
    }
    const meta = (conn.metadataJson ?? {}) as Json;
    const model = defaultModel(conn.provider, meta);
    if (!model) return reply.status(400).send({ error: "model_required" });
    const started = Date.now();
    try {
      if (conn.provider === "gemini") {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(secret)}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "ping" }] }], generationConfig: { maxOutputTokens: 1 } }),
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) return reply.send({ ok: false, latencyMs: Date.now() - started, error: `HTTP ${res.status}` });
        return reply.send({ ok: true, latencyMs: Date.now() - started, model });
      }
      const baseUrl = text(meta.baseUrl, 500) || PROVIDER_BASE[conn.provider] || "";
      if (!baseUrl) return reply.status(400).send({ error: "base_url_missing" });
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
        body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: "user", content: "ping" }] }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return reply.send({ ok: false, latencyMs: Date.now() - started, error: `HTTP ${res.status}` });
      return reply.send({ ok: true, latencyMs: Date.now() - started, model });
    } catch (error) {
      return reply.send({ ok: false, latencyMs: Date.now() - started, error: String((error as Error)?.message ?? error).slice(0, 160) });
    }
  });

  /** Remove a saved BYOK connection. */
  app.delete("/v1/provider-connections/:id", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    const id = String((req.params as { id?: string })?.id ?? "");
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!(await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]))) {
      return reply.status(403).send({ error: "owner_or_admin_required" });
    }
    const existing = await db.providerConnection.findFirst({ where: { id, workspaceId } });
    if (!existing) return reply.status(404).send({ error: "connection_not_found" });
    await db.providerConnection.delete({ where: { id } });
    await writeAudit(db, {
      workspaceId,
      actorType: "user",
      actorId: req.user!.userId,
      eventType: "provider.disconnected",
      resourceType: "provider_connection",
      resourceId: id,
      metadataJson: { provider: existing.provider },
    });
    return reply.send({ deleted: true });
  });
}
