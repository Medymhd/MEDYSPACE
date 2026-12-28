/**
 * "How to find us" / arrival project model and storyboard builder.
 *
 * Borrowed patterns: Google Earth Studio / Street View style route-first
 * arrival, Flair/Runway real-estate walkthrough storyboards, and AI product
 * video tools that keep the real subject faithful. The free output is an
 * animated arrival page + shareable link + AI video storyboard; optional BYOK
 * video generation can turn the real entrance/interior photos into clips.
 */
import { randomBytes } from "node:crypto";
import type { GeoPoint, RouteInfo } from "./geocoding.js";

export interface ArrivalProject {
  id: string;
  token: string;
  businessName: string;
  tagline: string;
  address: string;
  destinationQuery: string;
  destination: GeoPoint | null;
  originQuery: string;
  origin: GeoPoint | null;
  entranceAssetId: string | null;
  interiorAssetIds: string[];
  logoAssetId: string | null;
  videoAssetId: string | null;
  phone: string;
  whatsapp: string;
  email: string;
  bookingUrl: string;
  mapUrl: string;
  route: RouteInfo | null;
  routeError: string | null;
  createdAt: string;
  updatedAt: string;
}

function obj(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function pointOf(raw: unknown): GeoPoint | null {
  const row = obj(raw);
  const lat = Number(row.lat);
  const lon = Number(row.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return {
    lat,
    lon,
    label: text(row.label, 160) || text(row.displayName, 160) || "Location",
    ...(text(row.displayName, 240) ? { displayName: text(row.displayName, 240) } : {}),
  };
}

function routeOf(raw: unknown): RouteInfo | null {
  const row = obj(raw);
  if (row.status !== "ok" && row.status !== "unavailable") return null;
  const geometry: Array<[number, number]> = [];
  if (Array.isArray(row.geometry)) {
    for (const pair of row.geometry) {
      if (Array.isArray(pair) && pair.length >= 2 && Number.isFinite(Number(pair[0])) && Number.isFinite(Number(pair[1]))) {
        geometry.push([Number(pair[0]), Number(pair[1])]);
      }
    }
  }
  const steps = Array.isArray(row.steps) ? row.steps.map((s) => {
    const entry = obj(s);
    return {
      instruction: text(entry.instruction, 200),
      name: text(entry.name, 160),
      distanceMeters: Math.max(0, Math.round(Number(entry.distanceMeters) || 0)),
      durationSeconds: Math.max(0, Math.round(Number(entry.durationSeconds) || 0)),
    };
  }).filter((s) => s.instruction).slice(0, 30) : [];
  return {
    status: row.status,
    distanceMeters: Math.max(0, Math.round(Number(row.distanceMeters) || 0)),
    durationSeconds: Math.max(0, Math.round(Number(row.durationSeconds) || 0)),
    geometry: geometry.slice(0, 150),
    steps,
    attribution: text(row.attribution, 200) || "Route © OpenStreetMap contributors, routing by OSRM",
    fetchedAt: text(row.fetchedAt, 40) || new Date().toISOString(),
    ...(text(row.error, 200) ? { error: text(row.error, 200) } : {}),
    ...(text(row.note, 200) ? { note: text(row.note, 200) } : {}),
  };
}

export function normaliseArrivalProject(raw: unknown): ArrivalProject | null {
  const row = obj(raw);
  const id = text(row.id, 80);
  const token = text(row.token, 80);
  if (!id || !token) return null;
  return {
    id,
    token,
    businessName: text(row.businessName, 140),
    tagline: text(row.tagline, 240),
    address: text(row.address, 240),
    destinationQuery: text(row.destinationQuery, 240),
    destination: pointOf(row.destination),
    originQuery: text(row.originQuery, 240),
    origin: pointOf(row.origin),
    entranceAssetId: text(row.entranceAssetId, 80) || null,
    interiorAssetIds: Array.isArray(row.interiorAssetIds)
      ? row.interiorAssetIds.map((v) => text(v, 80)).filter(Boolean).slice(0, 6)
      : [],
    logoAssetId: text(row.logoAssetId, 80) || null,
    videoAssetId: text(row.videoAssetId, 80) || null,
    phone: text(row.phone, 60),
    whatsapp: text(row.whatsapp, 60),
    email: text(row.email, 160),
    bookingUrl: text(row.bookingUrl, 400),
    mapUrl: text(row.mapUrl, 400),
    route: routeOf(row.route),
    routeError: text(row.routeError, 300) || null,
    createdAt: text(row.createdAt, 40) || new Date().toISOString(),
    updatedAt: text(row.updatedAt, 40) || new Date().toISOString(),
  };
}

export function normaliseArrivalProjects(raw: unknown): ArrivalProject[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normaliseArrivalProject).filter((project): project is ArrivalProject => Boolean(project)).slice(0, 100);
}

export function newArrivalId(): string {
  return `arr_${randomBytes(6).toString("hex")}`;
}

export function newArrivalToken(): string {
  return `visit_${randomBytes(10).toString("base64url").replace(/[^A-Za-z0-9_-]/g, "")}`;
}

export function arrivalPublicUrl(token: string, publicUrl: string): string {
  return `${publicUrl.replace(/\/$/, "")}/visit/${token}`;
}

export interface ArrivalShot {
  id: string;
  title: string;
  startSeconds: number;
  durationSeconds: number;
  sourceAssetId: string | null;
  onScreenText: string;
  camera: string;
  prompt: string;
}

export interface ArrivalStoryboard {
  title: string;
  totalSeconds: number;
  aspectRatio: string;
  routeSummary: string;
  shots: ArrivalShot[];
  workflowNote: string;
}

export function buildArrivalStoryboard(project: ArrivalProject): ArrivalStoryboard {
  const business = project.businessName || "our business";
  const route = project.route;
  const roadNames = route?.steps.map((s) => s.name).filter(Boolean).slice(0, 4) ?? [];
  const via = roadNames.length ? ` via ${roadNames.join(", ")}` : "";
  const origin = project.origin?.label || project.originQuery || "the nearby main road";
  const routeSummary = route?.status === "ok"
    ? `${origin} to ${business}${via} · ${(route.distanceMeters / 1000).toFixed(1)} km · ~${Math.max(1, Math.round(route.durationSeconds / 60))} min drive`
    : "Route map unavailable — use the written address and map link in the page.";
  const shots: ArrivalShot[] = [];
  let cursor = 0;
  const add = (shot: Omit<ArrivalShot, "startSeconds">) => {
    shots.push({ ...shot, startSeconds: cursor });
    cursor += shot.durationSeconds;
  };
  add({
    id: "approach",
    title: "Street approach",
    durationSeconds: 4,
    sourceAssetId: project.entranceAssetId,
    onScreenText: `Finding ${business}`,
    camera: "Smooth forward driving shot from the starting landmark toward the business street",
    prompt: `Realistic daylight driving approach from ${origin} toward ${business}${via} in ${project.address || "the local area"}. Match the real street character and signage visible in the reference photo; do not invent landmarks or road names beyond the route context. Keep motion smooth and unhurried, 24fps cinematic feel.`,
  });
  if (project.entranceAssetId) {
    add({
      id: "entrance_reveal",
      title: "Entrance reveal",
      durationSeconds: 4,
      sourceAssetId: project.entranceAssetId,
      onScreenText: "You've arrived",
      camera: "Slow push-in toward the real shopfront and door",
      prompt: `Slow cinematic push-in toward the real business entrance in the reference photo for ${business}. Preserve every sign, logo, awning, door and architectural detail exactly. Soft natural daylight, gentle parallax, no invented people or text.`,
    });
  }
  const firstInterior = project.interiorAssetIds[0] ?? project.entranceAssetId;
  if (firstInterior) {
    add({
      id: "door_to_interior",
      title: "Step inside",
      durationSeconds: 4,
      sourceAssetId: firstInterior,
      onScreenText: project.tagline || "Come in",
      camera: "Push through the doorway into the interior",
      prompt: `Seamless walk-in transition from the real entrance into the real interior of ${business} shown in the reference photo. Keep layout, furniture, colours and signage consistent with the photos. Warm welcoming light, smooth gimbal move, no fictional rooms or people.`,
    });
  }
  project.interiorAssetIds.slice(0, 3).forEach((assetId, index) => {
    add({
      id: `interior_${index + 1}`,
      title: `Interior overview ${index + 1}`,
      durationSeconds: 3,
      sourceAssetId: assetId,
      onScreenText: index === 0 && project.tagline ? project.tagline : "",
      camera: index % 2 === 0 ? "Gentle left-to-right dolly across the room" : "Slow reveal pan from detail to wide view",
      prompt: `Cinematic interior detail shot inside ${business} based on the reference photo. Smooth slow dolly or pan, realistic lighting, preserve real brands and layout; no added text, customers or claims.`,
    });
  });
  add({
    id: "closing",
    title: "Closing card / CTA",
    durationSeconds: 3,
    sourceAssetId: project.logoAssetId ?? project.interiorAssetIds[project.interiorAssetIds.length - 1] ?? project.entranceAssetId,
    onScreenText: [business, project.tagline, project.phone || project.whatsapp || project.email].filter(Boolean).join(" · ").slice(0, 120),
    camera: "Hold on logo or final interior frame with a gentle settle",
    prompt: `Final calm hold shot for ${business} with the real logo/interior from the reference image. Leave clean space for the business name and contact details. No extra text rendered by the model; captions are added in the editor.`,
  });
  return {
    title: `How to find ${business}`,
    totalSeconds: cursor,
    aspectRatio: "9:16",
    routeSummary,
    shots,
    workflowNote:
      "Free option: publish the animated arrival page at /visit. For AI video clips, open Media Studio → Generate, choose a video provider (BYOK), attach each shot's source photo and paste the shot prompt, then assemble the clips in CapCut/Canva/your editor. Do not show a fictional street or fake signage.",
  };
}
