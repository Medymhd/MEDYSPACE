import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { env } from "./env.js";
import { constantTimeEqual } from "@app/security";

export interface AuthUser {
  userId: string;
}

declare module "fastify" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface FastifyRequest {
    user?: AuthUser | undefined;
  }
}

export function issueToken(userId: string): string {
  // 30d — a local-first desktop app must not force re-onboarding after every
  // restart; the verify endpoint re-issues a fresh token on each successful
  // boot (sliding session), so active users never see expiry at all.
  return jwt.sign({ sub: userId }, env.jwtSecret, { expiresIn: "30d", jwtid: randomUUID() });
}

export function verifyToken(token: string): AuthUser | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret) as { sub?: string };
    return payload.sub ? { userId: payload.sub } : null;
  } catch {
    return null;
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const header = req.headers.authorization;
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  const queryToken = (req.query as Record<string, string> | undefined)?.token;
  const token = bearer ?? queryToken;

  const user = token ? verifyToken(token) : null;
  if (!user) {
    void constantTimeEqual(token ?? "", "");
    await reply.status(401).send({ error: "unauthorized" });
    return reply as never; // unreachable; satisfies strict returns
  }
  req.user = user;
}

/** Protects every /v1 route except /v1/auth/*, the self-authenticating STT relay and health checks. */
export function registerAuth(app: FastifyInstance): void {
  app.addHook("preHandler", async (req, reply) => {
    if (
      !req.url.startsWith("/v1/") ||
      req.url.startsWith("/v1/auth") ||
      req.url.startsWith("/v1/stt/relay") ||
      req.url.startsWith("/v1/health") ||
      req.url.startsWith("/v1/onboarding") ||
      req.url.startsWith("/v1/social/publish-due") ||
      req.url.startsWith("/v1/telegram") ||
      req.url.startsWith("/v1/agents/capture") ||
      req.url.startsWith("/v1/agents/cron-run") ||
      req.url.startsWith("/v1/model-intelligence/cron") ||
      req.url.startsWith("/v1/recon/import") ||
      req.url.startsWith("/v1/recon/cards/recompute-opportunity") ||
      req.url.startsWith("/v1/recon/queue/report") ||
      req.url.startsWith("/v1/recon/discovery/tick") ||
      req.url.startsWith("/v1/integrations/email/events")
    )
      return;
    await requireAuth(req, reply);
  });
}

/**
 * Verticals are agent-facing but still tenant data: a valid token is not enough,
 * the caller must belong to the workspace it names. Without this, anyone holding
 * any account (or a leaked workspace id) could read and write another tenant.
 */
export function registerWorkspaceGuard(app: FastifyInstance, db: PrismaClient): void {
  app.addHook("preHandler", async (req, reply) => {
    if (!req.url.startsWith("/v1/desk") && !req.url.startsWith("/v1/provider-connections") && !req.url.startsWith("/v1/verticals") && !req.url.startsWith("/v1/social") && !req.url.startsWith("/v1/local") && !req.url.startsWith("/v1/media") && !req.url.startsWith("/v1/growth") && !req.url.startsWith("/v1/memory") && !req.url.startsWith("/v1/agents") && !req.url.startsWith("/v1/recon") && !req.url.startsWith("/v1/documents") && !req.url.startsWith("/v1/concepts") && !req.url.startsWith("/v1/model-intelligence") && !req.url.startsWith("/v1/closing")) return;
    if (req.url.startsWith("/v1/social/publish-due") || req.url.startsWith("/v1/telegram") || req.url.startsWith("/v1/agents/capture") || req.url.startsWith("/v1/agents/cron-run") || req.url.startsWith("/v1/model-intelligence/cron") || req.url.startsWith("/v1/recon/import") || req.url.startsWith("/v1/recon/cards/recompute-opportunity") || req.url.startsWith("/v1/recon/queue/report") || req.url.startsWith("/v1/recon/discovery/tick")) return;

    const user = req.user;
    if (!user) {
      await reply.status(401).send({ error: "unauthorized" });
      return;
    }

    const query = (req.query ?? {}) as Record<string, unknown>;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId =
      typeof query.workspaceId === "string"
        ? query.workspaceId
        : typeof body.workspaceId === "string"
          ? body.workspaceId
          : "";

    if (!workspaceId) {
      await reply.status(400).send({ error: "workspaceId required" });
      return;
    }

    const member = await db.workspaceMember.findFirst({ where: { workspaceId, userId: user.userId } });
    if (!member) {
      await reply.status(403).send({ error: "forbidden" });
    }
  });
}

