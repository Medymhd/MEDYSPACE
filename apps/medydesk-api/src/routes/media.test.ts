import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import Fastify from "fastify";
import type { PrismaClient } from "@prisma/client";

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buffer) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}
function makePngBase64(width = 12, height = 9): string {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows: number[] = [];
  for (let y = 0; y < height; y += 1) {
    rows.push(0);
    for (let x = 0; x < width; x += 1) rows.push(30 + x * 8, 110, 190);
  }
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

function fakeMediaDb() {
  const state = {
    policy: {} as Record<string, any>,
    connections: [] as Array<Record<string, any>>,
    assets: [] as Array<Record<string, any>>,
  };
  const workspace = { id: "ws1", name: "Tidy Touch", plan: "free" };
  const db = {
    workspace: {
      findUnique: async () => ({ ...workspace, policyJson: state.policy }),
      update: async ({ data }: { data: { policyJson?: Record<string, unknown> } }) => {
        if (data.policyJson) state.policy = JSON.parse(JSON.stringify(data.policyJson));
        return { ...workspace, policyJson: state.policy };
      },
      findMany: async () => [{ id: "ws1", policyJson: state.policy }],
    },
    workspaceProfile: {
      findUnique: async () => ({
        workspaceId: "ws1", companyName: "Tidy Touch Salon", website: null, description: "A calm salon for hair and beauty.",
        profileJson: { whatWeSell: ["Haircut", "Colour"], tone: ["warm"], targetCustomers: ["Westlands professionals"], offers: [], proof: [], valueProps: [], bannedClaims: [] },
        createdAt: new Date(), updatedAt: new Date(),
      }),
    },
    workspaceMember: { findUnique: async () => ({ workspaceId: "ws1", userId: "u1", role: "owner" }) },
    providerConnection: {
      findMany: async ({ where }: { where: Record<string, any> }) => state.connections.filter((c) =>
        c.workspaceId === where.workspaceId && (!where.provider?.startsWith || String(c.provider).startsWith(where.provider.startsWith))
      ),
      findFirst: async ({ where }: { where: Record<string, any> }) => state.connections.find((c) =>
        (!where.workspaceId || c.workspaceId === where.workspaceId) && (!where.provider || c.provider === where.provider) && (!where.status || c.status === where.status)
      ) ?? null,
      create: async ({ data }: { data: Record<string, any> }) => {
        const row: Record<string, any> = { id: `pc_${state.connections.length + 1}`, createdAt: new Date(), ...data };
        state.connections.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, any> }) => {
        const row = state.connections.find((c) => c.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      deleteMany: async ({ where }: { where: Record<string, any> }) => {
        const before = state.connections.length;
        state.connections = state.connections.filter((c) => !(c.workspaceId === where.workspaceId && c.provider === where.provider));
        return { count: before - state.connections.length };
      },
    },
    conceptAsset: {
      create: async ({ data }: { data: Record<string, any> }) => {
        const row: Record<string, any> = {
          id: `asset_${state.assets.length + 1}`, createdAt: new Date(), width: null, height: null,
          ...data,
        };
        state.assets.push(row);
        return row;
      },
      findMany: async ({ where }: { where: Record<string, any> }) => state.assets.filter((asset) => {
        if (where.workspaceId && asset.workspaceId !== where.workspaceId) return false;
        if (where.id?.in && !where.id.in.includes(asset.id)) return false;
        if (where.kind?.in && !where.kind.in.includes(asset.kind)) return false;
        return true;
      }),
      findFirst: async ({ where }: { where: Record<string, any> }) => state.assets.find((asset) => {
        if (where.id && asset.id !== where.id) return false;
        if (where.workspaceId && asset.workspaceId !== where.workspaceId) return false;
        if (where.kind && typeof where.kind === "string" && asset.kind !== where.kind) return false;
        return true;
      }) ?? null,
      count: async ({ where }: { where: Record<string, any> }) => state.assets.filter((asset) => {
        if (where.workspaceId && asset.workspaceId !== where.workspaceId) return false;
        if (where.id?.in && !where.id.in.includes(asset.id)) return false;
        return true;
      }).length,
      delete: async ({ where }: { where: { id: string } }) => {
        state.assets = state.assets.filter((asset) => asset.id !== where.id);
        return { id: where.id };
      },
    },
    work: {
      async create() { throw new Error("unused"); },
    },
  };
  return { db: db as unknown as PrismaClient, state };
}

test("media routes: BYOK key handling, uploads, offer cards, generated images and arrival pages", async () => {
  const { mediaRoutes } = await import("./media.js");
  const { socialStudioRoutes } = await import("./socialStudio.js");
  const app = Fastify({ logger: false });
  app.addHook("preHandler", async (req) => {
    (req as unknown as { user?: { userId: string } }).user = { userId: "u1" };
  });
  const { db, state } = fakeMediaDb();
  mediaRoutes(app, db);
  socialStudioRoutes(app, db);

  const originalFetch = globalThis.fetch;
  // Mock external OSM + provider endpoints; leave real local fetch unused.
  const calls: string[] = [];
  const tinyPng = makePngBase64(24, 18);
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("https://nominatim.openstreetmap.org/search")) {
      const query = new URL(url).searchParams.get("q") ?? "";
      if (/museum/i.test(query)) {
        return new Response(JSON.stringify([{ lat: "-1.104", lon: "36.814", display_name: "Museum Hill, Nairobi" }]), { status: 200 });
      }
      return new Response(JSON.stringify([{ lat: "-1.2676", lon: "36.8108", display_name: "Westlands, Nairobi, Kenya" }]), { status: 200 });
    }
    if (url.startsWith("https://router.project-osrm.org/route/v1/driving/")) {
      assert.match(url, /36\.814000,-1\.104000;36\.810800,-1\.267600/);
      return new Response(JSON.stringify({
        routes: [{
          distance: 5100, duration: 720,
          geometry: { coordinates: [[36.814, -1.104], [36.812, -1.2], [36.8108, -1.2676]] },
          legs: [{ steps: [
            { name: "Waiyaki Way", distance: 4000, duration: 600, maneuver: { type: "depart", modifier: "south" } },
            { name: "Mpaka Road", distance: 1100, duration: 120, maneuver: { type: "turn", modifier: "right" } },
            { name: "", distance: 0, duration: 0, maneuver: { type: "arrive" } },
          ] }],
        }],
      }), { status: 200 });
    }
    if (url === "https://api.openai.com/v1/images/generations" || url === "https://api.openai.com/v1/images/edits") {
      assert.equal((init?.headers as Record<string, string>).authorization, "Bearer sk-secret-value-123");
      return new Response(JSON.stringify({ data: [{ b64_json: tinyPng }] }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  try {
    // Save BYOK media key.
    const saveKey = await app.inject({
      method: "POST", url: "/v1/media/providers",
      payload: { workspaceId: "ws1", provider: "openai", secret: "sk-secret-value-123", modelId: "gpt-image-1" },
    });
    assert.equal(saveKey.statusCode, 201, saveKey.body);
    assert.equal(saveKey.body.includes("sk-secret-value-123"), false, "secret must never be returned");
    assert.equal(saveKey.json().connection.connected, true);
    assert.equal(saveKey.json().connection.modelId, "gpt-image-1");
    assert.ok(state.connections[0]!.secretRef && state.connections[0]!.secretRef !== "sk-secret-value-123");
    assert.ok(String(state.connections[0]!.secretRef).length > 20);

    // Incomplete fal key rejected when model missing.
    const badFal = await app.inject({ method: "POST", url: "/v1/media/providers", payload: { workspaceId: "ws1", provider: "fal", secret: "fal-key-abcdef" } });
    assert.equal(badFal.statusCode, 400);
    assert.equal(badFal.json().error, "model_required");

    // Upload source product photo.
    const upload = await app.inject({
      method: "POST", url: "/v1/media/assets",
      payload: { workspaceId: "ws1", kind: "image", filename: "coffee.png", base64: tinyPng, description: "Coffee bag on a counter" },
    });
    assert.equal(upload.statusCode, 201, upload.body);
    const asset = upload.json().asset;
    assert.equal(asset.mediaKind, "image");
    assert.equal(asset.description, "Coffee bag on a counter");
    const studio = await app.inject({ method: "GET", url: "/v1/media/studio?workspaceId=ws1" });
    assert.equal(studio.statusCode, 200, studio.body);
    assert.equal(studio.json().providers.find((p: { provider: string }) => p.provider === "openai").connected, true);
    assert.equal(studio.json().assets.length, 1);
    assert.equal(studio.body.includes("sk-secret-value-123"), false);

    // Free local offer cards.
    const cards = await app.inject({
      method: "POST", url: "/v1/media/offer-cards",
      payload: { workspaceId: "ws1", assetId: asset.id, headline: "Fresh laundry, folded", offer: "20% off", subline: "Free pickup in Westlands", cta: "Book now", theme: "cobalt", formats: ["square", "portrait"] },
    });
    assert.equal(cards.statusCode, 201, cards.body);
    const cardList = cards.json().cards as Array<Record<string, any>>;
    assert.equal(cardList.length, 2);
    assert.equal(cardList[0]!.filename.startsWith("offer-square-"), true);
    assert.equal(cardList[1]!.width, 1080);
    assert.equal(cardList[1]!.height, 1350);
    const storedCard = state.assets.find((a) => a.id === cardList[0]!.id)!;
    assert.equal(storedCard.kind, "generated");
    assert.equal(storedCard.mimeType, "image/webp");
    assert.equal(Buffer.from(storedCard.data).subarray(8, 12).toString("ascii"), "WEBP");
    // Generated card is served by the signed public media route and visible in Social Studio media list.
    const cardPath = new URL(cardList[0]!.url).pathname;
    const servedCard = await app.inject({ method: "GET", url: cardPath });
    assert.equal(servedCard.statusCode, 200);
    assert.equal(servedCard.headers["content-type"], "image/webp");
    const socialMedia = await app.inject({ method: "GET", url: "/v1/social/media?workspaceId=ws1" });
    assert.equal(socialMedia.statusCode, 200, socialMedia.body);
    assert.ok(socialMedia.json().media.some((m: { id: string }) => m.id === cardList[0]!.id));

    // BYOK image generation with source photo (OpenAI edits endpoint).
    const jobRes = await app.inject({
      method: "POST", url: "/v1/media/jobs",
      payload: { workspaceId: "ws1", kind: "image", provider: "openai", mode: "product_shot", prompt: "Put it on a warm stone counter with soft studio light", sourceAssetIds: [asset.id], description: "Coffee bag studio shot" },
    });
    assert.equal(jobRes.statusCode, 201, jobRes.body);
    assert.equal(jobRes.json().job.status, "completed");
    assert.equal(jobRes.json().job.provider, "openai");
    assert.equal(jobRes.json().job.handle, undefined);
    assert.equal(jobRes.json().asset.mediaKind, "image");
    assert.equal(jobRes.json().asset.description, "Coffee bag studio shot");
    assert.ok(calls.includes("https://api.openai.com/v1/images/edits"));
    const generatedId = jobRes.json().job.assetId as string;
    const pollDone = await app.inject({ method: "POST", url: `/v1/media/jobs/${jobRes.json().job.id}/poll`, payload: { workspaceId: "ws1" } });
    assert.equal(pollDone.statusCode, 200);
    assert.equal(pollDone.json().job.status, "completed");
    const updatedStudio = await app.inject({ method: "GET", url: "/v1/media/studio?workspaceId=ws1" });
    assert.ok(updatedStudio.json().jobs.some((j: { id: string }) => j.id === jobRes.json().job.id));
    assert.ok(updatedStudio.json().assets.some((a: { id: string }) => a.id === generatedId));

    // Unsupported kind for provider.
    const badKind = await app.inject({ method: "POST", url: "/v1/media/jobs", payload: { workspaceId: "ws1", kind: "video", provider: "openai", prompt: "walk" } });
    assert.equal(badKind.statusCode, 400);
    assert.equal(badKind.json().error, "provider_kind_not_supported");

    // Arrival project: geocode + OSRM route + public page + media stream.
    const uploadInterior = await app.inject({ method: "POST", url: "/v1/media/assets", payload: { workspaceId: "ws1", kind: "image", filename: "interior.png", base64: tinyPng, description: "Styling chairs by the window" } });
    const interiorId = uploadInterior.json().asset.id as string;
    const arrivalRes = await app.inject({
      method: "POST", url: "/v1/media/arrivals",
      payload: {
        workspaceId: "ws1", businessName: "Tidy Touch Salon", tagline: "Calm hair care in Westlands",
        address: "Westlands, Nairobi", destinationQuery: "Tidy Touch Salon Westlands", originQuery: "Museum Hill, Nairobi",
        entranceAssetId: asset.id, interiorAssetIds: [interiorId], logoAssetId: asset.id,
        phone: "+254700000001", whatsapp: "0700000001", email: "hello@tidytouch.co.ke", bookingUrl: "https://desk.medyspace.co.ke/book/abc",
      },
    });
    assert.equal(arrivalRes.statusCode, 201, arrivalRes.body);
    const arrivalBody = arrivalRes.json();
    assert.equal(arrivalBody.arrival.route.status, "ok");
    assert.equal(arrivalBody.arrival.route.steps.length, 3);
    assert.match(arrivalBody.publicUrl, /\/visit\/visit_/);
    assert.ok(arrivalBody.storyboard.shots.length >= 4);
    assert.match(arrivalBody.storyboard.shots[0].prompt, /Museum Hill/);
    const token = arrivalBody.arrival.token as string;
    const arrivalId = arrivalBody.arrival.id as string;

    const page = await app.inject({ method: "GET", url: `/visit/${token}` });
    assert.equal(page.statusCode, 200, page.body);
    assert.match(page.headers["content-type"] as string, /text\/html/);
    assert.match(page.body, /Tidy Touch Salon/);
    assert.match(page.body, /Waiyaki Way/);
    assert.match(page.body, /Turn right onto Mpaka Road/);
    assert.match(page.body, /route-line/);
    assert.match(page.body, new RegExp(`media/${asset.id}`));
    assert.match(page.headers["content-security-policy"] as string, /img-src 'self'/);
    const scripts = [...page.body.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    for (const script of scripts) assert.doesNotThrow(() => new Function(script));

    const mediaRes = await app.inject({ method: "GET", url: `/visit/${token}/media/${asset.id}` });
    assert.equal(mediaRes.statusCode, 200);
    assert.equal(mediaRes.headers["content-type"], "image/webp");
    const otherTokenMedia = await app.inject({ method: "GET", url: `/visit/visit_othertoken123/media/${asset.id}` });
    assert.equal(otherTokenMedia.statusCode, 404);
    const partial = await app.inject({ method: "GET", url: `/visit/${token}/media/${asset.id}`, headers: { range: "bytes=0-15" } });
    assert.equal(partial.statusCode, 206);
    const notIncluded = await app.inject({ method: "GET", url: `/visit/${token}/media/${generatedId}` });
    assert.equal(notIncluded.statusCode, 404, "only assets attached to the arrival page are streamed");

    const patched = await app.inject({
      method: "PATCH", url: `/v1/media/arrivals/${arrivalId}`,
      payload: { workspaceId: "ws1", originQuery: "Museum Hill, Nairobi", recomputeRoute: true, tagline: "Updated tagline" },
    });
    assert.equal(patched.statusCode, 200, patched.body);
    assert.equal(patched.json().arrival.tagline, "Updated tagline");
    assert.equal(patched.json().arrival.route.status, "ok");
    assert.ok(calls.filter((u) => u.includes("router.project-osrm.org")).length >= 2);

    const removed = await app.inject({ method: "DELETE", url: `/v1/media/arrivals/${arrivalId}`, payload: { workspaceId: "ws1" } });
    assert.equal(removed.statusCode, 200);
    const gone = await app.inject({ method: "GET", url: `/visit/${token}` });
    assert.equal(gone.statusCode, 404);

    // Delete media provider key.
    const delKey = await app.inject({ method: "DELETE", url: "/v1/media/providers/openai", payload: { workspaceId: "ws1" } });
    assert.equal(delKey.statusCode, 200);
    assert.equal(delKey.json().providers.find((p: { provider: string }) => p.provider === "openai").connected, false);
    const noKey = await app.inject({ method: "POST", url: "/v1/media/jobs", payload: { workspaceId: "ws1", kind: "image", provider: "openai", prompt: "x" } });
    assert.equal(noKey.statusCode, 409);
    assert.equal(noKey.json().error, "media_provider_not_connected");
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});
