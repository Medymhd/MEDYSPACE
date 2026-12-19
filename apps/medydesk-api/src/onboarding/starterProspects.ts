/**
 * Starter prospect search for new workspaces.
 *
 * The platform keeps a shared inventory of screened public-business Recon
 * Cards (built from Overture Places and public pages). A brand-new workspace
 * has no cards of its own, so before its first search we rank the inventory
 * against the workspace's business profile + ICP and copy a small starter
 * shortlist into that workspace. Every copied card is workspace-scoped and
 * becomes a normal screened Recon Card the owner can search, promote or draft.
 */
import type { PrismaClient, ReconCard } from "@prisma/client";

export interface RankableCard {
  cardId: string;
  name: string;
  categoryGroup?: string | null;
  area?: string | null;
  summary?: string | null;
  offer?: string | null;
  priority?: number | null;
  opportunity?: number | null;
  accountFit?: number | null;
  value?: number | null;
  contactQuality?: number | null;
  cardJson?: unknown;
}

const STOP_WORDS = new Set([
  "about", "above", "after", "again", "also", "among", "another", "because", "been", "before", "being", "between",
  "both", "business", "businesses", "client", "clients", "company", "could", "customer", "customers", "doing", "down",
  "each", "every", "from", "have", "having", "here", "into", "just", "like", "local", "more", "most", "much", "must",
  "need", "needs", "only", "other", "others", "over", "people", "provide", "provides", "service", "services", "should",
  "some", "such", "their", "them", "then", "there", "these", "they", "this", "those", "through", "under", "very",
  "want", "what", "when", "where", "which", "while", "with", "within", "work", "works", "your", "yours", "home",
  "office", "offices", "quality", "professional", "professionals", "solutions", "solution", "using", "used", "make",
  "makes", "best", "good", "great", "high", "level", "based", "across", "around", "area", "areas", "team", "teams",
]);

const CATEGORY_HINTS: Array<[string, RegExp]> = [
  ["dental", /\b(dental|dentist|orthodont|paediatric dentistry|pediatric dentistry)\b/i],
  ["healthcare", /\b(clinic|clinics|hospital|hospitals|doctor|doctors|medical|health|physio|physiotherapy|diagnostic|diagnostics|nurse|nursing|care home|specialist)\b/i],
  ["pharmacy", /\b(pharmacy|pharmacies|chemist|prescription|medicine)\b/i],
  ["salon", /\b(salon|salons|spa|spas|barber|barbershop|beauty|hairdresser|hairdressing|nail|nails|massage|wellness|grooming|aesthetic)\b/i],
  ["restaurant", /\b(restaurant|restaurants|cafe|cafes|coffee|hotel|hotels|lodge|lodges|hospitality|bar|bars|catering|food|kitchen|event venue|venues|airbnb|guest house|guesthouse|accommodation)\b/i],
  ["property", /\b(property|properties|real estate|landlord|landlords|apartment|apartments|facility|facilities|estate|estates|housing|rental|rentals|airbnb|managed property|property manager|property managers)\b/i],
  ["professional", /\b(office|offices|corporate|professional|professionals|law|legal|accountant|accounting|consult|consultant|consultants|agency|agencies|finance|financial|insurance|bank|banking|firm|firms|company|companies)\b/i],
  ["hardware", /\b(hardware|construction|contractor|contractors|interior|interiors|furniture|retail|shop|shops|store|stores|warehouse|industrial|manufacturer|manufacturing|building|decor|renovation|renovations)\b/i],
  ["education", /\b(school|schools|college|colleges|education|university|academy|training|tutor|tutoring)\b/i],
];

const NAIROBI_AREAS = new Set([
  "nairobi", "westlands", "kilimani", "kileleshwa", "lavington", "gigiri", "riverside", "parklands", "upper hill",
  "nairobi cbd", "cbd", "karen", "runda", "muthaiga", "spring valley", "hurlingham", "loresho", "kitisuru", "rosslyn",
  "nyari", "woodley", "kilimani", "ngara", "eastleigh", "langata", "kasarani", "ruai", "kitengela", "kahawa",
  "garden estate", "tassia", "juja", "lower kabete", "ruiru", "utawala", "rongai", "imara daima", "umoja", "kangemi",
  "mwiki", "ngong", "roysambu", "gigiri", "donholm", "zimmerman", "starehe", "ngong road", "pumwani", "mlolongo",
  "athi river", "ruaka", "milimani", "thika", "thika road", "kiambu", "syokimau", "mombasa road", "limuru", "kajiado",
]);

