/**
 * Discovery provider waterfall: free-first public sources with graceful
 * fallback and provider-attempt telemetry.
 *
 *   1. OpenStreetMap Overpass (free, no key)
 *   2. Google Places Text Search (only when GOOGLE_PLACES_API_KEY is set)
 *
 * Providers return normalised DiscoveryCandidate rows; the waterfall dedupes
 * by phone / website domain / name+area and stops when enough unique
 * candidates are found. A failing provider never fails the whole run.
 */
import { AREA_GAZETTEER, DISCOVERY_CATEGORIES, matchDiscoveryCategory, type DiscoveryCategoryDef } from "./catalog.js";

export interface ResolvedArea {
  label: string;
  displayName: string;
  lat: number;
  lng: number;
  radiusKm: number;
  country: string;
  source: "gazetteer" | "geocoder";
}

export interface DiscoveryQuery {
  category: string;
  area: string;
  limit?: number;
  country?: string;
}

export interface DiscoveryCandidate {
  provider: string;
  sourceId: string;
  name: string;
  categoryKey: string;
  categoryGroup: string;
  categoryLabel: string;
  area: string;
  country: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  socials: Array<{ platform: string; url: string }>;
  sourceUrl: string | null;
  observedAt: string;
  rawTags?: Record<string, string>;
}

export interface ProviderAttempt {
  provider: string;
  label: string;
  ok: boolean;
  candidates: number;
  durationMs: number;
  error?: string;
}

export interface DiscoveryProviderContext {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  now?: Date;
  geocoder?: (area: string) => Promise<ResolvedArea | null>;
}

export interface DiscoveryProvider {
  id: string;
  label: string;
  available(env: Record<string, string | undefined>): boolean;
  search(query: DiscoveryQuery, area: ResolvedArea, limit: number, ctx: DiscoveryProviderContext): Promise<DiscoveryCandidate[]>;
}

