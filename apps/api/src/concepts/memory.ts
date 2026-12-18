/**
 * Concept project memory + similarity/differentiation.
 *
 * Retrieval happens before every concept: find nearby past projects, learn
 * from feedback/what worked, and force meaningful separation in art direction,
 * signature moment, composition and copy so each client feels custom.
 */
import {
  ART_DIRECTIONS,
  MOMENT_KEYS,
  SIGNATURE_MOMENTS,
  directionForCategory,
  isArtDirectionKey,
  isSignatureMomentKey,
} from "./designSystem.js";

export interface MemoryProject {
  id: string;
  business: string;
  category?: string | null;
  city?: string | null;
  artDirection: string;
  signatureMoment: string;
  tier?: string | null;
  status?: string | null;
  briefJson?: unknown;
  feedbackJson?: unknown;
}

export interface SimilarProject {
  id: string;
  business: string;
  category: string | null;
  city: string | null;
  artDirection: string;
  signatureMoment: string;
  tier: string | null;
  status: string | null;
  similarity: number;
  shared: string[];
  feedback: Record<string, unknown>;
}

export interface ConceptBriefLike {
  category?: string | null;
  city?: string | null;
  audience?: string[] | string | null;
  services?: string[] | string | null;
  tags?: string[] | string | null;
  keywords?: string[] | string | null;
  notes?: string | null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function strings(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v ?? "").trim()).filter(Boolean);
  if (typeof value === "string") return value.split(/[,;\n]/).map((v) => v.trim()).filter(Boolean);
  return [];
}

function tokens(values: string[]): Set<string> {
  const set = new Set<string>();
  for (const raw of values) {
    for (const part of raw.toLowerCase().split(/[^a-z0-9]+/)) {
      if (part.length >= 3 && !["the", "and", "for", "with", "that", "this", "your", "our", "you"].includes(part)) set.add(part);
    }
  }
  return set;
}

function overlapCount(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const item of a) if (b.has(item)) n += 1;
  return n;
}

function briefTokens(brief: unknown): Set<string> {
  const b = asRecord(brief);
  return tokens([
    ...strings(b.audience),
    ...strings(b.services),
    ...strings(b.tags),
    ...strings(b.keywords),
    typeof b.notes === "string" ? b.notes : "",
    typeof b.mood === "string" ? b.mood : "",
  ]);
}

/** Score 0–100 how close a past project is to the new brief. */
export function projectSimilarity(project: MemoryProject, brief: ConceptBriefLike): number {
  const pTags = tokens([
    ...strings(asRecord(project.briefJson).tags),
    ...strings(asRecord(project.briefJson).services),
    ...strings(asRecord(project.briefJson).audience),
  ]);
  const bTags = briefTokens(brief);
  const category = String(project.category ?? "").toLowerCase();
  const newCategory = String(brief.category ?? "").toLowerCase();
  const city = String(project.city ?? "").toLowerCase();
  const newCity = String(brief.city ?? "").toLowerCase();
  let score = 0;
  if (category && newCategory && (category.includes(newCategory) || newCategory.includes(category))) score += 32;
  if (city && newCity && (city.includes(newCity) || newCity.includes(city))) score += 14;
  if (bTags.size) {
    const overlap = overlapCount(pTags, bTags);
    score += Math.min(24, Math.round((overlap / Math.max(1, bTags.size)) * 24));
  }
  if (project.artDirection && project.artDirection === brief.tags?.toString()) score += 0;
  return Math.max(0, Math.min(100, score));
}

export function findSimilarProjects(projects: MemoryProject[], brief: ConceptBriefLike, excludeId?: string, limit = 5): SimilarProject[] {
  const newCategory = String(brief.category ?? "").toLowerCase();
  const newCity = String(brief.city ?? "").toLowerCase();
  const bTags = briefTokens(brief);
  return projects
    .filter((p) => p.id !== excludeId)
    .map((p) => {
      const pTags = tokens([
        ...strings(asRecord(p.briefJson).tags),
        ...strings(asRecord(p.briefJson).services),
        ...strings(asRecord(p.briefJson).audience),
      ]);
      const shared: string[] = [];
      const category = String(p.category ?? "").toLowerCase();
      const city = String(p.city ?? "").toLowerCase();
      const catShared = Boolean(category && newCategory && (category.includes(newCategory) || newCategory.includes(category)));
      const cityShared = Boolean(city && newCity && (city.includes(newCity) || newCity.includes(city)));
      const tagOverlap = overlapCount(pTags, bTags);
      if (catShared) shared.push("category");
      if (cityShared) shared.push("city");
      if (tagOverlap > 0) shared.push("services_or_audience");
      let similarity = 0;
      if (catShared) similarity += 32;
      if (cityShared) similarity += 14;
      if (bTags.size) similarity += Math.min(24, Math.round((tagOverlap / Math.max(1, bTags.size)) * 24));
      const feedback = asRecord(p.feedbackJson);
      if (["approved", "won", "landed"].includes(String(p.status ?? "").toLowerCase()) || feedback.outcome === "landed") similarity += 6;
      return {
        id: p.id,
        business: p.business,
        category: p.category ?? null,
        city: p.city ?? null,
        artDirection: p.artDirection,
        signatureMoment: p.signatureMoment,
        tier: p.tier ?? null,
        status: p.status ?? null,
        similarity: Math.min(100, similarity),
        shared,
        feedback,
      };
    })
    .filter((p) => p.similarity > 0)
    .sort((a, b) => b.similarity - a.similarity || b.id.localeCompare(a.id))
    .slice(0, limit);
}

