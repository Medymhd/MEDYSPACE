/**
 * BYOK media providers for image and video generation.
 *
 * Keys live in ProviderConnection (AES-256-GCM sealed, never returned) under
 * `media_<provider>` names so they never interfere with text LLM routing.
 * Supported:
 *   - gemini:    Google Gemini image generation/editing (generateContent)
 *   - openai:    OpenAI Images API (+ OpenAI-compatible base URL)
 *   - fal:       fal.ai queue API (any image/video model id, e.g. Flux, Kling, Veo)
 *   - replicate: Replicate predictions API (any owner/name or version model)
 *
 * Video generation is paid per provider by the workspace's own key and is
 * always triggered explicitly by the owner. This module never stores card
 * details and never logs keys.
 */
import type { PrismaClient } from "@prisma/client";
import { secretBox } from "../secrets.js";

export type MediaKind = "image" | "video";
export type MediaProviderId = "gemini" | "openai" | "fal" | "replicate";

export interface MediaProviderDefinition {
  id: MediaProviderId;
  providerKey: string;
  label: string;
  capabilities: MediaKind[];
  defaultModel: string;
  modelHint: string;
  keyHint: string;
  notes: string;
}

export const MEDIA_PROVIDERS: MediaProviderDefinition[] = [
  {
    id: "gemini",
    providerKey: "media_gemini",
    label: "Google Gemini image (AI Studio key)",
    capabilities: ["image"],
    defaultModel: "gemini-2.5-flash-image",
    modelHint: "e.g. gemini-2.5-flash-image — check Google AI Studio for the current image model id",
    keyHint: "Google AI Studio API key (starts with AIza...)",
    notes: "Image generation and photo editing from reference images. Billing/quota is on your own Google AI Studio project.",
  },
  {
    id: "openai",
    providerKey: "media_openai",
    label: "OpenAI Images (or compatible base URL)",
    capabilities: ["image"],
    defaultModel: "gpt-image-1",
    modelHint: "e.g. gpt-image-1, dall-e-3, or a compatible model id",
    keyHint: "sk-...",
    notes: "Uses the Images API. Works with OpenAI or an OpenAI-compatible base URL you control.",
  },
  {
    id: "fal",
    providerKey: "media_fal",
    label: "fal.ai (image + video models)",
    capabilities: ["image", "video"],
    defaultModel: "",
    modelHint: "Model id from fal.ai, e.g. fal-ai/flux/dev or a video model id",
    keyHint: "fal.ai API key",
    notes: "Uses the fal queue API. You choose the model id; image-to-video models need a public source image URL.",
  },
  {
    id: "replicate",
    providerKey: "media_replicate",
    label: "Replicate (image + video models)",
    capabilities: ["image", "video"],
    defaultModel: "",
    modelHint: "Model id owner/name or owner/name:version from Replicate",
    keyHint: "r8_...",
    notes: "Uses the Replicate predictions API with your own model id. Billing is on your Replicate account.",
  },
];

export function mediaProviderDef(id: string): MediaProviderDefinition | null {
  return MEDIA_PROVIDERS.find((provider) => provider.id === id) ?? null;
}

export interface MediaConnectionPublic {
  provider: MediaProviderId;
  label: string;
  capabilities: MediaKind[];
  connected: boolean;
  modelId: string | null;
  baseUrl: string | null;
  updatedAt: string | null;
  notes: string;
  keyHint: string;
  modelHint: string;
  defaultModel: string;
}

export async function listMediaProviders(db: PrismaClient, workspaceId: string): Promise<MediaConnectionPublic[]> {
  const rows = await db.providerConnection.findMany({
    where: { workspaceId, provider: { startsWith: "media_" } },
    orderBy: { createdAt: "desc" },
  }).catch(() => []);
  return MEDIA_PROVIDERS.map((def) => {
    const row = rows.find((r) => r.provider === def.providerKey && r.status === "active" && r.secretRef);
    const meta = (typeof row?.metadataJson === "object" && row?.metadataJson ? row.metadataJson : {}) as Record<string, unknown>;
    return {
      provider: def.id,
      label: def.label,
      capabilities: def.capabilities,
      connected: Boolean(row),
      modelId: typeof meta.modelId === "string" && meta.modelId ? meta.modelId : null,
      baseUrl: typeof meta.baseUrl === "string" && meta.baseUrl ? meta.baseUrl : null,
      updatedAt: row?.createdAt instanceof Date ? row.createdAt.toISOString() : row?.createdAt ? String(row.createdAt) : null,
      notes: def.notes,
      keyHint: def.keyHint,
      modelHint: def.modelHint,
      defaultModel: def.defaultModel,
    };
  });
}

