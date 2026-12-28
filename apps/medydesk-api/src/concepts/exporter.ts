/**
 * Whole-project export for Concept Studio.
 *
 * Packages the current preview HTML, copy, design tokens, brief, QA report,
 * asset originals + manifest, and optional revision snapshots into a portable
 * .zip (or returns the standalone HTML). Uses a small dependency-free store
 * ZIP writer so the export works on the free Render instance.
 */

export interface ExportInputFile {
  name: string;
  data: Buffer | string;
}

export interface ExportAssetInput {
  filename: string;
  kind: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  width?: number | null;
  height?: number | null;
  data?: Buffer | Uint8Array | null;
  validationJson?: unknown;
}

export interface ExportRevisionInput {
  version: number;
  previewHtml?: string | null;
  instruction?: string | null;
  reason?: string | null;
  createdAt?: Date | string | null;
}

export interface ProjectExportInput {
  project: Record<string, unknown>;
  assets?: ExportAssetInput[];
  revisions?: ExportRevisionInput[];
  now?: Date;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = (CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time: time & 0xffff, date: day & 0xffff };
}

function safeEntryName(raw: string): string {
  const cleaned = String(raw ?? "")
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) => part && part !== "." && part !== "..")
    .map((part) => part.replace(/[<>:"|?*\x00-\x1f]/g, "_"))
    .join("/");
  return cleaned || "file";
}

/** Minimal standards-compliant ZIP (store method, UTF-8 names). */
export function createZip(files: ExportInputFile[], now: Date = new Date()): Buffer {
  const { time, date } = dosDateTime(now);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  const seen = new Set<string>();
  for (const file of files) {
    let name = safeEntryName(file.name);
    if (seen.has(name.toLowerCase())) {
      const dot = name.lastIndexOf(".");
      const base = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : "";
      let counter = 2;
      while (seen.has(`${base}-${counter}${ext}`.toLowerCase())) counter += 1;
      name = `${base}-${counter}${ext}`;
    }
    seen.add(name.toLowerCase());
    const nameBytes = Buffer.from(name, "utf8");
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data), "utf8");
    const checksum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBytes, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

function pretty(value: unknown, fallback: unknown = {}): string {
  try {
    return JSON.stringify(value ?? fallback, null, 2);
  } catch {
    return JSON.stringify(fallback, null, 2);
  }
}

function slug(raw: unknown, fallback = "project"): string {
  const value = String(raw ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return value || fallback;
}

export function exportFilename(project: Record<string, unknown>, ext = "zip"): string {
  return `${slug(project.business, "website")}-concept-v${Number(project.updatedAt ? 1 : 1) || 1}.${ext}`;
}

export function buildProjectExportFiles(input: ProjectExportInput): { filename: string; files: ExportInputFile[] } {
  const now = input.now ?? new Date();
  const project = input.project;
  const business = String(project.business ?? "Business");
  const title = String(project.title ?? `${business} concept`);
  const exportedAt = now.toISOString();
  const previewHtml = String(project.previewHtml ?? "");
  const files: ExportInputFile[] = [];
  files.push({ name: "index.html", data: previewHtml });
  files.push({ name: "content/copy.json", data: pretty(project.copyJson) });
  files.push({ name: "design/tokens.json", data: pretty(project.tokensJson) });
  files.push({ name: "design/storyboard.json", data: pretty(project.storyboardJson) });
  files.push({ name: "brief.json", data: pretty(project.briefJson) });
  files.push({ name: "qa.json", data: pretty(project.qaJson) });
  files.push({
    name: "project.json",
    data: pretty({
      id: project.id,
      title,
      business,
      category: project.category ?? null,
      city: project.city ?? null,
      artDirection: project.artDirection,
      signatureMoment: project.signatureMoment,
      tier: project.tier,
      status: project.status,
      shareStatus: project.shareStatus,
      approvedAt: project.approvedAt ?? null,
      approvedBy: project.approvedBy ?? null,
      createdAt: project.createdAt ?? null,
      updatedAt: project.updatedAt ?? null,
      exportedAt,
      modelRouting: project.modelRoutingJson ?? {},
      memory: project.memoryJson ?? {},
      feedback: project.feedbackJson ?? {},
      previewFile: "index.html",
      copyFile: "content/copy.json",
      tokensFile: "design/tokens.json",
    }),
  });

  const manifest: Array<Record<string, unknown>> = [];
  const usedAssetNames = new Set<string>();
  for (const [index, asset] of (input.assets ?? []).entries()) {
    const validation = typeof asset.validationJson === "object" && asset.validationJson !== null
      ? (asset.validationJson as Record<string, unknown>)
      : {};
    const original = String(asset.filename || `${asset.kind}-${index + 1}`).replace(/[\\/]/g, "_");
    let name = original;
    if (usedAssetNames.has(name.toLowerCase())) {
      const dot = name.lastIndexOf(".");
      const base = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : "";
      name = `${base}-${index + 1}${ext}`;
    }
    usedAssetNames.add(name.toLowerCase());
    const entry: Record<string, unknown> = {
      file: `assets/${name}`,
      kind: asset.kind,
      filename: asset.filename,
      mimeType: asset.mimeType ?? null,
      sizeBytes: asset.data ? asset.data.length : asset.sizeBytes ?? null,
      width: asset.width ?? null,
      height: asset.height ?? null,
      role: validation.role ?? null,
      description: validation.description ?? null,
      caption: validation.caption ?? null,
    };
    manifest.push(entry);
    if (asset.data) files.push({ name: `assets/${name}`, data: Buffer.from(asset.data) });
  }
  files.push({ name: "assets/manifest.json", data: pretty(manifest, []) });

  for (const revision of (input.revisions ?? []).filter((rev) => rev.previewHtml).slice(0, 10)) {
    files.push({
      name: `revisions/v${revision.version}.html`,
      data: String(revision.previewHtml),
    });
  }
  files.push({
    name: "revisions/index.json",
    data: pretty((input.revisions ?? []).map((revision) => ({
      version: revision.version,
      instruction: revision.instruction ?? null,
      reason: revision.reason ?? null,
      createdAt: revision.createdAt instanceof Date ? revision.createdAt.toISOString() : revision.createdAt ?? null,
      hasHtml: Boolean(revision.previewHtml),
    })), []),
  });

  const readme = [
    `# ${title}`,
    "",
    `A bespoke Concept Studio website preview for **${business}**${project.category ? ` · ${project.category}` : ""}${project.city ? ` · ${project.city}` : ""}.`,
    "",
    `- Direction: ${project.artDirection}`,
    `- Signature moment: ${project.signatureMoment}`,
    `- Tier: ${project.tier}`,
    `- Approval status: ${project.status}${project.approvedAt ? ` (approved ${String(project.approvedAt)})` : ""}`,
    `- Exported: ${exportedAt}`,
    "",
    "## Open it",
    "",
    "Open `index.html` in any modern browser. It is a single, self-contained static page: no build step, no external JavaScript, and uploaded images/video are embedded for preview reliability. Original uploaded assets are also included in `assets/`.",
    "",
    "## What is included",
    "",
    "- `index.html` — the complete responsive interactive concept page (paper/dark toggle, motion, enquiry builder).",
    "- `content/copy.json` — every headline and section used, editable as JSON.",
    "- `design/tokens.json` — palette, fonts, shape and motion tokens.",
    "- `design/storyboard.json` — section ordering and layout plan.",
    "- `brief.json` — the owner brief, findings and asset references used at generation time.",
    "- `qa.json` — deterministic QA checks and scores.",
    "- `assets/` — original uploaded logos/photos/videos plus `manifest.json` with descriptions and roles.",
    "- `revisions/` — saved version snapshots and their history index.",
    "",
    "## Editing and production",
    "",
    "This is a high-fidelity concept preview, not a production CMS. To take it live, keep the approved copy and design tokens, replace preview-only contact behaviours with your production form/booking endpoint, optimise media delivery through a CDN and add analytics/privacy notices as required. Final pricing, scope and claims must be confirmed in the written quotation.",
    "",
    "No card payments, payment links or auto-sends are included. Sharing or publishing remains an explicit owner decision.",
    "",
  ].join("\n");
  files.push({ name: "README.md", data: readme });

  const filename = `${slug(business, "website")}-concept.zip`;
  return { filename, files };
}

export function buildProjectExportZip(input: ProjectExportInput): { filename: string; zip: Buffer; files: ExportInputFile[] } {
  const built = buildProjectExportFiles(input);
  return { filename: built.filename, zip: createZip(built.files, input.now ?? new Date()), files: built.files };
}