export interface DifferentiationPlan {
  nearestProjectId: string | null;
  nearestBusiness: string | null;
  nearestSimilarity: number | null;
  sharedDimensions: string[];
  needsSeparation: boolean;
  guidance: string[];
  previousDirections: string[];
  previousMoments: string[];
}

export function buildDifferentiationPlan(
  direction: string,
  moment: string,
  neighbors: SimilarProject[],
): DifferentiationPlan {
  const nearest = neighbors[0] ?? null;
  const shared: string[] = [];
  if (nearest) {
    if (nearest.artDirection === direction) shared.push("art_direction");
    if (nearest.signatureMoment === moment) shared.push("signature_moment");
    if (nearest.shared.includes("category")) shared.push("category");
    if (nearest.shared.includes("city")) shared.push("city");
  }
  const needsSeparation = Boolean(nearest && nearest.artDirection === direction && nearest.signatureMoment === moment);
  const previousDirections = [...new Set(neighbors.map((n) => n.artDirection))];
  const previousMoments = [...new Set(neighbors.map((n) => n.signatureMoment))];
  const guidance: string[] = [];
  if (nearest) {
    guidance.push(`Nearest project: ${nearest.business} (${nearest.similarity}% similarity) — ${ART_DIRECTIONS[nearest.artDirection]?.label ?? nearest.artDirection} + ${SIGNATURE_MOMENTS[nearest.signatureMoment]?.label ?? nearest.signatureMoment}.`);
    if (needsSeparation) guidance.push("Do not repeat the nearest project's art direction + signature moment combination; change composition and hero behaviour.");
    if (shared.includes("category")) guidance.push("Same category nearby: vary narrative angle, opening line, section order and visual motif so side-by-side pages do not feel related.");
    if (shared.includes("city")) guidance.push("Same city nearby: vary palette temperature, typography pairing and photography direction.");
    const feedback = nearest.feedback;
    const notes = strings(feedback.ownerNotes ?? feedback.notes ?? feedback.whatWorked);
    if (notes.length) guidance.push(`What worked before: ${notes.slice(0, 2).join("; ")}`);
    const issues = strings(feedback.issues ?? feedback.requestedChanges);
    if (issues.length) guidance.push(`Avoid repeating revision points: ${issues.slice(0, 2).join("; ")}`);
  } else {
    guidance.push("No close historical project found — establish a fresh, distinctive direction for this brief.");
  }
  return {
    nearestProjectId: nearest?.id ?? null,
    nearestBusiness: nearest?.business ?? null,
    nearestSimilarity: nearest?.similarity ?? null,
    sharedDimensions: shared,
    needsSeparation,
    guidance,
    previousDirections,
    previousMoments,
  };
}

/** Pick a direction + moment, automatically avoiding the nearest project's exact pair. */
export function chooseDirectionAndMoment(input: {
  category?: string | null;
  requestedDirection?: string | null;
  requestedMoment?: string | null;
  neighbors: SimilarProject[];
}): { direction: string; moment: string; changedForDiversity: boolean; reason: string } {
  let direction = input.requestedDirection && isArtDirectionKey(input.requestedDirection)
    ? input.requestedDirection
    : directionForCategory(input.category);
  let moment = input.requestedMoment && isSignatureMomentKey(input.requestedMoment)
    ? input.requestedMoment
    : ART_DIRECTIONS[direction]?.preferredMoments[0] ?? "spatial_orbit";
  let changed = false;
  const nearest = input.neighbors[0];
  if (nearest && nearest.artDirection === direction && nearest.signatureMoment === moment) {
    if (!input.requestedMoment) {
      const alternatives = (ART_DIRECTIONS[direction]?.preferredMoments ?? MOMENT_KEYS).filter((m) => m !== moment);
      const pick = alternatives.find((m) => m !== nearest.signatureMoment) ?? alternatives[0];
      if (pick) {
        moment = pick;
        changed = true;
      }
    } else if (!input.requestedDirection) {
      const used = new Set(input.neighbors.map((n) => n.artDirection));
      const pick = Object.keys(ART_DIRECTIONS).find((d) => d !== direction && !used.has(d))
        ?? Object.keys(ART_DIRECTIONS).find((d) => d !== direction);
      if (pick) {
        direction = pick;
        if (!input.requestedMoment) moment = ART_DIRECTIONS[direction]?.preferredMoments[0] ?? moment;
        changed = true;
      }
    }
    if (nearest && nearest.artDirection === direction && nearest.signatureMoment === moment) {
      const altMoment = MOMENT_KEYS.find((m) => m !== moment);
      if (altMoment) {
        moment = altMoment;
        changed = true;
      }
    }
  }
  return {
    direction,
    moment,
    changedForDiversity: changed,
    reason: changed
      ? `Adjusted from ${input.requestedDirection ?? "auto"} / ${input.requestedMoment ?? "auto"} to avoid repeating ${nearest?.business ?? "a nearby project"}.`
      : input.requestedDirection || input.requestedMoment
        ? "Using requested direction/moment; verified distinct from nearest historical project."
        : "Chosen from category fit and historical pattern diversity.",
  };
}
