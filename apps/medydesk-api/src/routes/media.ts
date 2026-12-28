/**
 * Media Studio routes: BYOK image/video generation, free local offer cards,
 * and free "How to find us" arrival pages with OpenStreetMap/OSRM routing.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { prepareUploadImage, renderOfferCard } from "@app/ai-runtime";
import { env } from "../env.js";
import { loadProfile } from "../agents/profile.js";
import { isVideoUpload, prepareUploadVideo } from "../concepts/videoAssets.js";
import {
  asJsonObject,
  cleanText,
  loadWorkspacePolicy,
  savePolicySection,
  type Json,
} from "../workspaceState.js";
import { mediaUrlFor, safeMediaName } from "../media/urls.js";
import {
  downloadProviderOutput,
  getActiveMediaConnection,
  listMediaProviders,
  mediaProviderDef,
  pollProviderTask,
  removeMediaProviderConnection,
  saveMediaProviderConnection,
  submitProviderTask,
  type MediaKind,
  type MediaProviderId,
  type MediaSourceInput,
  type ProviderMediaOutput,
} from "../media/providers.js";
import { buildMediaPrompt, newMediaJobId, normaliseMediaJobs, publicMediaJob, type MediaJob } from "../media/jobs.js";
import { OFFER_CARD_FORMATS, OFFER_THEMES, buildOfferCardSvg, getOfferFormat } from "../media/offerCards.js";
import { computeRoute, geocodePlace, googleMapsDirectionsUrl } from "../media/geocoding.js";
import {
  arrivalPublicUrl,
  buildArrivalStoryboard,
  newArrivalId,
  newArrivalToken,
  normaliseArrivalProject,
  normaliseArrivalProjects,
  type ArrivalProject,
} from "../media/arrival.js";
import { arrivalPageHeaders, buildArrivalPageHtml, type ArrivalMediaInfo } from "../media/arrivalPage.js";
import { attributionFromRequest, recordGrowthEvent } from "../growth/events.js";
import { assertRole } from "./workspaces.js";

type MediaAssetView = {
  id: string;
  kind: string;
  filename: string;
  mimeType: string;
  mediaKind: MediaKind;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  description: string;
  alt: string;
  library: string;
  url: string;
  usableForPublish: boolean;
  createdAt: string;
};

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

function extForMime(mimeType: string, filename?: string): string {
  if (/^video\/mp4/i.test(mimeType)) return "mp4";
  if (/^video\/webm/i.test(mimeType)) return "webm";
  if (/png/i.test(mimeType)) return "png";
  if (/jpe?g/i.test(mimeType)) return "jpg";
  if (/webp/i.test(mimeType)) return "webp";
  if (filename && /\.[a-z0-9]{2,5}$/i.test(filename)) return filename.split(".").pop()!.toLowerCase();
  return /^video\//i.test(mimeType) ? "mp4" : "webp";
}

function assetView(row: Record<string, unknown>): MediaAssetView {
  const meta = asJsonObject(row.validationJson);
  const mimeType = String(row.mimeType ?? "image/webp");
  const filename = String(row.filename ?? "media");
  const kind = String(row.kind ?? "media");
  const mediaKind: MediaKind = String(meta.mediaKind ?? "") === "video" || /^video\//i.test(mimeType) ? "video" : "image";
  return {
    id: String(row.id),
    kind,
    filename,
    mimeType,
    mediaKind,
    sizeBytes: Number(row.sizeBytes) || 0,
    width: row.width != null ? Number(row.width) : null,
    height: row.height != null ? Number(row.height) : null,
    description: str(meta.description, 500),
    alt: str(meta.alt, 300),
    library: str(meta.library, 40) || kind,
    url: mediaUrlFor(String(row.id), safeMediaName(filename, extForMime(mimeType, filename))),
    usableForPublish: Boolean(env.publicUrl && /^https:\/\//i.test(env.publicUrl)),
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt ?? new Date().toISOString()),
  };
}

const ASSET_SELECT = {
  id: true, kind: true, filename: true, mimeType: true, sizeBytes: true,
  width: true, height: true, validationJson: true, createdAt: true,
} as const;

async function saveJobs(db: PrismaClient, workspaceId: string, jobs: MediaJob[]): Promise<void> {
  const trimmed = [
    ...jobs.filter((job) => job.status === "queued" || job.status === "running"),
    ...jobs.filter((job) => job.status !== "queued" && job.status !== "running").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 40),
  ].slice(0, 60);
  await savePolicySection(db, workspaceId, "mediaJobs", trimmed);
}

async function readJobs(db: PrismaClient, workspaceId: string): Promise<MediaJob[]> {
  const policy = await loadWorkspacePolicy(db, workspaceId);
  return normaliseMediaJobs(policy.mediaJobs);
}

async function saveArrivals(db: PrismaClient, workspaceId: string, arrivals: ArrivalProject[]): Promise<void> {
  await savePolicySection(db, workspaceId, "mediaArrivals", arrivals.slice(0, 100));
}

async function readArrivals(db: PrismaClient, workspaceId: string): Promise<ArrivalProject[]> {
  const policy = await loadWorkspacePolicy(db, workspaceId);
  return normaliseArrivalProjects(policy.mediaArrivals);
}

async function findArrivalByToken(db: PrismaClient, token: string): Promise<{ workspaceId: string; arrival: ArrivalProject } | null> {
  if (!/^visit_[A-Za-z0-9_-]{8,60}$/.test(token)) return null;
  const workspaces = await db.workspace.findMany({ select: { id: true, policyJson: true }, take: 500 }).catch(() => []);
  for (const workspace of workspaces) {
    const policy = asJsonObject(workspace.policyJson);
    const arrival = normaliseArrivalProjects(policy.mediaArrivals).find((item) => item.token === token);
    if (arrival) return { workspaceId: workspace.id, arrival };
  }
  return null;
}

async function publicJobWithAsset(db: PrismaClient, workspaceId: string, job: MediaJob): Promise<Record<string, unknown>> {
  const result: Record<string, unknown> = { job: publicMediaJob(job) };
  if (job.assetId) {
    const asset = await db.conceptAsset.findFirst({ where: { id: job.assetId, workspaceId }, select: ASSET_SELECT }).catch(() => null);
    if (asset) result.asset = assetView(asset as unknown as Record<string, unknown>);
  }
  if (job.assetIds?.length) {
    const assets = await db.conceptAsset.findMany({ where: { workspaceId, id: { in: job.assetIds } }, select: ASSET_SELECT }).catch(() => []);
    result.assets = assets.map((asset) => assetView(asset as unknown as Record<string, unknown>));
  }
  return result;
}

async function finalizeOutput(db: PrismaClient, workspaceId: string, job: MediaJob, output: ProviderMediaOutput): Promise<{ assetId?: string; error?: string }> {
  try {
    const downloaded = await downloadProviderOutput(output, { maxBytes: job.kind === "image" ? 12 * 1024 * 1024 : 8 * 1024 * 1024 });
    if (job.kind === "image") {
      const prepared = await prepareUploadImage(downloaded.base64, { maxLongEdge: 1600, quality: 82 });
      const file = `generated-${job.mode.slice(0, 16)}-${job.id.slice(-5)}.webp`;
      const row = await db.conceptAsset.create({
        data: {
          workspaceId,
          kind: "generated",
          filename: file,
          mimeType: "image/webp",
          sizeBytes: prepared.bytes,
          width: prepared.width,
          height: prepared.height,
          data: Buffer.from(prepared.base64, "base64"),
          validationJson: {
            library: "generated",
            mediaKind: "image",
            provider: job.provider,
            model: job.model,
            mode: job.mode,
            prompt: job.prompt.slice(0, 1500),
            sourceAssetIds: job.sourceAssetIds,
            description: job.options.description || job.userPrompt.slice(0, 300),
            alt: (job.options.description || job.userPrompt).slice(0, 240),
          } as never,
        },
        select: { id: true },
      });
      return { assetId: row.id };
    }
    const cleaned = downloaded.base64.replace(/^data:video\/[a-z0-9.+-]+;base64,/i, "");
    let prepared;
    try {
      prepared = prepareUploadVideo(cleaned);
    } catch (error) {
      const detail = String((error as Error)?.message ?? error);
      return { error: detail.includes("too_large") || detail.includes("8MB") ? "generated_video_exceeds_8MB: choose a shorter/lower-resolution clip or trim in your editor" : `invalid_generated_video: ${detail.slice(0, 160)}` };
    }
    const ext = prepared.format;
    const file = `generated-video-${job.mode.slice(0, 14)}-${job.id.slice(-5)}.${ext}`;
    const row = await db.conceptAsset.create({
      data: {
        workspaceId,
        kind: "generated",
        filename: file,
        mimeType: prepared.mimeType,
        sizeBytes: prepared.bytes,
        width: null,
        height: null,
        data: Buffer.from(prepared.base64, "base64"),
        validationJson: {
          library: "generated",
          mediaKind: "video",
          provider: job.provider,
          model: job.model,
          mode: job.mode,
          prompt: job.prompt.slice(0, 1500),
          sourceAssetIds: job.sourceAssetIds,
          description: job.options.description || job.userPrompt.slice(0, 300),
          alt: (job.options.description || job.userPrompt).slice(0, 240),
        } as never,
      },
      select: { id: true },
    });
    return { assetId: row.id };
  } catch (error) {
    return { error: String((error as Error)?.message ?? error).slice(0, 300) };
  }
}

async function updateJob(db: PrismaClient, workspaceId: string, job: MediaJob): Promise<MediaJob[]> {
  const jobs = await readJobs(db, workspaceId);
  job.updatedAt = new Date().toISOString();
  const index = jobs.findIndex((item) => item.id === job.id);
  if (index >= 0) jobs[index] = job;
  else jobs.unshift(job);
  await saveJobs(db, workspaceId, jobs);
  return jobs;
}

async function arrivalResponse(db: PrismaClient, workspaceId: string, project: ArrivalProject) {
  const assets = await db.conceptAsset.findMany({
    where: { workspaceId, id: { in: [project.entranceAssetId, project.logoAssetId, project.videoAssetId, ...project.interiorAssetIds].filter(Boolean) as string[] } },
    select: { id: true, filename: true, mimeType: true, validationJson: true },
  }).catch(() => []);
  const media = assets.map((asset) => ({
    id: asset.id,
    filename: asset.filename,
    mimeType: asset.mimeType,
    description: str(asJsonObject(asset.validationJson).description, 300) || str(asJsonObject(asset.validationJson).alt, 200),
    url: mediaUrlFor(asset.id, safeMediaName(asset.filename, extForMime(asset.mimeType, asset.filename))),
  }));
  return {
    arrival: project,
    publicUrl: arrivalPublicUrl(project.token, env.publicUrl),
    mapsUrl: googleMapsDirectionsUrl(project.destination, project.origin, project.address || project.businessName),
    storyboard: buildArrivalStoryboard(project),
    media,
  };
}

async function geocodeAndRoute(input: {
  address: string;
  destinationQuery: string;
  originQuery: string;
  existingDestination?: ArrivalProject["destination"];
  existingOrigin?: ArrivalProject["origin"];
}): Promise<{ destination: ArrivalProject["destination"]; origin: ArrivalProject["origin"]; route: ArrivalProject["route"]; routeError: string | null }> {
  let destination: ArrivalProject["destination"] = input.existingDestination ?? null;
  let origin: ArrivalProject["origin"] = input.existingOrigin ?? null;
  const destinationQuery = (input.destinationQuery || input.address).trim();
  if (destinationQuery) {
    const geo = await geocodePlace(destinationQuery);
    if (geo.ok) destination = geo.point;
    else destination = null;
  }
  if (input.originQuery) {
    const geo = await geocodePlace(input.originQuery);
    if (geo.ok) origin = geo.point;
    else origin = null;
  } else {
    origin = null;
  }
  if (!destination) {
    return { destination: null, origin, route: null, routeError: "destination_not_geocoded" };
  }
  if (!origin) {
    return { destination, origin: null, route: null, routeError: input.originQuery ? "origin_not_geocoded" : "origin_required" };
  }
  const route = await computeRoute(origin, { ...destination, label: destination.label });
  if (route.status === "ok") return { destination, origin, route, routeError: null };
  return { destination, origin, route, routeError: route.error ?? "route_unavailable" };
}

function assetIdsBelong(db: PrismaClient, workspaceId: string, ids: Array<string | null | undefined>): Promise<boolean> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return Promise.resolve(true);
  return db.conceptAsset.count({ where: { workspaceId, id: { in: unique } } }).then((count) => count === unique.length).catch(() => false);
}

export function mediaRoutes(app: FastifyInstance, db: PrismaClient): void {
  // -------------------------------------------------------------------------
  // Studio bundle
  // -------------------------------------------------------------------------

  app.get("/v1/media/studio", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const [providers, jobs, arrivals, assets, profile] = await Promise.all([
      listMediaProviders(db, workspaceId),
      readJobs(db, workspaceId),
      readArrivals(db, workspaceId),
      db.conceptAsset.findMany({
        where: { workspaceId, kind: { in: ["media", "generated", "social", "logo", "photo", "brand", "video"] } },
        orderBy: { createdAt: "desc" },
        take: 120,
        select: ASSET_SELECT,
      }).catch(() => []),
      loadProfile(db, workspaceId).catch(() => null),
    ]);
    return reply.send({
      providers,
      jobs: jobs.map(publicMediaJob),
      arrivals: arrivals.map((project) => ({
        ...project,
        publicUrl: arrivalPublicUrl(project.token, env.publicUrl),
        mapsUrl: googleMapsDirectionsUrl(project.destination, project.origin, project.address || project.businessName),
        storyboard: buildArrivalStoryboard(project),
      })),
      assets: assets.map((asset) => assetView(asset as unknown as Record<string, unknown>)),
      offerFormats: OFFER_CARD_FORMATS,
      offerThemes: Object.entries(OFFER_THEMES).map(([key, value]) => ({ key, label: value.label, accent: value.accent })),
      businessName: profile?.companyName ?? "",
      modes: [
        { key: "product_shot", label: "Product shot (photo → studio photo)", kind: "image" },
        { key: "offer_visual", label: "Offer / ad visual (room for text)", kind: "image" },
        { key: "concept_visual", label: "Concept hero visual", kind: "image" },
        { key: "ad_creative", label: "Social ad creative", kind: "image" },
        { key: "image_to_video", label: "Photo → cinematic video", kind: "video" },
        { key: "arrival_video", label: "Arrival / entrance → interior clip", kind: "video" },
        { key: "text_to_image", label: "Text → image", kind: "image" },
        { key: "text_to_video", label: "Text → video", kind: "video" },
      ],
      note: "BYOK keys are encrypted server-side and never returned. Media generation runs on your own provider account; nothing is generated automatically.",
    });
  });

  // -------------------------------------------------------------------------
  // BYOK media provider connections
  // -------------------------------------------------------------------------

  app.post("/v1/media/providers", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!(await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]))) {
      return reply.status(403).send({ error: "owner_or_admin_required" });
    }
    try {
      const connection = await saveMediaProviderConnection(db, workspaceId, {
        provider: str(body.provider, 40).toLowerCase(),
        secret: str(body.secret, 800),
        modelId: str(body.modelId, 160) || null,
        baseUrl: str(body.baseUrl, 500) || null,
      });
      const providers = await listMediaProviders(db, workspaceId);
      return reply.status(201).send({ connection, providers, note: "Media provider key sealed and saved. It is never returned again." });
    } catch (error) {
      const err = error as Error & { statusCode?: number; hint?: string };
      return reply.status(err.statusCode ?? 500).send({ error: err.message, ...(err.hint ? { hint: err.hint } : {}) });
    }
  });

  app.delete("/v1/media/providers/:provider", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    if (!(await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]))) {
      return reply.status(403).send({ error: "owner_or_admin_required" });
    }
    const provider = String((req.params as { provider?: string }).provider ?? "").toLowerCase();
    await removeMediaProviderConnection(db, workspaceId, provider);
    return reply.send({ ok: true, providers: await listMediaProviders(db, workspaceId) });
  });

  // -------------------------------------------------------------------------
  // Media library uploads (source photos/videos for generation & arrival pages)
  // -------------------------------------------------------------------------

  app.post("/v1/media/assets", { bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const filename = str(body.filename, 180) || "upload";
    const rawBase64 = str(body.base64, 13_500_000).replace(/^data:(?:image|video)\/[a-z0-9.+-]+;base64,/i, "");
    if (!rawBase64) return reply.status(400).send({ error: "base64 required" });
    if (rawBase64.length > 12_500_000) return reply.status(413).send({ error: "media_too_large", hint: "Maximum ~8MB after decoding." });
    const description = str(body.description, 500);
    const alt = str(body.alt, 300);
    const kindRaw = str(body.kind, 20).toLowerCase();
    if (kindRaw === "video" || isVideoUpload({ kind: kindRaw, filename, base64: rawBase64 })) {
      try {
        const prepared = prepareUploadVideo(rawBase64);
        const cleanName = safeMediaName(filename.replace(/\.[a-z0-9]+$/i, "") + `.${prepared.format}`, prepared.format);
        const row = await db.conceptAsset.create({
          data: {
            workspaceId, kind: "media", filename: cleanName, mimeType: prepared.mimeType, sizeBytes: prepared.bytes,
            width: null, height: null, data: Buffer.from(prepared.base64, "base64"),
            validationJson: { library: "media", mediaKind: "video", description, alt, format: prepared.format } as never,
          },
          select: { id: true },
        });
        const asset = await db.conceptAsset.findFirst({ where: { id: row.id, workspaceId }, select: ASSET_SELECT });
        return reply.status(201).send({ asset: assetView(asset as unknown as Record<string, unknown>) });
      } catch (error) {
        return reply.status(400).send({ error: "invalid_video", detail: String((error as Error)?.message ?? error).slice(0, 160), hint: "Upload an MP4 or WebM up to 8MB." });
      }
    }
    let prepared;
    try {
      prepared = await prepareUploadImage(rawBase64, { maxLongEdge: 1600, quality: 80 });
    } catch (error) {
      return reply.status(400).send({ error: "invalid_image", detail: String((error as Error)?.message ?? error).slice(0, 160), hint: "Upload a JPG, PNG, WebP or AVIF image." });
    }
    const cleanName = safeMediaName(filename.replace(/\.[a-z0-9]+$/i, "") + ".webp", "webp");
    const row = await db.conceptAsset.create({
      data: {
        workspaceId, kind: "media", filename: cleanName, mimeType: "image/webp", sizeBytes: prepared.bytes,
        width: prepared.width, height: prepared.height, data: Buffer.from(prepared.base64, "base64"),
        validationJson: { library: "media", mediaKind: "image", description, alt, format: prepared.format } as never,
      },
      select: { id: true },
    });
    const asset = await db.conceptAsset.findFirst({ where: { id: row.id, workspaceId }, select: ASSET_SELECT });
    return reply.status(201).send({ asset: assetView(asset as unknown as Record<string, unknown>) });
  });

  app.get("/v1/media/assets", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const rows = await db.conceptAsset.findMany({
      where: { workspaceId, kind: { in: ["media", "generated", "social", "logo", "photo", "brand", "video"] } },
      orderBy: { createdAt: "desc" },
      take: 160,
      select: ASSET_SELECT,
    });
    return reply.send({ assets: rows.map((row) => assetView(row as unknown as Record<string, unknown>)) });
  });

  app.delete("/v1/media/assets/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const row = await db.conceptAsset.findFirst({ where: { id, workspaceId }, select: { id: true } });
    if (!row) return reply.status(404).send({ error: "asset_not_found" });
    await db.conceptAsset.delete({ where: { id: row.id } });
    return reply.send({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Generation jobs (BYOK image/video)
  // -------------------------------------------------------------------------

  app.get("/v1/media/jobs", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const jobs = await readJobs(db, workspaceId);
    return reply.send({ jobs: jobs.map(publicMediaJob) });
  });

  app.post("/v1/media/jobs", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const kind: MediaJobKindLocal = body.kind === "video" ? "video" : "image";
    const providerId = str(body.provider, 40).toLowerCase() as MediaProviderId;
    const def = mediaProviderDef(providerId);
    if (!def) return reply.status(400).send({ error: "unsupported_media_provider", hint: "Choose gemini, openai, fal or replicate." });
    if (!def.capabilities.includes(kind)) return reply.status(400).send({ error: "provider_kind_not_supported", hint: `${def.label} supports ${def.capabilities.join("/")}.` });
    const mode = str(body.mode, 40) || (kind === "video" ? "image_to_video" : "product_shot");
    const userPrompt = str(body.prompt, 1200);
    const sourceAssetIds = Array.isArray(body.sourceAssetIds) ? body.sourceAssetIds.map((v) => str(v, 80)).filter(Boolean).slice(0, 6) : [];
    if (sourceAssetIds.length) {
      const belongs = await assetIdsBelong(db, workspaceId, sourceAssetIds);
      if (!belongs) return reply.status(404).send({ error: "source_asset_not_found" });
    }
    if (!userPrompt && !sourceAssetIds.length) {
      return reply.status(400).send({ error: "prompt_or_source_required", hint: "Describe what to create or attach a reference photo." });
    }
    const connection = await getActiveMediaConnection(db, workspaceId, providerId);
    if (!connection) {
      return reply.status(409).send({ error: "media_provider_not_connected", hint: `Add your ${def.label} key in Media Studio → Providers (BYOK). Keys are encrypted and never returned.` });
    }
    const model = str(body.model, 200) || connection.modelId || def.defaultModel;
    if (!model) {
      return reply.status(400).send({ error: "model_required", hint: def.modelHint });
    }
    const aspectRatio = str(body.aspectRatio, 12) || undefined;
    const durationSeconds = kind === "video" ? Math.max(1, Math.min(30, Math.round(Number(body.durationSeconds) || 5))) : undefined;
    const providerInput = typeof body.providerInput === "object" && body.providerInput !== null && !Array.isArray(body.providerInput)
      ? (body.providerInput as Record<string, unknown>)
      : undefined;
    const assets = sourceAssetIds.length
      ? await db.conceptAsset.findMany({ where: { workspaceId, id: { in: sourceAssetIds } }, select: { id: true, filename: true, mimeType: true, data: true }, take: 6 })
      : [];
    const sources: MediaSourceInput[] = assets.map((asset) => {
      const mimeType = asset.mimeType || "image/webp";
      const sourceKind: MediaKind = /^video\//i.test(mimeType) ? "video" : "image";
      return {
        id: asset.id,
        kind: sourceKind,
        mimeType,
        base64: Buffer.from(asset.data).toString("base64"),
        url: mediaUrlFor(asset.id, safeMediaName(asset.filename, extForMime(mimeType, asset.filename))),
      };
    });
    const profile = await loadProfile(db, workspaceId).catch(() => null);
    const prompt = buildMediaPrompt({
      mode, prompt: userPrompt, kind, sourceCount: sources.length,
      context: profile ? { companyName: profile.companyName, description: profile.description, whatWeSell: profile.whatWeSell, targetCustomers: profile.targetCustomers, tone: profile.tone } : null,
    });
    const now = new Date().toISOString();
    const job: MediaJob = {
      id: newMediaJobId(),
      kind,
      mode,
      status: "queued",
      provider: providerId,
      model,
      prompt,
      userPrompt,
      sourceAssetIds,
      options: {
        ...(aspectRatio ? { aspectRatio } : {}),
        ...(durationSeconds ? { durationSeconds } : {}),
        ...(str(body.description, 400) ? { description: str(body.description, 400) } : {}),
      },
      handle: null,
      error: null,
      assetId: null,
      createdAt: now,
      updatedAt: now,
    };
    const submitted = await submitProviderTask({
      provider: providerId,
      apiKey: connection.apiKey,
      ...(connection.baseUrl ? { baseUrl: connection.baseUrl } : {}),
      model,
      kind,
      prompt,
      sources,
      ...(aspectRatio ? { aspectRatio } : {}),
      ...(durationSeconds ? { durationSeconds } : {}),
      ...(providerInput ? { providerInput } : {}),
    });
    if (submitted.status === "failed") {
      job.status = "failed";
      job.error = submitted.error;
    } else if (submitted.status === "running") {
      job.status = "running";
      job.handle = submitted.handle;
    } else {
      const done = await finalizeOutput(db, workspaceId, job, submitted.output);
      if (done.error) {
        job.status = "failed";
        job.error = done.error;
      } else {
        job.status = "completed";
        job.assetId = done.assetId ?? null;
      }
    }
    await updateJob(db, workspaceId, job);
    const response = await publicJobWithAsset(db, workspaceId, job);
    return reply.status(201).send({
      ...response,
      note: job.status === "completed"
        ? "Generated media saved to your shared library. Use it in Concept Studio, Social Studio and ads."
        : job.status === "running"
          ? "Provider is still rendering. Check status in a few moments — this page never blocks your bill or auto-retries a paid call."
          : "The provider did not produce media. Read the error, check your model id/key and try again.",
    });
  });

  app.post("/v1/media/jobs/:id/poll", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const jobs = await readJobs(db, workspaceId);
    const job = jobs.find((item) => item.id === id);
    if (!job) return reply.status(404).send({ error: "job_not_found" });
    if (job.status === "completed" || job.status === "failed") {
      return reply.send({ ...(await publicJobWithAsset(db, workspaceId, job)), note: "Job already finished." });
    }
    if (!job.handle) {
      job.status = "failed";
      job.error = "missing_provider_handle";
      await updateJob(db, workspaceId, job);
      return reply.send({ ...(await publicJobWithAsset(db, workspaceId, job)), note: "Job failed: missing provider handle." });
    }
    const connection = await getActiveMediaConnection(db, workspaceId, job.provider);
    if (!connection) {
      job.status = "failed";
      job.error = "media_provider_disconnected";
      await updateJob(db, workspaceId, job);
      return reply.send({ ...(await publicJobWithAsset(db, workspaceId, job)), note: "The provider key was removed while this job was running." });
    }
    const polled = await pollProviderTask({
      apiKey: connection.apiKey,
      ...(connection.baseUrl ? { baseUrl: connection.baseUrl } : {}),
      handle: job.handle,
    });
    if (polled.status === "completed") {
      const done = await finalizeOutput(db, workspaceId, job, polled.output);
      if (done.error) {
        job.status = "failed";
        job.error = done.error;
      } else {
        job.status = "completed";
        job.assetId = done.assetId ?? null;
        job.handle = null;
      }
    } else if (polled.status === "failed") {
      job.status = "failed";
      job.error = polled.error.slice(0, 300);
      job.handle = null;
    }
    await updateJob(db, workspaceId, job);
    return reply.send({
      ...(await publicJobWithAsset(db, workspaceId, job)),
      note: job.status === "completed" ? "Generation complete — media saved to your library." : job.status === "failed" ? "Generation failed. Nothing is retried automatically." : "Still rendering at the provider. Check again in a few seconds.",
    });
  });

  // -------------------------------------------------------------------------
  // Free local offer cards
  // -------------------------------------------------------------------------

  app.post("/v1/media/offer-cards", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const backgroundId = str(body.assetId, 80);
    const logoId = str(body.logoAssetId, 80) || null;
    const headline = str(body.headline, 140);
    if (!backgroundId) return reply.status(400).send({ error: "assetId required", hint: "Choose a product or place photo first." });
    if (!headline) return reply.status(400).send({ error: "headline required", hint: "Add the main headline for the offer card." });
    const belongs = await assetIdsBelong(db, workspaceId, [backgroundId, logoId]);
    if (!belongs) return reply.status(404).send({ error: "asset_not_found" });
    const bgRow = await db.conceptAsset.findFirst({ where: { id: backgroundId, workspaceId }, select: { data: true, mimeType: true } });
    if (!bgRow) return reply.status(404).send({ error: "asset_not_found" });
    if (/^video\//i.test(bgRow.mimeType)) return reply.status(400).send({ error: "background_must_be_image", hint: "Use a still photo (or a video frame exported as an image) as the offer background." });
    const logoRow = logoId ? await db.conceptAsset.findFirst({ where: { id: logoId, workspaceId }, select: { data: true } }) : null;
    const formatsInput = Array.isArray(body.formats) && body.formats.length ? body.formats.map((f) => str(f, 30)) : ["square", "portrait"];
    const formats = [...new Set(formatsInput)].slice(0, 4).map((key) => getOfferFormat(key));
    const theme = ["cobalt", "copper", "noir"].includes(str(body.theme, 20)) ? str(body.theme, 20) : "cobalt";
    const created: MediaAssetView[] = [];
    const jobId = newMediaJobId();
    try {
      for (const format of formats) {
        const svg = buildOfferCardSvg({
          formatKey: format.key,
          theme,
          headline,
          subline: str(body.subline, 200),
          offer: str(body.offer, 80),
          badge: str(body.badge, 80),
          cta: str(body.cta, 80),
        });
        const rendered = await renderOfferCard({
          backgroundBase64: Buffer.from(bgRow.data).toString("base64"),
          width: format.width,
          height: format.height,
          overlaySvg: svg,
          ...(logoRow ? { logoBase64: Buffer.from(logoRow.data).toString("base64") } : {}),
        });
        const filename = `offer-${format.key}-${randomBytes(3).toString("hex")}.webp`;
        const row = await db.conceptAsset.create({
          data: {
            workspaceId,
            kind: "generated",
            filename,
            mimeType: "image/webp",
            sizeBytes: rendered.bytes,
            width: rendered.width,
            height: rendered.height,
            data: Buffer.from(rendered.base64, "base64"),
            validationJson: {
              library: "generated",
              mediaKind: "image",
              generator: "offer_cards",
              format: format.key,
              theme,
              headline,
              description: [headline, str(body.offer, 80)].filter(Boolean).join(" — "),
              alt: [headline, str(body.subline, 200)].filter(Boolean).join(" — ").slice(0, 250),
            } as never,
          },
          select: ASSET_SELECT,
        });
        created.push(assetView(row as unknown as Record<string, unknown>));
      }
    } catch (error) {
      return reply.status(500).send({ error: "offer_card_render_failed", detail: String((error as Error)?.message ?? error).slice(0, 200) });
    }
    const now = new Date().toISOString();
    const job: MediaJob = {
      id: jobId,
      kind: "image",
      mode: "offer_card",
      status: "completed",
      provider: "local",
      model: "sharp-offer-cards",
      prompt: headline,
      userPrompt: headline,
      sourceAssetIds: [backgroundId],
      options: { formats: formats.map((f) => f.key) },
      handle: null,
      error: null,
      assetId: created[0]?.id ?? null,
      assetIds: created.map((card) => card.id),
      createdAt: now,
      updatedAt: now,
    };
    const jobs = await readJobs(db, workspaceId);
    await saveJobs(db, workspaceId, [job, ...jobs]);
    return reply.status(201).send({
      cards: created,
      job: publicMediaJob(job),
      note: `Created ${created.length} offer card${created.length === 1 ? "" : "s"} locally with your real photo and text. Saved to the shared library for Concept Studio, Social Studio and ads.`,
    });
  });

  // -------------------------------------------------------------------------
  // Arrival / "How to find us" projects
  // -------------------------------------------------------------------------

  app.get("/v1/media/arrivals", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const arrivals = await readArrivals(db, workspaceId);
    return reply.send({ arrivals: arrivals.map((project) => ({ ...project, publicUrl: arrivalPublicUrl(project.token, env.publicUrl), storyboard: buildArrivalStoryboard(project) })) });
  });

  app.post("/v1/media/arrivals", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const businessName = str(body.businessName, 140) || (await loadProfile(db, workspaceId).catch(() => null))?.companyName || "";
    const address = str(body.address, 240);
    const destinationQuery = str(body.destinationQuery, 240) || address;
    const originQuery = str(body.originQuery, 240);
    if (!businessName && !address) return reply.status(400).send({ error: "business_or_address_required" });
    if (!address && !destinationQuery) return reply.status(400).send({ error: "address_required", hint: "Enter the business address or place name." });
    const entranceAssetId = str(body.entranceAssetId, 80) || null;
    const logoAssetId = str(body.logoAssetId, 80) || null;
    const videoAssetId = str(body.videoAssetId, 80) || null;
    const interiorAssetIds = Array.isArray(body.interiorAssetIds) ? body.interiorAssetIds.map((v) => str(v, 80)).filter(Boolean).slice(0, 6) : [];
    const belongs = await assetIdsBelong(db, workspaceId, [entranceAssetId, logoAssetId, videoAssetId, ...interiorAssetIds]);
    if (!belongs) return reply.status(404).send({ error: "asset_not_found" });
    const routed = await geocodeAndRoute({ address, destinationQuery, originQuery });
    const now = new Date().toISOString();
    const project: ArrivalProject = {
      id: newArrivalId(),
      token: newArrivalToken(),
      businessName: businessName || "Visit us",
      tagline: str(body.tagline, 240),
      address,
      destinationQuery,
      destination: routed.destination,
      originQuery,
      origin: routed.origin,
      entranceAssetId,
      interiorAssetIds,
      logoAssetId,
      videoAssetId,
      phone: str(body.phone, 60),
      whatsapp: str(body.whatsapp, 60),
      email: str(body.email, 160),
      bookingUrl: str(body.bookingUrl, 400),
      mapUrl: str(body.mapUrl, 400),
      route: routed.route,
      routeError: routed.routeError,
      createdAt: now,
      updatedAt: now,
    };
    const arrivals = await readArrivals(db, workspaceId);
    await saveArrivals(db, workspaceId, [project, ...arrivals]);
    return reply.status(201).send({
      ...(await arrivalResponse(db, workspaceId, project)),
      note: project.routeError
        ? `Arrival page created, but the route preview is unavailable (${project.routeError}). Add a starting landmark or retry routing; directions still open in Google Maps.`
        : "Arrival page created with a live route preview. Share the public link — no login needed for visitors.",
    });
  });

  app.get("/v1/media/arrivals/:id", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const arrivals = await readArrivals(db, workspaceId);
    const project = arrivals.find((item) => item.id === id);
    if (!project) return reply.status(404).send({ error: "arrival_not_found" });
    return reply.send(await arrivalResponse(db, workspaceId, project));
  });

  app.patch("/v1/media/arrivals/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const arrivals = await readArrivals(db, workspaceId);
    const index = arrivals.findIndex((item) => item.id === id);
    if (index < 0) return reply.status(404).send({ error: "arrival_not_found" });
    const current = arrivals[index]!;
    const next: ArrivalProject = { ...current };
    if (typeof body.businessName === "string") next.businessName = str(body.businessName, 140) || current.businessName;
    if (typeof body.tagline === "string") next.tagline = str(body.tagline, 240);
    if (typeof body.address === "string") next.address = str(body.address, 240);
    if (typeof body.destinationQuery === "string") next.destinationQuery = str(body.destinationQuery, 240);
    if (typeof body.originQuery === "string") next.originQuery = str(body.originQuery, 240);
    if (typeof body.entranceAssetId === "string") next.entranceAssetId = str(body.entranceAssetId, 80) || null;
    if (typeof body.logoAssetId === "string") next.logoAssetId = str(body.logoAssetId, 80) || null;
    if (typeof body.videoAssetId === "string") next.videoAssetId = str(body.videoAssetId, 80) || null;
    if (Array.isArray(body.interiorAssetIds)) next.interiorAssetIds = body.interiorAssetIds.map((v) => str(v, 80)).filter(Boolean).slice(0, 6);
    for (const field of ["phone", "whatsapp", "email", "bookingUrl", "mapUrl"] as const) {
      if (typeof body[field] === "string") next[field] = str(body[field], field === "email" ? 160 : field === "phone" || field === "whatsapp" ? 60 : 400);
    }
    const belongs = await assetIdsBelong(db, workspaceId, [next.entranceAssetId, next.logoAssetId, next.videoAssetId, ...next.interiorAssetIds]);
    if (!belongs) return reply.status(404).send({ error: "asset_not_found" });
    const locationChanged = ["address", "destinationQuery", "originQuery"].some((key) => typeof body[key] === "string" && body[key] !== (current as unknown as Record<string, unknown>)[key]);
    if (body.recomputeRoute === true || locationChanged) {
      const routed = await geocodeAndRoute({
        address: next.address,
        destinationQuery: next.destinationQuery || next.address,
        originQuery: next.originQuery,
        existingDestination: current.destination,
        existingOrigin: current.origin,
      });
      next.destination = routed.destination;
      next.origin = routed.origin;
      next.route = routed.route;
      next.routeError = routed.routeError;
    }
    next.updatedAt = new Date().toISOString();
    arrivals[index] = next;
    await saveArrivals(db, workspaceId, arrivals);
    return reply.send({
      ...(await arrivalResponse(db, workspaceId, next)),
      note: next.routeError && (body.recomputeRoute === true || locationChanged) ? `Route updated with an issue: ${next.routeError}` : "Arrival page updated.",
    });
  });

  app.delete("/v1/media/arrivals/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body) || workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const arrivals = await readArrivals(db, workspaceId);
    const remaining = arrivals.filter((item) => item.id !== id);
    if (remaining.length === arrivals.length) return reply.status(404).send({ error: "arrival_not_found" });
    await saveArrivals(db, workspaceId, remaining);
    return reply.send({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Public arrival page + media streaming
  // -------------------------------------------------------------------------

  app.get("/visit/:token", async (req, reply) => {
    const token = String((req.params as { token?: string }).token ?? "");
    const found = await findArrivalByToken(db, token).catch(() => null);
    if (!found) return reply.status(404).type("text/plain").send("This arrival page is not available.");
    const viewAttribution = attributionFromRequest({
      body: (req.query ?? {}) as Record<string, unknown>,
      referrer: typeof req.headers.referer === "string" ? req.headers.referer : null,
      path: `/visit/${token}`,
      fallbackSource: "arrival_page",
    });
    await recordGrowthEvent(db, found.workspaceId, {
      type: "arrival_view",
      source: viewAttribution.source,
      medium: viewAttribution.medium,
      campaign: viewAttribution.campaign,
      content: viewAttribution.content,
      path: `/visit/${token}`,
      metadata: { arrivalId: found.arrival.id, referrer: viewAttribution.referrer },
    }).catch(() => null);
    const ids = [
      found.arrival.entranceAssetId,
      found.arrival.logoAssetId,
      found.arrival.videoAssetId,
      ...found.arrival.interiorAssetIds,
    ].filter(Boolean) as string[];
    const rows = ids.length
      ? await db.conceptAsset.findMany({ where: { workspaceId: found.workspaceId, id: { in: ids } }, select: { id: true, mimeType: true, filename: true, validationJson: true } }).catch(() => [])
      : [];
    const mediaInfo: ArrivalMediaInfo[] = rows.map((row) => {
      const meta = asJsonObject(row.validationJson);
      return {
        id: row.id,
        mimeType: row.mimeType || "image/webp",
        filename: row.filename,
        description: str(meta.description, 300) || str(meta.alt, 240),
      };
    });
    return reply.headers(arrivalPageHeaders()).send(buildArrivalPageHtml(found.arrival, mediaInfo));
  });

  app.get("/visit/:token/media/:assetId", async (req, reply) => {
    const token = String((req.params as { token?: string }).token ?? "");
    const assetId = String((req.params as { assetId?: string }).assetId ?? "");
    const found = await findArrivalByToken(db, token).catch(() => null);
    if (!found) return reply.status(404).type("text/plain").send("Not found");
    const allowed = new Set([
      found.arrival.entranceAssetId,
      found.arrival.logoAssetId,
      found.arrival.videoAssetId,
      ...found.arrival.interiorAssetIds,
    ].filter(Boolean) as string[]);
    if (!allowed.has(assetId)) return reply.status(404).type("text/plain").send("Not found");
    const row = await db.conceptAsset.findFirst({ where: { id: assetId, workspaceId: found.workspaceId }, select: { data: true, mimeType: true, filename: true } });
    if (!row) return reply.status(404).type("text/plain").send("Not found");
    const buffer = Buffer.from(row.data);
    const mime = row.mimeType || "application/octet-stream";
    const headers: Record<string, string> = {
      "content-type": mime,
      "accept-ranges": "bytes",
      "cache-control": "private, max-age=600",
      "content-disposition": `inline; filename="${safeMediaName(row.filename, extForMime(mime))}"`,
      "x-content-type-options": "nosniff",
    };
    const range = String(req.headers.range ?? "");
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), buffer.length - 1) : buffer.length - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start && start < buffer.length) {
        const chunk = buffer.subarray(start, end + 1);
        return reply.code(206).headers({ ...headers, "content-range": `bytes ${start}-${end}/${buffer.length}`, "content-length": String(chunk.length) }).send(chunk);
      }
      return reply.code(416).header("content-range", `bytes */${buffer.length}`).send();
    }
    return reply.headers(headers).send(buffer);
  });
}

type MediaJobKindLocal = MediaKind;

