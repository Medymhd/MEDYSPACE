/**
 * Concept -> live site helpers.
 *
 * A published concept stays on the API host under /sites/:slug with a real
 * enquiry form that creates a Desk lead. No new database columns: the site
 * record lives in ConceptProject.feedbackJson.site, and HTML is rendered from
 * the project's approved copy + assets on each request (so copy edits appear
 * immediately without storing a second large HTML blob).
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { ART_DIRECTIONS, SIGNATURE_MOMENTS } from "./designSystem.js";
import {
  buildConceptPreviewHtml,
  inspectConceptPreview,
  validateConceptCopy,
  type ConceptCopy,
  type PreviewAsset,
  type QaResult,
} from "./previewBuilder.js";

type Json = Record<string, unknown>;

export interface ConceptSiteState {
  slug: string;
  status: "live" | "unpublished";
  publishedAt: string | null;
  updatedAt: string | null;
  unpublishedAt?: string | null;
}

function asObj(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

function str(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function readSiteState(feedbackJson: unknown): ConceptSiteState | null {
  const site = asObj(asObj(feedbackJson).site);
  const slug = str(site.slug, 80);
  if (!slug) return null;
  return {
    slug,
    status: site.status === "live" ? "live" : "unpublished",
    publishedAt: str(site.publishedAt, 40) || null,
    updatedAt: str(site.updatedAt, 40) || null,
    unpublishedAt: str(site.unpublishedAt, 40) || null,
  };
}

export function newSiteSlug(): string {
  return `s_${randomBytes(9).toString("base64url").replace(/[^A-Za-z0-9_-]/g, "")}`;
}

export function sitePublicUrl(slug: string, publicUrl: string): string {
  return `${publicUrl.replace(/\/$/, "")}/sites/${slug}`;
}

export function parseConceptCopy(value: unknown): ConceptCopy | null {
  const row = asObj(value);
  if (typeof row.headline !== "string" || !Array.isArray(row.services) || !Array.isArray(row.approach)) return null;
  const list = (raw: unknown, max: number): Array<{ title: string; body: string }> =>
    (Array.isArray(raw) ? raw : []).slice(0, max).map((item) => {
      const entry = asObj(item);
      return { title: str(entry.title, 120), body: str(entry.body, 400) };
    });
  const copy: ConceptCopy = {
    eyebrow: str(row.eyebrow, 120),
    headline: str(row.headline, 160),
    headlineAccent: str(row.headlineAccent, 120),
    subheadline: str(row.subheadline, 400),
    primaryCta: str(row.primaryCta, 80),
    secondaryCta: str(row.secondaryCta, 80),
    statementTitle: str(row.statementTitle, 160),
    statementBody: str(row.statementBody, 700),
    servicesTitle: str(row.servicesTitle, 160),
    servicesIntro: str(row.servicesIntro, 400),
    services: list(row.services, 4),
    approachTitle: str(row.approachTitle, 160),
    approachIntro: str(row.approachIntro, 400),
    approach: list(row.approach, 4),
    closingTitle: str(row.closingTitle, 160),
    closingBody: str(row.closingBody, 500),
  };
  return validateConceptCopy(copy).ok ? copy : null;
}

export async function loadPreviewAssets(db: PrismaClient, workspaceId: string, projectId: string, leadId?: string | null): Promise<PreviewAsset[]> {
  const rows = await db.conceptAsset.findMany({
    where: {
      workspaceId,
      kind: { in: ["logo", "photo", "brand", "video", "generated"] },
      OR: [{ projectId }, ...(leadId ? [{ leadId }] : [])],
    },
    orderBy: { createdAt: "asc" },
    take: 12,
  });
  const rank = (asset: (typeof rows)[number]) => {
    const meta = asObj(asset.validationJson);
    const role = str(meta.role, 30);
    if (asset.kind === "logo") return 0;
    if (asset.kind === "brand") return 1;
    if (role === "hero") return 2;
    if (asset.kind === "video") return 3;
    return 4;
  };
  return [...rows]
    .sort((a, b) => rank(a) - rank(b) || a.createdAt.getTime() - b.createdAt.getTime())
    .slice(0, 8)
    .map((asset) => {
      const meta = asObj(asset.validationJson);
      return {
        id: asset.id,
        kind: asset.kind,
        filename: asset.filename,
        width: asset.width,
        height: asset.height,
        mimeType: asset.mimeType,
        description: typeof meta.description === "string" ? meta.description : null,
        caption: typeof meta.caption === "string" ? meta.caption : null,
        role: typeof meta.role === "string" ? meta.role : asset.kind === "logo" ? "logo" : asset.kind === "video" ? "video" : "gallery",
        dataUrl: `data:${asset.mimeType || "image/webp"};base64,${Buffer.from(asset.data).toString("base64")}`,
      };
    });
}

export interface RenderProjectInput {
  db: PrismaClient;
  project: Record<string, unknown>;
  copy?: ConceptCopy | null;
  formEndpoint?: string | null;
  assets?: PreviewAsset[];
}

export async function renderProjectHtml(input: RenderProjectInput): Promise<{ html: string; qa: QaResult; copy: ConceptCopy; assets: PreviewAsset[] }> {
  const { db, project } = input;
  const workspaceId = str(project.workspaceId, 80);
  const projectId = str(project.id, 80);
  const brief = asObj(project.briefJson);
  const direction = ART_DIRECTIONS[str(project.artDirection, 60)];
  const momentKey = str(project.signatureMoment, 60);
  if (!direction || !SIGNATURE_MOMENTS[momentKey]) throw new Error("invalid_direction");
  const copy = input.copy ?? parseConceptCopy(project.copyJson) ?? parseConceptCopy({});
  if (!copy) throw new Error("copy_unavailable");
  const assets = input.assets ?? await loadPreviewAssets(db, workspaceId, projectId, str(project.leadId, 80) || null);
  const tokens = asObj(project.tokensJson);
  const themeDefaultRaw = str(brief.themeDefault, 10) || str(tokens.defaultTheme, 10);
  const themeDefault: "paper" | "dark" = themeDefaultRaw === "dark" || themeDefaultRaw === "paper"
    ? themeDefaultRaw
    : direction.defaultTheme === "dark" ? "dark" : "paper";
  const highlights = Array.isArray(brief.highlights) ? brief.highlights.map((v) => str(v, 120)).filter(Boolean).slice(0, 6) : [];
  const tier = str(project.tier, 30) === "flagship" ? "flagship" : "signature";
  const html = buildConceptPreviewHtml({
    business: str(brief.business, 160) || str(project.business, 160),
    category: str(brief.category, 120) || str(project.category, 120) || null,
    city: str(brief.city, 120) || str(project.city, 120) || null,
    email: str(brief.email, 160) || null,
    phone: str(brief.phone, 60) || null,
    website: str(brief.website, 300) || null,
    direction,
    momentKey,
    copy,
    conceptLabel: input.formEndpoint ? "Website" : "Concept preview",
    tier,
    assets,
    highlights: highlights.length ? highlights : null,
    mood: str(brief.mood, 120) || null,
    defaultTheme: themeDefault,
    ...(input.formEndpoint ? { formEndpoint: input.formEndpoint } : {}),
  });
  const qa = inspectConceptPreview(html, copy, momentKey, { tier, assetCount: assets.length });
  return { html, qa, copy, assets };
}

export function liveSiteHeaders() {
  return {
    "content-type": "text/html; charset=utf-8",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
    "content-security-policy": [
      "default-src 'none'",
      "style-src 'unsafe-inline' https://fonts.googleapis.com",
      "font-src https://fonts.gstatic.com data:",
      "script-src 'unsafe-inline'",
      "img-src data:",
      "media-src data:",
      "connect-src 'self'",
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join("; "),
  } as const;
}

export function parseEnquiryContact(contact: string): { email: string; phone: string } {
  const value = contact.trim();
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return { email: value.toLowerCase(), phone: "" };
  const digits = value.replace(/[^\d+]/g, "");
  return { email: "", phone: digits || value };
}

export function enquiryReference(): string {
  return `ENQ-${randomBytes(3).toString("hex").toUpperCase()}`;
}
