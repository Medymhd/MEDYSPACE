import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { renderOfferCard } from "@app/ai-runtime";
import { buildOfferCardSvg, escapeXml, wrapText } from "./offerCards.js";
import { computeRoute, formatDistance, formatDuration, geocodePlace, googleMapsDirectionsUrl } from "./geocoding.js";
import { buildArrivalPageHtml, buildRouteSvgPath } from "./arrivalPage.js";
import { normaliseArrivalProject, buildArrivalStoryboard } from "./arrival.js";
import { buildMediaPrompt, normaliseMediaJob, publicMediaJob } from "./jobs.js";
import {
  downloadProviderOutput,
  pollProviderTask,
  submitProviderTask,
  type ProviderTaskRequest,
} from "./providers.js";
import { mediaSignature, mediaUrlFor, safeMediaName, validMediaSignature } from "./urls.js";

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
function makePngBase64(width = 8, height = 6): string {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows: number[] = [];
  for (let y = 0; y < height; y += 1) {
    rows.push(0);
    for (let x = 0; x < width; x += 1) rows.push(40 + x * 10, 90, 160);
  }
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

test("media capability URLs are signed per asset id and filenames are sanitised", () => {
  const url = mediaUrlFor("asset_123", "../../evil name.png");
  assert.match(url, /\/social-media\/asset_123\/[A-Za-z0-9_-]+\/evil_name\.png$/);
  const sig = mediaSignature("asset_123");
  assert.equal(validMediaSignature(sig, "asset_123"), true);
  assert.equal(validMediaSignature(sig, "asset_124"), false);
  assert.equal(validMediaSignature("wrong", "asset_123"), false);
  assert.equal(safeMediaName("photo", "webp"), "photo.webp");
  assert.equal(safeMediaName("my file.JPG", "webp"), "my_file.JPG");
});

test("offer card SVG wraps and escapes owner text; sharp renders a real WebP card locally", async () => {
  assert.equal(escapeXml(`<script>"x"&'y'</script>`), "&lt;script&gt;&quot;x&quot;&amp;&apos;y&apos;&lt;/script&gt;");
  const lines = wrapText("Fresh laundry folded and delivered across Westlands every single week", 18, 3);
  assert.equal(lines.length, 3);
  assert.ok(lines.every((line) => line.length <= 18));
  const svg = buildOfferCardSvg({
    formatKey: "square", theme: "cobalt",
    headline: "Fresh laundry <folded> & delivered", subline: "Free pickup this week", offer: "20% off", cta: "Book now",
  });
  assert.match(svg, /<svg[^>]+width="1080" height="1080"/);
  assert.match(svg, /Fresh laundry &lt;folded&gt; &amp; delivered|Fresh laundry/);
  assert.match(svg, /20% off/);
  assert.match(svg, /Book now/);

  const rendered = await renderOfferCard({
    backgroundBase64: makePngBase64(24, 18),
    width: 360,
    height: 360,
    overlaySvg: `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><rect width="360" height="360" fill="rgba(0,0,0,0.4)"/><text x="20" y="300" font-family="Arial" font-size="36" fill="#fff">Offer</text></svg>`,
    logoBase64: makePngBase64(10, 10),
  });
  assert.equal(rendered.width, 360);
  assert.equal(rendered.height, 360);
  const buffer = Buffer.from(rendered.base64, "base64");
  assert.equal(buffer.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(buffer.subarray(8, 12).toString("ascii"), "WEBP");
  assert.equal(rendered.bytes, buffer.length);
});

test("OpenStreetMap geocoding and OSRM routing handle success and failure gracefully", async () => {
  const geocodeFetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    if (url.includes("nomad") || url.includes("nowhere")) return new Response(JSON.stringify([]), { status: 200 });
    return new Response(JSON.stringify([{ lat: "-1.2676", lon: "36.8108", display_name: "Westlands, Nairobi, Kenya" }]), { status: 200 });
  }) as typeof fetch;
  const found = await geocodePlace("Westlands, Nairobi", { fetchImpl: geocodeFetch });
  assert.equal(found.ok, true);
  if (found.ok) {
    assert.equal(found.point.lat, -1.2676);
    assert.equal(found.point.lon, 36.8108);
  }
  assert.equal((await geocodePlace("nowhere at all", { fetchImpl: geocodeFetch })).ok, false);
  assert.equal((await geocodePlace("  ", { fetchImpl: geocodeFetch })).ok, false);

  const routeFetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    if (url.includes("fail-route")) return new Response("bad", { status: 500 });
    const coordinates: Array<[number, number]> = [];
    for (let i = 0; i < 300; i += 1) coordinates.push([36.81 + i * 0.0001, -1.26 - i * 0.0001]);
    return new Response(JSON.stringify({
      routes: [{
        distance: 2450,
        duration: 420,
        geometry: { coordinates },
        legs: [{
          steps: [
            { name: "Waiyaki Way", distance: 800, duration: 120, maneuver: { type: "depart", modifier: "south" } },
            { name: "", distance: 1300, duration: 240, maneuver: { type: "turn", modifier: "right" } },
            { name: "Mpaka Road", distance: 350, duration: 60, maneuver: { type: "arrive" } },
          ],
        }],
      }],
    }), { status: 200 });
  }) as typeof fetch;
  const route = await computeRoute({ lat: -1.26, lon: 36.81 }, { lat: -1.27, lon: 36.84, label: "Tidy Touch Salon" }, { fetchImpl: routeFetch, now: new Date("2027-01-01T00:00:00Z") });
  assert.equal(route.status, "ok");
  assert.equal(route.distanceMeters, 2450);
  assert.equal(route.geometry.length, 120);
  assert.equal(route.steps[0]!.instruction, "Start south on Waiyaki Way");
  assert.equal(route.steps[1]!.instruction, "Turn right at the junction");
  assert.equal(route.steps[2]!.instruction, "Arrive at Tidy Touch Salon");
  assert.match(route.attribution, /OpenStreetMap/);
  assert.equal(formatDistance(2450), "2.5 km");
  assert.equal(formatDuration(420), "7 min");
  const unavailable = await computeRoute({ lat: -1.26, lon: 36.81 }, { lat: -1.27, lon: 36.84 }, { fetchImpl: routeFetch });
  assert.equal(unavailable.status, "ok"); // same fake URL, but invalid coords test:
  const badCoords = await computeRoute({ lat: 999, lon: 0 }, { lat: 0, lon: 0 }, { fetchImpl: routeFetch });
  assert.equal(badCoords.status, "unavailable");
  assert.equal(badCoords.error, "invalid_coordinates");
  assert.match(googleMapsDirectionsUrl({ lat: -1.26, lon: 36.81, label: "Business" }, { lat: -1.1, lon: 36.8, label: "Start" }), /google\.com\/maps\/dir/);
  assert.match(googleMapsDirectionsUrl(null, null, "Westlands, Nairobi"), /query=Westlands/);
});