export async function saveMediaProviderConnection(
  db: PrismaClient,
  workspaceId: string,
  input: { provider: string; secret: string; modelId?: string | null; baseUrl?: string | null },
): Promise<MediaConnectionPublic> {
  const def = mediaProviderDef(input.provider);
  if (!def) throw Object.assign(new Error("unsupported_media_provider"), { statusCode: 400 });
  const secret = String(input.secret ?? "").trim();
  if (secret.length < 8) throw Object.assign(new Error("secret_required"), { statusCode: 400 });
  let baseUrl: string | null = null;
  if (input.baseUrl && input.baseUrl.trim()) {
    try {
      const url = new URL(input.baseUrl.trim());
      if (!["http:", "https:"].includes(url.protocol)) throw new Error("bad_protocol");
      baseUrl = url.toString().replace(/\/+$/, "");
    } catch {
      throw Object.assign(new Error("base_url_invalid"), { statusCode: 400 });
    }
  }
  const modelId = String(input.modelId ?? "").trim().slice(0, 160);
  if ((def.id === "fal" || def.id === "replicate") && !modelId) {
    throw Object.assign(new Error("model_required"), { statusCode: 400, hint: def.modelHint });
  }
  const sealed = secretBox.seal(secret);
  const existing = await db.providerConnection.findFirst({
    where: { workspaceId, provider: def.providerKey },
    orderBy: { createdAt: "desc" },
  });
  const metadata = { ...(modelId ? { modelId } : {}), ...(baseUrl ? { baseUrl } : {}) };
  if (existing) {
    await db.providerConnection.update({
      where: { id: existing.id },
      data: { secretRef: sealed.sealed, authMode: "byok", status: "active", capabilities: def.capabilities as never, metadataJson: metadata as never },
    });
  } else {
    await db.providerConnection.create({
      data: {
        workspaceId,
        provider: def.providerKey,
        authMode: "byok",
        secretRef: sealed.sealed,
        status: "active",
        capabilities: def.capabilities as never,
        metadataJson: metadata as never,
      },
    });
  }
  const providers = await listMediaProviders(db, workspaceId);
  return providers.find((p) => p.provider === def.id)!;
}

export async function removeMediaProviderConnection(db: PrismaClient, workspaceId: string, providerId: string): Promise<boolean> {
  const def = mediaProviderDef(providerId);
  if (!def) return false;
  const result = await db.providerConnection.deleteMany({ where: { workspaceId, provider: def.providerKey } });
  return result.count > 0;
}

export interface ActiveMediaConnection {
  provider: MediaProviderId;
  def: MediaProviderDefinition;
  apiKey: string;
  modelId: string;
  baseUrl: string;
}

export async function getActiveMediaConnection(
  db: PrismaClient,
  workspaceId: string,
  providerId: string,
): Promise<ActiveMediaConnection | null> {
  const def = mediaProviderDef(providerId);
  if (!def) return null;
  const row = await db.providerConnection.findFirst({
    where: { workspaceId, provider: def.providerKey, status: "active" },
    orderBy: { createdAt: "desc" },
  });
  if (!row?.secretRef) return null;
  let apiKey = "";
  try {
    apiKey = secretBox.open(row.secretRef);
  } catch {
    return null;
  }
  if (!apiKey) return null;
  const meta = (typeof row.metadataJson === "object" && row.metadataJson ? row.metadataJson : {}) as Record<string, unknown>;
  return {
    provider: def.id,
    def,
    apiKey,
    modelId: typeof meta.modelId === "string" ? meta.modelId : "",
    baseUrl: typeof meta.baseUrl === "string" ? meta.baseUrl : "",
  };
}

// ---------------------------------------------------------------------------
// Provider tasks
// ---------------------------------------------------------------------------

