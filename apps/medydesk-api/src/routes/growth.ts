/**
 * Growth OS routes: unified Business Truth, Growth Checkup / next best
 * actions, visibility hub (Google Business Profile + Search Console OAuth,
 * guided checklist, manual snapshots), attribution and unified inbox.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { env } from "../env.js";
import { writeAudit } from "../audit.js";
import { assertRole } from "./workspaces.js";
import { asJsonObject, cleanText, loadWorkspacePolicy, type Json } from "../workspaceState.js";
import { socialReturnUrl } from "../social/oauth.js";
import { loadBusinessTruth, saveBusinessTruth } from "../growth/truth.js";
import { computeGrowthCheckup, recordGrowthSnapshot } from "../growth/score.js";
import { getAttributionSummary } from "../growth/events.js";
import { getUnifiedInbox } from "../growth/inbox.js";
import { normaliseArrivalProjects, arrivalPublicUrl } from "../media/arrival.js";
import {
  addVisibilitySnapshot,
  buildGoogleVisibilityAuthUrl,
  exchangeGoogleVisibilityCode,
  googleVisibilityRedirectUri,
  listGoogleVisibilityConnections,
  loadVisibilityState,
  removeGoogleVisibilityConnection,
  removeVisibilitySnapshot,
  saveGoogleVisibilityConnection,
  signVisibilityState,
  syncGoogleVisibility,
  updateVisibilityChecklist,
  verifyVisibilityState,
  VISIBILITY_CHECKLIST,
  visibilityOAuthConfig,
  type VisibilityProviderId,
} from "../growth/visibility.js";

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

function userIdOf(req: FastifyRequest): string {
  return (req as unknown as { user?: { userId?: string } }).user?.userId ?? "";
}

function visibilityProviderOf(value: unknown): VisibilityProviderId | null {
  const raw = cleanText(value, 40).toLowerCase();
  return raw === "google_business" || raw === "search_console" ? raw : null;
}

async function visibilityView(db: PrismaClient, workspaceId: string) {
  const [state, connections] = await Promise.all([
    loadVisibilityState(db, workspaceId),
    listGoogleVisibilityConnections(db, workspaceId),
  ]);
  const providers = (["google_business", "search_console"] as VisibilityProviderId[]).map((provider) => {
    const config = visibilityOAuthConfig(provider);
    return {
      provider,
      label: provider === "google_business" ? "Google Business Profile" : "Google Search Console",
      configured: config.configured,
      missing: config.missing,
      redirectUri: googleVisibilityRedirectUri(),
      connected: connections[provider].connected,
      connectedAt: connections[provider].connectedAt,
    };
  });
  return {
    providers,
    checklist: VISIBILITY_CHECKLIST.map((item) => ({ ...item, checked: state.checklist[item.id] === true })),
    snapshots: state.snapshots,
    googleBusiness: state.googleBusiness,
    searchConsole: state.searchConsole,
    note: "Checklist and manual snapshots work with no external account. Google OAuth is optional and needs GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET on the API (free Google Cloud project).",
  };
}

async function growthLinks(db: PrismaClient, workspaceId: string, truthReviewLink: string) {
  const [policy, concepts] = await Promise.all([
    loadWorkspacePolicy(db, workspaceId),
    db.conceptProject.findMany({
      where: { workspaceId },
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: { id: true, business: true, status: true, feedbackJson: true },
    }).catch(() => []),
  ]);
  const local = asJsonObject(policy.local);
  const bookingToken = typeof local.bookingToken === "string" && local.bookingToken ? local.bookingToken : null;
  const sites = concepts.flatMap((concept) => {
    const site = asJsonObject(asJsonObject(concept.feedbackJson).site);
    if (site.status !== "live" || typeof site.slug !== "string") return [];
    return [{ conceptId: concept.id, business: concept.business, slug: site.slug, url: `${env.publicUrl.replace(/\/$/, "")}/sites/${site.slug}` }];
  });
  const arrivals = normaliseArrivalProjects(policy.mediaArrivals).map((arrival) => ({
    id: arrival.id,
    businessName: arrival.businessName,
    token: arrival.token,
    url: arrivalPublicUrl(arrival.token, env.publicUrl),
    routeStatus: arrival.route?.status ?? "unavailable",
  }));
  return {
    booking: bookingToken ? `${env.publicUrl.replace(/\/$/, "")}/book/${bookingToken}` : null,
    sites,
    arrivals,
    reviewLink: truthReviewLink || null,
  };
}

export function growthRoutes(app: FastifyInstance, db: PrismaClient): void {
  /** Consolidated Growth OS overview: checkup, truth, visibility, attribution, inbox, live links. */
  app.get("/v1/growth/overview", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const [checkup, truth, visibility, attribution, inbox] = await Promise.all([
      computeGrowthCheckup(db, workspaceId),
      loadBusinessTruth(db, workspaceId),
      visibilityView(db, workspaceId),
      getAttributionSummary(db, workspaceId),
      getUnifiedInbox(db, workspaceId),
    ]);
    await recordGrowthSnapshot(db, workspaceId, checkup).catch(() => null);
    const links = await growthLinks(db, workspaceId, truth.reviewLink);
    return reply.send({
      checkup,
      truth,
      visibility,
      attribution,
      inbox,
      links,
      note: "Your Growth OS view. Scores and next actions come from real workspace data; nothing here is sent automatically.",
    });
  });

  app.get("/v1/growth/checkup", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const checkup = await computeGrowthCheckup(db, workspaceId);
    return reply.send({ checkup, note: checkup.note });
  });

  app.post("/v1/growth/checkup", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const checkup = await computeGrowthCheckup(db, workspaceId);
    const history = await recordGrowthSnapshot(db, workspaceId, checkup);
    return reply.send({ checkup: { ...checkup, history }, note: "Checkup saved to history." });
  });

  // ---- Business Truth kernel ----
  app.get("/v1/growth/truth", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    return reply.send({ truth: await loadBusinessTruth(db, workspaceId) });
  });

  app.put("/v1/growth/truth", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!(await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]))) {
      return reply.status(403).send({ error: "owner_or_admin_required" });
    }
    const truth = await saveBusinessTruth(db, workspaceId, body);
    await writeAudit(db, {
      workspaceId,
      actorType: "user",
      actorId: userIdOf(req),
      eventType: "growth.truth_updated",
      resourceType: "business_truth",
      resourceId: workspaceId,
      metadataJson: { companyName: truth.companyName, services: truth.services.length },
    });
    return reply.send({
      truth,
      note: "Business Truth saved. Brand profile and Front Desk config were synced from it; concepts, media, social replies and booking pages now use the same facts.",
    });
  });

  // ---- Visibility hub ----
  app.get("/v1/growth/visibility", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    return reply.send(await visibilityView(db, workspaceId));
  });

  app.patch("/v1/growth/visibility/checklist", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const checklist = asJsonObject(body.checklist);
    if (body.id !== undefined) checklist[cleanText(body.id, 80)] = body.checked === true;
    const state = await updateVisibilityChecklist(db, workspaceId, checklist);
    return reply.send({ ...(await visibilityView(db, workspaceId)), checklistState: state.checklist });
  });

  app.post("/v1/growth/visibility/snapshot", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    await addVisibilitySnapshot(db, workspaceId, body);
    return reply.send({
      ...(await visibilityView(db, workspaceId)),
      note: "Visibility numbers saved. Use them monthly to watch direction, not as a guarantee of ranking.",
    });
  });

  app.delete("/v1/growth/visibility/snapshot/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    await removeVisibilitySnapshot(db, workspaceId, id);
    return reply.send({ ...(await visibilityView(db, workspaceId)), note: "Snapshot removed." });
  });

  app.get("/v1/growth/visibility/oauth/:provider/start", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!(await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]))) {
      return reply.status(403).send({ error: "owner_or_admin_required" });
    }
    const providerRaw = String((req.params as { provider?: string }).provider ?? "");
    const config = visibilityOAuthConfig(providerRaw);
    if (!config.provider) return reply.status(400).send({ error: "unsupported_visibility_provider", hint: "Use google_business or search_console." });
    if (!config.configured) {
      return reply.status(503).send({
        error: "oauth_not_configured",
        missing: config.missing,
        hint: `Add ${config.missing.join(" and ")} to the API environment (free Google Cloud OAuth client), then redeploy. The checklist and manual snapshots work without it.`,
      });
    }
    const state = signVisibilityState({ workspaceId, userId: userIdOf(req), provider: config.provider });
    const url = buildGoogleVisibilityAuthUrl(config.provider, state);
    return reply.send({ url, provider: config.provider, configured: true, redirectUri: googleVisibilityRedirectUri(), note: "Authorise read-only Search Console or Business Profile access. Tokens are encrypted server-side." });
  });

  app.get("/oauth/google/visibility/callback", async (req, reply) => {
    const q = queryOf(req);
    const state = verifyVisibilityState(cleanText(q.state, 2000));
    if (!state) return reply.redirect(socialReturnUrl({ growth: "visibility", visibility: "error", provider: "google", reason: "invalid_state" }));
    const code = cleanText(q.code, 4000);
    if (!code) return reply.redirect(socialReturnUrl({ growth: "visibility", visibility: "error", provider: state.provider, reason: cleanText(q.error, 80) || "missing_code" }));
    try {
      const tokens = await exchangeGoogleVisibilityCode({ code, redirectUri: googleVisibilityRedirectUri() });
      await saveGoogleVisibilityConnection(db, state.workspaceId, state.provider, tokens);
      await writeAudit(db, {
        workspaceId: state.workspaceId, actorType: "user", actorId: state.userId,
        eventType: "growth.visibility_connected", resourceType: "visibility_provider", resourceId: state.provider,
      });
      return reply.redirect(socialReturnUrl({ growth: "visibility", visibility: "connected", provider: state.provider }));
    } catch {
      return reply.redirect(socialReturnUrl({ growth: "visibility", visibility: "error", provider: state.provider, reason: "exchange_failed" }));
    }
  });

  app.post("/v1/growth/visibility/sync", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const provider = visibilityProviderOf(body.provider);
    if (!provider) return reply.status(400).send({ error: "invalid_provider", hint: "Use google_business or search_console." });
    const connections = await listGoogleVisibilityConnections(db, workspaceId);
    if (!connections[provider].connected) {
      return reply.status(409).send({ error: "visibility_not_connected", hint: "Connect Google first or use the guided checklist + manual snapshot." });
    }
    const truth = await loadBusinessTruth(db, workspaceId).catch(() => null);
    const state = await syncGoogleVisibility(db, workspaceId, provider, { preferredWebsite: truth?.website ?? null });
    const latest = provider === "search_console" ? state.searchConsole : state.googleBusiness;
    return reply.send({
      ...(await visibilityView(db, workspaceId)),
      note: latest?.error ? `Sync completed with a provider message: ${latest.error}` : "Visibility data synced.",
    });
  });

  app.delete("/v1/growth/visibility/:provider", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!(await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]))) {
      return reply.status(403).send({ error: "owner_or_admin_required" });
    }
    const provider = visibilityProviderOf((req.params as { provider?: string }).provider);
    if (!provider) return reply.status(400).send({ error: "invalid_provider" });
    await removeGoogleVisibilityConnection(db, workspaceId, provider);
    return reply.send({ ...(await visibilityView(db, workspaceId)), note: "Google connection removed." });
  });

  // ---- Attribution + unified inbox ----
  app.get("/v1/growth/attribution", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    return reply.send(await getAttributionSummary(db, workspaceId));
  });

  app.get("/v1/growth/inbox", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    return reply.send(await getUnifiedInbox(db, workspaceId));
  });
}
