/**
 * Unified Business Truth - the kernel of the Growth OS.
 *
 * One canonical record of who the business is, how to reach it, its voice,
 * services, hours, audience, proof and offers. It is stored in
 * Workspace.policyJson.businessTruth and mirrored into WorkspaceProfile
 * (Brand) and policy.local (Front Desk) so every existing feature - concepts,
 * copy prompts, media generation, social replies, booking pages, arrival
 * pages and outreach - works from the same facts.
 */
import type { PrismaClient } from "@prisma/client";
import { saveProfile, type BusinessProfile } from "../agents/profile.js";
import {
  DAY_KEYS,
  defaultHours,
  defaultLocalConfig,
  normaliseLocalConfig,
  type DayHours,
  type DayKey,
  type LocalConfig,
  type LocalFaq,
  type LocalService,
} from "../local/booking.js";
import { asJsonObject, cleanText, cleanStringList, updateWorkspacePolicy, type Json } from "../workspaceState.js";
import { loadProfile } from "../agents/profile.js";

export interface BusinessTruthService {
  id: string;
  name: string;
  description: string;
  price: string;
  durationMinutes: number;
  kind: "service" | "meeting";
  active: boolean;
  cycleDays: number | null;
  depositPct: number | null;
}

export interface BusinessTruth {
  companyName: string;
  tagline: string;
  description: string;
  category: string;
  website: string;
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  mapUrl: string;
  bookingUrl: string;
  reviewLink: string;
  currency: string;
  hours: Record<DayKey, DayHours>;
  services: BusinessTruthService[];
  faq: LocalFaq[];
  whatWeSell: string[];
  valueProps: string[];
  offers: string[];
  proof: string[];
  highlights: string[];
  targetCustomers: string[];
  tone: string[];
  bannedClaims: string[];
  signature: string;
  senderEmail: string;
  updatedAt: string;
}

function asObj(value: unknown): Json {
  return asJsonObject(value);
}

function hoursFrom(raw: unknown, fallback: Record<DayKey, DayHours>): Record<DayKey, DayHours> {
  const row = asObj(raw);
  const out = { ...fallback };
  for (const day of DAY_KEYS) {
    const entry = asObj(row[day]);
    if (!Object.keys(entry).length) continue;
    const base = fallback[day] ?? { open: "09:00", close: "17:00", closed: true };
    const open = cleanText(entry.open, 5);
    const close = cleanText(entry.close, 5);
    out[day] = {
      open: /^\d{2}:\d{2}$/.test(open) ? open : base.open,
      close: /^\d{2}:\d{2}$/.test(close) ? close : base.close,
      closed: typeof entry.closed === "boolean" ? entry.closed : base.closed,
    };
  }
  return out;
}

function serviceOf(raw: unknown, index: number): BusinessTruthService | null {
  const row = asObj(raw);
  const name = cleanText(row.name, 120);
  if (!name) return null;
  const duration = Math.round(Number(row.durationMinutes));
  const cycle = row.cycleDays === null || row.cycleDays === "" || row.cycleDays === undefined ? null : Math.max(1, Math.min(730, Math.round(Number(row.cycleDays) || 30)));
  const deposit = row.depositPct === null || row.depositPct === "" || row.depositPct === undefined ? null : Math.max(0, Math.min(100, Math.round(Number(row.depositPct) || 0)));
  return {
    id: cleanText(row.id, 80) || `svc_truth_${index + 1}`,
    name,
    description: cleanText(row.description, 400),
    price: cleanText(row.price, 60),
    durationMinutes: Number.isFinite(duration) ? Math.max(10, Math.min(720, duration)) : 30,
    kind: row.kind === "meeting" ? "meeting" : "service",
    active: row.active !== false,
    cycleDays: cycle,
    depositPct: deposit,
  };
}