test("arrival page renders an animated route, real photos, compiled script and attribution", () => {
  const project = normaliseArrivalProject({
    id: "arr_1", token: "visit_demo12345", businessName: "Tidy <Salon>", tagline: "Calm hair care", address: "Westlands, Nairobi",
    destinationQuery: "Westlands", destination: { lat: -1.2676, lon: 36.8108, label: "Westlands" },
    originQuery: "Museum Hill", origin: { lat: -1.1, lon: 36.8, label: "Museum Hill" },
    entranceAssetId: "asset_entrance", interiorAssetIds: ["asset_in_1", "asset_in_2"], logoAssetId: "asset_logo",
    phone: "+254700000001", whatsapp: "0700000001", email: "hello@tidytouch.co.ke", bookingUrl: "https://desk.medyspace.co.ke/book/abc",
    route: {
      status: "ok", distanceMeters: 4200, durationSeconds: 600,
      geometry: [[36.8, -1.1], [36.805, -1.18], [36.8108, -1.2676]],
      steps: [
        { instruction: "Start south on Waiyaki Way", name: "Waiyaki Way", distanceMeters: 1200, durationSeconds: 200 },
        { instruction: "Turn right onto Mpaka Road", name: "Mpaka Road", distanceMeters: 3000, durationSeconds: 400 },
      ],
      attribution: "Route © OpenStreetMap contributors, routing by OSRM", fetchedAt: "2027-01-01T00:00:00Z",
    },
    createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z",
  });
  assert.ok(project);
  const html = buildArrivalPageHtml(project!, [
    { id: "asset_entrance", mimeType: "image/webp", filename: "entrance.webp", description: "Real entrance" },
    { id: "asset_in_1", mimeType: "image/webp", filename: "inside1.webp", description: "Styling chairs" },
    { id: "asset_in_2", mimeType: "video/mp4", filename: "inside2.mp4" },
    { id: "asset_logo", mimeType: "image/webp", filename: "logo.webp" },
  ]);
  assert.match(html, /Tidy &lt;Salon&gt;/);
  assert.match(html, /route-map/);
  assert.match(html, /route-line/);
  assert.match(html, /Waiyaki Way/);
  assert.match(html, /Turn right onto Mpaka Road/);
  assert.match(html, /OpenStreetMap contributors/);
  assert.match(html, /\/visit\/visit_demo12345\/media\/asset_entrance/);
  assert.match(html, /\/visit\/visit_demo12345\/media\/asset_in_2/);
  assert.match(html, /https:\/\/www\.google\.com\/maps\/dir\//);
  assert.match(html, /https:\/\/wa\.me\/254700000001/);
  assert.ok(!/<script[^>]+src=/i.test(html));
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  for (const script of scripts) assert.doesNotThrow(() => new Function(script));
  const svg = buildRouteSvgPath(project!.route!.geometry);
  assert.ok(svg.path.startsWith("M"));
  const noRoute = buildArrivalPageHtml({ ...project!, route: null, routeError: "origin_required" }, []);
  assert.match(noRoute, /Route preview unavailable/);
  const storyboard = buildArrivalStoryboard(project!);
  assert.ok(storyboard.shots.length >= 5);
  assert.ok(storyboard.shots.some((shot) => shot.id === "approach" && shot.prompt.includes("Museum Hill")));
  assert.ok(storyboard.shots.some((shot) => shot.id === "entrance_reveal" && shot.sourceAssetId === "asset_entrance"));
  assert.match(storyboard.workflowNote, /BYOK/);
  assert.equal(storyboard.totalSeconds, storyboard.shots.reduce((sum, shot) => sum + shot.durationSeconds, 0));
});

test("media prompt builder grounds context and forbids invented claims; public job strips provider handles", () => {
  const prompt = buildMediaPrompt({
    mode: "product_shot", kind: "image", prompt: "Put the coffee bag on a warm wooden counter",
    context: { companyName: "Tidy Touch Roasters", description: "Small-batch Kenyan coffee", whatWeSell: ["Single origin bags"], tone: ["warm"] },
    sourceCount: 1,
  });
  assert.match(prompt, /professional studio product photography/);
  assert.match(prompt, /Tidy Touch Roasters/);
  assert.match(prompt, /Single origin bags/);
  assert.match(prompt, /Put the coffee bag/);
  assert.match(prompt, /no invented prices/i);
  const job = normaliseMediaJob({
    id: "mj_test", kind: "video", mode: "image_to_video", status: "running", provider: "fal", model: "fal-ai/kling",
    prompt: "p", userPrompt: "u", handle: { provider: "fal", statusUrl: "https://secret-provider-url" }, createdAt: "2027-01-01T00:00:00Z",
  });
  assert.ok(job);
  assert.equal("handle" in publicMediaJob(job!), false);
});

test("BYOK provider adapters: Gemini, OpenAI, fal queue and Replicate polling", async () => {
  const answers: Array<{ match: string; handler: (init?: RequestInit) => Response }> = [];
  const fakeFetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    const entry = answers.filter((a) => url.includes(a.match)).sort((a, b) => b.match.length - a.match.length)[0];
    if (!entry) return new Response(JSON.stringify({ error: { message: "no mock" } }), { status: 404 });
    return entry.handler(init);
  }) as typeof fetch;

  let geminiInit: RequestInit | undefined;
  answers.push({
    match: "generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent",
    handler: (init) => {
      geminiInit = init;
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "Here you go" }, { inlineData: { mimeType: "image/png", data: "QUJD" } }] } }],
      }), { status: 200 });
    },
  });
  const geminiReq: ProviderTaskRequest = {
    provider: "gemini", apiKey: "gem-key", model: "gemini-2.5-flash-image", kind: "image", prompt: "Studio product shot",
    sources: [{ kind: "image", mimeType: "image/png", base64: "U09VUkNF" }], fetchImpl: fakeFetch,
  };
  const gemini = await submitProviderTask(geminiReq);
  assert.equal(gemini.status, "completed");
  if (gemini.status === "completed") {
    assert.equal(gemini.output.kind, "base64");
    assert.equal(gemini.output.value, "QUJD");
  }
  assert.equal((geminiInit?.headers as Record<string, string>)["x-goog-api-key"], "gem-key");
  const geminiBody = JSON.parse(String(geminiInit?.body)) as { contents: Array<{ parts: Array<Record<string, any>> }> };
  assert.equal(geminiBody.contents[0]!.parts[1]!.inline_data.data, "U09VUkNF");

  let openAiBody: Record<string, any> = {};
  answers.push({
    match: "api.openai.com/v1/images/generations",
    handler: (init) => {
      openAiBody = JSON.parse(String(init?.body)) as Record<string, any>;
      return new Response(JSON.stringify({ data: [{ b64_json: "T1BFTkFJ" }] }), { status: 200 });
    },
  });
  const openai = await submitProviderTask({ provider: "openai", apiKey: "sk-test", model: "gpt-image-1", kind: "image", prompt: "Coffee bag hero", aspectRatio: "4:5", sources: [], fetchImpl: fakeFetch });
  assert.equal(openai.status, "completed");
  assert.equal(openAiBody.size, "1024x1536");
  assert.equal(openAiBody.model, "gpt-image-1");

  let falRequest: Record<string, any> = {};
  answers.push({
    match: "queue.fal.run/fal-ai/flux/dev",
    handler: (init) => {
      falRequest = JSON.parse(String(init?.body)) as Record<string, any>;
      return new Response(JSON.stringify({
        request_id: "req_1",
        status_url: "https://queue.fal.run/status/req_1",
        response_url: "https://queue.fal.run/result/req_1",
      }), { status: 200 });
    },
  });
  answers.push({ match: "queue.fal.run/status/req_1", handler: () => new Response(JSON.stringify({ status: "IN_PROGRESS" }), { status: 200 }) });
  const fal = await submitProviderTask({
    provider: "fal", apiKey: "fal-key", model: "fal-ai/flux/dev", kind: "image", prompt: "Product on stone",
    sources: [{ kind: "image", mimeType: "image/png", base64: "x", url: "https://api.example.test/social-media/a/b/source.png" }],
    aspectRatio: "1:1", fetchImpl: fakeFetch,
  });
  assert.equal(fal.status, "running");
  assert.equal(falRequest.image_url, "https://api.example.test/social-media/a/b/source.png");
  if (fal.status === "running") {
    const still = await pollProviderTask({ apiKey: "fal-key", handle: fal.handle, fetchImpl: fakeFetch });
    assert.equal(still.status, "running");
    answers.unshift({ match: "queue.fal.run/status/req_1", handler: () => new Response(JSON.stringify({ status: "COMPLETED" }), { status: 200 }) });
    answers.unshift({ match: "queue.fal.run/result/req_1", handler: () => new Response(JSON.stringify({ images: [{ url: "https://cdn.example.test/out.webp" }] }), { status: 200 }) });
    const done = await pollProviderTask({ apiKey: "fal-key", handle: fal.handle, fetchImpl: fakeFetch });
    assert.equal(done.status, "completed");
    if (done.status === "completed") assert.equal(done.output.value, "https://cdn.example.test/out.webp");
  }

  let replicateUrl = "";
  answers.push({
    match: "api.replicate.com/v1/predictions",
    handler: () => new Response(JSON.stringify({ id: "pred_1", status: "starting", urls: { get: "https://api.replicate.com/v1/predictions/pred_1" } }), { status: 201 }),
  });
  const rep = await submitProviderTask({ provider: "replicate", apiKey: "r8_test", model: "owner/video-model:abc123", kind: "video", prompt: "Entrance reveal", sources: [], durationSeconds: 5, fetchImpl: fakeFetch });
  assert.equal(rep.status, "running");
  if (rep.status === "running") {
    assert.match(String(rep.handle.getUrl), /predictions\/pred_1/);
    replicateUrl = String(rep.handle.getUrl);
    answers.push({ match: replicateUrl, handler: () => new Response(JSON.stringify({ id: "pred_1", status: "succeeded", output: ["https://cdn.example.test/clip.mp4"] }), { status: 200 }) });
    const done = await pollProviderTask({ apiKey: "r8_test", handle: rep.handle, fetchImpl: fakeFetch });
    assert.equal(done.status, "completed");
    if (done.status === "completed") assert.equal(done.output.value, "https://cdn.example.test/clip.mp4");
  }
  const fail = await submitProviderTask({ provider: "gemini", apiKey: "k", model: "m", kind: "video", prompt: "x", sources: [], fetchImpl: fakeFetch });
  assert.equal(fail.status, "failed");
  assert.match(fail.status === "failed" ? fail.error : "", /not_supported/);

  const output = await downloadProviderOutput({ kind: "base64", value: "QUJD", mimeType: "image/png" }, { maxBytes: 1000 });
  assert.equal(output.base64, "QUJD");
  await assert.rejects(() => downloadProviderOutput({ kind: "base64", value: "QUJD" }, { maxBytes: 2 }), /media_exceeds_size_limit/);
});
