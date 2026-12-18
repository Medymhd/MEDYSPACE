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

/** FNV-1a 32-bit dedup hash — mirrors reference `ImageHashService.ts`. */
export function imageHash(base64: string): string {
  let h = 2166136261;
  for (let i = 0; i < Math.min(base64.length, 4096); i++) {
    h ^= base64.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}
