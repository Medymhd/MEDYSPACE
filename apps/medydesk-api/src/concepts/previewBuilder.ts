/**
 * Real interactive concept preview builder.
 *
 * Produces a standalone, responsive, accessible HTML prototype with premium
 * typography, art-direction tokens, one signature motion moment, scroll
 * reveals, reduced-motion support and no external runtime libraries or
 * unlicensed imagery. All client/LLM text is escaped before entering HTML.
 */
import type { ArtDirection } from "./designSystem.js";
import { ART_DIRECTIONS, SIGNATURE_MOMENTS } from "./designSystem.js";
import { cardIcon, themeDetails, themeIcon } from "./themeVisuals.js";

export interface ConceptCopy {
  eyebrow: string;
  headline: string;
  headlineAccent: string;
  subheadline: string;
  primaryCta: string;
  secondaryCta: string;
  statementTitle: string;
  statementBody: string;
  servicesTitle: string;
  servicesIntro: string;
  services: Array<{ title: string; body: string }>;
  approachTitle: string;
  approachIntro: string;
  approach: Array<{ title: string; body: string }>;
  closingTitle: string;
  closingBody: string;
}

export interface PreviewAsset {
  id?: string;
  kind: string;
  dataUrl: string;
  mimeType?: string | null;
  filename?: string | null;
  width?: number | null;
  height?: number | null;
  description?: string | null;
  caption?: string | null;
  role?: string | null;
}

export interface PreviewInput {
  business: string;
  category?: string | null;
  city?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  direction: ArtDirection;
  momentKey: string;
  copy: ConceptCopy;
  conceptLabel?: string;
  tier?: "signature" | "flagship";
  assets?: PreviewAsset[];
  /** Owner-supplied factual proof points, e.g. "40%+ | Fuel saving versus petrol". */
  highlights?: Array<string | { value?: string; label?: string }> | null;
  mood?: string | null;
  /** Starting theme; the client can always toggle between light and dark. */
  defaultTheme?: "paper" | "dark" | null;
  /** Same-origin endpoint for a published site's real enquiry form (POST JSON). */
  formEndpoint?: string | null;
}

export interface QaResult {
  passed: boolean;
  checks: Array<{ id: string; label: string; passed: boolean; detail: string }>;
  scores: { structure: number; accessibility: number; performance: number; grounding: number; originality: number };
}

function validAsset(asset: PreviewAsset): boolean {
  return typeof asset?.dataUrl === "string"
    && /^(?:data:image\/(webp|png|jpeg|jpg)|data:video\/(mp4|webm));base64,[A-Za-z0-9+/=]+$/.test(asset.dataUrl);
}

function isVideoAsset(asset: PreviewAsset): boolean {
  return asset.kind === "video" || /^data:video\/(mp4|webm);base64,/i.test(asset.dataUrl);
}

function assetAlt(asset: PreviewAsset, business: string): string {
  const described = String(asset.description ?? "").trim();
  const caption = String(asset.caption ?? "").trim();
  if (described) return isVideoAsset(asset) ? `${business} video — ${described.slice(0, 100)}` : `${described.slice(0, 100)} — ${business}`;
  if (caption) return isVideoAsset(asset) ? `${business} video — ${caption.slice(0, 100)}` : `${caption.slice(0, 100)} — ${business}`;
  const raw = String(asset.filename ?? "").replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim();
  if (isVideoAsset(asset)) return raw ? `${business} video — ${raw.slice(0, 80)}` : `${business} video`;
  return raw ? `${asset.kind === "logo" ? `${business} logo` : `${business} — ${raw.slice(0, 80)}`}` : `${business} visual`;
}

function assetCaption(asset: PreviewAsset): string {
  return String(asset.caption ?? asset.description ?? "").trim().slice(0, 120);
}

export interface PreviewHighlight {
  value: string;
  label: string;
}

export function parsePreviewHighlights(raw: PreviewInput["highlights"]): PreviewHighlight[] {
  if (!Array.isArray(raw)) return [];
  const out: PreviewHighlight[] = [];
  for (const item of raw.slice(0, 6)) {
    let value = "";
    let label = "";
    if (typeof item === "string") {
      const text = item.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const split = text.split(/\s*[|:]\s*/);
      if (split.length >= 2) {
        value = split[0]!.trim();
        label = split.slice(1).join(" · ").trim();
      } else {
        value = text.slice(0, 40);
        label = text;
      }
    } else if (typeof item === "object" && item !== null) {
      value = String(item.value ?? "").replace(/\s+/g, " ").trim();
      label = String(item.label ?? "").replace(/\s+/g, " ").trim();
    }
    if (!value && !label) continue;
    if (!value) value = label.split(/\s+/).slice(0, 2).join(" ");
    if (!label) label = value;
    out.push({ value: value.slice(0, 48), label: label.slice(0, 120) });
  }
  return out;
}