function tokenize(text: string): string[] {
  const tokens = text.toLowerCase().match(/[a-z][a-z0-9'-]{3,}/g) ?? [];
  const out = new Set<string>();
  for (const token of tokens) {
    if (STOP_WORDS.has(token)) continue;
    out.add(token);
    if (out.size >= 90) break;
  }
  return [...out];
}

function cardSearchText(card: RankableCard): string {
  let jsonText = "";
  try {
    jsonText = JSON.stringify(card.cardJson ?? {}).slice(0, 3000);
  } catch {
    jsonText = "";
  }
  return [card.name, card.categoryGroup ?? "", card.area ?? "", card.summary ?? "", card.offer ?? "", jsonText]
    .join(" ")
    .toLowerCase();
}

export function rankStarterCards<T extends RankableCard>(cards: T[], workspaceText: string, limit = 20): T[] {
  const text = workspaceText.toLowerCase();
  const tokens = tokenize(text);
  const wantedCategories = new Set<string>();
  for (const [category, pattern] of CATEGORY_HINTS) {
    if (pattern.test(text)) wantedCategories.add(category);
  }
  const mentionsKenya = /\b(kenya|kenyan|nairobi|mombasa|kisumu|nakuru|eldoret|thika)\b/i.test(text);
  const mentionsNairobi = /\bnairobi\b/i.test(text);

  const scored = cards.map((card, index) => {
    const hay = cardSearchText(card);
    const category = String(card.categoryGroup ?? "").toLowerCase();
    const area = String(card.area ?? "").toLowerCase();

    let score = 0;
    score += Number(card.opportunity ?? 0) * 0.35;
    score += Number(card.accountFit ?? 0) * 0.25;
    score += Number(card.priority ?? 0) * 0.15;
    score += Number(card.contactQuality ?? 0) * 0.10;
    score += Number(card.value ?? 0) * 0.10;

    if (category && wantedCategories.has(category)) score += 26;
    if (category && text.includes(category)) score += 12;

    let keywordHits = 0;
    for (const token of tokens) {
      if (hay.includes(token)) {
        keywordHits += 1;
        if (keywordHits >= 8) break;
      }
    }
    score += keywordHits * 5;

    if (area) {
      if (text.includes(area)) score += 16;
      else if (area === "nairobi" && mentionsNairobi) score += 10;
      else if (mentionsNairobi && NAIROBI_AREAS.has(area)) score += 6;
      else if (mentionsKenya && /kenya/i.test(text)) {
        // Prefer Kenyan inventory over foreign records when the workspace is Kenya-focused.
        if (/mombasa|kisumu|nakuru|eldoret|thika|karen|westlands|kilimani|gigiri|muthaiga|runda|lavington/i.test(area)) score += 4;
      }
    }
    if (/\b(email|contact|reachable|decision-maker|owner|founder|manager)\b/i.test(text) && /"emails":\s*\[\s*"/i.test(hay)) {
      score += 4;
    }

    return { card, score, index };
  });

  scored.sort((a, b) => b.score - a.score || Number(b.card.opportunity ?? 0) - Number(a.card.opportunity ?? 0) || a.index - b.index);
  if (wantedCategories.size <= 1) {
    return scored.slice(0, Math.max(0, limit)).map((entry) => entry.card);
  }
  // Keep the shortlist varied across the matched customer categories instead
  // of filling every slot with one high-scoring category.
  const cap = Math.max(3, Math.ceil(Math.max(0, limit) / wantedCategories.size));
  const picked: typeof scored = [];
  const deferred: typeof scored = [];
  const counts = new Map<string, number>();
  for (const entry of scored) {
    const category = String(entry.card.categoryGroup ?? "").toLowerCase();
    if (wantedCategories.has(category) && (counts.get(category) ?? 0) >= cap) {
      deferred.push(entry);
      continue;
    }
    picked.push(entry);
    counts.set(category, (counts.get(category) ?? 0) + 1);
    if (picked.length >= limit) break;
  }
  if (picked.length < limit) {
    for (const entry of deferred) {
      picked.push(entry);
      if (picked.length >= limit) break;
    }
  }
  picked.sort((a, b) => b.score - a.score || Number(b.card.opportunity ?? 0) - Number(a.card.opportunity ?? 0) || a.index - b.index);
  return picked.slice(0, Math.max(0, limit)).map((entry) => entry.card);
}

export interface StarterSeedResult {
  added: number;
  total: number;
  limit: number;
}

export async function seedStarterProspects(
  db: PrismaClient,
  workspaceId: string,
  options: { limit?: number } = {},
): Promise<StarterSeedResult> {
  const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 20)));
  const existingRows = await db.reconCard.findMany({ where: { workspaceId }, select: { cardId: true } });
  const existingIds = new Set(existingRows.map((row) => row.cardId));
  if (existingIds.size >= limit) {
    return { added: 0, total: existingIds.size, limit };
  }

  const [workspace, profileRow, playbooks, facts, pool] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId } }).catch(() => null),
    db.workspaceProfile.findUnique({ where: { workspaceId } }).catch(() => null),
    db.workspacePlaybook.findMany({
      where: { workspaceId },
      orderBy: [{ active: "desc" }, { updatedAt: "desc" }],
      take: 3,
    }).catch(() => []),
    db.workspaceFact.findMany({ where: { workspaceId, active: true }, take: 40 }).catch(() => []),
    db.reconCard.findMany({
      where: { workspaceId: { not: workspaceId }, status: { in: ["screened", "imported"] } },
      orderBy: [{ opportunity: "desc" }, { priority: "desc" }],
      take: 1200,
    }).catch((): ReconCard[] => []),
  ]);

  const workspaceText = [
    workspace?.name ?? "",
    profileRow?.companyName ?? "",
    profileRow?.description ?? "",
    profileRow?.profileJson ? JSON.stringify(profileRow.profileJson) : "",
    ...playbooks.map((row) => `${row.name ?? ""} ${row.description ?? ""} ${row.configJson ? JSON.stringify(row.configJson) : ""}`),
    ...facts.map((row) => `${row.title ?? ""} ${row.body ?? ""}`),
  ].join(" ").toLowerCase();

  // Deduplicate the shared inventory by public card id; the highest-ranked
  // copy in the pool wins.
  const uniquePool: ReconCard[] = [];
  const seen = new Set(existingIds);
  for (const row of pool) {
    if (seen.has(row.cardId)) continue;
    seen.add(row.cardId);
    uniquePool.push(row);
  }

  const chosen = rankStarterCards(uniquePool, workspaceText, limit - existingIds.size);
  if (!chosen.length) return { added: 0, total: existingIds.size, limit };

  const created = await db.reconCard.createMany({
    data: chosen.map((row) => {
      const card = row.cardJson && typeof row.cardJson === "object" && !Array.isArray(row.cardJson)
        ? { ...(row.cardJson as Record<string, unknown>), status: "screened" }
        : row.cardJson;
      return {
        workspaceId,
        cardId: row.cardId,
        name: row.name,
        categoryGroup: row.categoryGroup,
        area: row.area,
        status: "screened",
        summary: row.summary,
        offer: row.offer,
        channel: row.channel,
        presence: row.presence,
        reach: row.reach,
        gap: row.gap,
        fit: row.fit,
        value: row.value,
        priority: row.priority,
        opportunity: row.opportunity,
        accountFit: row.accountFit,
        accountTier: row.accountTier,
        contactQuality: row.contactQuality,
        contactLabel: row.contactLabel,
        confidence: row.confidence,
        cardJson: card as never,
        observedAt: row.observedAt,
      };
    }),
    skipDuplicates: true,
  });

  return { added: created.count, total: existingIds.size + created.count, limit };
}
