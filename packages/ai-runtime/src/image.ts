/**
 * Image optimizer — port of reference `ImageOptimizer.ts` + `ScreenshotHelper.getImagePreview`
 * (sharp: EXIF-aware rotate, resize to provider limits, jpeg compress).
 */
import sharp from "sharp";

export interface OptimizeOptions {
  maxLongEdge?: number;
  quality?: number;
}

export async function optimizeImage(base64: string, opts: OptimizeOptions = {}): Promise<string> {
  if (!base64 || base64.length < 10) throw new Error("invalid image");
  const maxEdge = opts.maxLongEdge ?? 1024;
  const out = await sharp(Buffer.from(base64, "base64"))
    .rotate()
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: opts.quality ?? 70 })
    .toBuffer();
  return out.toString("base64");
}

export interface PreparedUploadImage {
  base64: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  format: string;
  bytes: number;
}

/**
 * Validate and optimise a client-uploaded raster image for concept previews.
 * Rejects non-raster/invalid input, strips metadata via re-encode, caps
 * dimensions and emits WebP (transparency-safe).
 */
export async function prepareUploadImage(base64: string, opts: { maxLongEdge?: number; quality?: number } = {}): Promise<PreparedUploadImage> {
  if (!base64 || base64.length < 20) throw new Error("empty_image");
  const input = Buffer.from(base64, "base64");
  if (!input.length) throw new Error("empty_image");
  const meta = await sharp(input, { failOn: "error", limitInputPixels: 40_000_000 }).metadata();
  const allowed = new Set(["jpeg", "png", "webp", "avif"]);
  if (!meta.format || !allowed.has(meta.format)) throw new Error("unsupported_image_type");
  if (!meta.width || !meta.height) throw new Error("invalid_image_dimensions");
  const maxEdge = opts.maxLongEdge ?? 1400;
  const out = await sharp(input)
    .rotate()
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
    .webp({ quality: opts.quality ?? 74, effort: 4 })
    .toBuffer();
  const outMeta = await sharp(out).metadata();
  return {
    base64: out.toString("base64"),
    width: outMeta.width ?? meta.width,
    height: outMeta.height ?? meta.height,
    originalWidth: meta.width,
    originalHeight: meta.height,
    format: outMeta.format ?? "webp",
    bytes: out.length,
  };
}

export interface OfferCardRenderInput {
  backgroundBase64: string;
  width: number;
  height: number;
  overlaySvg: string;
  logoBase64?: string | null;
}

/**
 * Compose a social offer card: cover-cropped background photo, SVG overlay
 * (gradient scrim, headline, badge, CTA) and optional logo. Deterministic and
 * free - no external image service required.
 */
export async function renderOfferCard(
  input: OfferCardRenderInput,
): Promise<{ base64: string; bytes: number; width: number; height: number }> {
  const background = await sharp(Buffer.from(input.backgroundBase64, "base64"))
    .rotate()
    .resize(input.width, input.height, { fit: "cover", position: "attention" })
    .modulate({ brightness: 0.95, saturation: 1.04 })
    .toBuffer();
  const composites: Array<{ input: Buffer; top?: number; left?: number }> = [{ input: Buffer.from(input.overlaySvg, "utf8"), top: 0, left: 0 }];
  if (input.logoBase64) {
    const maxW = Math.max(90, Math.min(200, Math.round(input.width * 0.17)));
    const maxH = Math.max(54, Math.min(110, Math.round(input.height * 0.11)));
    const logo = await sharp(Buffer.from(input.logoBase64, "base64"))
      .rotate()
      .resize({ width: maxW, height: maxH, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    composites.push({ input: logo, top: Math.round(input.height * 0.055), left: Math.round(input.width * 0.055) });
  }
  const out = await sharp(background)
    .composite(composites)
    .webp({ quality: 84, effort: 4 })
    .toBuffer();
  const meta = await sharp(out).metadata();
  return { base64: out.toString("base64"), bytes: out.length, width: meta.width ?? input.width, height: meta.height ?? input.height };
}

/** FNV-1a 32-bit dedup hash - mirrors reference `ImageHashService.ts`. */
export function imageHash(base64: string): string {
  let h = 2166136261;
  for (let i = 0; i < Math.min(base64.length, 4096); i++) {
    h ^= base64.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}