function faqOf(raw: unknown, index: number): LocalFaq | null {
  const row = asObj(raw);
  const q = cleanText(row.q, 200);
  if (!q) return null;
  return { id: cleanText(row.id, 80) || `faq_truth_${index + 1}`, q, a: cleanText(row.a, 1000) };
}

export function serviceFromLocal(service: LocalService): BusinessTruthService {
  return {
    id: service.id,
    name: service.name,
    description: service.description,
    price: service.price,
    durationMinutes: service.durationMinutes,
    kind: service.kind,
    active: service.active,
    cycleDays: service.cycleDays,
    depositPct: service.depositPct,
  };
}

export function localServicesFromTruth(services: BusinessTruthService[], existing: LocalService[] = []): LocalService[] {
  const byId = new Map(existing.map((service) => [service.id, service]));
  return services.slice(0, 40).map((service, index) => ({
    id: service.id || byId.get(service.id)?.id || `svc_${index + 1}`,
    name: service.name,
    description: service.description,
    price: service.price,
    durationMinutes: service.durationMinutes,
    kind: service.kind,
    active: service.active,
    cycleDays: service.cycleDays,
    depositPct: service.depositPct,
  }));
}

export function deriveBusinessTruth(input: {
  profile: BusinessProfile | null;
  local: LocalConfig | null;
  existing?: unknown;
}): BusinessTruth {
  const profile = input.profile;
  const local = input.local;
  const existing = asObj(input.existing);
  const baseServices = (local?.services ?? []).map(serviceFromLocal);
  const truth: BusinessTruth = {
    companyName: cleanText(local?.displayName, 140) || cleanText(profile?.companyName, 140) || "Your business",
    tagline: cleanText(local?.tagline, 240) || "",
    description: cleanText(local?.about, 1200) || cleanText(profile?.description, 1200) || "",
    category: cleanText(local?.category, 100) || "",
    website: cleanText(profile?.website, 300) || "",
    email: cleanText(local?.email, 160) || "",
    phone: cleanText(local?.phone, 60) || "",
    whatsapp: cleanText(local?.whatsapp, 60) || "",
    address: cleanText(local?.address, 240) || "",
    mapUrl: cleanText(local?.mapUrl, 400) || "",
    bookingUrl: cleanText(profile?.bookingLink, 400) || "",
    reviewLink: cleanText(local?.reviewLink, 400) || "",
    currency: cleanText(local?.currency, 8) || "KES",
    hours: local?.hours ? hoursFrom(local.hours, defaultHours()) : defaultHours(),
    services: baseServices,
    faq: local?.faq ?? [],
    whatWeSell: profile?.whatWeSell ?? [],
    valueProps: profile?.valueProps ?? [],
    offers: profile?.offers ?? [],
    proof: profile?.proof ?? [],
    highlights: [],
    targetCustomers: profile?.targetCustomers ?? [],
    tone: profile?.tone ?? [],
    bannedClaims: profile?.bannedClaims ?? [],
    signature: profile?.signature ?? "",
    senderEmail: profile?.senderEmail ?? "",
    updatedAt: new Date().toISOString(),
  };
  if (!Object.keys(existing).length) return truth;
  // Existing truth is canonical; only fill missing fields from derived sources.
  const has = (key: string) => Object.prototype.hasOwnProperty.call(existing, key);
  const textOr = (key: keyof BusinessTruth, fallback: string) => {
    if (!has(key)) return fallback;
    const value = existing[key];
    return typeof value === "string" ? value.slice(0, 2000) : fallback;
  };
  const listOr = (key: keyof BusinessTruth, fallback: string[]) => (has(key) ? cleanStringList(existing[key], 24, 300) : fallback);
  const rawServices = Array.isArray(existing.services) ? existing.services.map(serviceOf).filter((s): s is BusinessTruthService => Boolean(s)).slice(0, 40) : truth.services;
  const rawFaq = Array.isArray(existing.faq) ? existing.faq.map(faqOf).filter((f): f is LocalFaq => Boolean(f)).slice(0, 40) : truth.faq;
  return {
    companyName: textOr("companyName", truth.companyName) || truth.companyName,
    tagline: textOr("tagline", truth.tagline),
    description: textOr("description", truth.description),
    category: textOr("category", truth.category),
    website: textOr("website", truth.website),
    email: textOr("email", truth.email),
    phone: textOr("phone", truth.phone),
    whatsapp: textOr("whatsapp", truth.whatsapp),
    address: textOr("address", truth.address),
    mapUrl: textOr("mapUrl", truth.mapUrl),
    bookingUrl: textOr("bookingUrl", truth.bookingUrl),
    reviewLink: textOr("reviewLink", truth.reviewLink),
    currency: textOr("currency", truth.currency) || "KES",
    hours: has("hours") ? hoursFrom(existing.hours, truth.hours) : truth.hours,
    services: rawServices,
    faq: rawFaq,
    whatWeSell: listOr("whatWeSell", truth.whatWeSell),
    valueProps: listOr("valueProps", truth.valueProps),
    offers: listOr("offers", truth.offers),
    proof: listOr("proof", truth.proof),
    highlights: listOr("highlights", truth.highlights),
    targetCustomers: listOr("targetCustomers", truth.targetCustomers),
    tone: listOr("tone", truth.tone),
    bannedClaims: listOr("bannedClaims", truth.bannedClaims),
    signature: textOr("signature", truth.signature),
    senderEmail: textOr("senderEmail", truth.senderEmail),
    updatedAt: cleanText(existing.updatedAt, 40) || truth.updatedAt,
  };
}