function clean(value: unknown, max = 300): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function trimUrl(raw: unknown): string | null {
  const value = clean(raw, 400);
  if (!value) return null;
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value.replace(/^\/+/, "")}`;
  try {
    const url = new URL(candidate);
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname.includes(".")) return null;
    return url.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}

function normalizeEmail(raw: unknown): string | null {
  const value = clean(raw, 200).split(/[;,]/)[0]?.trim().toLowerCase() ?? "";
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value) ? value : null;
}

function normalizePhone(raw: unknown): string | null {
  const value = clean(raw, 80).split(/[;,/]/)[0]?.trim() ?? "";
  const digits = value.replace(/[^\d+]/g, "");
  if (digits.replace(/\D/g, "").length < 7) return null;
  if (digits.startsWith("0") && digits.length >= 10) return `+254${digits.slice(1)}`;
  return digits.startsWith("+") ? digits : digits.replace(/\D/g, "").length >= 10 ? `+${digits.replace(/^\+/, "")}` : digits;
}

export function normalizeAreaKey(raw: string): string {
  return String(raw ?? "").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export function resolveGazetteerArea(rawArea: string, countryOverride?: string): ResolvedArea | null {
  const key = normalizeAreaKey(rawArea);
  if (!key) return null;
  const direct = AREA_GAZETTEER[key];
  if (direct) return { label: direct.label, displayName: direct.label, lat: direct.lat, lng: direct.lng, radiusKm: direct.radiusKm, country: countryOverride?.toUpperCase() || direct.country, source: "gazetteer" };
  const partial = Object.entries(AREA_GAZETTEER).find(([name, entry]) => name.includes(key) || entry.label.toLowerCase().includes(key));
  if (partial) {
    const entry = partial[1];
    return { label: entry.label, displayName: entry.label, lat: entry.lat, lng: entry.lng, radiusKm: entry.radiusKm, country: countryOverride?.toUpperCase() || entry.country, source: "gazetteer" };
  }
  return null;
}

async function geocodeArea(rawArea: string, opts: { fetchImpl?: typeof fetch; country?: string } = {}): Promise<ResolvedArea | null> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const q = `${rawArea.trim()}, ${opts.country?.toUpperCase() === "KE" || !opts.country ? "Kenya" : opts.country}`;
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("q", q);
    const res = await fetchImpl(url.href, {
      headers: { "user-agent": "MEDYSPACE-Desk/1.0 (+https://medyspace.co.ke; discovery area lookup)", accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const rows = (await res.json().catch(() => [])) as Array<{ lat?: string; lon?: string; display_name?: string; boundingbox?: string[] }>;
    const row = rows[0];
    if (!row || !Number.isFinite(Number(row.lat)) || !Number.isFinite(Number(row.lon))) return null;
    let radiusKm = 12;
    if (Array.isArray(row.boundingbox) && row.boundingbox.length === 4) {
      const south = Number(row.boundingbox[0]);
      const north = Number(row.boundingbox[1]);
      const west = Number(row.boundingbox[2]);
      const east = Number(row.boundingbox[3]);
      if ([south, north, west, east].every(Number.isFinite)) {
        const latKm = Math.abs(north - south) * 111;
        const lngKm = Math.abs(east - west) * 111 * Math.cos((Number(row.lat) * Math.PI) / 180);
        radiusKm = Math.max(4, Math.min(45, Math.max(latKm, lngKm) / 2 || 12));
      }
    }
    const display = clean(row.display_name, 160);
    return {
      label: rawArea.trim().replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 80),
      displayName: display || rawArea.trim(),
      lat: Number(row.lat),
      lng: Number(row.lon),
      radiusKm: Math.round(radiusKm * 10) / 10,
      country: /kenya/i.test(display) ? "KE" : opts.country?.toUpperCase() || "",
      source: "geocoder",
    };
  } catch {
    return null;
  }
}

export async function resolveDiscoveryArea(rawArea: string, opts: { country?: string; fetchImpl?: typeof fetch; geocoder?: (area: string) => Promise<ResolvedArea | null> } = {}): Promise<ResolvedArea | null> {
  const offline = resolveGazetteerArea(rawArea, opts.country);
  if (offline) return offline;
  if (opts.geocoder) return opts.geocoder(rawArea);
  return geocodeArea(rawArea, { fetchImpl: opts.fetchImpl, country: opts.country });
}

export function buildOverpassQuery(category: DiscoveryCategoryDef, area: ResolvedArea, limit = 12): string {
  const radiusM = Math.round(Math.max(1, Math.min(60, area.radiusKm)) * 1000);
  const around = `(around:${radiusM},${area.lat.toFixed(5)},${area.lng.toFixed(5)})`;
  const clauses = category.overpass.flatMap((fragment) => [`nwr${fragment}${around};`]);
  const cap = Math.max(2, Math.min(60, Math.round(limit * 2)));
  return `[out:json][timeout:20];(${clauses.join("")});out center tags ${cap};`;
}

function mapOverpassElement(element: Record<string, unknown>, category: DiscoveryCategoryDef, area: ResolvedArea, observedAt: string): DiscoveryCandidate | null {
  const tags = (typeof element.tags === "object" && element.tags ? element.tags : {}) as Record<string, string>;
  const name = clean(tags.name, 160);
  if (!name) return null;
  if (tags.disused || tags.abandoned || tags["disused:amenity"] || tags["abandoned:amenity"]) return null;
  const lat = Number(element.lat ?? (element.center as Record<string, unknown> | undefined)?.lat);
  const lng = Number(element.lon ?? (element.center as Record<string, unknown> | undefined)?.lon);
  const addressParts = [
    [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" "),
    tags["addr:city"] || tags["addr:town"] || tags["addr:suburb"],
  ].filter(Boolean);
  const socials: Array<{ platform: string; url: string }> = [];
  const socialKeys: Array<[string, string]> = [["contact:facebook", "facebook"], ["contact:instagram", "instagram"], ["contact:linkedin", "linkedin"], ["contact:tiktok", "tiktok"], ["contact:x", "x"]];
  for (const [key, platform] of socialKeys) {
    const url = trimUrl(tags[key]);
    if (url) socials.push({ platform, url });
  }
  const phone = normalizePhone(tags.phone ?? tags["contact:phone"] ?? tags["contact:mobile"]);
  const email = normalizeEmail(tags.email ?? tags["contact:email"]);
  return {
    provider: "osm_overpass",
    sourceId: `osm:${element.type ?? "node"}/${element.id ?? ""}`,
    name,
    categoryKey: category.key,
    categoryGroup: category.group,
    categoryLabel: category.label,
    area: area.label,
    country: area.country,
    website: trimUrl(tags.website ?? tags["contact:website"] ?? tags.url),
    phone,
    email,
    address: addressParts.join(", ") || null,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    socials,
    sourceUrl: element.type && element.id != null ? `https://www.openstreetmap.org/${String(element.type)}/${String(element.id)}` : null,
    observedAt,
    rawTags: Object.fromEntries(Object.entries(tags).slice(0, 24)),
  };
}

export const osmOverpassProvider: DiscoveryProvider = {
  id: "osm_overpass",
  label: "OpenStreetMap Overpass",
  available() {
    return true;
  },
  async search(query, area, limit, ctx) {
    const category = DISCOVERY_CATEGORIES[String(query.category).toLowerCase()];
    if (!category) throw new Error("unknown_category");
    const fetchImpl = ctx.fetchImpl ?? fetch;
    const endpoint = ctx.env?.OVERPASS_API_URL || "https://overpass-api.de/api/interpreter";
    const body = new URLSearchParams({ data: buildOverpassQuery(category, area, limit) });
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "MEDYSPACE-Desk/1.0 (+https://medyspace.co.ke; discovery)" },
      body,
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`overpass_http_${res.status}`);
    const data = (await res.json()) as { elements?: Array<Record<string, unknown>> };
    const observedAt = (ctx.now ?? new Date()).toISOString();
    return (data.elements ?? [])
      .map((element) => mapOverpassElement(element, category, area, observedAt))
      .filter((item): item is DiscoveryCandidate => Boolean(item))
      .slice(0, limit);
  },
};

