/**
 * Media job records and grounded prompt construction.
 *
 * Jobs are stored in Workspace.policyJson.mediaJobs (no migration). Provider
 * handles hold provider job ids/URLs only - never API keys.
 */
import { randomBytes } from "node:crypto";

export type MediaJobKind = "image" | "video";
export type MediaJobStatus = "queued" | "running" | "completed" | "failed";

export interface MediaJob {
  id: string;
  kind: MediaJobKind;
  mode: string;
  status: MediaJobStatus;
  provider: string;
  model: string;
  prompt: string;
  userPrompt: string;
  sourceAssetIds: string[];
  options: {
    aspectRatio?: string;
    durationSeconds?: number;
    description?: string;
    formats?: string[];
  };
  handle?: Record<string, unknown> | null;
  error?: string | null;
  assetId?: string | null;
  assetIds?: string[];
  createdAt: string;
  updatedAt: string;
}

function obj(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown, max = 1000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function newMediaJobId(): string {
  return `mj_${randomBytes(8).toString("hex")}`;
}

export function normaliseMediaJob(raw: unknown): MediaJob | null {
  const row = obj(raw);
  const id = text(row.id, 80);
  if (!id) return null;
  const kind: MediaJobKind = row.kind === "video" ? "video" : "image";
  const statusRaw = text(row.status, 20);
  const status: MediaJobStatus = ["queued", "running", "completed", "failed"].includes(statusRaw)
    ? (statusRaw as MediaJobStatus)
    : "queued";
  const options = obj(row.options);
  return {
    id,
    kind,
    mode: text(row.mode, 40) || (kind === "video" ? "image_to_video" : "text_to_image"),
    status,
    provider: text(row.provider, 40) || "unknown",
    model: text(row.model, 200),
    prompt: text(row.prompt, 4000),
    userPrompt: text(row.userPrompt, 1200),
    sourceAssetIds: Array.isArray(row.sourceAssetIds) ? row.sourceAssetIds.map((id) => text(id, 80)).filter(Boolean).slice(0, 6) : [],
    options: {
      ...(text(options.aspectRatio, 12) ? { aspectRatio: text(options.aspectRatio, 12) } : {}),
      ...(Number.isFinite(Number(options.durationSeconds)) ? { durationSeconds: Math.max(1, Math.min(60, Math.round(Number(options.durationSeconds)))) } : {}),
      ...(text(options.description, 400) ? { description: text(options.description, 400) } : {}),
      ...(Array.isArray(options.formats) ? { formats: options.formats.map((f) => text(f, 30)).filter(Boolean).slice(0, 4) } : {}),
    },
    handle: Object.keys(obj(row.handle)).length ? obj(row.handle) : null,
    error: text(row.error, 400) || null,
    assetId: text(row.assetId, 80) || null,
    assetIds: Array.isArray(row.assetIds) ? row.assetIds.map((a) => text(a, 80)).filter(Boolean).slice(0, 8) : [],
    createdAt: text(row.createdAt, 40) || new Date().toISOString(),
    updatedAt: text(row.updatedAt, 40) || new Date().toISOString(),
  };
}

export function normaliseMediaJobs(raw: unknown): MediaJob[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normaliseMediaJob).filter((job): job is MediaJob => Boolean(job)).slice(0, 80);
}

/** Public view strips internal provider handles. */
export function publicMediaJob(job: MediaJob): Omit<MediaJob, "handle"> {
  const { handle: _handle, ...rest } = job;
  return rest;
}

export interface PromptContext {
  companyName?: string;
  description?: string;
  whatWeSell?: string[];
  targetCustomers?: string[];
  tone?: string[];
}

const MODE_GUIDANCE: Record<string, string> = {
  product_shot:
    "Turn the uploaded product photo into professional studio product photography. Keep the product's shape, label, logo, packaging and colours exactly as photographed - never redraw or replace the product. Use soft directional studio lighting, a clean premium backdrop, realistic contact shadow and sharp focus. No extra text, badges, prices or claims.",
  offer_visual:
    "Create a clean, appetising visual backdrop for a social offer card. Keep the real product or place recognisable. Leave clean negative space where ad text can sit and do not render any text, prices or logos.",
  concept_visual:
    "Create a cinematic website hero visual for this business, matching the described mood and art direction. Ground every detail in the real business context; do not add fake signage, awards, ratings or text.",
  ad_creative:
    "Create a scroll-stopping social ad visual for this business. Bright, clear subject, strong composition, clean room for copy. Do not render text, fake reviews, prices, badges or platform UI.",
  image_to_video:
    "Animate the supplied real photo(s) into a short cinematic video clip. Preserve the real subject, signage, architecture and proportions. Camera motion should be smooth and intentional (slow push-in, gentle parallax or reveal). No invented people, text, logos or claims.",
  arrival_video:
    "Create a short, welcoming 'how to find us' arrival clip from the supplied real entrance/interior photos. Start with a calm street approach to the real entrance, push through the doorway into the real interior, and end on a warm overview. Preserve real signage, building details and layout; do not invent landmarks, roads, people or claims.",
  text_to_image:
    "Create a polished on-brand visual grounded in the business description below.",
  text_to_video:
    "Create a short, polished cinematic clip grounded in the business description below. Smooth camera movement, realistic lighting, no text or invented claims.",
};

export function buildMediaPrompt(input: {
  mode: string;
  prompt: string;
  kind: MediaJobKind;
  context?: PromptContext | null;
  sourceCount?: number;
}): string {
  const mode = MODE_GUIDANCE[input.mode] ?? (input.kind === "video" ? MODE_GUIDANCE.image_to_video! : MODE_GUIDANCE.text_to_image!);
  const ctx = input.context;
  const contextLines: string[] = [];
  if (ctx?.companyName) contextLines.push(`Business: ${ctx.companyName}`);
  if (ctx?.description) contextLines.push(`What they do: ${ctx.description.slice(0, 500)}`);
  if (ctx?.whatWeSell?.length) contextLines.push(`Services/products: ${ctx.whatWeSell.slice(0, 10).join(", ")}`);
  if (ctx?.targetCustomers?.length) contextLines.push(`Audience: ${ctx.targetCustomers.slice(0, 6).join(", ")}`);
  if (ctx?.tone?.length) contextLines.push(`Brand voice/mood: ${ctx.tone.slice(0, 6).join(", ")}`);
  const lines = [
    mode,
    contextLines.length ? `\nBUSINESS CONTEXT\n${contextLines.join("\n")}` : "",
    input.sourceCount ? `\nREFERENCE MEDIA: ${input.sourceCount} uploaded asset${input.sourceCount === 1 ? "" : "s"} attached. Keep the real product/business faithful.` : "",
    input.prompt.trim() ? `\nOWNER BRIEF\n${input.prompt.trim().slice(0, 1200)}` : "",
    "\nRULES: no invented prices, statistics, awards, reviews or guarantees; no extra text or logos unless supplied as reference; do not alter real brand marks dishonestly; no nudity, violence or misleading before/after claims.",
  ];
  return lines.filter(Boolean).join("\n").trim().slice(0, 4000);
}