function localConfigFromPolicy(policy: Json): LocalConfig {
  const base = defaultLocalConfig();
  return normaliseLocalConfig(policy.local, base);
}

export async function loadBusinessTruth(db: PrismaClient, workspaceId: string): Promise<BusinessTruth> {
  const [workspace, profile] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true, name: true } }).catch(() => null),
    loadProfile(db, workspaceId).catch(() => null),
  ]);
  const policy = asObj(workspace?.policyJson);
  const local = Object.keys(asObj(policy.local)).length ? localConfigFromPolicy(policy) : null;
  const profileOrWorkspace = profile ?? null;
  const derived = deriveBusinessTruth({
    profile: profileOrWorkspace ? { ...profileOrWorkspace, companyName: profileOrWorkspace.companyName || workspace?.name || "Your business" } : null,
    local,
    existing: policy.businessTruth,
  });
  if (derived.companyName === "Your business" && workspace?.name) derived.companyName = workspace.name;
  return derived;
}

/** Save unified truth and mirror into Brand profile + Front Desk config. */
export async function saveBusinessTruth(db: PrismaClient, workspaceId: string, patch: unknown, actorId?: string): Promise<BusinessTruth> {
  const current = await loadBusinessTruth(db, workspaceId);
  const row = asObj(patch);
  const merged = deriveBusinessTruth({
    profile: null,
    local: null,
    existing: {
      ...current,
      ...Object.fromEntries(Object.entries(row).filter(([key]) => [
        "companyName", "tagline", "description", "category", "website", "email", "phone", "whatsapp", "address",
        "mapUrl", "bookingUrl", "reviewLink", "currency", "hours", "services", "faq", "whatWeSell", "valueProps",
        "offers", "proof", "highlights", "targetCustomers", "tone", "bannedClaims", "signature", "senderEmail",
      ].includes(key))),
      updatedAt: new Date().toISOString(),
    },
  });
  // Normalise lists/services from the patch.
  const truth: BusinessTruth = {
    ...merged,
    companyName: cleanText(row.companyName, 140) || merged.companyName || "Your business",
    tagline: row.tagline !== undefined ? cleanText(row.tagline, 240) : merged.tagline,
    description: row.description !== undefined ? cleanText(row.description, 1200) : merged.description,
    category: row.category !== undefined ? cleanText(row.category, 100) : merged.category,
    website: row.website !== undefined ? cleanText(row.website, 300) : merged.website,
    email: row.email !== undefined ? cleanText(row.email, 160) : merged.email,
    phone: row.phone !== undefined ? cleanText(row.phone, 60) : merged.phone,
    whatsapp: row.whatsapp !== undefined ? cleanText(row.whatsapp, 60) : merged.whatsapp,
    address: row.address !== undefined ? cleanText(row.address, 240) : merged.address,
    mapUrl: row.mapUrl !== undefined ? cleanText(row.mapUrl, 400) : merged.mapUrl,
    bookingUrl: row.bookingUrl !== undefined ? cleanText(row.bookingUrl, 400) : merged.bookingUrl,
    reviewLink: row.reviewLink !== undefined ? cleanText(row.reviewLink, 400) : merged.reviewLink,
    currency: cleanText(row.currency, 8) || merged.currency || "KES",
    hours: row.hours !== undefined ? hoursFrom(row.hours, merged.hours) : merged.hours,
    services: Array.isArray(row.services) ? row.services.map(serviceOf).filter((s): s is BusinessTruthService => Boolean(s)).slice(0, 40) : merged.services,
    faq: Array.isArray(row.faq) ? row.faq.map(faqOf).filter((f): f is LocalFaq => Boolean(f)).slice(0, 40) : merged.faq,
    whatWeSell: row.whatWeSell !== undefined ? cleanStringList(row.whatWeSell, 24, 200) : merged.whatWeSell,
    valueProps: row.valueProps !== undefined ? cleanStringList(row.valueProps, 24, 200) : merged.valueProps,
    offers: row.offers !== undefined ? cleanStringList(row.offers, 24, 200) : merged.offers,
    proof: row.proof !== undefined ? cleanStringList(row.proof, 24, 200) : merged.proof,
    highlights: row.highlights !== undefined ? cleanStringList(row.highlights, 12, 160) : merged.highlights,
    targetCustomers: row.targetCustomers !== undefined ? cleanStringList(row.targetCustomers, 24, 160) : merged.targetCustomers,
    tone: row.tone !== undefined ? cleanStringList(row.tone, 12, 60) : merged.tone,
    bannedClaims: row.bannedClaims !== undefined ? cleanStringList(row.bannedClaims, 24, 180) : merged.bannedClaims,
    signature: row.signature !== undefined ? cleanText(row.signature, 600) : merged.signature,
    senderEmail: row.senderEmail !== undefined ? cleanText(row.senderEmail, 160) : merged.senderEmail,
    updatedAt: new Date().toISOString(),
  };

  // Sync existing Brand profile + facts.
  await saveProfile(db, workspaceId, {
    companyName: truth.companyName,
    website: truth.website,
    description: truth.description,
    whatWeSell: truth.whatWeSell,
    valueProps: truth.valueProps,
    offers: truth.offers,
    proof: truth.proof,
    bannedClaims: truth.bannedClaims,
    tone: truth.tone,
    signature: truth.signature,
    senderEmail: truth.senderEmail,
    bookingLink: truth.bookingUrl,
    targetCustomers: truth.targetCustomers,
  }).catch(() => null);

  // Sync existing Front Desk config (preserve booking token, timings, capacity...).
  // Persist truth + local inside the serialized policy queue so concurrent growth
  // events, notifications or visibility writes are never clobbered.
  await updateWorkspacePolicy(db, workspaceId, (policy) => {
    const currentLocal = localConfigFromPolicy(policy);
    const nextLocal = normaliseLocalConfig({
      ...currentLocal,
      displayName: truth.companyName,
      tagline: truth.tagline,
      about: truth.description,
      category: truth.category,
      phone: truth.phone,
      whatsapp: truth.whatsapp,
      email: truth.email,
      address: truth.address,
      mapUrl: truth.mapUrl,
      reviewLink: truth.reviewLink,
      currency: truth.currency,
      hours: truth.hours,
      services: localServicesFromTruth(truth.services, currentLocal.services),
      faq: truth.faq,
    }, currentLocal);
    return { policy: { ...policy, local: nextLocal, businessTruth: truth }, result: null };
  });
  return truth;
}

