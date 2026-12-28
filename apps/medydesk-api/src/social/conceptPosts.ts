/**
 * Turn an approved Concept Studio project into grounded launch posts.
 *
 * Deterministic and free: every sentence comes from the concept's own copy,
 * owner-supplied highlights and contact details. The owner can polish any
 * draft with the model or edit it before approval.
 */
import type { SocialPlatform } from "./draft.js";

export interface ConceptLaunchSource {
  business: string;
  category?: string | null;
  city?: string | null;
  copy: {
    eyebrow?: string;
    headline?: string;
    headlineAccent?: string;
    subheadline?: string;
    primaryCta?: string;
    statementTitle?: string;
    statementBody?: string;
    services?: Array<{ title?: string; body?: string }>;
    closingTitle?: string;
    closingBody?: string;
  };
  brief?: {
    email?: string | null;
    phone?: string | null;
    website?: string | null;
    highlights?: unknown;
    services?: unknown;
    notes?: string | null;
  };
}

function clean(value: unknown, max = 600): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function launchHighlights(raw: unknown): Array<{ value: string; label: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ value: string; label: string }> = [];
  for (const item of raw.slice(0, 6)) {
    if (typeof item === "string") {
      const parts = item.split("|").map((p) => p.trim());
      if (parts[0]) out.push({ value: parts[0].slice(0, 40), label: (parts[1] || "").slice(0, 80) });
    } else if (item && typeof item === "object") {
      const row = item as Record<string, unknown>;
      const value = clean(row.value, 40);
      const label = clean(row.label, 80);
      if (value || label) out.push({ value, label });
    }
  }
  return out.filter((h) => h.value || h.label);
}

function contactLine(source: ConceptLaunchSource): string {
  const brief = source.brief ?? {};
  const parts: string[] = [];
  if (clean(brief.website)) parts.push(clean(brief.website));
  if (clean(brief.phone)) parts.push(clean(brief.phone));
  if (clean(brief.email)) parts.push(clean(brief.email));
  return parts.join(" · ");
}

function serviceList(source: ConceptLaunchSource): string[] {
  const fromCopy = (source.copy.services ?? []).map((s) => clean(s.title, 90)).filter(Boolean);
  if (fromCopy.length) return fromCopy.slice(0, 5);
  const briefServices = source.brief?.services;
  if (Array.isArray(briefServices)) {
    return briefServices.map((s) => clean(s, 90)).filter(Boolean).slice(0, 5);
  }
  if (typeof briefServices === "string") {
    return briefServices.split(/[,\n;]/).map((s) => s.trim()).filter(Boolean).slice(0, 5);
  }
  return [];
}

/** Every platform's deterministic launch draft for one concept. */
export function conceptLaunchPosts(source: ConceptLaunchSource): Record<SocialPlatform, string> {
  const business = clean(source.business, 140) || "Our business";
  const city = clean(source.city, 80);
  const copy = source.copy;
  const headline = `${clean(copy.headline, 120)} ${clean(copy.headlineAccent, 80)}`.trim();
  const sub = clean(copy.subheadline, 300);
  const services = serviceList(source);
  const highlights = launchHighlights(source.brief?.highlights);
  const cta = clean(copy.primaryCta, 80) || "Get in touch";
  const contact = contactLine(source);
  const proof = highlights.map((h) => `${h.value}${h.label ? ` ${h.label}` : ""}`.trim()).slice(0, 3);
  const location = city ? ` in ${city}` : "";

  const igLines: string[] = [
    `${headline || business}${headline && !headline.includes(business) ? ` — ${business}` : ""}`,
    sub,
    "",
    ...(services.length ? [services.map((s) => `• ${s}`).join("\n"), ""] : []),
    ...(proof.length ? [`${proof.join("\n")}`, ""] : []),
    `${cta}${contact ? ` — ${contact}` : ""}`,
  ];

  const fbLines: string[] = [
    `${business}${location} — ${headline || "built around what you need"}.`,
    "",
    sub,
    ...(services.length ? ["", "What we help with:", ...services.map((s) => `— ${s}`)] : []),
    ...(proof.length ? ["", ...proof] : []),
    "",
    `${cta}${contact ? ` at ${contact}` : ""}.`,
  ];

  const threads = [
    headline || business,
    sub,
    services.length ? `Ask us about: ${services.slice(0, 3).join(", ")}.` : "",
    contact ? `${cta}: ${contact}` : cta,
  ].filter(Boolean).join("\n\n").slice(0, 800);

  const shotIdeas = [
    "opening shot of the space or sign",
    services[0] ? `close-up of ${services[0]}` : "close-up of the work",
    "a calm wide shot of the finished result",
    "owner speaking the headline to camera",
  ];
  const tiktok = [
    `HOOK: ${headline || `${business}${location}`}`,
    `CAPTION: ${sub} ${services.length ? `Services include ${services.slice(0, 3).join(", ")}.` : ""} ${cta}${contact ? `: ${contact}` : ""}`.replace(/\s+/g, " ").trim(),
    `SHOTS: ${shotIdeas.join(" | ")}`,
  ].join("\n");

  return {
    instagram: igLines.filter((line, i, arr) => !(line === "" && arr[i - 1] === "")).join("\n").trim().slice(0, 2200),
    facebook: fbLines.filter((line, i, arr) => !(line === "" && arr[i - 1] === "")).join("\n").trim().slice(0, 2200),
    threads: threads.slice(0, 500),
    tiktok: tiktok.slice(0, 2000),
  };
}