export interface MediaSourceInput {
  id?: string;
  kind: MediaKind;
  mimeType: string;
  base64?: string;
  url?: string;
}

export interface ProviderTaskRequest {
  provider: MediaProviderId;
  apiKey: string;
  baseUrl?: string;
  model: string;
  kind: MediaKind;
  prompt: string;
  sources: MediaSourceInput[];
  aspectRatio?: string;
  durationSeconds?: number;
  providerInput?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}

export interface ProviderMediaOutput {
  kind: "url" | "base64";
  value: string;
  mimeType?: string;
}

export type ProviderSubmitResult =
  | { status: "completed"; output: ProviderMediaOutput }
  | { status: "running"; handle: Record<string, unknown> }
  | { status: "failed"; error: string };

export type ProviderPollResult =
  | { status: "running" }
  | { status: "completed"; output: ProviderMediaOutput }
  | { status: "failed"; error: string };

function asObj(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function errorTextFromJson(json: unknown): string {
  if (typeof json === "string") return json.slice(0, 300);
  const row = asObj(json);
  const nested = asObj(row.error);
  const values = [
    typeof row.error === "string" ? row.error : nested.message,
    row.message,
    row.detail,
    row.title,
    typeof nested.code === "string" ? nested.code : undefined,
  ].filter((v): v is string => typeof v === "string" && Boolean(v.trim()));
  return values.join(" · ").slice(0, 300);
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return asObj(parsed);
  } catch {
    return { raw: text.slice(0, 400) };
  }
}

function fetchImplOf(request: ProviderTaskRequest): typeof fetch {
  return request.fetchImpl ?? fetch;
}

function apiFailure(provider: string, res: Response, json: Record<string, unknown>): string {
  const detail = errorTextFromJson(json) || (res.statusText || "").slice(0, 160);
  return `${provider}_http_${res.status}${detail ? `: ${detail}` : ""}`.slice(0, 320);
}

function collectUrls(value: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 6 || out.length >= 12) return out;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^https?:\/\//i.test(trimmed) || /^data:(?:image|video)\//i.test(trimmed)) out.push(trimmed);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectUrls(item, out, depth + 1);
    return out;
  }
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    for (const key of ["video", "image", "images", "videos", "output", "outputs", "url", "urls", "media", "result"]) {
      if (row[key] !== undefined) collectUrls(row[key], out, depth + 1);
    }
    if (!out.length) {
      for (const entry of Object.values(row)) collectUrls(entry, out, depth + 1);
    }
  }
  return out;
}

function firstOutputUrl(json: unknown): ProviderMediaOutput | null {
  const urls = collectUrls(json);
  return urls.length ? { kind: "url", value: urls[0]! } : null;
}

function openAiSize(aspectRatio?: string, override?: unknown): string {
  if (typeof override === "string" && /^\d{3,4}x\d{3,4}$/.test(override)) return override;
  const ratio = String(aspectRatio ?? "1:1").trim();
  if (ratio === "1:1") return "1024x1024";
  if (["16:9", "4:3", "3:2", "21:9"].includes(ratio)) return "1536x1024";
  if (["9:16", "4:5", "2:3", "3:4"].includes(ratio)) return "1024x1536";
  return "1024x1024";
}