/** Called after Brand profile saves so the kernel stays in sync. */
export async function mergeTruthFromProfile(db: PrismaClient, workspaceId: string, profile: BusinessProfile): Promise<void> {
  await updateWorkspacePolicy(db, workspaceId, (policy) => {
    const existing = asObj(policy.businessTruth);
    if (!Object.keys(existing).length) return { policy, result: null }; // derive lazily until truth exists
    const current = deriveBusinessTruth({ profile: null, local: null, existing });
    const next: BusinessTruth = {
      ...current,
      companyName: cleanText(profile.companyName, 140) || current.companyName,
      description: profile.description ? cleanText(profile.description, 1200) : current.description,
      website: profile.website ? cleanText(profile.website, 300) : current.website,
      bookingUrl: profile.bookingLink ? cleanText(profile.bookingLink, 400) : current.bookingUrl,
      whatWeSell: profile.whatWeSell,
      valueProps: profile.valueProps,
      offers: profile.offers,
      proof: profile.proof,
      targetCustomers: profile.targetCustomers,
      tone: profile.tone,
      bannedClaims: profile.bannedClaims,
      signature: profile.signature,
      senderEmail: profile.senderEmail,
      updatedAt: new Date().toISOString(),
    };
    return { policy: { ...policy, businessTruth: next }, result: null };
  });
}