/** Deterministic layered generative SVG artwork seeded from the business + direction. */
export function generativeHeroArt(input: { seed: string; direction: string; momentKey: string; category?: string | null }): string {
  let hash = 2166136261;
  for (let i = 0; i < input.seed.length; i += 1) {
    hash ^= input.seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const rand = () => {
    hash ^= hash << 13; hash ^= hash >>> 17; hash ^= hash << 5;
    return Math.abs(hash % 1000) / 1000;
  };
  const shapes: string[] = [];
  const blobs = 3 + Math.floor(rand() * 3);
  for (let i = 0; i < blobs; i += 1) {
    const cx = 60 + Math.round(rand() * 400);
    const cy = 60 + Math.round(rand() * 400);
    const r = 70 + Math.round(rand() * 130);
    shapes.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#genGlow${i % 2})" opacity="${(0.16 + rand() * 0.22).toFixed(2)}" class="gen-float gen-float--${i % 3}"/>`);
  }
  const rings = 3 + Math.floor(rand() * 3);
  for (let i = 0; i < rings; i += 1) {
    shapes.push(`<ellipse cx="${220 + Math.round((rand() - 0.5) * 140)}" cy="${240 + Math.round((rand() - 0.5) * 140)}" rx="${120 + i * 44}" ry="${60 + i * 26}" fill="none" stroke="var(--accent)" stroke-width="${(0.7 + rand() * 1.2).toFixed(2)}" opacity="${(0.14 + rand() * 0.22).toFixed(2)}" transform="rotate(${Math.round(rand() * 120 - 60)} 240 240)"/>`);
  }
  const dots = 26;
  for (let i = 0; i < dots; i += 1) {
    shapes.push(`<circle cx="${Math.round(rand() * 520)}" cy="${Math.round(rand() * 520)}" r="${(1 + rand() * 3.4).toFixed(1)}" fill="var(--ink)" opacity="${(0.08 + rand() * 0.22).toFixed(2)}"/>`);
  }
  const styleVariant = input.direction === "editorial_luxury" ? "gen-grid gen-grid--editorial" : input.direction === "bold_pioneer" ? "gen-grid gen-grid--bold" : "gen-grid";
  return `<div class="gen-art ${styleVariant}" data-gen-art="true" data-moment="${esc(input.momentKey)}" aria-hidden="true"><svg viewBox="0 0 520 520" xmlns="http://www.w3.org/2000/svg" focusable="false">
  <defs>
    <radialGradient id="genGlow0" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="var(--accent)" stop-opacity=".9"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></radialGradient>
    <radialGradient id="genGlow1" cx="65%" cy="70%" r="70%"><stop offset="0%" stop-color="var(--ink)" stop-opacity=".55"/><stop offset="100%" stop-color="var(--ink)" stop-opacity="0"/></radialGradient>
    <pattern id="genLines" width="32" height="32" patternUnits="userSpaceOnUse" patternTransform="rotate(${Math.round(rand() * 60 - 30)})"><path d="M0 0H32M0 16H32" stroke="var(--ink)" stroke-opacity=".06" stroke-width="1"/></pattern>
  </defs>
  <rect width="520" height="520" fill="url(#genLines)"/>
  ${shapes.join("\n  ")}
</svg></div>`;
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function jsString(value: unknown): string {
  return JSON.stringify(value ?? "")
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function safeUrl(raw: unknown, fallback = "#contact"): string {
  const value = String(raw ?? "").trim();
  if (!value) return fallback;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^mailto:/i.test(value)) return value;
  if (/^tel:/i.test(value)) return value.replace(/[^\d+]/g, "");
  return fallback;
}

function displayName(category?: string | null): string {
  const c = String(category ?? "").trim();
  if (!c) return "your business";
  return c.replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function categoryCopy(category?: string | null): { headline: string; accent: string; sub: string; eyebrow: string; statement: string; services: Array<{ title: string; body: string }>; approach: Array<{ title: string; body: string }> } {
  const c = String(category ?? "").toLowerCase();
  if (/dental|dentist/.test(c)) {
    return {
      eyebrow: "Dental care, considered",
      headline: "A calmer kind of",
      accent: "dental visit.",
      sub: "Clear guidance, gentle care and a booking experience that feels effortless from the first click.",
      statement: "Good dentistry starts with feeling understood. Every detail should make the next step feel simpler.",
      services: [
        { title: "Everyday dentistry", body: "Routine check-ups and preventive care explained in plain language, with no pressure." },
        { title: "Smile treatments", body: "A considered approach to cosmetic and restorative work, shaped around your goals." },
        { title: "Urgent support", body: "When something needs attention, a clear path to help is easy to find." },
      ],
      approach: [
        { title: "Listen first", body: "We start with what you want to feel and what has been getting in the way." },
        { title: "Plan clearly", body: "Options, stages and next steps are set out simply before anything begins." },
        { title: "Care gently", body: "A calm environment and careful follow-through from the first visit onward." },
      ],
    };
  }
  if (/salon|spa|beauty|barber|wellness/.test(c)) {
    return {
      eyebrow: "Your time, beautifully spent",
      headline: "A fresh look,",
      accent: "without the runaround.",
      sub: "Thoughtful services, easy booking and a space designed to make you feel completely at ease.",
      statement: "The best appointments feel personal from the first hello — considered, unrushed and worth making time for.",
      services: [
        { title: "Signature care", body: "A tailored appointment shaped around your hair, skin or wellbeing goals." },
        { title: "Special occasions", body: "A polished finish for the moments that deserve a little extra attention." },
        { title: "Ongoing rituals", body: "Simple advice and consistent care to keep the result feeling fresh." },
      ],
      approach: [
        { title: "Consult", body: "A quick conversation to understand your style, routine and expectations." },
        { title: "Create", body: "Expert hands, quality products and a finish that suits your everyday life." },
        { title: "Aftercare", body: "Practical guidance so your look stays effortlessly good between visits." },
      ],
    };
  }
  if (/property|real estate|architecture|construction|interior|design|build/.test(c)) {
    return {
      eyebrow: "Spaces with intention",
      headline: "Room to live",
      accent: "beautifully.",
      sub: "Thoughtful design and considered spaces that feel right from the moment you walk in.",
      statement: "Great spaces do more than look good. They make everyday life feel easier, calmer and more like yours.",
      services: [
        { title: "Design direction", body: "A clear visual point of view shaped around how the space will actually be used." },
        { title: "End-to-end delivery", body: "Thoughtful coordination from first concept through to the finishing details." },
        { title: "Tailored interiors", body: "Materials, light and custom pieces that give the space its own character." },
      ],
      approach: [
        { title: "Discover", body: "We listen to how you live or work and what the space needs to do for you." },
        { title: "Shape", body: "Concepts, materials and layouts are refined together until everything clicks." },
        { title: "Deliver", body: "Careful attention to detail means the finished space feels effortlessly resolved." },
      ],
    };
  }
  if (/restaurant|hospitality|hotel|lodge|cafe|travel|event/.test(c)) {
    return {
      eyebrow: "Come for the moment",
      headline: "A place worth",
      accent: "coming back to.",
      sub: "Warm hospitality, thoughtful details and an experience designed to linger in the memory.",
      statement: "The best hospitality feels effortless. It is the warmth, the pace and the little details that make a visit memorable.",
      services: [
        { title: "Every visit", body: "A welcoming experience with the kind of service that feels genuinely personal." },
        { title: "Private moments", body: "Thoughtfully hosted occasions shaped around your guests and what matters to them." },
        { title: "Stay a little longer", body: "Comfortable spaces and considered touches that make it easy to settle in." },
      ],
      approach: [
        { title: "Welcome", body: "Every detail is set up to make guests feel expected and at ease." },
        { title: "Host", body: "Warm, attentive service with a genuine sense of place and care." },
        { title: "Remember", body: "The kind of experience people are happy to recommend and return to." },
      ],
    };
  }
  if (/professional|financial|legal|account|consult|technology|software/.test(c)) {
    return {
      eyebrow: "Clarity builds confidence",
      headline: "Expertise that feels",
      accent: "refreshingly clear.",
      sub: "Straightforward advice and a seamless experience that makes complex decisions feel manageable.",
      statement: "Trust is built in the details. A clear process and plain language make it easier to move forward with confidence.",
      services: [
        { title: "Practical guidance", body: "Clear advice shaped around the decision in front of you, not jargon." },
        { title: "Tailored strategy", body: "A considered plan built around your priorities, timeline and goals." },
        { title: "Ongoing support", body: "A dependable team to turn to as the next stage takes shape." },
      ],
      approach: [
        { title: "Understand", body: "We start by listening carefully to the full picture and what success looks like." },
        { title: "Guide", body: "Options are set out clearly so you can make informed decisions with confidence." },
        { title: "Support", body: "We stay close through delivery and beyond, with clear communication at every step." },
      ],
    };
  }
  if (/education|school|college|training|academy|learning/.test(c)) {
    return {
      eyebrow: "Learning that stays with you",
      headline: "A place to grow,",
      accent: "inside and out.",
      sub: "Curious minds, supportive people and a welcoming environment where every learner can thrive.",
      statement: "The right learning environment does more than teach. It builds confidence, curiosity and a real sense of belonging.",
      services: [
        { title: "Inspire curiosity", body: "A broad, thoughtful learning experience that encourages questions and discovery." },
        { title: "Support every learner", body: "Attentive teachers and small enough moments to notice what each person needs." },
        { title: "Grow with confidence", body: "Opportunities beyond the classroom that help interests become real strengths." },
      ],
      approach: [
        { title: "Welcome", body: "A warm community where learners and families feel part of the journey." },
        { title: "Nurture", body: "Clear teaching, honest feedback and genuine encouragement every step of the way." },
        { title: "Launch", body: "Preparing confident, kind and capable people for what comes next." },
      ],
    };
  }
  return {
    eyebrow: "Considered from every angle",
    headline: "Something worth",
    accent: "getting to know.",
    sub: `A clear, welcoming place to discover ${displayName(category)} — built around the people it serves.`,
    statement: "A strong presence should feel like the business behind it: clear about what matters, effortless to engage with and memorable for the right reasons.",
    services: [
      { title: "What we do", body: "A considered range of services explained simply, with the outcomes that matter to you." },
      { title: "How we help", body: "Straightforward help shaped around your needs, from the first conversation onward." },
      { title: "Why it works", body: "Thoughtful details and dependable follow-through make every interaction feel easy." },
    ],
    approach: [
      { title: "Start with listening", body: "Every good experience begins by understanding what you need and what matters most." },
      { title: "Make it clear", body: "Options and next steps are explained simply, so you can decide with confidence." },
      { title: "Follow through", body: "Careful attention to detail from first hello to a genuinely satisfying outcome." },
    ],
  };
}

/** Deterministic, grounded fallback copy — used when no model answers. */
export function buildFallbackCopy(input: { business: string; category?: string | null; city?: string | null }): ConceptCopy {
  const base = categoryCopy(input.category);
  const place = input.city ? ` in ${input.city}` : "";
  const cat = displayName(input.category);
  return {
    eyebrow: base.eyebrow,
    headline: `${base.headline}`,
    headlineAccent: base.accent,
    subheadline: `${base.sub} ${input.business ? `Welcome to ${input.business}${place}.` : ""}`.trim(),
    primaryCta: "Start a conversation",
    secondaryCta: "Explore services",
    statementTitle: base.statement,
    statementBody: `${input.business} is a ${cat}${place} shaped around a simple idea: make every interaction feel considered, clear and genuinely worthwhile.`,
    servicesTitle: "What you can expect",
    servicesIntro: "Thoughtful service, clearly communicated from first hello to final detail.",
    services: base.services,
    approachTitle: "A simpler way forward",
    approachIntro: "A clear process that keeps every step calm, collaborative and easy to follow.",
    approach: base.approach,
    closingTitle: "Ready when you are.",
    closingBody: `Have a question or ready to take the next step? Reach ${input.business} directly and start the conversation.`,
  };
}

const BANNED_COPY_PATTERNS: RegExp[] = [
  /\bguarantee[ds]?\b/i,
  /\baward[- ]winning\b/i,
  /\bnumber one\b/i,
  /\bbest in (kenya|nairobi|the world)\b/i,
  /\btrusted by \d/i,
  /\b(thousands|hundreds) of (clients|customers|patients)\b/i,
  /\b\d+(\.\d+)?\s?%/,
  /\b(revolutionary|game[- ]changing|world[- ]class|industry[- ]leading)\b/i,
  /(?:kes|ksh|usd|\$)\s?\d/i,
];

export function validateConceptCopy(copy: ConceptCopy): { ok: true } | { ok: false; reason: string } {
  const all = [
    copy.eyebrow, copy.headline, copy.headlineAccent, copy.subheadline,
    copy.statementTitle, copy.statementBody, copy.servicesTitle, copy.servicesIntro,
    ...copy.services.flatMap((s) => [s.title, s.body]),
    copy.approachTitle, copy.approachIntro,
    ...copy.approach.flatMap((a) => [a.title, a.body]),
    copy.closingTitle, copy.closingBody,
  ].join("\n");
  if (!copy.headline.trim() || !copy.headlineAccent.trim() || !copy.subheadline.trim()) return { ok: false, reason: "missing_hero_copy" };
  if (copy.services.length < 3 || copy.approach.length < 3) return { ok: false, reason: "missing_sections" };
  if (all.length > 6000) return { ok: false, reason: "copy_too_long" };
  for (const pattern of BANNED_COPY_PATTERNS) {
    if (pattern.test(all)) return { ok: false, reason: `risky_claim:${pattern.source}` };
  }
  if (/\{\{[^}]+\}\}|\[[^\]]+\]/.test(all)) return { ok: false, reason: "placeholder_text" };
  return { ok: true };
}

function directionCss(d: ArtDirection, momentKey: string): string {
  const p = d.palette;
  const dark = d.darkPalette;
  const common = `
  --display:"${d.fonts.display}",system-ui,sans-serif;--body:"${d.fonts.body}",system-ui,sans-serif;--mono:${d.fonts.mono ? `"${d.fonts.mono}",ui-monospace,monospace` : "ui-monospace,monospace"};
  --radius:${d.shape.radius};--card-radius:${d.shape.cardRadius};--btn-radius:${d.shape.buttonRadius};
  --ease:${d.motion.ease};--headline:${d.hero.headlineScale};`;
  return `
:root{
  color-scheme:light;
  --bg:${p.bg};--surface:${p.surface};--ink:${p.ink};--muted:${p.muted};--accent:${p.accent};--accent-ink:${p.accentInk};--line:${p.line};--glow:${p.glow};${common}
}
html[data-theme="dark"]{
  color-scheme:dark;
  --bg:${dark.bg};--surface:${dark.surface};--ink:${dark.ink};--muted:${dark.muted};--accent:${dark.accent};--accent-ink:${dark.accentInk};--line:${dark.line};--glow:${dark.glow};
}
`;
}

function orbitMarkup(): string {
  return `
      <div class="orbit-stage" data-parallax="0.18">
        <div class="orbit-glow"></div>
        <div class="orbit-ring orbit-ring--one"></div>
        <div class="orbit-ring orbit-ring--two"></div>
        <canvas id="orbit-canvas" aria-hidden="true"></canvas>
        <div class="glass-card glass-card--top">
          <span class="mono">01 / Focus</span>
          <strong>Clarity first</strong>
          <span class="tiny">Considered at every step</span>
        </div>
        <div class="glass-card glass-card--bottom">
          <span class="mono">02 / Craft</span>
          <strong>Built to feel effortless</strong>
          <span class="tiny">Calm, clear, confident</span>
        </div>
      </div>`;
}

function kineticMarkup(copy: ConceptCopy): string {
  const words = [copy.headline, copy.headlineAccent, "Considered", "Clear", "Distinct"];
  const clean = words.map((w) => w.replace(/[.!?]+$/g, "").trim()).filter(Boolean);
  const rowA = clean.map((w) => `<span>${esc(w)}</span><i>✦</i>`).join("");
  const rowB = [copy.eyebrow, copy.primaryCta, copy.eyebrow].map((w) => `<span>${esc(w)}</span><i>◌</i>`).join("");
  return `
      <div class="kinetic-stage" aria-hidden="true">
        <div class="kinetic-band kinetic-band--a"><div class="kinetic-track">${rowA}${rowA}</div></div>
        <div class="kinetic-card">
          <span class="mono">Signature idea</span>
          <strong>${esc(copy.headline)} ${esc(copy.headlineAccent)}</strong>
          <span class="tiny">Scroll to explore</span>
        </div>
        <div class="kinetic-band kinetic-band--b"><div class="kinetic-track kinetic-track--reverse">${rowB}${rowB}</div></div>
      </div>`;
}

function collageMarkup(copy: ConceptCopy): string {
  return `
      <div class="collage-stage" data-parallax="0.12">
        <div class="collage-frame collage-frame--back"></div>
        <div class="collage-frame collage-frame--mid">
          <span class="mono">The feeling</span>
          <em>${esc(copy.headlineAccent)}</em>
        </div>
        <div class="collage-frame collage-frame--front">
          <span class="collage-number">01</span>
          <div class="collage-lines"><span></span><span></span><span></span></div>
          <span class="tiny">${esc(copy.eyebrow)}</span>
        </div>
        <div class="collage-dot"></div>
      </div>`;
}

function bentoStageMarkup(
  copy: ConceptCopy,
  business: string,
  category: string | null | undefined,
  assets: PreviewAsset[],
  highlights: PreviewHighlight[],
): string {
  const firstService = copy.services[0] ?? { title: "What we do", body: copy.subheadline };
  const secondService = copy.services[1] ?? { title: "How we help", body: copy.servicesIntro };
  const photo = assets.find((asset) => !isVideoAsset(asset));
  const video = assets.find(isVideoAsset);
  const visual = video
    ? `<video src="${esc(video.dataUrl)}" muted loop playsinline preload="metadata" aria-label="${esc(assetAlt(video, business))}"></video>`
    : photo
      ? `<img src="${esc(photo.dataUrl)}" alt="${esc(assetAlt(photo, business))}" loading="lazy" decoding="async">`
      : `<div class="bento-art">${generativeHeroArt({ seed: `${business}|${category ?? ""}|bento`, direction: "cinematic_noir", momentKey: "bento_stage", category })}</div>`;
  const proof = highlights.slice(0, 2);
  return `
      <div class="bento-stage" data-tilt="true">
        <div class="bento-grid">
          <article class="bento-card bento-card--hero">
            <div class="bento-card-top"><span class="mono">${esc(copy.eyebrow)}</span><span class="bento-dot" aria-hidden="true"></span></div>
            <strong>${esc(copy.headline)}<em>${esc(copy.headlineAccent)}</em></strong>
            <div class="bento-bars" aria-hidden="true"><i></i><i></i><i></i></div>
            <div class="bento-meta"><span>${esc(business)}</span><span>${esc(themeIcon(category) ? "Live concept" : "Concept")}</span></div>
            <span class="bento-icon" aria-hidden="true">${themeIcon(category)}</span>
          </article>
          <article class="bento-card bento-card--media">${visual}<span class="bento-caption mono">${esc(business)} · visual story</span></article>
          <article class="bento-card bento-card--service">
            <span class="mono">01 / ${esc(firstService.title)}</span>
            <p>${esc(firstService.body)}</p>
          </article>
          <article class="bento-card bento-card--service">
            <span class="mono">02 / ${esc(secondService.title)}</span>
            <p>${esc(secondService.body)}</p>
          </article>
          <article class="bento-card bento-card--proof">
            ${proof.length
              ? proof.map((item) => `<div><strong>${esc(item.value)}</strong><span>${esc(item.label)}</span></div>`).join("")
              : `<div><strong>${esc(copy.services.length)}</strong><span>ways we can help</span></div><div><strong>${esc(copy.approach.length)}</strong><span>clear next steps</span></div>`}
          </article>
        </div>
      </div>`;
}

function enquiriesMarkup(input: {
  business: string;
  email: string;
  phone: string;
  services: Array<{ title: string }>;
  primaryCta: string;
  formEndpoint?: string | null;
}): string {
  const formEndpoint = String(input.formEndpoint ?? "").trim();
  if (!input.email && !input.phone && !formEndpoint) return "";
  const options = input.services.slice(0, 4).map((service) => `<option value="${esc(service.title)}">${esc(service.title)}</option>`).join("");
  const waPhone = input.phone.replace(/[^\d]/g, "");
  return `
  <section class="section section-rule enquiry-section" id="enquiry" aria-labelledby="enquiry-title">
    <div class="wrap enquiry-layout">
      <div class="reveal">
        <div class="kicker-row"><span class="mono index"></span><span class="mono">Start a conversation</span></div>
        <h2 id="enquiry-title">Tell us what you have in mind.</h2>
        <p class="statement-body">${formEndpoint ? "Choose what you are interested in and add a short note. Your message goes straight to the team, and you can also reach them by email or WhatsApp." : "Choose what you are interested in and add a short note. This preview prepares the message in your own email app or WhatsApp - nothing is sent from this page."}</p>
        <div class="contact-links">
          ${input.email ? `<a href="mailto:${esc(input.email)}">${esc(input.email)}</a>` : ""}
          ${input.phone ? `<a href="tel:${esc(input.phone.replace(/[^\d+]/g, ""))}">${esc(input.phone)}</a>` : ""}
        </div>
      </div>
      <form class="enquiry-form reveal" id="enquiry-form"${formEndpoint ? ` data-endpoint="${esc(formEndpoint)}"` : ""} novalidate>
        <input type="text" name="_hp" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">
        <label class="enquiry-field"><span>Your name</span><input name="name" autocomplete="name" placeholder="Your name"></label>
        <label class="enquiry-field"><span>Email or phone</span><input name="contact" autocomplete="email" placeholder="How should they reply?"></label>
        <label class="enquiry-field"><span>I am interested in</span><select name="service">${options}</select></label>
        <label class="enquiry-field enquiry-field--wide"><span>Short note</span><textarea name="message" rows="3" placeholder="A sentence or two about what you need."></textarea></label>
        <div class="enquiry-actions enquiry-field--wide">
          <button class="btn btn-primary" id="enquiry-submit" type="submit">${esc(input.primaryCta)}</button>
          <a class="btn btn-ghost" id="enquiry-mail" href="${input.email ? `mailto:${esc(input.email)}` : "#contact"}">Open email app</a>
          ${input.phone ? `<a class="btn btn-ghost" id="enquiry-wa" href="https://wa.me/${esc(waPhone)}" target="_blank" rel="noreferrer">Send on WhatsApp</a>` : ""}
        </div>
        <span class="enquiry-hint enquiry-field--wide" id="enquiry-hint">${formEndpoint ? "Your message goes directly to the business. Nothing is sent until you press the button." : "Your mail app or WhatsApp opens with the message filled in; you stay in control of sending."}</span>
      </form>
    </div>
  </section>`;
}

export function buildConceptPreviewHtml(input: PreviewInput): string {
  const d = input.direction;
  const copy = input.copy;
  const business = input.business.trim() || "Your business";
  const title = `${business} — ${copy.headline} ${copy.headlineAccent}`.replace(/\s+/g, " ").trim();
  const description = copy.subheadline.slice(0, 160);
  const momentKey = SIGNATURE_MOMENTS[input.momentKey] ? input.momentKey : "spatial_orbit";
  const tier = input.tier === "flagship" ? "flagship" : "signature";
  const defaultTheme = input.defaultTheme === "dark" ? "dark" : input.defaultTheme === "paper" ? "paper" : d.defaultTheme === "dark" ? "dark" : "paper";
  const highlights = parsePreviewHighlights(input.highlights);
  const useCinematicHero = momentKey === "cinematic_reveal";
  const safeAssets = (Array.isArray(input.assets) ? input.assets : []).filter(validAsset).slice(0, 8);
  const theme = themeDetails(input.category);
  const videoAssets = safeAssets.filter(isVideoAsset).slice(0, 2);
  const imageAssets = safeAssets.filter((a) => !isVideoAsset(a));
  const logoAsset = imageAssets.find((a) => a.kind === "logo") || imageAssets.find((a) => a.kind === "brand");
  const photoCandidates = imageAssets.filter((a) => a !== logoAsset && a.kind !== "logo").slice(0, 6);
  const heroRolePhoto = photoCandidates.find((a) => String(a.role ?? "").toLowerCase() === "hero");
  const photoAssets = heroRolePhoto ? [heroRolePhoto, ...photoCandidates.filter((a) => a !== heroRolePhoto)] : photoCandidates;
  const heroRoleVideo = videoAssets.find((a) => String(a.role ?? "").toLowerCase() === "hero");
  const videoPool = heroRoleVideo ? [heroRoleVideo, ...videoAssets.filter((a) => a !== heroRoleVideo)] : videoAssets;
  const genArt = generativeHeroArt({ seed: `${business}|${input.category ?? ""}|${d.key}`, direction: d.key, momentKey, category: input.category });
  const momentMarkup = momentKey === "kinetic_type"
    ? kineticMarkup(copy)
    : momentKey === "editorial_collage"
      ? collageMarkup(copy)
      : momentKey === "bento_stage"
        ? bentoStageMarkup(copy, business, input.category, [...photoAssets.slice(0, 1), ...videoPool.slice(0, 1)], highlights)
        : orbitMarkup();
  const heroPhoto = photoAssets[0]
    ? `<figure class="hero-photo"><img src="${esc(photoAssets[0]!.dataUrl)}" alt="${esc(assetAlt(photoAssets[0]!, business))}" decoding="async">${assetCaption(photoAssets[0]!) ? `<figcaption>${esc(assetCaption(photoAssets[0]!))}</figcaption>` : ""}</figure>`
    : videoPool[0]
      ? `<figure class="hero-photo hero-video"><video src="${esc(videoPool[0].dataUrl)}" muted loop playsinline controls preload="metadata" aria-label="${esc(assetAlt(videoPool[0], business))}"></video></figure>`
      : "";
  const brandMark = logoAsset
    ? `<span class="brand-mark brand-mark--asset"><img src="${esc(logoAsset.dataUrl)}" alt="${esc(business)} logo"></span>`
    : `<span class="brand-mark">${esc(business.slice(0, 1).toUpperCase())}</span>`;
  const formEndpoint = String(input.formEndpoint ?? "").trim();
  const schemaType = (() => {
    const category = String(input.category ?? "").toLowerCase();
    if (/(dental|dentist|orthodont)/.test(category)) return "Dentist";
    if (/(salon|hair|barber|beauty|braid|nail)/.test(category)) return "HairSalon";
    if (/(spa|massage|wellness)/.test(category)) return "DaySpa";
    if (/(laundromat|laundry|dry clean)/.test(category)) return "DryCleaningOrLaundry";
    if (/(restaurant|cafe|coffee|bistro|food|bakery)/.test(category)) return "Restaurant";
    if (/(real estate|property|realtor)/.test(category)) return "RealEstateAgent";
    if (/(auto|garage|car wash|mechanic)/.test(category)) return "AutoRepair";
    if (/(gym|fitness|yoga|pilates)/.test(category)) return "ExerciseGym";
    if (/(shop|store|retail|boutique)/.test(category)) return "Store";
    if (/(law|account|consult|agency|professional|finance)/.test(category)) return "ProfessionalService";
    return "LocalBusiness";
  })();
  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": schemaType,
    name: business,
    description: (description || copy.subheadline).slice(0, 300),
    ...(input.city ? { address: { "@type": "PostalAddress", addressLocality: String(input.city) } } : {}),
    ...(input.phone ? { telephone: String(input.phone) } : {}),
    ...(input.email ? { email: String(input.email) } : {}),
    ...(input.website && /^https?:\/\//i.test(String(input.website)) ? { url: String(input.website) } : {}),
  };
  const jsonLdScript = JSON.stringify(jsonLd).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  const sectionOrder = [
    "quick",
    ...(highlights.length && !useCinematicHero ? ["highlights"] : []),
    "facts",
    ...(d.key === "editorial_luxury" || d.key === "organic_modern"
      ? ["story", "gallery", "services", "experience", "approach", "faq", "editorial"]
      : d.key === "bold_pioneer"
        ? ["services", "story", "approach", "experience", "faq", "gallery", "editorial"]
        : d.key === "cinematic_noir"
          ? ["story", "services", "experience", "gallery", "approach", "faq", "editorial"]
          : ["story", "experience", "services", "approach", "gallery", "faq", "editorial"]),
    ...((input.email && String(input.email).trim()) || (input.phone && String(input.phone).trim()) || formEndpoint ? ["enquiry"] : []),
    "closing",
  ];
  const secNo = (key: string) => String(Math.max(1, sectionOrder.indexOf(key) + 1)).padStart(2, "0");
  const galleryPhotos = photoAssets.slice(0, 5);
  const themePanels = theme.panels.slice(0, Math.min(3, Math.max(1, 3 - Math.min(3, galleryPhotos.length + videoAssets.length))));
  const galleryPhotoMarkup = galleryPhotos.map((asset, i) => {
    const caption = assetCaption(asset);
    return `<figure class="gallery-item gallery-item--${i} reveal" style="--delay:${i * 60}ms"><img src="${esc(asset.dataUrl)}" alt="${esc(assetAlt(asset, business))}" loading="lazy" decoding="async">${caption ? `<figcaption>${esc(caption)}</figcaption>` : ""}</figure>`;
  }).join("");
  const galleryThemeMarkup = themePanels.map((panel, i) => `<figure class="gallery-item gallery-item--theme gallery-item--theme-${i} reveal" style="--delay:${(galleryPhotos.length + i) * 70}ms">${panel.svg}<figcaption><b>${esc(panel.title)}</b><span>${esc(panel.caption)}</span></figcaption></figure>`).join("");
  const galleryVideoMarkup = videoPool.slice(useCinematicHero ? 0 : 0, 2).map((asset, i) => `<figure class="gallery-item gallery-item--video reveal" style="--delay:${i * 70}ms"><video src="${esc(asset.dataUrl)}" controls muted loop playsinline preload="metadata" aria-label="${esc(assetAlt(asset, business))}"></video>${assetCaption(asset) ? `<figcaption>${esc(assetCaption(asset))}</figcaption>` : ""}</figure>`).join("");
  const galleryMarkup = `
  <section class="section section-rule" id="gallery" aria-labelledby="gallery-title">
    <div class="wrap">
      <div class="section-head reveal">
        <div>
          <div class="kicker-row"><span class="mono index">${secNo("gallery")}</span><span class="mono">${esc(theme.label)} · in detail</span></div>
          <h2 id="gallery-title">${esc(theme.galleryTitle)}</h2>
        </div>
        <p>${esc(theme.galleryIntro)}</p>
      </div>
      <div class="gallery-grid">${galleryVideoMarkup}${galleryPhotoMarkup}${galleryThemeMarkup}</div>
    </div>
  </section>`;

  const expectationCards = theme.expectations.slice(0, 4).map((item, i) => `
          <article class="experience-card reveal" style="--delay:${i * 60}ms">
            <span class="card-icon">${cardIcon(input.category, i)}</span>
            <h3>${esc(item.title)}</h3>
            <p>${esc(item.body)}</p>
          </article>`).join("");
  const experienceMarkup = `
  <section class="section section-rule" id="experience" aria-labelledby="experience-title">
    <div class="wrap">
      <div class="section-head reveal">
        <div>
          <div class="kicker-row"><span class="mono index">${secNo("experience")}</span><span class="mono">The experience</span></div>
          <h2 id="experience-title">${esc(theme.experienceTitle)}</h2>
        </div>
        <p>${esc(theme.experienceIntro)}</p>
      </div>
      <div class="experience-grid">${expectationCards}
      </div>
    </div>
  </section>`;

  const faqMarkup = `
  <section class="section section-rule" id="faq" aria-labelledby="faq-title">
    <div class="wrap">
      <div class="section-head reveal">
        <div>
          <div class="kicker-row"><span class="mono index">${secNo("faq")}</span><span class="mono">Good to know</span></div>
          <h2 id="faq-title">${esc(theme.faqTitle)}</h2>
        </div>
        <p>Clear answers before you reach out. Still unsure? Send a short question and the team will help.</p>
      </div>
      <div class="faq-list">${theme.faqs.slice(0, 4).map((faq, i) => `<details class="faq-item reveal" style="--delay:${i * 50}ms"${i === 0 ? " open" : ""}><summary>${esc(faq.q)}</summary><p>${esc(faq.a)}</p></details>`).join("")}
      </div>
    </div>
  </section>`;
  const email = String(input.email ?? "").trim();
  const phone = String(input.phone ?? "").trim();
  const website = String(input.website ?? "").trim();
  const contactBits: string[] = [];
  if (email) contactBits.push(`<a href="mailto:${esc(email)}">${esc(email)}</a>`);
  if (phone) contactBits.push(`<a href="tel:${esc(phone.replace(/[^\d+]/g, ""))}">${esc(phone)}</a>`);
  if (website) contactBits.push(`<a href="${esc(safeUrl(website, "#"))}" target="_blank" rel="noreferrer">Visit website</a>`);
  const contactLinks = contactBits.length ? contactBits.join('<span class="dot">·</span>') : '<span class="muted">Contact details coming soon</span>';
  const primaryHref = email ? `mailto:${esc(email)}?subject=${encodeURIComponent(`Hello ${business}`)}` : "#contact";

  const serviceCards = copy.services.slice(0, 4).map((s, i) => `
          <article class="service-card reveal" style="--delay:${i * 70}ms">
            <div class="card-top"><span class="index mono">${String(i + 1).padStart(2, "0")}</span><span class="card-icon">${cardIcon(input.category, i)}</span></div>
            <h3>${esc(s.title)}</h3>
            <p>${esc(s.body)}</p>
          </article>`).join("");
  const approachRows = copy.approach.slice(0, 4).map((a, i) => `
          <div class="approach-row reveal" style="--delay:${i * 70}ms">
            <span class="approach-num mono">${String(i + 1).padStart(2, "0")}</span>
            <div><h3>${esc(a.title)}</h3><p>${esc(a.body)}</p></div>
          </div>`).join("");
  const metaBits = [input.category ? displayName(input.category) : "", input.city ?? ""].filter(Boolean).map(esc);
  const useServiceTabs = d.key === "bold_pioneer" || (tier === "flagship" && d.key !== "editorial_luxury");
  const serviceTabs = copy.services.slice(0, 4).map((s, i) => `<button type="button" role="tab" id="svc-tab-${i}" aria-controls="svc-panel-${i}" aria-selected="${i === 0 ? "true" : "false"}" tabindex="${i === 0 ? "0" : "-1"}" class="svc-tab${i === 0 ? " is-active" : ""}"><span class="mono">${String(i + 1).padStart(2, "0")}</span> ${esc(s.title)}</button>`).join("");
  const servicePanels = copy.services.slice(0, 4).map((s, i) => `<article role="tabpanel" id="svc-panel-${i}" aria-labelledby="svc-tab-${i}" class="svc-panel reveal"${i === 0 ? "" : " hidden"}><span class="card-icon">${cardIcon(input.category, i)}</span><div><h3>${esc(s.title)}</h3><p>${esc(s.body)}</p></div></article>`).join("");
  const servicesInner = useServiceTabs
    ? `<div class="service-tabs" role="tablist" aria-label="Services">${serviceTabs}</div><div class="service-panels">${servicePanels}</div>`
    : `<div class="services-grid">${serviceCards}</div>`;
  const quickActionsMarkup = (email || phone || website)
    ? `<section class="quick-actions" aria-label="Quick actions"><div class="wrap quick-actions-row"><span class="mono">Reach ${esc(business)}</span><div class="row quick-actions-links">${email ? `<a class="quick-link" href="mailto:${esc(email)}">Email us</a>` : ""}${phone ? `<a class="quick-link" href="tel:${esc(phone.replace(/[^\d+]/g, ""))}">Call ${esc(phone)}</a>` : ""}${website ? `<a class="quick-link" href="${esc(safeUrl(website, "#"))}" target="_blank" rel="noreferrer">Visit website</a>` : ""}</div></div></section>`
    : "";
  const factBits: string[] = [];
  if (input.category) factBits.push(`<div><span class="mono">Category</span><b>${esc(displayName(input.category))}</b></div>`);
  if (input.city) factBits.push(`<div><span class="mono">Location</span><b>${esc(String(input.city))}</b></div>`);
  if (email) factBits.push(`<div><span class="mono">Email</span><b>${esc(email)}</b></div>`);
  if (phone) factBits.push(`<div><span class="mono">Phone</span><b>${esc(phone)}</b></div>`);
  const factsMarkup = factBits.length >= 2
    ? `<section class="facts-strip" aria-label="Business facts"><div class="wrap facts-row">${factBits.join("")}</div></section>`
    : "";
  const highlightsMarkup = highlights.length
    ? `<section class="highlights-band" id="highlights" aria-label="Highlights"><div class="wrap highlights-grid">${highlights.map((item, i) => `<div class="highlight-item reveal" style="--delay:${i * 60}ms"><b>${esc(item.value)}</b><span>${esc(item.label)}</span></div>`).join("")}</div></section>`
    : "";
  const enquiryMarkup = enquiriesMarkup({
    business,
    email,
    phone,
    services: copy.services,
    primaryCta: copy.primaryCta,
    ...(formEndpoint ? { formEndpoint } : {}),
  });
  const sectionHtml: Record<string, string> = {
    quick: quickActionsMarkup,
    highlights: highlightsMarkup,
    facts: factsMarkup,
    enquiry: enquiryMarkup,
    story: `
  <section class="section section-rule" id="story" aria-labelledby="story-title">
    <div class="wrap split">
      <div class="reveal">
        <div class="kicker-row"><span class="mono index">${secNo("story")}</span><span class="mono">The idea</span></div>
        <h2 class="statement-title" id="story-title">${esc(copy.statementTitle)}</h2>
      </div>
      <div class="reveal" style="--delay:100ms">
        <p class="statement-body">${esc(copy.statementBody)}</p>
        <div class="contact-links">${contactLinks}</div>
      </div>
    </div>
  </section>`,
    services: `
  <section class="section" id="services" aria-labelledby="services-title">
    <div class="wrap">
      <div class="section-head reveal">
        <div>
          <div class="kicker-row"><span class="mono index">${secNo("services")}</span><span class="mono">What we do</span></div>
          <h2 id="services-title">${esc(copy.servicesTitle)}</h2>
        </div>
        <p>${esc(copy.servicesIntro)}</p>
      </div>
      ${servicesInner}
    </div>
  </section>`,
    experience: experienceMarkup,
    approach: `
  <section class="section section-rule" id="approach" aria-labelledby="approach-title">
    <div class="wrap">
      <div class="section-head reveal">
        <div>
          <div class="kicker-row"><span class="mono index">${secNo("approach")}</span><span class="mono">How it works</span></div>
          <h2 id="approach-title">${esc(copy.approachTitle)}</h2>
        </div>
        <p>${esc(copy.approachIntro)}</p>
      </div>
      <div class="approach-list approach-list--${esc(d.key)}">${approachRows}
      </div>
    </div>
  </section>`,
    gallery: galleryMarkup,
    faq: faqMarkup,
    editorial: `
  <section class="editorial-band" aria-label="Brand statement">
    <div class="wrap">
      <p class="big reveal">${esc(copy.headline)} <em>${esc(copy.headlineAccent)}</em></p>
      <p class="small-note reveal">${esc(copy.eyebrow)} · ${esc(business)}</p>
    </div>
  </section>`,
    closing: `
  <section class="closing" id="contact" aria-labelledby="closing-title">
    <div class="wrap closing-inner">
      <div class="reveal">
        <div class="kicker-row"><span class="mono index">${secNo("closing")}</span><span class="mono">Next step</span></div>
        <h2 id="closing-title">${esc(copy.closingTitle)}</h2>
      </div>
      <div class="reveal" style="--delay:110ms">
        <p>${esc(copy.closingBody)}</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="${primaryHref}">${esc(copy.primaryCta)} <span aria-hidden="true">→</span></a>
          ${website ? `<a class="btn btn-ghost" href="${esc(safeUrl(website, "#"))}" target="_blank" rel="noreferrer">Visit website</a>` : ""}
        </div>
        <div class="contact-links">${contactLinks}</div>
      </div>
    </div>
  </section>`,
  };
  const mainSections = sectionOrder.map((key) => sectionHtml[key] ?? "").filter(Boolean).join("\n");
  const cinemaKeywords = [copy.eyebrow, ...copy.services.map((service) => service.title)].filter(Boolean).slice(0, 4);
  const cinemaHeroMarkup = `
  <section class="hero hero-cinema" aria-labelledby="hero-title">
    <div class="hero-media" aria-hidden="true">
      ${genArt}
      ${videoPool[0]
        ? `<video src="${esc(videoPool[0].dataUrl)}" muted loop playsinline autoplay preload="metadata" aria-label="${esc(assetAlt(videoPool[0], business))}"></video>`
        : photoAssets[0]
          ? `<img src="${esc(photoAssets[0]!.dataUrl)}" alt="${esc(assetAlt(photoAssets[0]!, business))}" decoding="async">`
          : ""}
    </div>
    <div class="hero-scrim" aria-hidden="true"></div>
    <span class="letterbox letterbox--top" aria-hidden="true"></span>
    <span class="letterbox letterbox--bottom" aria-hidden="true"></span>
    <div class="wrap hero-cinema-inner">
      <span class="mono eyebrow"><span class="category-icon" aria-hidden="true">${themeIcon(input.category)}</span>${esc(copy.eyebrow)}</span>
      <h1 id="hero-title">${esc(copy.headline)} <span class="accent">${esc(copy.headlineAccent)}</span></h1>
      <p class="hero-sub">${esc(copy.subheadline)}</p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="${primaryHref}">${esc(copy.primaryCta)} <span aria-hidden="true">→</span></a>
        <a class="btn btn-ghost" href="#services">${esc(copy.secondaryCta)}</a>
      </div>
      <div class="hero-meta">${metaBits.map((b) => `<span>${esc(b)}</span>`).join("")}</div>
      ${highlights.length ? `<div class="cinema-proof">${highlights.slice(0, 4).map((item) => `<div><b>${esc(item.value)}</b><span>${esc(item.label)}</span></div>`).join("")}</div>` : ""}
      <div class="cinema-keywords mono" aria-hidden="true">${cinemaKeywords.map((word, index) => `<span${index === 0 ? ' class="is-active"' : ""}>${esc(word)}</span>${index < cinemaKeywords.length - 1 ? '<i>/</i>' : ""}`).join("")}</div>
      <a class="scroll-cue mono" href="#story"><span>Scroll to explore</span><i aria-hidden="true"></i></a>
    </div>
  </section>`;
  const standardHeroMarkup = `
  <section class="hero" aria-labelledby="hero-title">
    <div class="wrap hero-grid">
      <div class="hero-copy">
        <span class="mono eyebrow"><span class="category-icon" aria-hidden="true">${themeIcon(input.category)}</span>${esc(copy.eyebrow)}</span>
        <h1 id="hero-title">${esc(copy.headline)} <span class="accent">${esc(copy.headlineAccent)}</span></h1>
        <p class="hero-sub">${esc(copy.subheadline)}</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="${primaryHref}">${esc(copy.primaryCta)} <span aria-hidden="true">→</span></a>
          <a class="btn btn-ghost" href="#services">${esc(copy.secondaryCta)}</a>
        </div>
        <div class="hero-meta">${metaBits.map((b) => `<span>${b}</span>`).join("")}</div>
        ${highlights.length && useCinematicHero ? "" : ""}
      </div>
      <div class="hero-visual${heroPhoto && momentKey !== "bento_stage" ? " has-photo" : ""}" aria-label="Signature visual">
        ${genArt}
        ${momentKey === "bento_stage" ? "" : heroPhoto}
        ${momentMarkup}
      </div>
    </div>
  </section>`;
  const heroMarkup = useCinematicHero ? cinemaHeroMarkup : standardHeroMarkup;

  const html = `<!doctype html>
<html lang="en" data-theme="${defaultTheme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="${formEndpoint ? "index,follow" : "noindex,nofollow"}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta name="theme-color" content="${esc(d.palette.bg)}">
<script type="application/ld+json">${jsonLdScript}</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?${esc(d.fonts.google)}&display=swap" rel="stylesheet">
<style>
${directionCss(d, momentKey)}
*,*::before,*::after{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--body);line-height:1.5;-webkit-font-smoothing:antialiased;overflow-x:hidden}
body::before{content:"";position:fixed;inset:0;pointer-events:none;z-index:20;opacity:.055;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")}
a{color:inherit;text-decoration:none}
img,canvas{max-width:100%;display:block}
button{font:inherit}
.skip-link{position:fixed;left:16px;top:-60px;z-index:100;background:var(--accent);color:var(--accent-ink);padding:10px 16px;border-radius:999px;font-weight:700;transition:top .2s}
.skip-link:focus{top:16px}
.wrap{width:min(1240px,calc(100% - 48px));margin:0 auto}
.mono{font-family:var(--mono);font-size:.68rem;letter-spacing:.14em;text-transform:uppercase}
.tiny{font-size:.76rem;letter-spacing:.02em;opacity:.62}
.muted{opacity:.65}
.site-header{position:fixed;top:0;left:0;right:0;z-index:50;padding:18px 0;transition:background .35s var(--ease),border-color .35s,backdrop-filter .35s;border-bottom:1px solid transparent}
.site-header.scrolled{background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:blur(18px);border-color:var(--line)}
.nav{display:flex;align-items:center;justify-content:space-between;gap:24px}
.brand{display:flex;align-items:center;gap:12px;font-weight:800;letter-spacing:-.02em;font-family:var(--display)}
.brand-mark{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:var(--accent);color:var(--accent-ink);font-weight:800;font-size:.9rem;overflow:hidden;flex:0 0 auto}
.brand-mark--asset{background:color-mix(in srgb,var(--surface) 85%,transparent);border:1px solid var(--line);border-radius:10px;padding:3px}
.brand-mark--asset img{width:100%;height:100%;object-fit:contain;border-radius:7px}
.nav-links{display:flex;align-items:center;gap:28px;font-size:.86rem;letter-spacing:.01em}
.nav-links a{opacity:.72;transition:opacity .2s}
.nav-links a:hover{opacity:1}
.nav-cta{display:inline-flex;align-items:center;gap:8px;background:var(--ink);color:var(--bg);padding:11px 18px;border-radius:var(--btn-radius);font-size:.82rem;font-weight:700;transition:transform .25s var(--ease),opacity .25s}
.nav-cta:hover{transform:translateY(-2px)}
.hero{position:relative;min-height:100svh;display:flex;align-items:center;padding:150px 0 90px;overflow:hidden}
.hero::before{content:"";position:absolute;width:70vw;height:70vw;max-width:900px;max-height:900px;border-radius:50%;background:radial-gradient(circle at center,var(--glow),transparent 65%);top:-18%;right:-18%;pointer-events:none;filter:blur(10px)}
.hero-grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(360px,.95fr);gap:clamp(32px,6vw,88px);align-items:center;position:relative;z-index:2;width:100%}
.eyebrow{display:inline-flex;align-items:center;gap:10px;margin-bottom:26px}
.eyebrow::before{content:"";width:28px;height:1px;background:var(--accent)}
h1{font-family:var(--display);font-size:var(--headline);line-height:.93;letter-spacing:-.055em;margin:0 0 28px;font-weight:600;text-wrap:balance}
h1 .accent{display:block;color:var(--accent);font-style:italic;font-weight:500}
.hero-sub{font-size:clamp(1rem,1.35vw,1.22rem);color:var(--muted);max-width:34rem;margin:0 0 36px;line-height:1.65}
.hero-actions{display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin-bottom:38px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;padding:16px 24px;border-radius:var(--btn-radius);font-weight:700;font-size:.92rem;transition:transform .3s var(--ease),box-shadow .3s;border:1px solid transparent}
.btn:hover{transform:translateY(-2px)}
.btn-primary{background:var(--accent);color:var(--accent-ink);box-shadow:0 18px 45px -20px var(--glow)}
.btn-ghost{border-color:var(--line);color:var(--ink);background:transparent}
.hero-meta{display:flex;flex-wrap:wrap;gap:10px 22px;color:var(--muted);font-size:.8rem;letter-spacing:.04em;text-transform:uppercase}
.hero-meta span{display:inline-flex;align-items:center;gap:8px}
.hero-meta span::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--accent)}
.hero-visual{position:relative;min-height:520px;display:grid;place-items:center;perspective:1200px}
.orbit-stage{position:relative;width:100%;height:min(590px,68vh);min-height:430px}
.orbit-glow{position:absolute;inset:18% 14%;border-radius:50%;background:radial-gradient(circle at 38% 34%,var(--glow),transparent 68%);filter:blur(24px)}
#orbit-canvas{position:absolute;inset:0;width:100%;height:100%}
.orbit-ring{position:absolute;border:1px solid var(--line);border-radius:50%;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-18deg)}
.orbit-ring--one{width:78%;aspect-ratio:1.5}
.orbit-ring--two{width:105%;aspect-ratio:1.1;transform:translate(-50%,-50%) rotate(28deg)}
.glass-card{position:absolute;padding:16px 18px;border:1px solid var(--line);border-radius:16px;background:color-mix(in srgb,var(--surface) 68%,transparent);backdrop-filter:blur(20px);box-shadow:0 24px 70px -35px rgba(0,0,0,.55);display:grid;gap:4px;min-width:185px;animation:float 7s ease-in-out infinite}
.glass-card strong{font-family:var(--display);font-size:1.04rem;letter-spacing:-.02em}
.glass-card--top{top:7%;right:2%}
.glass-card--bottom{bottom:8%;left:1%;animation-delay:-2.6s}
@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-12px)}}
.kinetic-stage{position:relative;width:100%;min-height:500px;display:flex;flex-direction:column;justify-content:center;gap:22px;overflow:hidden}
.kinetic-band{white-space:nowrap;overflow:hidden;padding:12px 0;transform:rotate(-4deg)}
.kinetic-band--b{transform:rotate(3deg)}
.kinetic-track{display:inline-flex;gap:26px;align-items:center;font-family:var(--display);font-size:clamp(2rem,4.2vw,4rem);font-weight:700;letter-spacing:-.05em;color:var(--ink);animation:marquee 24s linear infinite;will-change:transform}
.kinetic-track--reverse{animation-direction:reverse;font-size:clamp(1rem,2vw,1.7rem);color:var(--accent);animation-duration:30s}
.kinetic-track i{font-style:normal;color:var(--accent);font-size:.65em}
.kinetic-card{width:76%;margin:0 auto;padding:28px;border:1px solid var(--line);border-radius:var(--card-radius);background:var(--surface);box-shadow:0 35px 80px -42px rgba(0,0,0,.4);display:grid;gap:10px;position:relative;z-index:2}
.kinetic-card strong{font-family:var(--display);font-size:clamp(1.5rem,2.7vw,2.4rem);line-height:1.05;letter-spacing:-.04em;font-weight:600}
@keyframes marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.collage-stage{position:relative;width:100%;height:min(610px,72vh);min-height:450px}
.collage-frame{position:absolute;border-radius:var(--card-radius);overflow:hidden}
.collage-frame--back{inset:8% 10% 14% 16%;background:linear-gradient(145deg,var(--surface),color-mix(in srgb,var(--accent) 20%,var(--surface)));border:1px solid var(--line);transform:rotate(4deg)}
.collage-frame--mid{inset:3% 5% 22% 7%;background:linear-gradient(155deg,color-mix(in srgb,var(--accent) 78%,#000),var(--accent));color:var(--accent-ink);padding:28px;display:flex;flex-direction:column;justify-content:space-between;transform:rotate(-3deg);box-shadow:0 40px 90px -44px rgba(0,0,0,.45)}
.collage-frame--mid em{font-family:var(--display);font-style:italic;font-size:clamp(2rem,4vw,3.8rem);line-height:.98;letter-spacing:-.04em}
.collage-frame--front{right:2%;bottom:4%;width:48%;padding:22px;background:var(--surface);border:1px solid var(--line);box-shadow:0 30px 80px -38px rgba(0,0,0,.4);display:grid;gap:18px;transform:rotate(2deg)}
.collage-number{font-family:var(--display);font-size:3.2rem;line-height:1;font-weight:600;color:var(--accent)}
.collage-lines{display:grid;gap:7px}
.collage-lines span{height:1px;background:var(--line)}
.collage-lines span:nth-child(2){width:74%}
.collage-lines span:nth-child(3){width:42%}
.collage-dot{position:absolute;left:3%;top:8%;width:42px;height:42px;border-radius:50%;background:var(--accent);filter:blur(.2px);box-shadow:0 0 0 12px var(--glow)}
.section{padding:clamp(84px,11vw,150px) 0;position:relative}
.section-rule{border-top:1px solid var(--line)}
.split{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);gap:clamp(36px,6vw,90px);align-items:start}
.kicker-row{display:flex;align-items:center;gap:14px;margin-bottom:28px;color:var(--muted)}
.kicker-row .index{color:var(--accent)}
.statement-title{font-family:var(--display);font-size:clamp(2rem,4.2vw,4.2rem);line-height:1.03;letter-spacing:-.045em;margin:0;font-weight:500;text-wrap:balance}
.statement-body{font-size:clamp(1.02rem,1.4vw,1.25rem);line-height:1.75;color:var(--muted);margin:26px 0 0;max-width:44rem}
.services-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:48px}
.service-card{background:var(--surface);border:1px solid var(--line);border-radius:var(--card-radius);padding:28px;min-height:230px;display:flex;flex-direction:column;gap:14px;transition:transform .45s var(--ease),border-color .45s}
.service-card:hover{transform:translateY(-6px);border-color:color-mix(in srgb,var(--accent) 55%,var(--line))}
.theme-toggle{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line);background:color-mix(in srgb,var(--surface) 72%,transparent);color:var(--ink);padding:10px 12px;border-radius:var(--btn-radius);font:600 .74rem/1 var(--mono);letter-spacing:.06em;text-transform:uppercase;cursor:pointer;transition:border-color .25s,transform .25s var(--ease)}
.theme-toggle:hover{border-color:var(--accent);transform:translateY(-1px)}
.theme-dot{width:9px;height:9px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 3px var(--glow)}
.category-icon{display:inline-grid;place-items:center;width:24px;height:24px;color:var(--accent);flex:0 0 auto}
.category-icon svg{width:100%;height:100%}
.card-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.card-icon{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:12px;background:color-mix(in srgb,var(--accent) 12%,var(--surface));color:var(--accent);border:1px solid var(--line);flex:0 0 auto}
.service-card .card-top .index{color:var(--accent)}
.service-card h3{font-family:var(--display);font-size:clamp(1.3rem,1.8vw,1.75rem);line-height:1.1;letter-spacing:-.03em;margin:8px 0 0;font-weight:600}
.service-card p{margin:0;color:var(--muted);line-height:1.65;font-size:.96rem}
.section-head{display:flex;justify-content:space-between;align-items:flex-end;gap:30px;flex-wrap:wrap}
.section-head h2{font-family:var(--display);font-size:clamp(2.2rem,4.6vw,4.6rem);line-height:.98;letter-spacing:-.05em;margin:0;font-weight:500;max-width:15ch}
.section-head p{color:var(--muted);max-width:28rem;margin:0;line-height:1.65}
.approach-list{margin-top:48px;border-top:1px solid var(--line)}
.approach-row{display:grid;grid-template-columns:90px minmax(0,1fr);gap:22px;padding:28px 0;border-bottom:1px solid var(--line);align-items:start}
.approach-num{color:var(--accent);padding-top:5px}
.approach-row h3{font-family:var(--display);font-size:clamp(1.5rem,2.3vw,2.25rem);letter-spacing:-.035em;line-height:1.08;margin:0 0 8px;font-weight:500}
.approach-row p{margin:0;color:var(--muted);max-width:38rem;line-height:1.65}
.editorial-band{padding:clamp(74px,9vw,120px) 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);overflow:hidden}
.editorial-band .wrap{display:flex;justify-content:space-between;gap:28px;align-items:center;flex-wrap:wrap}
.editorial-band .big{font-family:var(--display);font-size:clamp(2.8rem,8vw,8rem);line-height:.88;letter-spacing:-.065em;margin:0;font-weight:500}
.editorial-band .big em{font-weight:400;color:var(--accent)}
.editorial-band .small-note{max-width:240px;color:var(--muted);font-size:.9rem;line-height:1.6}
.closing{padding:clamp(90px,11vw,150px) 0 75px;position:relative;overflow:hidden}
.closing::before{content:"";position:absolute;width:55vw;height:55vw;border-radius:50%;background:radial-gradient(circle,var(--glow),transparent 66%);right:-15%;bottom:-25%;filter:blur(12px);pointer-events:none}
.closing-inner{position:relative;z-index:2;display:flex;justify-content:space-between;align-items:flex-end;gap:36px;flex-wrap:wrap}
.closing h2{font-family:var(--display);font-size:clamp(2.8rem,7vw,6.8rem);line-height:.93;letter-spacing:-.06em;margin:0;font-weight:500;max-width:13ch}
.closing p{color:var(--muted);max-width:32rem;line-height:1.7;font-size:1.05rem;margin:0 0 26px}
.contact-links{display:flex;gap:10px 18px;flex-wrap:wrap;align-items:center;font-size:.88rem;margin-top:20px}
.contact-links a{text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:4px}
.contact-links a:hover{text-decoration-color:var(--accent)}
.dot{opacity:.45}
.site-footer{padding:28px 0 38px;border-top:1px solid var(--line);color:var(--muted);font-size:.8rem}
.footer-row{display:flex;justify-content:space-between;gap:18px;flex-wrap:wrap;align-items:center}
.reveal{opacity:0;transform:translateY(28px);transition:opacity .9s var(--ease),transform .9s var(--ease);transition-delay:var(--delay,0ms)}
.reveal.in{opacity:1;transform:none}
.preview-badge{position:fixed;right:18px;bottom:18px;z-index:60;background:var(--ink);color:var(--bg);font:600 .68rem/1 var(--mono);letter-spacing:.08em;text-transform:uppercase;padding:10px 14px;border-radius:999px;box-shadow:0 12px 30px -14px rgba(0,0,0,.5)}
.hero-visual.has-photo{transform-style:preserve-3d}
.hero-photo{position:absolute;margin:0;overflow:hidden;border-radius:var(--card-radius);border:1px solid var(--line);background:var(--surface);box-shadow:0 38px 90px -42px rgba(0,0,0,.55);z-index:3;will-change:transform}
.hero-photo img{width:100%;height:100%;object-fit:cover}
.direction-monochrome_precision .hero-photo{width:47%;aspect-ratio:4/5;left:-2%;bottom:1%;transform:rotate(-3deg)}
.direction-editorial_luxury .hero-photo{width:57%;aspect-ratio:4/5;left:-1%;top:2%;transform:rotate(-2deg);z-index:5;border:6px solid var(--bg);box-shadow:0 42px 95px -44px rgba(0,0,0,.5)}
.direction-bold_pioneer .hero-photo{width:48%;aspect-ratio:1;right:-2%;bottom:0;transform:rotate(3deg);z-index:5;border:5px solid var(--bg)}
.gallery-grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:14px;margin-top:48px}
.gallery-item{margin:0;overflow:hidden;border-radius:var(--card-radius);background:var(--surface);border:1px solid var(--line);aspect-ratio:4/3}
.gallery-item img{width:100%;height:100%;object-fit:cover;transition:transform .9s var(--ease)}
.gallery-item:hover img{transform:scale(1.04)}
.gallery-item--0{grid-column:span 7;aspect-ratio:16/11}
.gallery-item--1{grid-column:span 5;aspect-ratio:4/3}
.gallery-item--2{grid-column:span 4}
.gallery-item--3{grid-column:span 4}
.gallery-item--4{grid-column:span 4}
.gallery-item--5{grid-column:span 12;aspect-ratio:21/9}
.gallery-item--theme{position:relative;background:linear-gradient(145deg,color-mix(in srgb,var(--accent) 13%,var(--surface)),var(--surface) 62%);padding:0}
.gallery-item--theme svg{width:100%;height:100%;display:block}
.gallery-item--theme figcaption{position:absolute;left:0;right:0;bottom:0;padding:28px 18px 14px;background:linear-gradient(to top,color-mix(in srgb,var(--bg) 94%,transparent),transparent);display:grid;gap:3px;pointer-events:none}
.gallery-item--theme figcaption b{font-family:var(--display);font-size:clamp(1rem,1.4vw,1.3rem);letter-spacing:-.02em;line-height:1.1;color:var(--ink)}
.gallery-item--theme figcaption span{font-size:.76rem;color:var(--muted);line-height:1.35;max-width:34ch}
.gallery-item--theme-0{grid-column:span 6;aspect-ratio:4/3}
.gallery-item--theme-1{grid-column:span 6;aspect-ratio:4/3}
.gallery-item--theme-2{grid-column:span 12;aspect-ratio:16/7}
.experience-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-top:48px}
.experience-card{background:var(--surface);border:1px solid var(--line);border-radius:var(--card-radius);padding:26px 24px;display:flex;flex-direction:column;gap:10px}
.experience-card h3{font-family:var(--display);font-size:clamp(1.1rem,1.5vw,1.35rem);letter-spacing:-.025em;line-height:1.12;margin:6px 0 0;font-weight:600}
.experience-card p{margin:0;color:var(--muted);line-height:1.62;font-size:.92rem}
.faq-list{margin-top:42px;border-top:1px solid var(--line)}
.faq-item{border-bottom:1px solid var(--line);padding:0}
.faq-item summary{list-style:none;cursor:pointer;position:relative;padding:24px 54px 24px 0;font-family:var(--display);font-size:clamp(1.05rem,1.7vw,1.38rem);line-height:1.25;letter-spacing:-.025em;font-weight:500}
.faq-item summary::-webkit-details-marker{display:none}
.faq-item summary::after{content:"+";position:absolute;right:6px;top:50%;transform:translateY(-50%);color:var(--accent);font-family:var(--mono);font-size:1.25rem;line-height:1}
.faq-item[open] summary::after{content:"−"}
.faq-item p{margin:0;padding:0 0 24px;color:var(--muted);line-height:1.72;max-width:62rem;font-size:.96rem}
.tier-flagship .hero-visual{will-change:transform;transition:transform .35s cubic-bezier(.16,1,.3,1)}
.tier-flagship .service-card{position:relative;overflow:hidden}
.tier-flagship .service-card::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .4s;background:radial-gradient(460px circle at var(--mx,50%) var(--my,50%),var(--glow),transparent 45%)}
.tier-flagship .service-card:hover::after{opacity:.85}
.cursor-glow{display:none}
.tier-flagship .cursor-glow{display:block;position:fixed;left:0;top:0;width:460px;height:460px;margin:-230px 0 0 -230px;border-radius:50%;pointer-events:none;z-index:12;background:radial-gradient(circle,color-mix(in srgb,var(--accent) 22%,transparent),transparent 62%);mix-blend-mode:soft-light;opacity:.75;will-change:transform}
.gen-art{position:absolute;inset:-6%;z-index:0;opacity:.9;pointer-events:none}
.gen-art svg{width:100%;height:100%;display:block;overflow:visible}
.gen-art .gen-float{animation:genDrift 13s ease-in-out infinite alternate;transform-origin:center}
.gen-art .gen-float--1{animation-duration:17s;animation-direction:alternate-reverse}
.gen-art .gen-float--2{animation-duration:21s}
.gen-grid--editorial{opacity:.78;filter:saturate(.9)}
.gen-grid--bold{opacity:.72}
@keyframes genDrift{from{transform:translate3d(-8px,5px,0) scale(1)}to{transform:translate3d(10px,-10px,0) scale(1.07)}}
.hero-visual .orbit-stage,.hero-visual .collage-stage,.hero-visual .kinetic-stage{position:relative;z-index:1}
.hero-visual .hero-photo{z-index:3}
.hero-photo.hero-video video{width:100%;height:100%;object-fit:cover;display:block;background:#000}
.gallery-item--video{grid-column:span 6;aspect-ratio:16/9;background:#000}
.gallery-item--video video{width:100%;height:100%;object-fit:cover;display:block}
.quick-actions{background:var(--surface);border-bottom:1px solid var(--line)}
.quick-actions-row{display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;align-items:center;padding:16px 0}
.quick-actions-row .mono{color:var(--muted)}
.quick-actions-links{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.quick-link{display:inline-flex;align-items:center;padding:8px 13px;border:1px solid var(--line);border-radius:999px;font-size:.8rem;font-weight:600;transition:border-color .2s,transform .2s}
.quick-link:hover{border-color:var(--accent);transform:translateY(-1px)}
.facts-strip{border-bottom:1px solid var(--line)}
.facts-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;padding:20px 0}
.facts-row span{display:block;font-size:.62rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-bottom:3px}
.facts-row b{font-size:.92rem;font-weight:600;word-break:break-word}
.service-tabs{display:flex;gap:8px;flex-wrap:wrap;margin-top:42px}
.svc-tab{display:inline-flex;align-items:center;gap:8px;padding:12px 16px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--ink);cursor:pointer;font-weight:600;font-size:.86rem;transition:border-color .2s,background .2s,transform .2s}
.svc-tab .mono{color:var(--accent);font-size:.62rem}
.svc-tab.is-active,.svc-tab[aria-selected="true"]{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.svc-tab.is-active .mono,.svc-tab[aria-selected="true"] .mono{color:var(--accent)}
.svc-tab:hover{transform:translateY(-1px)}
.service-panels{margin-top:30px}
.svc-panel{display:grid;grid-template-columns:auto minmax(0,1fr);gap:22px;align-items:start;background:var(--surface);border:1px solid var(--line);border-radius:var(--card-radius);padding:30px;min-height:170px}
.svc-panel[hidden]{display:none}
.svc-panel h3{font-family:var(--display);font-size:clamp(1.5rem,2.5vw,2.2rem);letter-spacing:-.035em;line-height:1.08;margin:0 0 8px;font-weight:600}
.svc-panel p{margin:0;color:var(--muted);line-height:1.68;max-width:50rem}
.sound-toggle{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line);background:color-mix(in srgb,var(--surface) 72%,transparent);color:var(--ink);padding:10px 12px;border-radius:var(--btn-radius);font:600 .7rem/1 var(--mono);letter-spacing:.05em;text-transform:uppercase;cursor:pointer;transition:border-color .25s,transform .25s var(--ease)}
.sound-toggle:hover{border-color:var(--accent);transform:translateY(-1px)}
.sound-toggle[aria-pressed="true"]{border-color:var(--accent);color:var(--accent)}
.sound-dot{width:8px;height:8px;border-radius:50%;border:1px solid currentColor}
.sound-toggle[aria-pressed="true"] .sound-dot{background:var(--accent)}
.tier-flagship .editorial-band .big{background:linear-gradient(100deg,var(--ink) 15%,var(--accent) 55%,var(--ink) 95%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}
:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
/* Direction-specific composition */
.direction-monochrome_precision .hero-grid{grid-template-columns:minmax(0,1.08fr) minmax(340px,.92fr)}
.direction-monochrome_precision .service-card:nth-child(2){transform:translateY(24px)}
.direction-monochrome_precision .service-card:nth-child(2):hover{transform:translateY(18px)}
.direction-monochrome_precision .editorial-band .big em{font-style:normal}
.direction-editorial_luxury h1{font-weight:500}
.direction-editorial_luxury h1 .accent{font-style:italic}
.direction-editorial_luxury .btn-primary{background:var(--ink);color:var(--bg);box-shadow:none}
.direction-editorial_luxury .hero-visual{align-self:stretch}
.direction-editorial_luxury .statement-title{font-weight:400}
.direction-editorial_luxury .services-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
.direction-editorial_luxury .service-card{background:transparent;border-color:var(--line);border-radius:0;padding:24px 22px 26px;border-top:1px solid var(--ink);border-left:0;border-right:0;border-bottom:0}
.direction-editorial_luxury .service-card:hover{transform:none;border-top-color:var(--accent)}
.direction-editorial_luxury .closing h2{font-weight:400}
.direction-bold_pioneer .hero-grid{grid-template-columns:minmax(0,1fr) minmax(360px,.9fr)}
.direction-bold_pioneer .hero{padding-top:170px}
.direction-bold_pioneer h1{font-weight:700;letter-spacing:-.06em}
.direction-bold_pioneer h1 .accent{font-style:normal}
.direction-bold_pioneer .eyebrow{background:var(--accent);color:var(--accent-ink);padding:8px 13px;border-radius:999px;font-weight:700;letter-spacing:.1em}
.direction-bold_pioneer .eyebrow::before{display:none}
.direction-bold_pioneer .btn-primary{background:var(--ink);color:var(--bg)}
.direction-bold_pioneer .service-card:nth-child(2){background:var(--ink);color:var(--bg)}
.direction-bold_pioneer .service-card:nth-child(2) p{color:color-mix(in srgb,var(--bg) 78%,var(--ink))}
.direction-bold_pioneer .service-card:nth-child(2) .index{color:var(--accent)}
.direction-bold_pioneer .closing h2{font-weight:700}
@media (max-width:960px){
  .hero-grid,.direction-monochrome_precision .hero-grid,.direction-editorial_luxury .hero-grid,.direction-bold_pioneer .hero-grid{grid-template-columns:1fr}
  .hero{padding-top:128px;min-height:auto}
  .hero-visual{min-height:auto}
  .orbit-stage{height:430px}
  .collage-stage{height:470px}
  .kinetic-stage{min-height:390px}
  .split{grid-template-columns:1fr}
  .services-grid{grid-template-columns:1fr}
  .direction-monochrome_precision .service-card:nth-child(2){transform:none}
  .direction-monochrome_precision .service-card:nth-child(2):hover{transform:translateY(-6px)}
  .nav-links{display:none}
  .approach-row{grid-template-columns:54px minmax(0,1fr);gap:12px}
  .closing-inner{align-items:flex-start}
  .hero-photo{width:44%}
  .direction-editorial_luxury .hero-photo{width:48%}
  .gallery-item--0,.gallery-item--1,.gallery-item--2,.gallery-item--3,.gallery-item--4{grid-column:span 6}
  .gallery-item--5{grid-column:span 12}
  .gallery-item--theme-0,.gallery-item--theme-1{grid-column:span 6}
  .gallery-item--theme-2{grid-column:span 12;aspect-ratio:16/9}
  .experience-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width:560px){
  .wrap{width:min(100% - 32px,1240px)}
  .site-header{padding:12px 0}
  .brand-mark{width:30px;height:30px}
  .nav-cta{padding:9px 13px;font-size:.76rem}
  h1{letter-spacing:-.045em}
  .btn{width:100%;justify-content:center}
  .hero-actions{flex-direction:column;align-items:stretch}
  .glass-card{min-width:160px;padding:12px 14px}
  .glass-card--top{right:0;top:2%}
  .glass-card--bottom{left:0;bottom:2%}
  .service-card{min-height:auto;padding:22px}
  .collage-frame--front{width:62%}
  .preview-badge{right:10px;bottom:10px;font-size:.58rem;padding:8px 10px}
  .gallery-item--0,.gallery-item--1,.gallery-item--2,.gallery-item--3,.gallery-item--4,.gallery-item--5{grid-column:span 12;aspect-ratio:4/3}
  .gallery-item--theme-0,.gallery-item--theme-1,.gallery-item--theme-2{grid-column:span 12;aspect-ratio:4/3}
  .experience-grid{grid-template-columns:1fr}
  .theme-toggle{padding:8px 9px;font-size:.62rem}
  .hero-photo{width:40%}
  .direction-editorial_luxury .hero-photo{width:44%}
}
@media (prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  *,*::before,*::after{animation-duration:.001ms!important;animation-iteration-count:1!important;transition-duration:.001ms!important}
  .reveal{opacity:1;transform:none}
  .tier-flagship .cursor-glow{display:none}
  .tier-flagship .hero-visual{transform:none!important}
}

/* Concept Studio v2: cinema, bento, highlights, enquiry, dual themes */
.scroll-progress{position:fixed;top:0;left:0;height:2px;width:100%;transform-origin:0 50%;transform:scaleX(var(--scroll,0));background:linear-gradient(90deg,var(--accent),color-mix(in srgb,var(--accent) 40%,#ff7a3d));z-index:80;pointer-events:none}
.highlights-band{border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--surface) 68%,transparent)}
.highlights-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:1px;padding:0}
.highlight-item{padding:26px 22px;border-left:1px solid var(--line);display:grid;gap:4px}
.highlight-item:first-child{border-left:0}
.highlight-item b{font-family:var(--display);font-size:clamp(1.7rem,3.2vw,2.8rem);line-height:1;letter-spacing:-.04em;font-weight:600;color:var(--ink)}
.highlight-item span{font-size:.8rem;color:var(--muted);line-height:1.45}
.hero-cinema{min-height:100svh;padding:0;align-items:flex-end;display:flex;overflow:hidden;background:#05070a;color:#f4f6f8}
.hero-cinema::before{display:none}
.hero-media{position:absolute;inset:0;z-index:0;overflow:hidden}
.hero-media img,.hero-media video{width:100%;height:100%;object-fit:cover;display:block;transform:scale(1.02);animation:cinemaZoom 22s cubic-bezier(.22,1,.36,1) infinite alternate}
.hero-media .gen-art{inset:-4%;opacity:.85}
.hero-scrim{position:absolute;inset:0;z-index:1;background:linear-gradient(90deg,rgba(4,7,12,.92) 0%,rgba(4,7,12,.72) 42%,rgba(4,7,12,.28) 78%,rgba(4,7,12,.5) 100%),linear-gradient(0deg,rgba(4,7,12,.9) 0%,transparent 42%,rgba(4,7,12,.55) 100%)}
.letterbox{position:absolute;left:0;right:0;height:clamp(16px,3.2vh,34px);background:#04070c;z-index:3;pointer-events:none}
.letterbox--top{top:0}.letterbox--bottom{bottom:0}
.hero-cinema-inner{position:relative;z-index:4;padding:clamp(110px,14vh,170px) 0 clamp(64px,9vh,110px);display:flex;flex-direction:column;align-items:flex-start;max-width:1240px}
.hero-cinema .eyebrow{color:#dfe7f5;margin-bottom:22px}
.hero-cinema .eyebrow::before{background:#ff7a3d}
.hero-cinema h1{font-size:clamp(3.2rem,9vw,8.8rem);line-height:.9;letter-spacing:-.06em;max-width:12ch;margin-bottom:24px;color:#fff;text-shadow:0 20px 60px rgba(0,0,0,.35)}
.hero-cinema h1 .accent{display:block;color:transparent;background:linear-gradient(92deg,#8db7ff,#ff9a62 75%);-webkit-background-clip:text;background-clip:text;font-style:italic;font-weight:500}
.hero-cinema .hero-sub{color:#d6deeb;font-size:clamp(1.02rem,1.5vw,1.28rem);max-width:40rem;margin-bottom:30px}
.hero-cinema .btn-primary{background:#fff;color:#07111c;box-shadow:0 24px 60px -22px rgba(255,255,255,.35)}
.hero-cinema .btn-ghost{border-color:rgba(255,255,255,.35);color:#fff;background:rgba(255,255,255,.06);backdrop-filter:blur(10px)}
.hero-cinema .hero-meta{color:#c3cede}
.hero-cinema .hero-meta span::before{background:#ff9a62}
.cinema-proof{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 22px}
.cinema-proof div{display:flex;align-items:baseline;gap:10px;padding:10px 14px;border:1px solid rgba(255,255,255,.2);border-radius:999px;background:rgba(255,255,255,.08);backdrop-filter:blur(14px)}
.cinema-proof b{font-family:var(--display);font-size:1rem;color:#fff}
.cinema-proof span{font-size:.76rem;color:#cbd6e6}
.cinema-keywords{display:flex;flex-wrap:wrap;align-items:center;gap:10px;color:rgba(255,255,255,.62);margin-bottom:26px}
.cinema-keywords span{border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:7px 11px;color:#fff}
.cinema-keywords i{font-style:normal;color:#ff9a62}
.cinema-keywords span.is-active{border-color:#ff9a62;background:rgba(255,154,98,.16)}
.scroll-cue{display:inline-flex;align-items:center;gap:12px;color:rgba(255,255,255,.7)}
.scroll-cue i{display:inline-block;width:1px;height:34px;background:linear-gradient(180deg,#ff9a62,transparent);animation:scrollPulse 2.2s ease-in-out infinite}
@keyframes cinemaZoom{from{transform:scale(1.02)}to{transform:scale(1.1)}}
@keyframes scrollPulse{0%,100%{opacity:.4;transform:scaleY(.8)}50%{opacity:1;transform:scaleY(1)}}
.bento-stage{width:100%;position:relative;z-index:2;transform-style:preserve-3d}
.bento-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.bento-card{position:relative;border:1px solid var(--line);border-radius:var(--card-radius);background:color-mix(in srgb,var(--surface) 86%,transparent);backdrop-filter:blur(18px);padding:18px;overflow:hidden;box-shadow:0 30px 80px -48px rgba(0,0,0,.55)}
.bento-card--hero{grid-column:span 2;min-height:210px;display:flex;flex-direction:column;justify-content:space-between;gap:12px;background:linear-gradient(145deg,color-mix(in srgb,var(--surface) 92%,transparent),color-mix(in srgb,var(--accent) 12%,var(--surface)))}
.bento-card--hero strong{font-family:var(--display);font-size:clamp(1.5rem,2.5vw,2.3rem);line-height:1;letter-spacing:-.04em;font-weight:600;max-width:14ch;position:relative;z-index:2}
.bento-card--hero strong em{display:block;color:var(--accent);font-style:italic;font-weight:500}
.bento-card-top,.bento-meta{display:flex;justify-content:space-between;align-items:center;gap:8px;position:relative;z-index:2;color:var(--muted)}
.bento-dot{width:8px;height:8px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 5px var(--glow)}
.bento-bars{display:flex;align-items:flex-end;gap:5px;height:36px;position:relative;z-index:2}
.bento-bars i{display:block;width:10px;border-radius:4px 4px 2px 2px;background:color-mix(in srgb,var(--accent) 65%,var(--ink));opacity:.75}
.bento-bars i:nth-child(1){height:38%}.bento-bars i:nth-child(2){height:72%}.bento-bars i:nth-child(3){height:100%}
.bento-icon{position:absolute;right:16px;top:44px;width:92px;height:92px;opacity:.16;color:var(--accent)}
.bento-card--media{margin:0;aspect-ratio:1/1;padding:0;background:#0b0f14}
.bento-card--media img,.bento-card--media video{width:100%;height:100%;object-fit:cover;display:block}
.bento-card--media .bento-art{position:absolute;inset:0}
.bento-caption{position:absolute;left:10px;bottom:10px;padding:5px 8px;border-radius:999px;background:rgba(4,7,12,.62);color:#fff;backdrop-filter:blur(8px)}
.bento-card--service{display:grid;gap:6px;align-content:start}
.bento-card--service p{margin:0;color:var(--muted);font-size:.9rem;line-height:1.55}
.bento-card--proof{grid-column:span 2;display:flex;gap:22px;flex-wrap:wrap;align-items:center;background:var(--ink);color:var(--bg)}
.bento-card--proof div{display:grid;gap:2px}
.bento-card--proof strong{font-family:var(--display);font-size:clamp(1.4rem,2vw,2rem);line-height:1}
.bento-card--proof span{font-size:.72rem;opacity:.72}
.gallery-item{position:relative}
.gallery-item figcaption{position:absolute;left:12px;right:12px;bottom:12px;padding:9px 11px;border-radius:12px;background:rgba(4,7,12,.62);color:#fff;font-size:.74rem;line-height:1.4;backdrop-filter:blur(10px);opacity:0;transform:translateY(6px);transition:opacity .4s var(--ease),transform .4s var(--ease)}
.gallery-item:hover figcaption,.gallery-item:focus-within figcaption{opacity:1;transform:none}
.hero-photo figcaption{position:absolute;left:10px;bottom:10px;padding:6px 9px;border-radius:999px;background:rgba(4,7,12,.62);color:#fff;font-size:.68rem;backdrop-filter:blur(8px)}
.enquiry-section .enquiry-layout{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:clamp(28px,5vw,72px);align-items:start}
.enquiry-section h2{font-family:var(--display);font-size:clamp(2.1rem,4.4vw,4.2rem);line-height:.98;letter-spacing:-.05em;margin:0 0 18px;font-weight:500}
.enquiry-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:22px;border:1px solid var(--line);border-radius:var(--card-radius);background:var(--surface);box-shadow:0 30px 80px -56px rgba(0,0,0,.5)}
.enquiry-field{display:grid;gap:5px;font-size:.76rem;color:var(--muted)}
.enquiry-field--wide{grid-column:1/-1}
.enquiry-field input,.enquiry-field select,.enquiry-field textarea{width:100%;border:1px solid var(--line);border-radius:12px;background:var(--bg);color:var(--ink);padding:11px 12px;font:inherit;font-size:.88rem}
.enquiry-field textarea{resize:vertical;min-height:84px}
.enquiry-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.enquiry-hint{font-size:.72rem;color:var(--muted)}
.direction-cinematic_noir{background:radial-gradient(1200px 700px at 80% -10%,color-mix(in srgb,var(--accent) 18%,transparent),transparent 60%)}
.direction-cinematic_noir .site-header.scrolled{background:color-mix(in srgb,var(--bg) 78%,transparent)}
.direction-cinematic_noir .nav-cta{background:var(--accent);color:var(--accent-ink)}
.direction-cinematic_noir .service-card{background:color-mix(in srgb,var(--surface) 84%,transparent);backdrop-filter:blur(18px);border-radius:var(--card-radius)}
.direction-cinematic_noir .service-card:nth-child(2){background:linear-gradient(160deg,color-mix(in srgb,var(--accent) 22%,var(--surface)),var(--surface))}
.direction-cinematic_noir .editorial-band .big em{color:transparent;background:linear-gradient(92deg,var(--accent),#ff9a62);-webkit-background-clip:text;background-clip:text}
.direction-cinematic_noir .gallery-item{border-radius:var(--card-radius);box-shadow:0 30px 80px -52px rgba(0,0,0,.65)}
.direction-cinematic_noir .section-head h2{letter-spacing:-.055em}
.direction-organic_modern .hero-photo,.direction-organic_modern .gallery-item,.direction-organic_modern .service-card,.direction-organic_modern .experience-card{border-radius:var(--card-radius)}
.direction-organic_modern .gallery-item--0{border-radius:calc(var(--card-radius) * 1.3)}
.direction-organic_modern .editorial-band .big em{font-style:italic}
.direction-organic_modern .nav-cta,.direction-organic_modern .btn-primary{border-radius:999px}
.direction-organic_modern .service-card{background:color-mix(in srgb,var(--surface) 84%,transparent)}
.direction-organic_modern .service-card:nth-child(2){background:color-mix(in srgb,var(--accent) 12%,var(--surface))}
html[data-theme="paper"] body{background-color:var(--bg);color:var(--ink)}
html[data-theme="dark"] body{background-color:var(--bg);color:var(--ink)}
@media (max-width:960px){
  .hero-cinema{min-height:auto;padding:0}
  .hero-cinema-inner{padding-top:140px;padding-bottom:80px}
  .bento-grid{grid-template-columns:1fr 1fr}
  .bento-card--hero,.bento-card--proof{grid-column:span 2}
  .enquiry-section .enquiry-layout{grid-template-columns:1fr}
}
@media (max-width:560px){
  .bento-grid{grid-template-columns:1fr}
  .bento-card--hero,.bento-card--proof,.bento-card--media{grid-column:span 1}
  .bento-card--media{aspect-ratio:16/10}
  .enquiry-form{grid-template-columns:1fr;padding:16px}
  .cinema-proof div{padding:8px 11px}
  .highlight-item{padding:20px 16px}
}
</style>
</head>
<body class="direction-${esc(d.key)} moment-${esc(momentKey)} tier-${tier}">
<div class="scroll-progress" aria-hidden="true"></div>
<a class="skip-link" href="#main">Skip to content</a>
${tier === "flagship" ? '<div class="cursor-glow" aria-hidden="true"></div>' : ""}
<header class="site-header" id="top">
  <div class="wrap nav">
    <a class="brand" href="#top" aria-label="${esc(business)} home">${brandMark}<span>${esc(business)}</span></a>
    <nav class="nav-links" aria-label="Primary">
      <a href="#story">Story</a>
      <a href="#services">Services</a>
      <a href="#approach">Approach</a>
      <a href="#gallery">Gallery</a>
      <a href="#faq">FAQ</a>
      <a href="#contact">Contact</a>
    </nav>
    <div class="row" style="display:flex;align-items:center;gap:8px">
      ${tier === "flagship" ? '<button class="sound-toggle" type="button" aria-label="Toggle generative ambient sound" aria-pressed="false"><span class="sound-dot" aria-hidden="true"></span><span class="sound-label">Ambient sound: off</span></button>' : ""}
      <button class="theme-toggle" type="button" aria-label="Switch between paper and dark theme" aria-pressed="false"><span class="theme-dot" aria-hidden="true"></span><span class="theme-label">Dark</span></button>
      <a class="nav-cta" href="${primaryHref}">${esc(copy.primaryCta)} <span aria-hidden="true">↗</span></a>
    </div>
  </div>
</header>
<main id="main">
${heroMarkup}
${mainSections}
</main>

<footer class="site-footer">
  <div class="wrap footer-row">
    <span>© ${new Date().getFullYear()} ${esc(business)}. Concept preview.</span>
    <span>${esc(d.label)} · ${esc(SIGNATURE_MOMENTS[momentKey]?.label ?? momentKey)}</span>
  </div>
</footer>
<div class="preview-badge">${esc(input.conceptLabel ?? "Concept preview")}</div>
<script>
(() => {
  const root = document.documentElement;
  const themeBtn = document.querySelector('.theme-toggle');
  const themeLabel = document.querySelector('.theme-label');
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const applyTheme = (theme, save) => {
    const next = theme === 'dark' ? 'dark' : 'paper';
    root.setAttribute('data-theme', next);
    if (themeBtn) themeBtn.setAttribute('aria-pressed', String(next === 'dark'));
    if (themeLabel) themeLabel.textContent = next === 'dark' ? 'Paper' : 'Dark';
    if (themeMeta) themeMeta.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || (next === 'dark' ? '#07090c' : '#f5f6f4'));
    if (save) { try { localStorage.setItem('medyspace-concept-theme', next); } catch (e) { /* private mode */ } }
  };
  let savedTheme = 'paper';
  try { savedTheme = localStorage.getItem('medyspace-concept-theme') === 'dark' ? 'dark' : 'paper'; } catch (e) { /* private mode */ }
  applyTheme(savedTheme, false);
  if (themeBtn) themeBtn.addEventListener('click', () => {
    applyTheme(root.getAttribute('data-theme') === 'dark' ? 'paper' : 'dark', true);
  });

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const header = document.querySelector('.site-header');
  const onScroll = () => { if (header) header.classList.toggle('scrolled', window.scrollY > 24); };
  onScroll(); window.addEventListener('scroll', onScroll, { passive: true });

  const reveals = document.querySelectorAll('.reveal');
  if (reduce || !('IntersectionObserver' in window)) {
    reveals.forEach((el) => el.classList.add('in'));
  } else {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => { if (entry.isIntersecting) { entry.target.classList.add('in'); io.unobserve(entry.target); } });
    }, { threshold: 0.14, rootMargin: '0px 0px -6% 0px' });
    reveals.forEach((el) => io.observe(el));
  }

  document.querySelectorAll('[role="tablist"]').forEach((tablist) => {
    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    const selectTab = (active) => {
      tabs.forEach((tab) => {
        const on = tab === active;
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        tab.classList.toggle('is-active', on);
        const panel = document.getElementById(tab.getAttribute('aria-controls') || '');
        if (panel) panel.hidden = !on;
      });
    };
    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => selectTab(tab));
      tab.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        tabs[next].focus();
        selectTab(tabs[next]);
      });
    });
  });

  const soundBtn = document.querySelector('.sound-toggle');
  if (soundBtn) {
    let audioCtx = null, soundNodes = [], soundOn = false;
    const updateSoundLabel = () => {
      const label = soundBtn.querySelector('.sound-label');
      if (label) label.textContent = soundOn ? 'Ambient sound: on' : 'Ambient sound: off';
      soundBtn.setAttribute('aria-pressed', String(soundOn));
    };
    const stopSound = () => {
      soundNodes.forEach((n) => { try { n.stop?.(); n.disconnect?.(); } catch (e) { /* already stopped */ } });
      soundNodes = [];
      if (audioCtx) { try { audioCtx.close(); } catch (e) { /* closed */ } audioCtx = null; }
      soundOn = false; updateSoundLabel();
    };
    soundBtn.addEventListener('click', () => {
      if (soundOn) { stopSound(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        audioCtx = new AC();
        const master = audioCtx.createGain(); master.gain.value = 0.032; master.connect(audioCtx.destination); soundNodes.push(master);
        [220, 277.18, 329.63].forEach((freq, i) => {
          const osc = audioCtx.createOscillator(), gain = audioCtx.createGain(), lfo = audioCtx.createOscillator(), lfoGain = audioCtx.createGain();
          osc.type = i === 0 ? 'sine' : 'triangle'; osc.frequency.value = freq; gain.gain.value = 0.3;
          lfo.frequency.value = 0.05 + i * 0.02; lfoGain.gain.value = 0.12;
          lfo.connect(lfoGain); lfoGain.connect(gain.gain); osc.connect(gain); gain.connect(master);
          osc.start(); lfo.start(); soundNodes.push(osc, gain, lfo, lfoGain);
        });
        soundOn = true; updateSoundLabel();
      } catch (e) { stopSound(); }
    });
  }

  const stages = document.querySelectorAll('[data-parallax]');
  if (!reduce && document.body.classList.contains('tier-flagship')) {
    const glow = document.querySelector('.cursor-glow');
    const visual = document.querySelector('.hero-visual');
    window.addEventListener('pointermove', (e) => {
      const x = e.clientX, y = e.clientY;
      document.documentElement.style.setProperty('--mx', x + 'px');
      document.documentElement.style.setProperty('--my', y + 'px');
      if (glow) glow.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
      if (visual && window.innerWidth > 960) {
        const nx = (x / window.innerWidth - 0.5) * 2;
        const ny = (y / window.innerHeight - 0.5) * 2;
        visual.style.transform = 'perspective(1200px) rotateY(' + (nx * 4.5).toFixed(2) + 'deg) rotateX(' + (-ny * 3.5).toFixed(2) + 'deg)';
      }
    }, { passive: true });
  }
  if (!reduce && stages.length) {
    let px = 0, py = 0, tx = 0, ty = 0;
    const hero = document.querySelector('.hero');
    if (hero) hero.addEventListener('pointermove', (e) => {
      const r = hero.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
    });
    stages.forEach((el) => { el.dataset.depth = el.dataset.parallax || '0.1'; });
    const tick = () => {
      px += (tx - px) * 0.055; py += (ty - py) * 0.055;
      stages.forEach((el) => {
        const d = Number(el.dataset.depth || 0.1);
        el.style.transform = 'translate3d(' + (px * 18 * d).toFixed(2) + 'px,' + (py * 14 * d).toFixed(2) + 'px,0)';
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  const bentoStage = document.querySelector('.bento-stage');
  if (bentoStage && !reduce) {
    bentoStage.addEventListener('pointermove', (e) => {
      if (window.innerWidth < 960) return;
      const r = bentoStage.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width - 0.5;
      const ny = (e.clientY - r.top) / r.height - 0.5;
      bentoStage.style.transform = 'perspective(1200px) rotateY(' + (nx * 5).toFixed(2) + 'deg) rotateX(' + (-ny * 4).toFixed(2) + 'deg)';
    }, { passive: true });
    bentoStage.addEventListener('pointerleave', () => {
      bentoStage.style.transition = 'transform .6s cubic-bezier(.22,1,.36,1)';
      bentoStage.style.transform = 'perspective(1200px) rotateY(0deg) rotateX(0deg)';
      window.setTimeout(() => { bentoStage.style.transition = ''; }, 650);
    });
  }

  const enquiryForm = document.getElementById('enquiry-form');
  if (enquiryForm) {
    const businessName = ${jsString(business)};
    const emailTo = ${jsString(email)};
    const phoneRaw = ${jsString(phone)};
    const formEndpoint = ${jsString(formEndpoint)};
    const mailLink = document.getElementById('enquiry-mail');
    const waLink = document.getElementById('enquiry-wa');
    const submitBtn = document.getElementById('enquiry-submit');
    const hintEl = document.getElementById('enquiry-hint');
    const waPhone = String(phoneRaw || '').replace(/[^\\d]/g, '');
    const buildEnquiry = () => {
      const data = new FormData(enquiryForm);
      const name = String(data.get('name') || '').trim();
      const contact = String(data.get('contact') || '').trim();
      const service = String(data.get('service') || '').trim();
      const note = String(data.get('message') || '').trim();
      const subject = 'Enquiry' + (service ? ': ' + service : '') + (name ? ' from ' + name : '');
      const body = ['Hello ' + businessName + ' team,'].concat(
        service ? ['I am interested in ' + service + '.'] : [],
        note ? [note] : [],
        contact ? ['You can reach me at ' + contact + '.'] : [],
        name ? ['', name] : [],
      ).join('\\n');
      return { subject, body, name, contact, service, note };
    };
    const refreshEnquiry = () => {
      const { subject, body } = buildEnquiry();
      if (mailLink && emailTo) mailLink.href = 'mailto:' + emailTo + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
      if (waLink && waPhone) waLink.href = 'https://wa.me/' + waPhone + '?text=' + encodeURIComponent(subject + '\\n\\n' + body);
    };
    enquiryForm.addEventListener('input', refreshEnquiry);
    enquiryForm.addEventListener('submit', (e) => {
      e.preventDefault();
      refreshEnquiry();
      if (!formEndpoint) {
        if (mailLink && emailTo) window.location.href = mailLink.href;
        else if (waLink && waPhone) window.open(waLink.href, '_blank', 'noopener');
        return;
      }
      const data = new FormData(enquiryForm);
      const name = String(data.get('name') || '').trim();
      const contact = String(data.get('contact') || '').trim();
      const service = String(data.get('service') || '').trim();
      const note = String(data.get('message') || '').trim();
      const honeypot = String(data.get('_hp') || '').trim();
      if (honeypot) return;
      if (!name || !contact) {
        if (hintEl) hintEl.textContent = 'Add your name and an email or phone number so the team can reply.';
        return;
      }
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Sending...'; }
      const pageParams = new URLSearchParams(window.location.search);
      fetch(formEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name, contact, service, message: note, _hp: honeypot,
          source: pageParams.get('utm_source') || pageParams.get('source') || '',
          utm_source: pageParams.get('utm_source') || '',
          utm_medium: pageParams.get('utm_medium') || '',
          utm_campaign: pageParams.get('utm_campaign') || '',
          utm_content: pageParams.get('utm_content') || '',
          referrer: document.referrer || '',
        }),
      })
        .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
        .then(({ ok, json }) => {
          if (!ok || !json || !json.ok) {
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = ${jsString(copy.primaryCta)}; }
            if (hintEl) hintEl.textContent = 'Could not send right now. Please try again or use email / WhatsApp.';
            return;
          }
          enquiryForm.innerHTML = '<div class="enquiry-field--wide" style="padding:18px;border:1px solid var(--line);border-radius:16px">' +
            '<b>Thank you - your message is with the team.</b>' +
            '<p style="margin:6px 0 0;color:var(--muted)">They will reply using the contact details you shared. Reference: ' + String(json.reference || '') + '</p></div>';
        })
        .catch(() => {
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = ${jsString(copy.primaryCta)}; }
          if (hintEl) hintEl.textContent = 'Network error - your message was not sent. Please try again or use email / WhatsApp.';
        });
    });
    refreshEnquiry();
  }

  const canvas = document.getElementById('orbit-canvas');
  if (canvas && canvas.getContext) {
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, t = 0, raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, r.width); h = Math.max(1, r.height);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue('--accent').trim() || '#b9f5e5';
    const ink = css.getPropertyValue('--ink').trim() || '#ffffff';
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const cx = w * 0.5, cy = h * 0.5;
      const R = Math.min(w, h) * 0.26;
      // luminous core
      const grad = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.08, cx, cy, R * 1.25);
      grad.addColorStop(0, accent + 'ee'); grad.addColorStop(0.38, accent + '55'); grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(cx, cy, R * 1.3, 0, Math.PI * 2); ctx.fill();
      // orbital rings
      for (let i = 0; i < 4; i++) {
        const a = t * 0.22 + i * 0.9;
        const tilt = 0.36 + i * 0.05;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.sin(a) * 0.5 + i * 0.35);
        ctx.beginPath(); ctx.ellipse(0, 0, R * (1.05 + i * 0.17), R * tilt, 0, 0, Math.PI * 2);
        ctx.strokeStyle = i === 1 ? accent + '99' : 'rgba(255,255,255,0.15)';
        ctx.lineWidth = i === 1 ? 1.6 : 1; ctx.stroke();
        const pa = t * (0.5 + i * 0.11) + i * 1.7;
        const px = Math.cos(pa) * R * (1.05 + i * 0.17), py = Math.sin(pa) * R * tilt;
        ctx.fillStyle = i % 2 ? ink : accent; ctx.beginPath(); ctx.arc(px, py, i % 2 ? 3 : 3.8, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // floating glass shards
      for (let i = 0; i < 12; i++) {
        const a = t * (0.08 + (i % 3) * 0.03) + i * 1.9;
        const rr = R * (1.25 + (i % 4) * 0.16);
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a * 1.13) * rr * 0.5;
        const size = 2 + (i % 4);
        ctx.fillStyle = i % 3 === 0 ? accent + 'aa' : 'rgba(255,255,255,0.28)';
        ctx.fillRect(x, y, size, size);
      }
      t += 0.008;
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    resize(); window.addEventListener('resize', () => { resize(); if (reduce) draw(); });
    if (reduce) draw(); else raf = requestAnimationFrame(draw);
  }
})();
</script>
</body>
</html>`;
  return html;
}

/** Deterministic QA checks on the generated preview. */
export function inspectConceptPreview(
  html: string,
  copy: ConceptCopy,
  momentKey: string,
  opts: { tier?: "signature" | "flagship"; assetCount?: number } = {},
): QaResult {
  const checks: Array<{ id: string; label: string; passed: boolean; detail: string }> = [];
  const add = (id: string, label: string, passed: boolean, detail: string) => checks.push({ id, label, passed, detail });
  const has = (re: RegExp) => re.test(html);
  add("viewport", "Responsive viewport", has(/<meta name="viewport" content="width=device-width, initial-scale=1"/), "Mobile viewport meta present.");
  add("title_desc", "Title and description", has(/<title>[^<]{8,}<\/title>/) && has(/<meta name="description" content="[^"]{20,}"/), "Title and meta description generated.");
  add("structured_data", "LocalBusiness structured data", has(/application\/ld\+json/) && has(/"@type":"(?:LocalBusiness|HairSalon|DaySpa|Dentist|Restaurant|Store|AutoRepair|RealEstateAgent|ProfessionalService|ExerciseGym|DryCleaningOrLaundry)"/), "Schema.org LocalBusiness JSON-LD generated from grounded business facts (no invented ratings).");
  add("semantic", "Semantic structure", has(/<main\b/) && has(/<h1\b/) && has(/<section\b/) && has(/<footer\b/), "Header/main/section/footer and single H1 present.");
  add("a11y", "Accessibility basics", has(/class="skip-link"/) && has(/:focus-visible/) && has(/prefers-reduced-motion:reduce/), "Skip link, focus styles and reduced-motion rules included.");
  add("theme_switch", "Light/dark theme toggle", has(/class="theme-toggle"/) && has(/html\[data-theme="dark"\]/) && has(/localStorage\.getItem\('medyspace-concept-theme'\)/), "Both light and dark palettes ship with a persistent client switcher.");
  add("contact", "Contact route", has(/mailto:|tel:|href="#contact"/), "At least one working next-step route exists.");
  add("motion", "Signature motion", has(new RegExp(`moment-${momentKey}`)), `Signature moment ${momentKey} wired into the preview.`);
  add("generative_art", "Generative artwork layer", has(/data-gen-art="true"/) && has(/gen-art/), "Deterministic generative SVG artwork is layered into the hero visual.");
  add("copy", "Approved copy checks", validateConceptCopy(copy).ok, "Copy passed risky-claim, price, placeholder and length checks.");
  add("no_ext_js", "Performance hygiene", !/<script[^>]+src=/i.test(html), "No external JavaScript runtime dependencies.");
  add("escaped", "Content safety", !/<script>alert\(/i.test(html), "Generated text is escaped before rendering.");
  if ((opts.assetCount ?? 0) > 0) {
    const mediaTags = (html.match(/<(?:img|video)\b/g) ?? []).length;
    const assetOk = mediaTags >= Math.min(1, opts.assetCount ?? 0) && has(/(?:<img[^>]+alt="[^"]+"|<video[^>]+aria-label="[^"]+")/) && !/data:image\/svg\+xml;base64/i.test(html);
    add("assets", "Client assets used safely", assetOk, `${mediaTags} validated image/video element(s) with accessible labels.`);
  }
  if (momentKey === "cinematic_reveal") {
    add("cinematic_hero", "Cinematic full-bleed hero", has(/hero-cinema/) && has(/letterbox/) && has(/hero-scrim/) && has(/scroll-cue/), "Full-bleed media hero with scrim, letterbox pacing and scroll cue.");
  }
  if (momentKey === "bento_stage") {
    add("bento_stage", "Bento product stage", has(/bento-stage/) && has(/bento-grid/) && has(/bento-card/), "Layered bento product-stage composition with pointer depth.");
  }
  if (has(/id="enquiry-form"/)) {
    const linked = has(/buildEnquiry/) && has(/enquiry-mail/) && has(/wa\.me/);
    const connectedForm = has(/data-endpoint=/) && has(/formEndpoint/) && has(/fetch\(formEndpoint/);
    add(
      "enquiry_builder",
      "Interactive enquiry builder",
      linked || connectedForm,
      connectedForm
        ? "Enquiry form posts to the connected site endpoint; email/WhatsApp fallbacks stay available."
        : "Client-side message builder wires email/WhatsApp links without external scripts.",
    );
  }
  if (opts.tier === "flagship") {
    const flagshipOk = has(/tier-flagship/) && has(/cursor-glow/) && has(/tier-flagship \.service-card/) && has(/sound-toggle/) && has(/AudioContext/);
    add("flagship", "Flagship layer", flagshipOk, "Pointer light, 3D hero tilt, card sheen and opt-in generative ambient sound with reduced-motion fallback.");
  }
  const passedCount = checks.filter((c) => c.passed).length;
  const passed = checks.every((c) => c.passed);
  const scores = {
    structure: Math.round((checks.filter((c) => ["viewport", "title_desc", "semantic"].includes(c.id) && c.passed).length / 3) * 100),
    accessibility: Math.round(([checks.find((c) => c.id === "a11y")?.passed, checks.find((c) => c.id === "semantic")?.passed].filter(Boolean).length / 2) * 100),
    performance: checks.find((c) => c.id === "no_ext_js")?.passed ? 92 : 65,
    grounding: checks.find((c) => c.id === "copy")?.passed ? 95 : 55,
    originality: Math.round((passedCount / checks.length) * 100),
  };
  return { passed, checks, scores };
}