export const googlePlacesProvider: DiscoveryProvider = {
  id: "google_places",
  label: "Google Places",
  available(env) {
    return Boolean(env.GOOGLE_PLACES_API_KEY);
  },
  async search(query, area, limit, ctx) {
    const category = DISCOVERY_CATEGORIES[String(query.category).toLowerCase()];
    const apiKey = ctx.env?.GOOGLE_PLACES_API_KEY ?? "";
    if (!category || !apiKey) return [];
    const fetchImpl = ctx.fetchImpl ?? fetch;
    const countryLabel = area.country === "KE" || !area.country ? "Kenya" : area.country;
    const res = await fetchImpl("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
        "x-goog-fieldmask": "places.id,places.displayName,places.formattedAddress,places.websiteUri,places.nationalPhoneNumber,places.internationalPhoneNumber,places.googleMapsUri,places.location,places.types",
      },
      body: JSON.stringify({
        textQuery: `${category.label} in ${area.label}, ${countryLabel}`,
        pageSize: Math.max(1, Math.min(20, limit)),
        languageCode: "en",
        regionCode: area.country || "KE",
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) throw new Error(`google_places_http_${res.status}`);
    const data = (await res.json()) as { places?: Array<Record<string, unknown>> };
    const observedAt = (ctx.now ?? new Date()).toISOString();
    return (data.places ?? [])
      .map((place): DiscoveryCandidate | null => {
        const displayName = (place.displayName as Record<string, unknown> | undefined)?.text;
        const name = clean(displayName, 160);
        if (!name) return null;
        const location = (place.location as Record<string, unknown> | undefined) ?? {};
        const lat = Number(location.latitude);
        const lng = Number(location.longitude);
        return {
          provider: "google_places",
          sourceId: `google:${clean(place.id, 120)}`,
          name,
          categoryKey: category.key,
          categoryGroup: category.group,
          categoryLabel: category.label,
          area: area.label,
          country: area.country || "KE",
          website: trimUrl(place.websiteUri),
          phone: normalizePhone(place.internationalPhoneNumber ?? place.nationalPhoneNumber),
          email: null,
          address: clean(place.formattedAddress, 240) || null,
          lat: Number.isFinite(lat) ? lat : null,
          lng: Number.isFinite(lng) ? lng : null,
          socials: [],
          sourceUrl: trimUrl(place.googleMapsUri),
          observedAt,
        };
      })
      .filter((item): item is DiscoveryCandidate => Boolean(item))
      .slice(0, limit);
  },
};

export const DISCOVERY_PROVIDERS: DiscoveryProvider[] = [osmOverpassProvider, googlePlacesProvider];

function domainOf(url: string | null): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export function candidateDedupeKeys(candidate: DiscoveryCandidate): string[] {
  const keys: string[] = [];
  const phone = String(candidate.phone ?? "").replace(/\D/g, "");
  if (phone.length >= 9) keys.push(`phone:${phone.slice(-9)}`);
  const domain = domainOf(candidate.website);
  if (domain) keys.push(`domain:${domain}`);
  keys.push(`name:${candidate.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}|${candidate.area.toLowerCase()}`);
  return keys;
}

export async function runProviderWaterfall(
  providers: DiscoveryProvider[],
  query: DiscoveryQuery,
  area: ResolvedArea,
  opts: { limit?: number; fetchImpl?: typeof fetch; env?: Record<string, string | undefined>; now?: Date } = {},
): Promise<{ candidates: DiscoveryCandidate[]; attempts: ProviderAttempt[] }> {
  const limit = Math.max(1, Math.min(12, Math.floor(opts.limit ?? 6)));
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const ctx: DiscoveryProviderContext = { ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}), env, ...(opts.now ? { now: opts.now } : {}) };
  const attempts: ProviderAttempt[] = [];
  const candidates: DiscoveryCandidate[] = [];
  const seen = new Set<string>();
  for (const provider of providers) {
    if (candidates.length >= limit) break;
    if (!provider.available(env)) {
      attempts.push({ provider: provider.id, label: provider.label, ok: false, candidates: 0, durationMs: 0, error: "not_configured" });
      continue;
    }
    const started = Date.now();
    try {
      const found = await provider.search(query, area, Math.min(30, Math.max(limit * 2, 6)), ctx);
      let added = 0;
      for (const candidate of found) {
        const keys = candidateDedupeKeys(candidate);
        if (keys.some((key) => seen.has(key))) continue;
        keys.forEach((key) => seen.add(key));
        candidates.push(candidate);
        added += 1;
        if (candidates.length >= limit) break;
      }
      attempts.push({ provider: provider.id, label: provider.label, ok: true, candidates: added, durationMs: Date.now() - started });
    } catch (error) {
      attempts.push({ provider: provider.id, label: provider.label, ok: false, candidates: 0, durationMs: Date.now() - started, error: String((error as Error)?.message ?? error).slice(0, 180) });
    }
  }
  return { candidates: candidates.slice(0, limit), attempts };
}

export function parseCategoryKey(raw: string): string | null {
  return matchDiscoveryCategory(raw)?.key ?? null;
}