async function submitGeminiImage(request: ProviderTaskRequest): Promise<ProviderSubmitResult> {
  if (request.kind !== "image") {
    return { status: "failed", error: "gemini_media_video_not_supported: use fal or Replicate for video models" };
  }
  if (!request.model) return { status: "failed", error: "model_required" };
  const parts: Array<Record<string, unknown>> = [{ text: request.prompt }];
  for (const source of request.sources) {
    if (source.kind === "image" && source.base64 && source.mimeType.startsWith("image/")) {
      parts.push({ inline_data: { mime_type: source.mimeType, data: source.base64 } });
    }
  }
  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts }],
    generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    ...(request.providerInput ?? {}),
  };
  const fetchImpl = fetchImplOf(request);
  try {
    const res = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(request.model)}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": request.apiKey, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      },
    );
    const json = await readJson(res);
    if (!res.ok) return { status: "failed", error: apiFailure("gemini", res, json) };
    const candidates = Array.isArray(json.candidates) ? json.candidates : [];
    for (const rawCandidate of candidates) {
      const content = asObj(asObj(rawCandidate).content);
      const responseParts = Array.isArray(content.parts) ? content.parts : [];
      for (const rawPart of responseParts) {
        const part = asObj(rawPart);
        const inline = asObj(part.inlineData ?? part.inline_data);
        const data = typeof inline.data === "string" ? inline.data : "";
        if (data) {
          return {
            status: "completed",
            output: { kind: "base64", value: data, mimeType: typeof inline.mimeType === "string" ? inline.mimeType : typeof inline.mime_type === "string" ? inline.mime_type : "image/png" },
          };
        }
      }
    }
    const textOnly = candidates.map((c) => asObj(asObj(asObj(c).content).parts).text).filter(Boolean).join(" ").slice(0, 200);
    return { status: "failed", error: `gemini_returned_no_image${textOnly ? `: ${textOnly}` : ""}` };
  } catch (error) {
    return { status: "failed", error: `gemini_request_failed: ${String((error as Error)?.message ?? error).slice(0, 220)}` };
  }
}

