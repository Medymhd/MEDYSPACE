/**
 * Lightweight contact-persona detection.
 *
 * Public evidence alone does not tell us whether the person reading email is a
 * business owner who wants plain language or a technical contact who expects
 * specifics. Inbound replies and notes give us the signal. Default is
 * non-technical (plain language); topical tech terms upgrade to mixed or
 * technical so messages can adapt without ever faking knowledge.
 */
export type PersonaType = "non_technical" | "mixed" | "technical";

export interface Persona {
  type: PersonaType;
  confidence: number;
  signals: string[];
  label: string;
}

const TECH_TERMS: Array<{ label: string; pattern: RegExp }> = [
  { label: "api", pattern: /\bapi\b/i },
  { label: "dns", pattern: /\bdns\b/i },
  { label: "ssl/tls", pattern: /\b(ssl|tls|certificate|https)\b/i },
  { label: "http", pattern: /\bhttp\b/i },
  { label: "html/css", pattern: /\b(html|css|javascript)\b/i },
  { label: "wordpress", pattern: /\bwordpress\b/i },
  { label: "shopify", pattern: /\bshopify\b/i },
  { label: "hosting", pattern: /\b(hosting|cpanel|server|vps|dns provider)\b/i },
  { label: "viewport/meta", pattern: /\b(viewport|meta tag|meta tags|h1|schema)\b/i },
  { label: "seo", pattern: /\bseo\b/i },
  { label: "cms", pattern: /\bcms\b/i },
  { label: "plugin", pattern: /\bplugin\b/i },
  { label: "domain registrar", pattern: /\b(registrar|rdap|whois)\b/i },
  { label: "email auth", pattern: /\b(spf|dmarc|dkim)\b/i },
  { label: "database/backend", pattern: /\b(database|backend|frontend|webhook|integration)\b/i },
  { label: "framework", pattern: /\b(react|laravel|php|python|node\.?js|next\.?js)\b/i },
  { label: "dev role", pattern: /\b(developer|dev team|engineer|cto|it manager|webmaster|sysadmin)\b/i },
];

const TECH_EMAIL_LOCAL = /^(dev|developer|it|tech|webmaster|admin\.web|support\.tech|sysadmin)[+._-]?/i;
const TECH_SOURCE = /\b(tech|developer|it\b|webmaster|software)\b/i;

export function personaLabel(type: PersonaType): string {
  if (type === "technical") return "Technical contact — specifics welcome";
  if (type === "mixed") return "Mixed — outcomes first, details available";
  return "Owner / operator — plain language";
}

export function detectPersona(input: { text?: string | null; email?: string | null; source?: string | null }): Persona {
  const text = String(input.text ?? "");
  const signals: string[] = [];
  const matched = new Set<string>();
  for (const term of TECH_TERMS) {
    if (term.pattern.test(text) && !matched.has(term.label)) {
      matched.add(term.label);
      signals.push(term.label);
    }
  }
  let score = matched.size;
  const email = String(input.email ?? "");
  if (email) {
    const local = email.split("@")[0] ?? "";
    if (TECH_EMAIL_LOCAL.test(local)) {
      score += 2;
      signals.push("technical email alias");
    }
  }
  if (input.source && TECH_SOURCE.test(String(input.source))) {
    score += 1;
    signals.push("technical source");
  }
  let type: PersonaType = "non_technical";
  let confidence = 0.55;
  if (score >= 3) {
    type = "technical";
    confidence = Math.min(0.95, 0.65 + score * 0.05);
  } else if (score >= 1) {
    type = "mixed";
    confidence = Math.min(0.8, 0.55 + score * 0.05);
  }
  return { type, confidence: Number(confidence.toFixed(2)), signals: signals.slice(0, 6), label: personaLabel(type) };
}

export function readPersona(raw: unknown): Persona | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  if (type !== "non_technical" && type !== "mixed" && type !== "technical") return null;
  return {
    type,
    confidence: typeof obj.confidence === "number" ? obj.confidence : 0.6,
    signals: Array.isArray(obj.signals) ? obj.signals.filter((s): s is string => typeof s === "string") : [],
    label: typeof obj.label === "string" && obj.label ? obj.label : personaLabel(type),
  };
}
