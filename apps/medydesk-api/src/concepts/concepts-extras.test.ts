import { test } from "node:test";
import assert from "node:assert/strict";
import { appendConversation, describeRevisionReply, inferRevisionHints, readConversation } from "./revisionChat.js";
import { buildProjectExportFiles, buildProjectExportZip, createZip, crc32 } from "./exporter.js";
import { parsePreviewHighlights } from "./previewBuilder.js";

test("chat revision infers cinematic, warm, bold and structure hints from natural language", () => {
  assert.equal(inferRevisionHints("Make it more cinematic and film-like", { artDirection: "monochrome_precision", signatureMoment: "spatial_orbit" }).artDirection, "cinematic_noir");
  assert.equal(inferRevisionHints("Use a full-bleed hero film", { artDirection: "cinematic_noir", signatureMoment: "spatial_orbit" }).signatureMoment, "cinematic_reveal");
  assert.equal(inferRevisionHints("Make it warmer and calmer", { artDirection: "monochrome_precision" }).artDirection, "organic_modern");
  assert.equal(inferRevisionHints("Go bolder and more energetic", { artDirection: "organic_modern" }).artDirection, "bold_pioneer");
  assert.equal(inferRevisionHints("Make it flagship with a bento product stage", { tier: "signature" }).tier, "flagship");
  assert.equal(inferRevisionHints("Make it flagship with a bento product stage", { tier: "signature" }).signatureMoment, "bento_stage");
  assert.equal(inferRevisionHints("Start in dark mode by default", { defaultTheme: "paper" }).defaultTheme, "dark");
  assert.equal(inferRevisionHints("Use the light paper theme", { defaultTheme: "dark" }).defaultTheme, "paper");
  // No change requested -> no hint applied.
  const same = inferRevisionHints("More cinematic please", { artDirection: "cinematic_noir", signatureMoment: "cinematic_reveal" });
  assert.equal(same.artDirection, undefined);
  assert.ok(same.applied.every((note) => !note.includes("cinematic")));
});

test("conversation memory persists safely and produces an honest revision summary", () => {
  const messages = [
    ...readConversation({ conversation: [{ role: "user", content: "Warmer please", at: "2026-12-28T08:00:00.000Z" }] }),
    { role: "assistant" as const, content: "Updated copy.", at: "2026-12-28T08:01:00.000Z" },
  ];
  const stored = appendConversation({ conversation: messages }, [{ role: "user", content: "Also more cinematic", at: "2026-12-28T08:02:00.000Z" }]);
  assert.equal(stored.length, 3);
  assert.equal(stored[2]?.content, "Also more cinematic");
  const reply = describeRevisionReply({
    status: "model",
    hints: { artDirection: "cinematic_noir", applied: ["cinematic dark direction"] },
    directionLabel: "Cinematic Noir",
    momentLabel: "Cinematic Reveal",
    snapshotVersion: 2,
  });
  assert.match(reply, /cinematic dark direction/);
  assert.match(reply, /copy rewritten/);
  assert.match(reply, /v2/);
  assert.match(reply, /unapproved draft/);
});

test("preview highlights parse owner proof points into value/label pairs", () => {
  const parsed = parsePreviewHighlights(["40%+ | Fuel saving versus petrol", "KEBS licensed: Conversion centre", { value: "24/7", label: "Open for customers" }]);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0]?.value, "40%+");
  assert.equal(parsed[0]?.label, "Fuel saving versus petrol");
  assert.equal(parsed[2]?.value, "24/7");
});

test("project export packs a complete ZIP with HTML, copy, tokens, assets and revisions", () => {
  const project: Record<string, unknown> = {
    id: "proj_1",
    business: "Vimak Dental Centre",
    title: "Vimak Dental — A calmer kind of visit",
    category: "Dental",
    city: "Westlands",
    artDirection: "cinematic_noir",
    signatureMoment: "cinematic_reveal",
    tier: "flagship",
    status: "draft",
    previewHtml: "<!doctype html><html><body><h1>Vimak</h1></body></html>",
    copyJson: { headline: "A calmer kind of" },
    tokensJson: { direction: "cinematic_noir", defaultTheme: "dark" },
    storyboardJson: { order: ["hero"] },
    briefJson: { business: "Vimak Dental Centre", mood: "calm" },
    qaJson: { passed: true },
    modelRoutingJson: { tasks: {} },
    memoryJson: {},
    feedbackJson: { conversation: [{ role: "user", content: "Make it cinematic" }] },
    createdAt: new Date("2026-12-28T08:00:00.000Z"),
    updatedAt: new Date("2026-12-28T08:00:00.000Z"),
  };
  const files = buildProjectExportFiles({
    project,
    assets: [
      { filename: "reception.jpg", kind: "photo", mimeType: "image/jpeg", sizeBytes: 4, data: Buffer.from([1, 2, 3, 4]), validationJson: { description: "Smooth reception", role: "hero" } },
    ],
    revisions: [{ version: 1, previewHtml: "<html>v1</html>", instruction: "Make it cinematic", reason: "before_revision" }],
    now: new Date("2026-12-28T09:00:00.000Z"),
  });
  const names = files.files.map((file) => file.name);
  assert.ok(names.includes("index.html"));
  assert.ok(names.includes("README.md"));
  assert.ok(names.includes("content/copy.json"));
  assert.ok(names.includes("design/tokens.json"));
  assert.ok(names.includes("assets/reception.jpg"));
  assert.ok(names.includes("assets/manifest.json"));
  assert.ok(names.includes("revisions/v1.html"));
  const manifest = JSON.parse(String(files.files.find((file) => file.name === "assets/manifest.json")?.data ?? "[]"));
  assert.equal(manifest[0].description, "Smooth reception");
  const zip = buildProjectExportZip({ project, assets: [], revisions: [] });
  assert.equal(zip.zip[0], 0x50);
  assert.equal(zip.zip[1], 0x4b);
  assert.equal(zip.zip[2], 0x03);
  assert.equal(zip.zip[3], 0x04);
  assert.equal(crc32(Buffer.from("hello")), 0x3610a686);
  const tiny = createZip([{ name: "../evil/../index.html", data: "ok" }]);
  assert.ok(tiny.includes(Buffer.from("index.html")));
  assert.ok(!tiny.includes(Buffer.from("..")));
});
