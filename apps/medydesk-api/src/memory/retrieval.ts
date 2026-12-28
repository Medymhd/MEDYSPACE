/**
 * Local hybrid memory retrieval (hashed-embedding cosine + lexical overlap).
 *
 * Provides relevance-ranked search over workspace facts, notes and lead
 * dossiers without requiring pgvector or a paid embedding API. It is a
 * deterministic stand-in for vector recall: same algorithm produces the same
 * ranking, runs inside the API process and needs no schema migration.
 */
export interface MemorySearchItem {
  id: string;
  kind: "fact" | "note" | "lead" | "proof" | "rule" | "voice" | string;
  title: string;
  text: string;
  source?: string | null;
  updatedAt?: string | null;
  metadata?: Record<string, unknown>;
}

export interface RankedMemoryItem extends MemorySearchItem {
  score: number;
  semanticScore: number;
  lexicalScore: number;
  matchedTerms: string[];
}

const DIMENSIONS = 64;
const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "have", "has", "are", "was", "were", "you", "your", "our",
  "about", "into", "they", "them", "their", "will", "would", "could", "should", "what", "when", "where", "which",
  "who", "how", "why", "can", "may", "not", "but", "all", "any", "one", "two", "use", "using", "over", "under",
  "more", "most", "very", "also", "than", "then", "there", "here", "been", "being", "just", "like", "some",
]);

export function tokenizeText(text: string): string[] {
  return String(text ?? "")
    .toLowerCase()
    .match(/[a-z0-9][a-z0-9'-]{1,}/g)
    ?.map((token) => token.replace(/^['-]+|['-]+$/g, ""))
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token)) ?? [];
}

function hash32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Signed feature-hashing embedding, L2-normalised. */
export function hashedEmbedding(text: string, dims = DIMENSIONS): number[] {
  const vector = new Array<number>(dims).fill(0);
  const tokens = tokenizeText(text);
  for (const token of tokens) {
    const hash = hash32(token);
    const index = hash % dims;
    const sign = (hash >>> 16) % 2 === 0 ? 1 : -1;
    vector[index] = (vector[index] ?? 0) + sign;
  }
  // Add light character trigrams so typos/partial words still match.
  const compact = String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const word of compact.split(" ").filter((w) => w.length >= 4)) {
    for (let i = 0; i <= word.length - 3; i += 1) {
      const trigram = word.slice(i, i + 3);
      const hash = hash32(`tri:${trigram}`);
      const index = hash % dims;
      const sign = (hash >>> 16) % 2 === 0 ? 1 : -1;
      vector[index] = (vector[index] ?? 0) + 0.25 * sign;
    }
  }
  let norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (!norm) return vector;
  return vector.map((value) => value / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < length; i += 1) dot += (a[i] ?? 0) * (b[i] ?? 0);
  return dot;
}

export function lexicalOverlap(query: string, text: string): { score: number; matched: string[] } {
  const queryTokens = [...new Set(tokenizeText(query))];
  if (!queryTokens.length) return { score: 0, matched: [] };
  const itemTokens = new Set(tokenizeText(text));
  const matched = queryTokens.filter((token) => itemTokens.has(token));
  if (!matched.length) return { score: 0, matched: [] };
  const precision = matched.length / queryTokens.length;
  const coverage = matched.length / Math.max(1, Math.min(itemTokens.size, queryTokens.length));
  const phrase = String(query ?? "").trim().toLowerCase();
  const exactBonus = phrase.length >= 4 && String(text ?? "").toLowerCase().includes(phrase) ? 0.25 : 0;
  return { score: Math.min(1, 0.65 * precision + 0.35 * coverage + exactBonus), matched };
}

export function hybridMemoryScore(query: string, text: string): { score: number; semantic: number; lexical: number; matchedTerms: string[] } {
  const queryVector = hashedEmbedding(query);
  const itemVector = hashedEmbedding(text);
  const semantic = Math.max(0, Math.min(1, cosineSimilarity(queryVector, itemVector)));
  const lexical = lexicalOverlap(query, text);
  const score = Math.max(0, Math.min(1, 0.65 * semantic + 0.35 * lexical.score));
  return { score, semantic, lexical: lexical.score, matchedTerms: lexical.matched };
}

export function rankMemoryItems(
  query: string,
  items: MemorySearchItem[],
  opts: { limit?: number; minScore?: number } = {},
): RankedMemoryItem[] {
  const cleanQuery = String(query ?? "").trim();
  if (!cleanQuery) return [];
  const limit = Math.max(1, Math.min(50, Math.floor(opts.limit ?? 8)));
  const minScore = Number.isFinite(Number(opts.minScore)) ? Number(opts.minScore) : 0.08;
  const ranked: RankedMemoryItem[] = [];
  for (const item of items) {
    const haystack = `${item.title}\n${item.text}`;
    const scored = hybridMemoryScore(cleanQuery, haystack);
    if (scored.score < minScore) continue;
    ranked.push({
      ...item,
      score: Math.round(scored.score * 1000) / 1000,
      semanticScore: Math.round(scored.semantic * 1000) / 1000,
      lexicalScore: Math.round(scored.lexical * 1000) / 1000,
      matchedTerms: scored.matchedTerms.slice(0, 8),
    });
  }
  ranked.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return ranked.slice(0, limit);
}
