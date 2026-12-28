/**
 * Public "How to find us" arrival page rendered at /visit/:token.
 *
 * Self-contained HTML/CSS/JS (no external scripts/fonts). Photos and video
 * stream from /visit/:token/media/:assetId so the page stays light. Borrows
 * the route-first storytelling of Google Earth/Street View walkthroughs and
 * real-estate arrival videos, while staying honest: the route comes from
 * OpenStreetMap/OSRM (attributed), photos are the owner's real photos, and
 * optional AI video clips are generated separately with BYOK.
 */
import { formatDistance, formatDuration, googleMapsDirectionsUrl } from "./geocoding.js";
import type { ArrivalProject } from "./arrival.js";
import { whatsappNumber } from "../workspaceState.js";

export interface ArrivalMediaInfo {
  id: string;
  mimeType: string;
  filename: string;
  description?: string;
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isVideo(mime: string): boolean {
  return /^video\//i.test(mime);
}

function projectGeometry(geometry: Array<[number, number]>): Array<{ x: number; y: number }> {
  if (geometry.length < 2) return [];
  const lons = geometry.map((p) => p[0]);
  const lats = geometry.map((p) => p[1]);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const W = 1200;
  const H = 660;
  const pad = 96;
  const spanLon = Math.max(0.0005, maxLon - minLon);
  const spanLat = Math.max(0.0005, maxLat - minLat);
  const midLat = (minLat + maxLat) / 2;
  const cosLat = Math.max(0.2, Math.cos((midLat * Math.PI) / 180));
  const xScale = (W - pad * 2) / (spanLon * cosLat);
  const yScale = (H - pad * 2) / spanLat;
  const scale = Math.min(xScale, yScale);
  const drawW = spanLon * cosLat * scale;
  const drawH = spanLat * scale;
  const offsetX = (W - drawW) / 2;
  const offsetY = (H - drawH) / 2;
  return geometry.map(([lon, lat]) => ({
    x: Number((offsetX + (lon - minLon) * cosLat * scale).toFixed(1)),
    y: Number((offsetY + (maxLat - lat) * scale).toFixed(1)),
  }));
}

export function buildRouteSvgPath(geometry: Array<[number, number]>): { path: string; start: { x: number; y: number } | null; end: { x: number; y: number } | null } {
  const pts = projectGeometry(geometry);
  if (pts.length < 2) return { path: "", start: null, end: null };
  return {
    path: pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" "),
    start: pts[0]!,
    end: pts[pts.length - 1]!,
  };
}

