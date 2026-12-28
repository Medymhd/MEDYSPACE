/**
 * Free OpenStreetMap helpers: Nominatim geocoding + OSRM routing.
 *
 * Only called when an owner explicitly builds a location/arrival page.
 * Responses are cached in the arrival project's saved route so normal page
 * views never hit the public demo services. User-Agent identifies the app as
 * required by the Nominatim usage policy; failures degrade to address-only
 * directions (never invented roads/coordinates).
 */
export interface GeoPoint {
  lat: number;
  lon: number;
  label: string;
  displayName?: string;
}

export interface RouteStep {
  instruction: string;
  name: string;
  distanceMeters: number;
  durationSeconds: number;
}

export interface RouteInfo {
  status: "ok" | "unavailable";
  distanceMeters: number;
  durationSeconds: number;
  geometry: Array<[number, number]>;
  steps: RouteStep[];
  attribution: string;
  fetchedAt: string;
  error?: string;
  note?: string;
}

const USER_AGENT = "MEDYSPACE-Desk/0.1 (+https://medyspace.co.ke; hello@medyspace.co.ke)";

function clampCoord(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

export async function geocodePlace(
  query: string,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ ok: true; point: GeoPoint } | { ok: false; error: string }> {
  const q = String(query ?? "").trim().slice(0, 240);
  if (!q) return { ok: false, error: "query_required" };
  const fetchImpl = opts.fetchImpl ?? fetch;
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`;
  try {
    const res = await fetchImpl(url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json", "accept-language": "en" },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8500),
    });
    if (!res.ok) return { ok: false, error: `geocoder_http_${res.status}` };
    const json = (await res.json().catch(() => null)) as Array<Record<string, unknown>> | null;
    const first = Array.isArray(json) ? json[0] : null;
    if (!first) return { ok: false, error: "address_not_found" };
    const lat = Number(first.lat);
    const lon = Number(first.lon);
    if (!clampCoord(lat, lon)) return { ok: false, error: "invalid_coordinates" };
    return {
      ok: true,
      point: {
        lat,
        lon,
        label: q,
        ...(typeof first.display_name === "string" ? { displayName: first.display_name.slice(0, 240) } : {}),
      },
    };
  } catch (error) {
    return { ok: false, error: `geocoder_unavailable:${String((error as Error)?.message ?? error).slice(0, 80)}` };
  }
}

function simplifyGeometry(points: Array<[number, number]>, maxPoints = 120): Array<[number, number]> {
  if (points.length <= maxPoints) return points;
  const step = (points.length - 1) / (maxPoints - 1);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < maxPoints; i += 1) {
    const point = points[Math.round(i * step)];
    if (point) out.push(point);
  }
  return out;
}

function instructionForStep(step: Record<string, unknown>, destinationLabel: string): string {
  const name = typeof step.name === "string" ? step.name.trim() : "";
  const ref = typeof step.ref === "string" ? step.ref.trim() : "";
  const road = name || ref;
  const maneuver = (typeof step.maneuver === "object" && step.maneuver ? step.maneuver : {}) as Record<string, unknown>;
  const type = String(maneuver.type ?? "").toLowerCase();
  const modifier = String(maneuver.modifier ?? "").replace(/_/g, " ").toLowerCase();
  const onto = road ? ` onto ${road}` : "";
  if (type === "depart") return `Start${modifier ? ` ${modifier}` : ""}${road ? ` on ${road}` : ""}`;
  if (type === "arrive") return `Arrive at ${destinationLabel}`;
  if (type === "roundabout" || type === "rotary") {
    const exit = typeof maneuver.exit === "number" ? ` and take exit ${maneuver.exit}` : "";
    return `At the roundabout${exit}${onto}`;
  }
  if (type === "turn") return `Turn${modifier ? ` ${modifier}` : ""}${onto || " at the junction"}`;
  if (type === "new name") return `Continue${onto}`;
  if (type === "end of road") return `At the end of the road, turn${modifier ? ` ${modifier}` : ""}${onto}`;
  if (type === "merge") return `Merge${modifier ? ` ${modifier}` : ""}${onto}`;
  if (type === "on ramp" || type === "off ramp") return `Take the ${type === "on ramp" ? "on" : "off"} ramp${modifier ? ` ${modifier}` : ""}${onto}`;
  if (type === "fork") return `Keep${modifier ? ` ${modifier}` : " straight"}${onto}`;
  return `Continue${onto}`;
}

export async function computeRoute(
  from: Pick<GeoPoint, "lat" | "lon">,
  to: Pick<GeoPoint, "lat" | "lon"> & { label?: string },
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number; now?: Date } = {},
): Promise<RouteInfo> {
  const fetchedAt = (opts.now ?? new Date()).toISOString();
  const attribution = "Route © OpenStreetMap contributors, routing by OSRM";
  if (!clampCoord(from.lat, from.lon) || !clampCoord(to.lat, to.lon)) {
    return { status: "unavailable", distanceMeters: 0, durationSeconds: 0, geometry: [], steps: [], attribution, fetchedAt, error: "invalid_coordinates" };
  }
  const fetchImpl = opts.fetchImpl ?? fetch;
  const coords = `${from.lon.toFixed(6)},${from.lat.toFixed(6)};${to.lon.toFixed(6)},${to.lat.toFixed(6)}`;
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`;
  try {
    const res = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" }, signal: AbortSignal.timeout(opts.timeoutMs ?? 9000) });
    if (!res.ok) return { status: "unavailable", distanceMeters: 0, durationSeconds: 0, geometry: [], steps: [], attribution, fetchedAt, error: `router_http_${res.status}` };
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const routes = Array.isArray(json?.routes) ? json!.routes : [];
    const route = routes[0] as Record<string, unknown> | undefined;
    if (!route) return { status: "unavailable", distanceMeters: 0, durationSeconds: 0, geometry: [], steps: [], attribution, fetchedAt, error: "no_route_found" };
    const geometryRaw = ((route.geometry as Record<string, unknown> | undefined)?.coordinates ?? []) as unknown;
    const geometry: Array<[number, number]> = [];
    if (Array.isArray(geometryRaw)) {
      for (const pair of geometryRaw) {
        if (Array.isArray(pair) && pair.length >= 2) {
          const lon = Number(pair[0]);
          const lat = Number(pair[1]);
          if (clampCoord(lat, lon)) geometry.push([lon, lat]);
        }
      }
    }
    const legs = Array.isArray(route.legs) ? route.legs : [];
    const steps: RouteStep[] = [];
    for (const rawLeg of legs) {
      const leg = (rawLeg && typeof rawLeg === "object" ? rawLeg : {}) as Record<string, unknown>;
      const legSteps = Array.isArray(leg.steps) ? leg.steps : [];
      for (const rawStep of legSteps) {
        const step = (rawStep && typeof rawStep === "object" ? rawStep : {}) as Record<string, unknown>;
        steps.push({
          instruction: instructionForStep(step, String(to.label ?? "your destination")).slice(0, 180),
          name: typeof step.name === "string" ? step.name.slice(0, 140) : "",
          distanceMeters: Math.max(0, Math.round(Number(step.distance) || 0)),
          durationSeconds: Math.max(0, Math.round(Number(step.duration) || 0)),
        });
      }
    }
    return {
      status: "ok",
      distanceMeters: Math.max(0, Math.round(Number(route.distance) || 0)),
      durationSeconds: Math.max(0, Math.round(Number(route.duration) || 0)),
      geometry: simplifyGeometry(geometry, 120),
      steps: steps.filter((step) => step.instruction).slice(0, 30),
      attribution,
      fetchedAt,
    };
  } catch (error) {
    return {
      status: "unavailable",
      distanceMeters: 0,
      durationSeconds: 0,
      geometry: [],
      steps: [],
      attribution,
      fetchedAt,
      error: `router_unavailable:${String((error as Error)?.message ?? error).slice(0, 80)}`,
    };
  }
}

export function googleMapsDirectionsUrl(
  destination: Pick<GeoPoint, "lat" | "lon" | "label"> | null | undefined,
  origin: Pick<GeoPoint, "lat" | "lon" | "label"> | null | undefined,
  fallbackAddress?: string | null,
): string {
  if (destination) {
    const params = new URLSearchParams({
      api: "1",
      destination: `${destination.lat.toFixed(6)},${destination.lon.toFixed(6)}`,
      travelmode: "driving",
    });
    if (origin) params.set("origin", `${origin.lat.toFixed(6)},${origin.lon.toFixed(6)}`);
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(fallbackAddress ?? "business location").trim() || "business location")}`;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return "";
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(meters >= 10000 ? 0 : 1)} km`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ""}`.trim();
}
