/**
 * Free local offer-card designer. Builds an SVG overlay (scrim, badge,
 * headline, subline, CTA) that @app/ai-runtime composites over a real photo
 * with sharp. No model key needed, deterministic output, owner-supplied text
 * only (no invented offers or claims).
 */
export interface OfferCardFormat {
  key: "square" | "portrait" | "story" | "landscape";
  label: string;
  width: number;
  height: number;
}

export const OFFER_CARD_FORMATS: OfferCardFormat[] = [
  { key: "square", label: "Square 1:1", width: 1080, height: 1080 },
  { key: "portrait", label: "Portrait 4:5", width: 1080, height: 1350 },
  { key: "story", label: "Story 9:16", width: 1080, height: 1920 },
  { key: "landscape", label: "Landscape 1.91:1", width: 1200, height: 628 },
];

export type OfferTheme = "cobalt" | "copper" | "noir";

export const OFFER_THEMES: Record<OfferTheme, { label: string; accent: string; accentInk: string }> = {
  cobalt: { label: "Cobalt", accent: "#1f4fd8", accentInk: "#ffffff" },
  copper: { label: "Copper", accent: "#b4632d", accentInk: "#ffffff" },
  noir: { label: "Noir", accent: "#101828", accentInk: "#f5f7ff" },
};

export interface OfferCardInput {
  formatKey: string;
  theme?: string;
  headline: string;
  subline?: string;
  offer?: string;
  badge?: string;
  cta?: string;
}

export function escapeXml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = String(text ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars || !current) {
      current = next;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function fitLines(text: string, maxChars: number, maxLines: number): string[] {
  let lines = wrapText(text, maxChars, maxLines);
  if (lines.length === maxLines) {
    const words = String(text ?? "").trim().split(/\s+/);
    const used = lines.join(" ").split(/\s+/).length;
    if (used < words.length) {
      const last = lines[maxLines - 1]!;
      lines[maxLines - 1] = `${last.replace(/[.,;:!?-]+$/, "").slice(0, Math.max(1, maxChars - 1))}…`;
    }
  }
  return lines;
}

export function getOfferFormat(key: string): OfferCardFormat {
  return OFFER_CARD_FORMATS.find((format) => format.key === key) ?? OFFER_CARD_FORMATS[0]!;
}

export function buildOfferCardSvg(input: OfferCardInput): string {
  const format = getOfferFormat(input.formatKey);
  const { width, height } = format;
  const theme = OFFER_THEMES[(input.theme as OfferTheme) ?? "cobalt"] ?? OFFER_THEMES.cobalt;
  const pad = Math.round(width * 0.06);
  const compact = width > height;
  const headlineSize = Math.round((compact ? height * 0.135 : width * 0.088));
  const headlineLines = fitLines(input.headline.trim(), compact ? 26 : 18, compact ? 2 : 3);
  const sublineLines = fitLines(input.subline?.trim() ?? "", compact ? 46 : 34, compact ? 2 : 2);
  const sublineSize = Math.round(headlineSize * 0.32);
  const headlineTop = height - pad - Math.round(height * 0.055) - headlineLines.length * Math.round(headlineSize * 1.03) - sublineLines.length * Math.round(sublineSize * 1.35) - 26;
  const headlineStart = Math.max(Math.round(height * 0.28), headlineTop);
  const headlineTspans = headlineLines
    .map((line, index) => `<tspan x="${pad}" dy="${index === 0 ? 0 : Math.round(headlineSize * 1.03)}">${escapeXml(line)}</tspan>`)
    .join("");
  const sublineStart = headlineStart + headlineLines.length * Math.round(headlineSize * 1.03) + Math.round(sublineSize * 0.7);
  const sublineTspans = sublineLines
    .map((line, index) => `<tspan x="${pad}" dy="${index === 0 ? 0 : Math.round(sublineSize * 1.35)}">${escapeXml(line)}</tspan>`)
    .join("");
  const badge = (input.offer || input.badge || "").trim();
  const badgeText = escapeXml(badge.slice(0, 42));
  const badgeSize = Math.round(Math.max(26, Math.min(44, width * 0.032)));
  const badgeWidth = Math.min(width - pad * 2, badge ? Math.round(badgeText.length * badgeSize * 0.62 + badgeSize * 1.5) : 0);
  const badgeHeight = Math.round(badgeSize * 2.05);
  const badgeTop = pad;
  const badgeX = width - pad - badgeWidth;
  const cta = (input.cta ?? "").trim().slice(0, 42);
  const ctaSize = Math.round(Math.max(24, headlineSize * 0.34));
  const ctaWidth = cta ? Math.min(width - pad * 2, Math.round(cta.length * ctaSize * 0.6 + ctaSize * 1.9)) : 0;
  const ctaHeight = Math.round(ctaSize * 2.1);
  const ctaTop = height - pad - ctaHeight;
  const bg = theme.accent;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#05070c" stop-opacity="0.10"/>
      <stop offset="42%" stop-color="#05070c" stop-opacity="0.34"/>
      <stop offset="78%" stop-color="#05070c" stop-opacity="0.78"/>
      <stop offset="100%" stop-color="#05070c" stop-opacity="0.93"/>
    </linearGradient>
    <linearGradient id="topShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#05070c" stop-opacity="0.48"/>
      <stop offset="100%" stop-color="#05070c" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#scrim)"/>
  <rect width="${width}" height="${Math.round(height * 0.22)}" fill="url(#topShade)"/>
  ${badge ? `<g><rect x="${badgeX}" y="${badgeTop}" width="${badgeWidth}" height="${badgeHeight}" rx="${Math.round(badgeHeight / 2)}" fill="${bg}"/><text x="${badgeX + badgeWidth / 2}" y="${badgeTop + badgeHeight / 2 + badgeSize * 0.34}" text-anchor="middle" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="${badgeSize}" font-weight="700" fill="${theme.accentInk}">${badgeText}</text></g>` : ""}
  <text x="${pad}" y="${headlineStart}" font-family="Segoe UI, Georgia, Arial, sans-serif" font-size="${headlineSize}" font-weight="700" fill="#ffffff" letter-spacing="-1.5">${headlineTspans}</text>
  ${sublineLines.length ? `<text x="${pad}" y="${sublineStart}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="${sublineSize}" font-weight="500" fill="#eef2ff" opacity="0.92">${sublineTspans}</text>` : ""}
  ${cta ? `<g><rect x="${pad}" y="${ctaTop}" width="${ctaWidth}" height="${ctaHeight}" rx="${Math.round(ctaHeight / 2)}" fill="${bg}"/><text x="${pad + ctaWidth / 2}" y="${ctaTop + ctaHeight / 2 + ctaSize * 0.34}" text-anchor="middle" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="${ctaSize}" font-weight="700" fill="${theme.accentInk}">${escapeXml(cta)}</text></g>` : ""}
</svg>`;
}
