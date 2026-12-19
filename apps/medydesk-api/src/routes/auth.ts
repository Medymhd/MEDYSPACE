import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { constantTimeEqual } from "@app/security";
import { issueToken, verifyToken, requireAuth, type AuthUser } from "../auth.js";
import { writeAudit } from "../audit.js";
import { toJson } from "../db.js";
import { env } from "../env.js";
import { hashPassword, passwordProblem, verifyPassword } from "../password.js";
import { saveProfile } from "../agents/profile.js";
import { playbookConfigFromAnalysis, type OnboardingIcp, type OnboardingSegment } from "../onboarding/analyze.js";
import { seedStarterProspects } from "../onboarding/starterProspects.js";

const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const attempts = new Map<string, { count: number; resetAt: number }>();

function rateLimited(key: string, max = 8): boolean {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > max;
}

function clientKey(req: FastifyRequest, scope: string): string {
  return `${scope}:${req.ip ?? "unknown"}`;
}

function emailOf(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

async function ensureWorkspace(db: PrismaClient, userId: string, name: string): Promise<string> {
  const existing = await db.workspaceMember.findFirst({ where: { userId } });
  if (existing) return existing.workspaceId;

  const workspace = await db.workspace.create({
    data: { name, policyJson: { privacyMode: "managed_allowed", disableCloudStt: false } },
  });
  await db.workspaceMember.create({
    data: { workspaceId: workspace.id, userId, role: "owner" },
  });
  return workspace.id;
}

export function authRoutes(app: FastifyInstance, db: PrismaClient): void {
  /**
   * Dev-only email bootstrap. Never available in production: public API access
   * must go through /v1/auth/login with a password set by bootstrap.
   */
  app.post("/v1/auth/session", async (req, reply) => {
    if (!env.devAuth || env.nodeEnv === "production") {
      return reply.status(404).send({ error: "not_found" });
    }

    const body = (req.body ?? {}) as { email?: string; displayName?: string; workspaceName?: string };
    const email = emailOf(body.email);
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return reply.status(400).send({ error: "valid email required" });
    }

    const user = await db.user.upsert({
      where: { email },
      update: { displayName: body.displayName ?? undefined },
      create: { email, displayName: body.displayName ?? null },
    });

    const workspaceId = await ensureWorkspace(db, user.id, body.workspaceName ?? `${email.split("@")[0]}'s workspace`);

    await writeAudit(db, {
      workspaceId,
      actorType: "user",
      actorId: user.id,
      eventType: "auth.dev_session_issued",
      resourceType: "user",
      resourceId: user.id,
    });

    return reply.send({ token: issueToken(user.id), user: toJson(user), workspaceId });
  });

  app.post("/v1/auth/login", async (req, reply) => {
    if (rateLimited(clientKey(req, "login"))) {
      return reply.status(429).send({ error: "too_many_attempts" });
    }

    const body = (req.body ?? {}) as { email?: string; password?: string };
    const email = emailOf(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || !password) return reply.status(400).send({ error: "email and password required" });

    const user = await db.user.findUnique({ where: { email } });
    const valid = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !valid) {
      return reply.status(401).send({ error: "invalid_credentials" });
    }

    const membership = await db.workspaceMember.findFirst({ where: { userId: user.id } });
    if (!membership) return reply.status(403).send({ error: "no_workspace" });

    await writeAudit(db, {
      workspaceId: membership.workspaceId,
      actorType: "user",
      actorId: user.id,
      eventType: "auth.login",
      resourceType: "user",
      resourceId: user.id,
    });

    return reply.send({
      token: issueToken(user.id),
      user: toJson(user),
      workspaceId: membership.workspaceId,
    });
  });

  /** Self-serve workspace creation after the public onboarding analysis. */
  app.post("/v1/auth/signup", async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = emailOf(body.email);
    if (rateLimited(clientKey(req, "signup-ip"), 30)) {
      return reply.status(429).send({ error: "too_many_attempts", hint: "Please wait a few minutes and try again." });
    }
    if (email && rateLimited(`signup-email:${email}`, 8)) {
      return reply.status(429).send({ error: "too_many_attempts", hint: "Please wait a few minutes and try again." });
    }
    const password = typeof body.password === "string" ? body.password : "";
    const displayName = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 120) : "";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply.status(400).send({ error: "invalid_email", hint: "Enter a valid email address." });
    const problem = passwordProblem(password);
    if (problem) return reply.status(400).send({ error: "weak_password", hint: `${problem.charAt(0).toUpperCase()}${problem.slice(1)}.` });

    const existing = await db.user.findUnique({ where: { email } });
    if (existing) return reply.status(409).send({ error: "account_exists", hint: "Sign in with that email instead." });

    const rawProfile = (typeof body.profile === "object" && body.profile ? body.profile : {}) as Record<string, unknown>;
    const workspaceName =
      (typeof body.workspaceName === "string" && body.workspaceName.trim()) ||
      (typeof rawProfile.companyName === "string" && rawProfile.companyName.trim()) ||
      (displayName ? `${displayName}'s workspace` : `${email.split("@")[0]}'s workspace`);
    const passwordHash = await hashPassword(password);
    const user = await db.user.create({ data: { email, passwordHash, displayName: displayName || null } });
    const workspace = await db.workspace.create({
      data: { name: workspaceName.slice(0, 160), policyJson: { privacyMode: "managed_allowed", disableCloudStt: true } },
    });
    const workspaceId = workspace.id;
    await db.workspaceMember.create({ data: { workspaceId, userId: user.id, role: "owner" } });

    const profileInput: Record<string, unknown> = {
      ...rawProfile,
      companyName: workspaceName,
      website: typeof rawProfile.website === "string" ? rawProfile.website : typeof body.website === "string" ? body.website : "",
      description: typeof rawProfile.description === "string" ? rawProfile.description : typeof body.description === "string" ? body.description : "",
    };
    const profile = await saveProfile(db, workspaceId, profileInput).catch(() => null);

    const rawIcp = (typeof body.icp === "object" && body.icp ? body.icp : {}) as Record<string, unknown>;
    const stringsOf = (value: unknown, max = 8): string[] =>
      Array.isArray(value) ? value.map((v) => String(v ?? "").trim()).filter(Boolean).slice(0, max) : [];
    const segments: OnboardingSegment[] = (Array.isArray(rawIcp.segments) ? rawIcp.segments : [])
      .map((item) => {
        const row = (typeof item === "object" && item ? item : {}) as Record<string, unknown>;
        const name = typeof row.name === "string" ? row.name.trim().slice(0, 140) : "";
        if (!name) return null;
        return {
          name,
          description: typeof row.description === "string" ? row.description.trim().slice(0, 400) : "",
          criteria: stringsOf(row.criteria, 6).map((v) => v.slice(0, 180)),
          searchTerms: stringsOf(row.searchTerms, 8).map((v) => v.slice(0, 80)),
        };
      })
      .filter((item): item is OnboardingSegment => Boolean(item))
      .slice(0, 4);
    const icp: OnboardingIcp = {
      summary: typeof rawIcp.summary === "string" ? rawIcp.summary.trim().slice(0, 800) : "",
      segments,
      roles: stringsOf(rawIcp.roles, 8).map((v) => v.slice(0, 100)),
      geographies: stringsOf(rawIcp.geographies, 8).map((v) => v.slice(0, 100)),
      signals: stringsOf(rawIcp.signals, 8).map((v) => v.slice(0, 160)),
    };

    if (profile) {
      const config = playbookConfigFromAnalysis(profile, icp);
      await db.workspacePlaybook.create({
        data: {
          workspaceId,
          name: "Tailored outbound",
          template: "onboarding",
          description: icp.summary.slice(0, 600) || profile.description.slice(0, 600) || `Outbound playbook for ${profile.companyName}`,
          active: true,
          configJson: config as never,
        },
      });
      const facts: Array<[string, string]> = [];
      if (icp.summary) facts.push(["Ideal customer profile", icp.summary]);
      if (icp.segments.length) facts.push(["Target segments", icp.segments.map((s) => `${s.name}: ${s.description || s.searchTerms.join(", ")}`).join("\n")]);
      if (icp.signals.length) facts.push(["Buying signals", icp.signals.join("; ")]);
      for (const [title, bodyText] of facts) {
        await db.workspaceFact.upsert({
          where: { workspaceId_kind_title: { workspaceId, kind: "fact", title } },
          update: { body: bodyText, active: true },
          create: { workspaceId, kind: "fact", title, body: bodyText, source: "Onboarding" },
        }).catch(() => null);
      }
    }

    const starterSeed = await seedStarterProspects(db, workspaceId).catch(() => null);

    await writeAudit(db, {
      workspaceId,
      actorType: "user",
      actorId: user.id,
      eventType: "auth.signup",
      resourceType: "workspace",
      resourceId: workspaceId,
    });

    return reply.status(201).send({
      token: issueToken(user.id),
      workspaceId,
      starterProspects: starterSeed?.added ?? 0,
      user: { id: user.id, email: user.email, displayName: user.displayName },
    });
  });

  /**
   * First-time password claim. Requires BOOTSTRAP_TOKEN plus an email on the
   * allowlist, so a public deployment cannot be claimed by a stranger.
   */
  app.post("/v1/auth/bootstrap", async (req, reply) => {
    if (!env.bootstrapToken) return reply.status(404).send({ error: "not_found" });
    if (rateLimited(clientKey(req, "bootstrap"), 5)) {
      return reply.status(429).send({ error: "too_many_attempts" });
    }

    const provided = req.headers["x-bootstrap-token"];
    const token = Array.isArray(provided) ? provided[0] : provided;
    if (!token || !constantTimeEqual(token, env.bootstrapToken)) {
      return reply.status(401).send({ error: "invalid_bootstrap_token" });
    }

    const body = (req.body ?? {}) as { email?: string; password?: string; displayName?: string };
    const email = emailOf(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    if (!env.allowedEmails.includes(email)) {
      return reply.status(403).send({ error: "email_not_allowed" });
    }
    const problem = passwordProblem(password);
    if (problem) return reply.status(400).send({ error: problem });

    const existing = await db.user.findUnique({ where: { email } });
    if (existing?.passwordHash) {
      return reply.status(409).send({ error: "password_already_set" });
    }

    const passwordHash = await hashPassword(password);
    const user = await db.user.upsert({
      where: { email },
      update: { passwordHash, displayName: body.displayName ?? undefined },
      create: { email, passwordHash, displayName: body.displayName ?? null },
    });

    const workspaceId = await ensureWorkspace(db, user.id, "MEDYSPACE Desk");

    await writeAudit(db, {
      workspaceId,
      actorType: "user",
      actorId: user.id,
      eventType: "auth.password_bootstrapped",
      resourceType: "user",
      resourceId: user.id,
    });

    return reply.send({ token: issueToken(user.id), user: toJson(user), workspaceId });
  });

  app.post("/v1/auth/password", { preHandler: requireAuth }, async (req, reply) => {
    const auth = req.user as AuthUser;
    const body = (req.body ?? {}) as { currentPassword?: string; newPassword?: string };
    const row = await db.user.findUnique({ where: { id: auth.userId } });
    if (!row) return reply.status(404).send({ error: "user_not_found" });

    if (row.passwordHash && !(await verifyPassword(body.currentPassword ?? "", row.passwordHash))) {
      return reply.status(401).send({ error: "invalid_credentials" });
    }

    const problem = passwordProblem(body.newPassword ?? "");
    if (problem) return reply.status(400).send({ error: problem });

    await db.user.update({
      where: { id: row.id },
      data: { passwordHash: await hashPassword(body.newPassword as string) },
    });
    return reply.send({ ok: true });
  });

  app.get("/v1/auth/verify", async (req, reply) => {
    const token = (req.query as { token?: string }).token;
    const user = token ? verifyToken(token) : null;
    if (!user) return reply.status(401).send({ valid: false });
    // Sliding session: every successful verify re-issues a fresh 30d token so
    // regular users never hit expiry mid-work.
    return reply.send({
      valid: true,
      userId: (user as AuthUser).userId,
      token: issueToken((user as AuthUser).userId),
    });
  });
}