async function submitOpenAiImage(request: ProviderTaskRequest): Promise<ProviderSubmitResult> {
  if (request.kind !== "image") {
    return { status: "failed", error: "openai_media_video_not_supported: use fal or Replicate for video models" };
  }
  const fetchImpl = fetchImplOf(request);
  const base = (request.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = request.model || "gpt-image-1";
  const override = { ...(request.providerInput ?? {}) };
  const size = openAiSize(request.aspectRatio, override.size);
  delete override.size;
  const sourceImage = request.sources.find((source) => source.kind === "image" && source.base64);
  try {
    let res: Response;
    if (sourceImage?.base64) {
      const form = new FormData();
      form.append("model", model);
      form.append("prompt", request.prompt);
      form.append("size", size);
      form.append("n", "1");
      for (const [key, value] of Object.entries(override)) {
        if (value !== undefined && value !== null && typeof value !== "object") form.append(key, String(value));
      }
      form.append("image", new Blob([Buffer.from(sourceImage.base64, "base64")], { type: sourceImage.mimeType || "image/png" }), "source.png");
      res = await fetchImpl(`${base}/images/edits`, {
        method: "POST",
        headers: { authorization: `Bearer ${request.apiKey}` },
        body: form,
        signal: AbortSignal.timeout(90_000),
      });
    } else {
      res = await fetchImpl(`${base}/images/generations`, {
        method: "POST",
        headers: { authorization: `Bearer ${request.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ model, prompt: request.prompt, size, n: 1, ...override }),
        signal: AbortSignal.timeout(90_000),
      });
    }
    const json = await readJson(res);
    if (!res.ok) return { status: "failed", error: apiFailure("openai", res, json) };
    const first = Array.isArray(json.data) ? asObj(json.data[0]) : {};
    if (typeof first.b64_json === "string" && first.b64_json) {
      return { status: "completed", output: { kind: "base64", value: first.b64_json, mimeType: "image/png" } };
    }
    if (typeof first.url === "string" && first.url) {
      return { status: "completed", output: { kind: "url", value: first.url } };
    }
    return { status: "failed", error: "openai_returned_no_image" };
  } catch (error) {
    return { status: "failed", error: `openai_request_failed: ${String((error as Error)?.message ?? error).slice(0, 220)}` };
  }
}

async function submitFal(request: ProviderTaskRequest): Promise<ProviderSubmitResult> {
  if (!request.model) return { status: "failed", error: "model_required" };
  const fetchImpl = fetchImplOf(request);
  const base = (request.baseUrl || "https://queue.fal.run").replace(/\/+$/, "");
  const model = request.model.replace(/^\/+/, "").replace(/\/+$/, "");
  const defaults: Record<string, unknown> = { prompt: request.prompt };
  const imageUrls = request.sources.filter((source) => source.kind === "image" && /^https?:\/\//i.test(source.url ?? "")).map((source) => source.url!);
  if (imageUrls[0]) defaults.image_url = imageUrls[0];
  if (imageUrls.length > 1) defaults.image_urls = imageUrls;
  if (request.kind === "video") {
    defaults.duration = String(request.durationSeconds ?? 5);
    defaults.aspect_ratio = request.aspectRatio ?? "16:9";
  } else {
    defaults.aspect_ratio = request.aspectRatio ?? "1:1";
    defaults.num_images = 1;
  }
  if (imageUrls[0] && request.sources.some((source) => source.kind === "video" && source.url)) {
    defaults.video_url = request.sources.find((source) => source.kind === "video" && source.url)!.url;
  }
  const input = { ...defaults, ...(request.providerInput ?? {}) };
  try {
    const res = await fetchImpl(`${base}/${model}`, {
      method: "POST",
      headers: { authorization: `Key ${request.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(60_000),
    });
    const json = await readJson(res);
    if (!res.ok) return { status: "failed", error: apiFailure("fal", res, json) };
    const requestId = typeof json.request_id === "string" ? json.request_id : "";
    if (!requestId) return { status: "failed", error: "fal_missing_request_id" };
    const statusUrl = typeof json.status_url === "string" && json.status_url
      ? json.status_url
      : `${base}/${model}/requests/${requestId}/status`;
    const responseUrl = typeof json.response_url === "string" && json.response_url
      ? json.response_url
      : `${base}/${model}/requests/${requestId}`;
    return { status: "running", handle: { provider: "fal", requestId, statusUrl, responseUrl } };
  } catch (error) {
    return { status: "failed", error: `fal_request_failed: ${String((error as Error)?.message ?? error).slice(0, 220)}` };
  }
}

function replicateInput(request: ProviderTaskRequest): Record<string, unknown> {
  const defaults: Record<string, unknown> = { prompt: request.prompt };
  const imageUrls = request.sources.filter((source) => source.kind === "image" && /^https?:\/\//i.test(source.url ?? "")).map((source) => source.url!);
  if (imageUrls[0]) defaults.image = imageUrls[0];
  if (imageUrls.length > 1) defaults.images = imageUrls;
  if (request.kind === "video") defaults.duration = request.durationSeconds ?? 5;
  return { ...defaults, ...(request.providerInput ?? {}) };
}

async function submitReplicate(request: ProviderTaskRequest): Promise<ProviderSubmitResult> {
  if (!request.model || !/^[\w.-]+\/[\w.-]+(?::[\w.-]+)?$/.test(request.model)) {
    return { status: "failed", error: "replicate_model_required: use owner/name or owner/name:version" };
  }
  const fetchImpl = fetchImplOf(request);
  const base = (request.baseUrl || "https://api.replicate.com/v1").replace(/\/+$/, "");
  const input = replicateInput(request);
  const [modelName, version] = request.model.split(":");
  const url = version ? `${base}/predictions` : `${base}/models/${modelName}/predictions`;
  const body = version ? { version, input } : { input };
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { authorization: `Bearer ${request.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
    const json = await readJson(res);
    if (!res.ok) return { status: "failed", error: apiFailure("replicate", res, json) };
    const status = String(json.status ?? "");
    if (status === "succeeded") {
      const output = firstOutputUrl(json.output);
      return output ? { status: "completed", output } : { status: "failed", error: "replicate_returned_no_media" };
    }
    if (status === "failed" || status === "canceled") {
      return { status: "failed", error: String(json.error ?? `replicate_${status}`).slice(0, 300) };
    }
    const id = typeof json.id === "string" ? json.id : "";
    if (!id) return { status: "failed", error: "replicate_missing_prediction_id" };
    const urls = asObj(json.urls);
    const getUrl = typeof urls.get === "string" && urls.get ? urls.get : `${base}/predictions/${id}`;
    return { status: "running", handle: { provider: "replicate", id, getUrl } };
  } catch (error) {
    return { status: "failed", error: `replicate_request_failed: ${String((error as Error)?.message ?? error).slice(0, 220)}` };
  }
}

export async function submitProviderTask(request: ProviderTaskRequest): Promise<ProviderSubmitResult> {
  switch (request.provider) {
    case "gemini":
      return submitGeminiImage(request);
    case "openai":
      return submitOpenAiImage(request);
    case "fal":
      return submitFal(request);
    case "replicate":
      return submitReplicate(request);
    default:
      return { status: "failed", error: "unsupported_media_provider" };
  }
}

export async function pollProviderTask(input: {
  apiKey: string;
  baseUrl?: string;
  handle: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<ProviderPollResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const provider = String(input.handle.provider ?? "");
  try {
    if (provider === "fal") {
      const statusUrl = typeof input.handle.statusUrl === "string" ? input.handle.statusUrl : "";
      const responseUrl = typeof input.handle.responseUrl === "string" ? input.handle.responseUrl : "";
      if (!statusUrl || !responseUrl) return { status: "failed", error: "fal_handle_invalid" };
      const res = await fetchImpl(statusUrl, {
        headers: { authorization: `Key ${input.apiKey}` },
        signal: AbortSignal.timeout(30_000),
      });
      const json = await readJson(res);
      if (!res.ok) return { status: "failed", error: apiFailure("fal_status", res, json) };
      const status = String(json.status ?? "").toUpperCase();
      if (status === "COMPLETED") {
        const resultRes = await fetchImpl(responseUrl, {
          headers: { authorization: `Key ${input.apiKey}` },
          signal: AbortSignal.timeout(30_000),
        });
        const resultJson = await readJson(resultRes);
        if (!resultRes.ok) return { status: "failed", error: apiFailure("fal_result", resultRes, resultJson) };
        const output = firstOutputUrl(resultJson);
        return output ? { status: "completed", output } : { status: "failed", error: "fal_returned_no_media" };
      }
      if (status === "FAILED" || status === "ERROR" || status === "CANCELLED") {
        return { status: "failed", error: String(json.error ?? `fal_${status.toLowerCase()}`).slice(0, 300) };
      }
      return { status: "running" };
    }
    if (provider === "replicate") {
      const getUrl = typeof input.handle.getUrl === "string" ? input.handle.getUrl : "";
      if (!getUrl) return { status: "failed", error: "replicate_handle_invalid" };
      const res = await fetchImpl(getUrl, {
        headers: { authorization: `Bearer ${input.apiKey}` },
        signal: AbortSignal.timeout(30_000),
      });
      const json = await readJson(res);
      if (!res.ok) return { status: "failed", error: apiFailure("replicate_status", res, json) };
      const status = String(json.status ?? "");
      if (status === "succeeded") {
        const output = firstOutputUrl(json.output);
        return output ? { status: "completed", output } : { status: "failed", error: "replicate_returned_no_media" };
      }
      if (status === "failed" || status === "canceled") {
        return { status: "failed", error: String(json.error ?? `replicate_${status}`).slice(0, 300) };
      }
      return { status: "running" };
    }
    return { status: "failed", error: "provider_handle_not_pollable" };
  } catch (error) {
    return { status: "failed", error: `provider_poll_failed: ${String((error as Error)?.message ?? error).slice(0, 220)}` };
  }
}

export async function downloadProviderOutput(
  output: ProviderMediaOutput,
  opts: { maxBytes: number; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<{ base64: string; mimeType: string }> {
  if (output.kind === "base64") {
    const cleaned = output.value.replace(/^data:[^;]+;base64,/i, "");
    const size = Buffer.from(cleaned, "base64").length;
    if (!size || size > opts.maxBytes) throw new Error(size > opts.maxBytes ? "media_exceeds_size_limit" : "empty_media");
    return { base64: cleaned, mimeType: output.mimeType || "image/png" };
  }
  const url = output.value;
  if (!/^https?:\/\//i.test(url)) throw new Error("media_url_invalid");
  const fetchImpl = opts.fetchImpl ?? fetch;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000) });
  if (!res.ok) throw new Error(`media_download_${res.status}`);
  const contentLength = Number(res.headers.get("content-length") ?? 0);
  if (contentLength > opts.maxBytes) throw new Error("media_exceeds_size_limit");
  const arrayBuffer = await res.arrayBuffer();
  if (arrayBuffer.byteLength > opts.maxBytes) throw new Error("media_exceeds_size_limit");
  const base64 = Buffer.from(arrayBuffer).toString("base64");
  const mimeType = (res.headers.get("content-type") ?? "").split(";")[0]?.trim() || output.mimeType || "application/octet-stream";
  return { base64, mimeType };
}