export function buildArrivalPageHtml(project: ArrivalProject, mediaInfo: ArrivalMediaInfo[]): string {
  const business = project.businessName.trim() || "Visit us";
  const route = project.route && project.route.status === "ok" ? project.route : null;
  const projection = route ? buildRouteSvgPath(route.geometry) : { path: "", start: null, end: null };
  const mapsUrl = project.mapUrl && /^https?:\/\//i.test(project.mapUrl)
    ? project.mapUrl
    : googleMapsDirectionsUrl(project.destination, project.origin, project.address || project.businessName);
  const wa = whatsappNumber(project.whatsapp || project.phone);
  const byId = new Map(mediaInfo.map((item) => [item.id, item]));
  const entrance = project.entranceAssetId ? byId.get(project.entranceAssetId) : null;
  const logo = project.logoAssetId ? byId.get(project.logoAssetId) : null;
  const video = project.videoAssetId ? byId.get(project.videoAssetId) : null;
  const interiors = project.interiorAssetIds.map((id) => byId.get(id)).filter((item): item is ArrivalMediaInfo => Boolean(item));
  const mediaBase = `/visit/${encodeURIComponent(project.token)}/media/`;
  const mediaUrl = (id: string) => `${mediaBase}${encodeURIComponent(id)}`;
  const distanceLabel = route ? formatDistance(route.distanceMeters) : "";
  const durationLabel = route ? formatDuration(route.durationSeconds) : "";
  const steps = route?.steps.filter((step) => step.name || /arrive|roundabout|turn/i.test(step.instruction)).slice(0, 12) ?? [];
  const routeSummary = route
    ? `${distanceLabel}${durationLabel ? ` · about ${durationLabel} drive` : ""}`
    : "";
  const pinA = projection.start ?? { x: 160, y: 500 };
  const pinB = projection.end ?? { x: 1040, y: 160 };
  const svgRoute = route && projection.path ? `
      <svg class="route-map" viewBox="0 0 1200 660" role="img" aria-label="Route map from ${esc(project.origin?.label || "starting point")} to ${esc(business)}">
        <defs>
          <pattern id="grid" width="44" height="44" patternUnits="userSpaceOnUse">
            <path d="M44 0H0V44" fill="none" stroke="currentColor" stroke-opacity=".07" stroke-width="1"/>
          </pattern>
          <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <rect width="1200" height="660" fill="url(#grid)"/>
        <path class="route-base" d="${esc(projection.path)}"/>
        <path class="route-line" d="${esc(projection.path)}" pathLength="1" filter="url(#glow)"/>
        <g class="pin pin-start" transform="translate(${pinA.x} ${pinA.y})">
          <circle r="34" class="pin-halo"/>
          <circle r="13" class="pin-dot"/>
          <text x="24" y="-14" class="pin-label">START</text>
          <text x="24" y="8" class="pin-sub">${esc((project.origin?.label || project.originQuery || "Starting point").slice(0, 34))}</text>
        </g>
        <g class="pin pin-end" transform="translate(${pinB.x} ${pinB.y})">
          <circle r="40" class="pin-halo"/>
          <circle r="15" class="pin-dot"/>
          <text x="-24" y="-18" text-anchor="end" class="pin-label">ARRIVE</text>
          <text x="-24" y="4" text-anchor="end" class="pin-sub">${esc(business.slice(0, 34))}</text>
        </g>
      </svg>` : `
      <div class="route-placeholder">
        <span class="kicker">Route preview unavailable</span>
        <p>${esc(project.routeError ? "We could not plot the driving route right now — use the map button or the address below." : "Add a starting landmark and recompute the route to animate it here.")}</p>
      </div>`;

  const stepRows = steps.length
    ? `<ol class="steps">${steps.map((step) => `<li><span>${esc(step.instruction)}</span>${step.distanceMeters ? `<em>${esc(formatDistance(step.distanceMeters))}</em>` : ""}</li>`).join("")}</ol>`
    : `<p class="muted">${esc(project.address || "Use the map button for live turn-by-turn directions.")}</p>`;

  const entranceHtml = entrance
    ? isVideo(entrance.mimeType)
      ? `<video class="entrance-media" src="${mediaUrl(entrance.id)}" muted loop playsinline autoplay preload="metadata"></video>`
      : `<img class="entrance-media" src="${mediaUrl(entrance.id)}" alt="${esc(entrance.description || `Entrance of ${business}`)}" loading="eager" decoding="async">`
    : "";
  const videoHtml = video && isVideo(video.mimeType)
    ? `<div class="spotlight"><span class="kicker">Arrival film</span><video class="spotlight-media" src="${mediaUrl(video.id)}" controls muted loop playsinline preload="metadata"></video></div>`
    : "";
  const galleryHtml = interiors.length
    ? `<section class="section" id="inside">
        <div class="wrap">
          <span class="kicker">Inside</span>
          <h2>A look inside ${esc(business)}.</h2>
          <div class="tour-row">
            ${interiors.map((item, index) => `
              <figure class="tour-card reveal">
                ${isVideo(item.mimeType)
                  ? `<video src="${mediaUrl(item.id)}" controls muted loop playsinline preload="metadata"></video>`
                  : `<img src="${mediaUrl(item.id)}" alt="${esc(item.description || `Inside ${business}, photo ${index + 1}`)}" loading="lazy" decoding="async">`}
                <figcaption>${esc(item.description || `${business} · inside ${index + 1}`)}</figcaption>
              </figure>`).join("")}
          </div>
        </div>
      </section>`
    : "";
  const contactBits = [
    project.phone ? `<a class="btn btn-ghost" href="tel:${esc(project.phone.replace(/[^\d+]/g, ""))}">Call ${esc(project.phone)}</a>` : "",
    wa ? `<a class="btn btn-ghost" href="https://wa.me/${esc(wa)}" target="_blank" rel="noreferrer">WhatsApp</a>` : "",
    project.email ? `<a class="btn btn-ghost" href="mailto:${esc(project.email)}">Email</a>` : "",
    project.bookingUrl && /^https:\/\//i.test(project.bookingUrl) ? `<a class="btn btn-primary" href="${esc(project.bookingUrl)}" target="_blank" rel="noreferrer">Book online</a>` : "",
  ].filter(Boolean).join("");

  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>How to find ${esc(business)}</title>
<meta name="description" content="${esc(`Directions, entrance and a look inside ${business}. ${project.address}`.slice(0, 158))}">
<meta name="theme-color" content="#0b1018">
<style>
:root{--bg:#f6f2ea;--surface:#fffdf9;--ink:#131a24;--muted:#5f6a78;--line:rgba(19,26,36,.14);--cobalt:#1f4fd8;--copper:#b4632d;--radius:24px;--display:"Iowan Old Style","Palatino Linotype",Georgia,serif}
html[data-theme="dark"]{--bg:#080d15;--surface:#101824;--ink:#f2f5fb;--muted:#9aa7b8;--line:rgba(255,255,255,.12);--cobalt:#7ea2ff;--copper:#e0a074}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:inherit}button{font:inherit;color:inherit;cursor:pointer}
.wrap{max-width:1120px;margin:0 auto;padding:0 22px}
header.site{position:sticky;top:0;z-index:10;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.nav{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 0}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;font-family:var(--display);font-size:20px;font-weight:600;letter-spacing:-.02em}
.brand img{height:30px;width:auto;max-width:120px;object-fit:contain}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:10px 16px;border-radius:999px;border:1px solid transparent;font-weight:600;font-size:14px;text-decoration:none;background:transparent}
.btn-primary{background:var(--ink);color:var(--bg)}html[data-theme="dark"] .btn-primary{background:var(--cobalt);color:#08101f}
.btn-ghost{border-color:var(--line);background:var(--surface)}
.kicker{font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:var(--copper)}
h1{font-family:var(--display);font-weight:500;font-size:clamp(42px,7vw,84px);line-height:.96;letter-spacing:-.045em;margin:14px 0 16px}
h2{font-family:var(--display);font-weight:500;font-size:clamp(30px,4.2vw,48px);line-height:1.02;letter-spacing:-.035em;margin:8px 0 18px}
.lede{font-size:clamp(17px,2vw,21px);color:var(--muted);max-width:44ch;margin:0 0 22px}
.muted{color:var(--muted)}.small{font-size:13px}
.hero{padding:clamp(44px,7vw,88px) 0 28px;display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:32px;align-items:center}
.hero-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.hero-meta{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}
.pill{border:1px solid var(--line);border-radius:999px;padding:6px 11px;font-size:12px;font-weight:600;background:var(--surface)}
.hero-photo{position:relative;border-radius:var(--radius);overflow:hidden;border:1px solid var(--line);background:var(--surface);aspect-ratio:4/3;box-shadow:0 30px 80px -44px rgba(0,0,0,.55)}
.hero-photo img,.hero-photo video{width:100%;height:100%;object-fit:cover;display:block}
.hero-photo .caption{position:absolute;left:14px;bottom:14px;background:rgba(5,8,14,.66);color:#fff;border-radius:999px;padding:7px 12px;font-size:12px;font-weight:600;backdrop-filter:blur(8px)}
.hero-photo--empty{display:flex;align-items:center;justify-content:center;padding:30px;text-align:center;color:var(--muted);font-size:14px}
section.section{padding:42px 0;border-top:1px solid var(--line)}
.route-card{border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);padding:18px;display:grid;gap:14px}
.route-map{width:100%;height:auto;border-radius:18px;background:color-mix(in srgb,var(--surface) 70%,var(--bg));color:var(--ink);display:block}
.route-base{fill:none;stroke:var(--line);stroke-width:10;stroke-linecap:round;stroke-linejoin:round}
.route-line{fill:none;stroke:var(--cobalt);stroke-width:6;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;animation:drawRoute 2.8s cubic-bezier(.4,0,.2,1) forwards .25s}
@keyframes drawRoute{to{stroke-dashoffset:0}}
.pin-halo{fill:var(--cobalt);opacity:.16}.pin-dot{fill:var(--cobalt);stroke:var(--bg);stroke-width:3}
.pin-end .pin-halo,.pin-end .pin-dot{fill:var(--copper)}
.pin-label{font:700 11px/1 ui-monospace,monospace;letter-spacing:.12em;fill:var(--ink)}
.pin-sub{font:600 12px/1 ui-sans-serif,system-ui,sans-serif;fill:var(--muted)}
.route-placeholder{border:1px dashed var(--line);border-radius:18px;padding:24px;background:color-mix(in srgb,var(--surface) 70%,var(--bg))}
.route-meta{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center}
.steps{margin:0;padding-left:20px;display:grid;gap:6px;font-size:14px}
.steps li::marker{color:var(--copper);font-weight:700}.steps em{font-style:normal;color:var(--muted);font-size:12px;margin-left:8px}
.spotlight{border:1px solid var(--line);border-radius:var(--radius);padding:16px;background:var(--surface);margin:24px 0}
.spotlight-media{width:100%;border-radius:16px;display:block;max-height:70vh;background:#000}
.tour-row{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(260px,1fr);gap:14px;overflow-x:auto;padding-bottom:8px;scroll-snap-type:x mandatory}
.tour-card{margin:0;scroll-snap-align:start;border:1px solid var(--line);border-radius:20px;overflow:hidden;background:var(--surface);display:flex;flex-direction:column}
.tour-card img,.tour-card video{width:100%;aspect-ratio:4/3;object-fit:cover;display:block;background:#000}
.tour-card figcaption{padding:12px 14px;font-size:13px;color:var(--muted)}
.closing{border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);padding:clamp(22px,4vw,38px);display:grid;gap:10px;margin:36px 0 12px}
.closing h2{margin:0}
.contact-links{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
footer{padding:26px 0 46px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
.reveal{opacity:0;transform:translateY(14px);transition:opacity .7s ease,transform .7s cubic-bezier(.22,1,.36,1)}
.reveal.in{opacity:1;transform:none}
@media(prefers-reduced-motion:reduce){.route-line{animation:none;stroke-dashoffset:0}.reveal{opacity:1;transform:none;transition:none}}
@media(max-width:820px){.hero{grid-template-columns:1fr}.hero{padding-top:32px}}
</style>
</head>
<body>
<header class="site"><div class="wrap nav">
  <a class="brand" href="#top">${logo ? `<img src="${mediaUrl(logo.id)}" alt="${esc(business)} logo">` : ""}<span>${esc(business)}</span></a>
  <div class="hero-actions" style="margin:0">
    <a class="btn btn-primary" href="${esc(mapsUrl)}" target="_blank" rel="noreferrer">Open directions</a>
    <button class="btn btn-ghost" type="button" id="theme-toggle" aria-label="Toggle light and dark theme">Dark</button>
  </div>
</div></header>
<main class="wrap" id="top">
  <section class="hero">
    <div>
      <span class="kicker">How to find us</span>
      <h1>${esc(business)}</h1>
      <p class="lede">${esc(project.tagline || `Directions, the real entrance and a look inside ${project.address || business}.`)}</p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="${esc(mapsUrl)}" target="_blank" rel="noreferrer">Get directions</a>
        ${wa ? `<a class="btn btn-ghost" href="https://wa.me/${esc(wa)}" target="_blank" rel="noreferrer">WhatsApp us</a>` : ""}
        ${route ? `<a class="btn btn-ghost" href="#route">See the route</a>` : ""}
      </div>
      <div class="hero-meta">
        ${project.address ? `<span class="pill">${esc(project.address)}</span>` : ""}
        ${routeSummary ? `<span class="pill">${esc(routeSummary)}</span>` : ""}
        ${route ? `<span class="pill">Route from ${esc(project.origin?.label || project.originQuery || "start")}</span>` : ""}
      </div>
    </div>
    ${entranceHtml
      ? `<div class="hero-photo">${entranceHtml}<span class="caption">The real entrance</span></div>`
      : `<div class="hero-photo hero-photo--empty">Add an entrance photo in Media Studio to show people exactly where to walk in.</div>`}
  </section>

  ${videoHtml}

  <section class="section" id="route">
    <span class="kicker">The way in</span>
    <h2>From ${esc(project.origin?.label || project.originQuery || "the main road")} to the door.</h2>
    <div class="route-card">
      ${svgRoute}
      <div class="route-meta">
        <div>
          <b>${esc(project.address || business)}</b>
          <div class="small muted">${route ? `${esc(distanceLabel)} · about ${esc(durationLabel)} drive` : "Live directions open in Google Maps."}</div>
        </div>
        <div class="hero-actions" style="margin:0">
          <a class="btn btn-primary" href="${esc(mapsUrl)}" target="_blank" rel="noreferrer">Start navigation</a>
        </div>
      </div>
      ${stepRows}
      ${route ? `<span class="small muted">${esc(route.attribution)}. Traffic, one-way streets and closures can change — use live navigation when driving.</span>` : ""}
    </div>
  </section>

  ${galleryHtml}

  <section class="closing reveal">
    <span class="kicker">See you soon</span>
    <h2>${esc(project.tagline || `Come through to ${business}.`)}</h2>
    <span class="muted">${esc([project.address, project.phone, project.email].filter(Boolean).join(" · "))}</span>
    <div class="contact-links">${contactBits || `<a class="btn btn-primary" href="${esc(mapsUrl)}" target="_blank" rel="noreferrer">Open in Maps</a>`}</div>
  </section>
</main>
<footer><div class="wrap">
  <span>${esc(business)} · ${esc(project.address || "")}</span>
  <span> · Route data © OpenStreetMap contributors · routing by OSRM</span>
</div></footer>
<script>
(function(){
  var btn = document.getElementById('theme-toggle');
  try { if (localStorage.getItem('medyspace-visit-theme') === 'dark') { document.documentElement.setAttribute('data-theme','dark'); btn.textContent = 'Light'; } } catch(e){}
  if (btn) btn.addEventListener('click', function(){
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    btn.textContent = next === 'dark' ? 'Light' : 'Dark';
    try { localStorage.setItem('medyspace-visit-theme', next); } catch(e){}
  });
  var items = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function(entries){ entries.forEach(function(entry){ if (entry.isIntersecting) { entry.target.classList.add('in'); io.unobserve(entry.target); } }); }, { threshold: 0.08 });
    for (var i = 0; i < items.length; i++) io.observe(items[i]);
  } else { for (var j = 0; j < items.length; j++) items[j].classList.add('in'); }
})();
</script>
</body>
</html>`;
}

export function arrivalPageHeaders() {
  return {
    "content-type": "text/html; charset=utf-8",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
    "content-security-policy": [
      "default-src 'none'",
      "style-src 'unsafe-inline'",
      "script-src 'unsafe-inline'",
      "img-src 'self' data:",
      "media-src 'self'",
      "connect-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join("; "),
  } as const;
}