/** Called after Front Desk config saves so the kernel stays in sync. */
export async function mergeTruthFromLocal(db: PrismaClient, workspaceId: string, config: LocalConfig): Promise<void> {
  await updateWorkspacePolicy(db, workspaceId, (policy) => {
    const existing = asObj(policy.businessTruth);
    if (!Object.keys(existing).length) return { policy, result: null };
    const current = deriveBusinessTruth({ profile: null, local: null, existing });
    const next: BusinessTruth = {
      ...current,
      companyName: cleanText(config.displayName, 140) || current.companyName,
      tagline: cleanText(config.tagline, 240) || current.tagline,
      description: cleanText(config.about, 1200) || current.description,
      category: cleanText(config.category, 100) || current.category,
      phone: cleanText(config.phone, 60),
      whatsapp: cleanText(config.whatsapp, 60),
      email: cleanText(config.email, 160) || current.email,
      address: cleanText(config.address, 240) || current.address,
      mapUrl: cleanText(config.mapUrl, 400) || current.mapUrl,
      reviewLink: cleanText(config.reviewLink, 400) || current.reviewLink,
      currency: cleanText(config.currency, 8) || current.currency,
      hours: config.hours,
      services: config.services.map(serviceFromLocal),
      faq: config.faq,
      updatedAt: new Date().toISOString(),
    };
    return { policy: { ...policy, businessTruth: next }, result: null };
  });
}

const DAY_LABELS: Record<DayKey, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

export function truthHoursSummary(truth: Pick<BusinessTruth, "hours">): string {
  return DAY_KEYS.map((day) => {
    const entry = truth.hours[day];
    return `${DAY_LABELS[day]} ${!entry || entry.closed ? "Closed" : `${entry.open}-${entry.close}`}`;
  }).join(", ");
}

export function truthServiceOption(service: BusinessTruthService): LocalService {
  return {
    id: service.id,
    name: service.name,
    description: service.description,
    price: service.price,
    durationMinutes: service.durationMinutes,
    kind: service.kind,
    active: service.active,
    cycleDays: service.cycleDays,
    depositPct: service.depositPct,
  };
}
