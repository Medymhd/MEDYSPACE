/**
 * Video asset validation for Concept Studio and the client portal.
 *
 * No external transcoder is required: accepted formats are MP4 and WebM only,
 * checked by container magic bytes and a conservative size cap. Anything else
 * (SVG, executables, unknown containers) is rejected.
 */
export interface PreparedVideo {
  base64: string;
  bytes: number;
  mimeType: "video/mp4" | "video/webm";
  format: "mp4" | "webm";
  warnings: string[];
}

const MAX_VIDEO_BYTES = 8 * 1024 * 1024;

export function isVideoUpload(input: { kind?: string | null; mime?: string | null; filename?: string | null; base64?: string | null }): boolean {
  const kind = String(input.kind ?? "").toLowerCase();
  if (kind === "video") return true;
  if (/^video\/(mp4|webm)/i.test(String(input.mime ?? "").trim())) return true;
  if (/\.(mp4|webm)(\?.*)?$/i.test(String(input.filename ?? ""))) return true;
  if (/^data:video\/(mp4|webm);base64,/i.test(String(input.base64 ?? ""))) return true;
  return false;
}

export function prepareUploadVideo(rawBase64: string): PreparedVideo {
  const cleaned = String(rawBase64 ?? "").trim().replace(/^data:video\/[a-z0-9.+-]+;base64,/i, "").replace(/\s+/g, "");
  if (!cleaned) throw new Error("video_base64_required");
  // Reject obviously invalid base64 characters early.
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) throw new Error("video_invalid_base64");
  const bytes = Buffer.from(cleaned, "base64");
  if (!bytes.length) throw new Error("video_empty");
  if (bytes.length > MAX_VIDEO_BYTES) throw new Error(`video_too_large:${Math.round(bytes.length / 1024 / 1024)}MB`);
  const isMp4 = bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp";
  const isWebm = bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  if (!isMp4 && !isWebm) throw new Error("invalid_video_format");
  return {
    base64: cleaned,
    bytes: bytes.length,
    mimeType: isMp4 ? "video/mp4" : "video/webm",
    format: isMp4 ? "mp4" : "webm",
    warnings: bytes.length > 6 * 1024 * 1024 ? ["Large video — may slow preview loading on mobile."] : [],
  };
}
