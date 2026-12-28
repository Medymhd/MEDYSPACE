/**
 * Deterministic social content planner for small service businesses.
 *
 * Works with no API keys and no external scheduler: turns the workspace's
 * profile (and optional local services/hours) into a weekly plan of grounded
 * post ideas with platform-ready starting captions. Every item is editable,
 * becomes a normal draft in the approval queue, and nothing publishes without
 * approval.
 */
import type { SocialProfileContext } from "./draft.js";

export type BusinessKind =
  | "salon"
  | "laundromat"
  | "dental"
  | "clinic"
  | "restaurant"
  | "fitness"
  | "real_estate"
  | "retail"
  | "professional"
  | "general";

export interface ContentPillar {
  id: string;
  label: string;
  description: string;
  formats: string[];
  idea: string;
}

export interface SocialPlanItem {
  id: string;
  date: string;
  dayLabel: string;
  pillarId: string;
  pillar: string;
  format: string;
  platforms: string[];
  idea: string;
  caption: string;
  status: "planned" | "drafted" | "posted" | "skipped";
  postId?: string | null;
  createdAt: string;
}

export const SOCIAL_PLAN_PLATFORMS = ["instagram", "facebook", "tiktok", "threads"];

export function detectBusinessKind(text: string): BusinessKind {
  const t = text.toLowerCase();
  if (/(salon|barber|spa|nails|braids|hair|beauty|makeup|facial|lash)/.test(t)) return "salon";
  if (/(laundromat|laundry|dry clean|wash and fold|dryclean)/.test(t)) return "laundromat";
  if (/(dental|dentist|orthodont|implant|teeth|braces)/.test(t)) return "dental";
  if (/(clinic|hospital|doctor|health|physio|therapy|pharmacy|wellness)/.test(t)) return "clinic";
  if (/(restaurant|cafe|coffee|bistro|kitchen|bakery|food|eatery|juice|bar\b)/.test(t)) return "restaurant";
  if (/(gym|fitness|yoga|pilates|training|workout|studio)/.test(t)) return "fitness";
  if (/(real estate|property|realtor|landlord|apartments|housing|homes)/.test(t)) return "real_estate";
  if (/(shop|store|boutique|retail|fashion|thrift|electronics|furniture)/.test(t)) return "retail";
  if (/(law|account|consult|agency|software|marketing|finance|insurance|architect)/.test(t)) return "professional";
  return "general";
}

const PILLARS: Record<BusinessKind, ContentPillar[]> = {
  salon: [
    { id: "transformations", label: "Transformations", description: "Before and after work with consent", formats: ["Reel", "Carousel", "Photo"], idea: "Show one recent before-and-after (with the client's permission) and explain the look in a sentence." },
    { id: "care_tips", label: "Care tips", description: "Simple aftercare advice", formats: ["Reel", "Carousel"], idea: "Share three simple aftercare tips clients can use at home until their next appointment." },
    { id: "service_spotlight", label: "Service spotlight", description: "Explain one service clearly", formats: ["Photo", "Carousel"], idea: "Spotlight one service from your menu: who it suits, what happens in the chair, and how to book." },
    { id: "meet_team", label: "Meet the team", description: "People behind the chair", formats: ["Reel", "Photo"], idea: "Introduce one stylist or barber, their favourite style and how long they have been doing it." },
    { id: "booking_faq", label: "Booking FAQ", description: "Answer a real client question", formats: ["Story", "Reel", "Photo"], idea: "Answer a question clients ask before booking, like how to prepare or how long a service takes." },
    { id: "behind_scenes", label: "Behind the scenes", description: "A normal day in the salon", formats: ["Reel", "Story"], idea: "Film a short, calm behind-the-scenes clip of the salon getting ready for the day." },
    { id: "rebooking", label: "Rebooking nudge", description: "Help regulars plan ahead", formats: ["Photo", "Story"], idea: "Remind regulars that appointment slots open up quickly and invite them to book their next visit early." },
  ],
  laundromat: [
    { id: "how_it_works", label: "How pickup works", description: "Step by step service", formats: ["Reel", "Carousel"], idea: "Show the simple 1-2-3 of pickup, wash and delivery so a new customer knows what to expect." },
    { id: "care_tips", label: "Fabric care", description: "Practical laundry tips", formats: ["Reel", "Carousel"], idea: "Share three practical tips for caring for a common fabric or stain." },
    { id: "service_spotlight", label: "Service spotlight", description: "One service or package", formats: ["Photo", "Carousel"], idea: "Explain one service: who it is for, what is included and how to schedule it." },
    { id: "airbnb_hosts", label: "For hosts & offices", description: "B2B use cases", formats: ["Photo", "Carousel"], idea: "Show how short-stay hosts or small offices can keep linen and uniforms fresh with a regular pickup." },
    { id: "behind_scenes", label: "Inside the wash", description: "Clean, satisfying visuals", formats: ["Reel", "Story"], idea: "Film a short, satisfying clip of the wash and fold process from start to finish." },
    { id: "faq", label: "Customer questions", description: "Turnaround, pickup area, pricing", formats: ["Reel", "Photo"], idea: "Answer one common question about turnaround times, pickup areas or how items are handled." },
    { id: "reminder", label: "Weekly reminder", description: "Keep regulars on schedule", formats: ["Story", "Photo"], idea: "Invite busy households to book their weekly wash-and-fold pickup before the week starts." },
  ],
  dental: [
    { id: "oral_health", label: "Oral health tip", description: "Simple preventive advice", formats: ["Reel", "Carousel"], idea: "Share one practical oral-health habit and why it matters." },
    { id: "service_spotlight", label: "Treatment spotlight", description: "Explain a treatment", formats: ["Carousel", "Photo"], idea: "Explain one treatment from your menu in plain language: who it helps and what the visit involves." },
    { id: "first_visit", label: "First visit guide", description: "Reduce anxiety", formats: ["Reel", "Carousel"], idea: "Walk a nervous first-time patient through what happens at their first visit." },
    { id: "meet_team", label: "Meet the dentist", description: "Human trust", formats: ["Photo", "Reel"], idea: "Introduce one clinician and what they enjoy helping patients with." },
    { id: "myth", label: "Dental myth", description: "Correct a common misconception", formats: ["Reel", "Photo"], idea: "Gently correct a common dental myth without making claims about outcomes." },
    { id: "behind_scenes", label: "Clinic tour", description: "Show the space", formats: ["Reel", "Photo"], idea: "Give a short, calm tour of the clinic and sterilisation process." },
    { id: "booking", label: "Book a check-up", description: "Simple invitation", formats: ["Photo", "Story"], idea: "Invite new patients to book a check-up and explain how to reach the clinic." },
  ],
  clinic: [
    { id: "health_tip", label: "Health tip", description: "Preventive advice", formats: ["Reel", "Carousel"], idea: "Share one practical preventive health tip." },
    { id: "service_spotlight", label: "Service spotlight", description: "One clinic service", formats: ["Carousel", "Photo"], idea: "Explain one service or clinic programme: who it is for and what to expect." },
    { id: "meet_team", label: "Meet the team", description: "Trust and faces", formats: ["Photo", "Reel"], idea: "Introduce one clinician, their focus and how patients can book." },
    { id: "faq", label: "Patient FAQ", description: "Answer common questions", formats: ["Reel", "Carousel"], idea: "Answer one common patient question about visit preparation, hours or records." },
    { id: "behind_scenes", label: "Inside the clinic", description: "Show the environment", formats: ["Reel", "Photo"], idea: "Show a short, calm tour of the clinic and what patients see on arrival." },
    { id: "reminder", label: "Check-up reminder", description: "Routine care", formats: ["Photo", "Story"], idea: "Remind patients who are due for a routine check-up to book." },
    { id: "local", label: "Local community", description: "Neighbourhood presence", formats: ["Photo", "Reel"], idea: "Share a simple post about being part of the local area and how to find the clinic." },
  ],
  restaurant: [
    { id: "dish", label: "Dish spotlight", description: "One item, beautifully filmed", formats: ["Reel", "Photo"], idea: "Film one signature dish being prepared or served and describe it in a sentence." },
    { id: "behind_scenes", label: "Kitchen story", description: "People and craft", formats: ["Reel", "Photo"], idea: "Show a short behind-the-scenes moment from the kitchen or counter." },
    { id: "menu_qa", label: "Menu question", description: "Hours, ordering, dietary questions", formats: ["Reel", "Photo"], idea: "Answer one question guests ask, such as opening hours, reservations or dietary options." },
    { id: "local_regulars", label: "Meet the regulars", description: "Community", formats: ["Photo", "Carousel"], idea: "Share a warm local moment from the week (with permission)." },
    { id: "how_to_order", label: "How to visit", description: "Make the first visit easy", formats: ["Reel", "Carousel"], idea: "Explain how to find the place, when to come and how to order." },
    { id: "team", label: "Meet the team", description: "Faces behind the counter", formats: ["Photo", "Reel"], idea: "Introduce one team member and their favourite thing on the menu." },
    { id: "promo", label: "This week", description: "Owner-supplied offers only", formats: ["Photo", "Story"], idea: "Share any real offer or special for this week (only if you have one to share)." },
  ],
  fitness: [
    { id: "quick_tip", label: "Quick training tip", description: "Useful, safe advice", formats: ["Reel", "Carousel"], idea: "Share one simple training or recovery tip a beginner can use." },
    { id: "class_spotlight", label: "Class spotlight", description: "What a class feels like", formats: ["Reel", "Photo"], idea: "Show what one class or programme looks like for a first-timer." },
    { id: "meet_coach", label: "Meet a coach", description: "Trust and personality", formats: ["Photo", "Reel"], idea: "Introduce one coach, their style and how they help beginners." },
    { id: "member_story", label: "Member moment", description: "Consented, no invented outcomes", formats: ["Photo", "Reel"], idea: "Share a consented member moment from the week without promising results." },
    { id: "faq", label: "Joining FAQ", description: "First-visit questions", formats: ["Reel", "Carousel"], idea: "Answer one common question about joining, timings or what to bring." },
    { id: "behind_scenes", label: "Studio day", description: "Show the space", formats: ["Reel", "Photo"], idea: "Film a short, energetic clip of the studio during a normal session." },
    { id: "invite", label: "Visit invitation", description: "Simple call to action", formats: ["Photo", "Story"], idea: "Invite local people to book a first session and explain how." },
  ],
  real_estate: [
    { id: "listing", label: "Listing highlight", description: "One property, honest facts", formats: ["Carousel", "Reel"], idea: "Show one current listing with the facts the owner supplied: location, size and features." },
    { id: "tips", label: "Buyer / tenant tip", description: "Practical guidance", formats: ["Carousel", "Reel"], idea: "Share one practical tip for buyers or tenants at this time of year." },
    { id: "neighbourhood", label: "Neighbourhood guide", description: "Local knowledge", formats: ["Reel", "Carousel"], idea: "Share a useful detail about one neighbourhood you serve (schools, transport, amenities you know)." },
    { id: "behind_scenes", label: "On the ground", description: "Viewings and process", formats: ["Reel", "Photo"], idea: "Film a short clip from a viewing day or the work behind preparing a property." },
    { id: "faq", label: "Process FAQ", description: "Explain one step", formats: ["Reel", "Photo"], idea: "Explain one step of the buying, selling or renting process in plain language." },
    { id: "meet_team", label: "Meet the agent", description: "Local face", formats: ["Photo", "Reel"], idea: "Introduce one agent and the area they know best." },
    { id: "invite", label: "List with us", description: "Invite enquiries", formats: ["Photo", "Carousel"], idea: "Invite owners thinking of selling or renting to reach out for a conversation." },
  ],
  retail: [
    { id: "product_spotlight", label: "Product spotlight", description: "One product up close", formats: ["Photo", "Reel"], idea: "Show one product up close and explain who it suits using only facts you know." },
    { id: "how_to_use", label: "How to use it", description: "Practical demo", formats: ["Reel", "Carousel"], idea: "Demonstrate one product in use in a short, clear clip." },
    { id: "behind_scenes", label: "Shop story", description: "People behind the products", formats: ["Reel", "Photo"], idea: "Share a short behind-the-counter moment or how the shop runs." },
    { id: "faq", label: "Customer questions", description: "Hours, returns, stock", formats: ["Reel", "Photo"], idea: "Answer one common question about hours, returns, delivery or availability." },
    { id: "new_arrival", label: "On the shelf", description: "Only real new stock", formats: ["Photo", "Reel"], idea: "Show something that actually arrived recently (only if you have new stock)." },
    { id: "meet_team", label: "Meet the team", description: "The people on the floor", formats: ["Photo", "Reel"], idea: "Introduce one team member and what they like helping customers find." },
    { id: "invite", label: "Visit the shop", description: "Directions and hours", formats: ["Photo", "Story"], idea: "Invite locals to visit and share your hours and location." },
  ],
  professional: [
    { id: "explainer", label: "Plain-language explainer", description: "Teach one useful idea", formats: ["Carousel", "Reel"], idea: "Explain one concept clients often misunderstand using a simple everyday example." },
    { id: "service_spotlight", label: "Service spotlight", description: "Who a service helps", formats: ["Photo", "Carousel"], idea: "Describe one service: who it is for and what working together looks like." },
    { id: "myth", label: "Myth vs reality", description: "Correct a misconception", formats: ["Reel", "Carousel"], idea: "Address a common misconception in your field without promising outcomes." },
    { id: "checklist", label: "Checklist", description: "Save-worthy practical list", formats: ["Carousel", "Reel"], idea: "Share a short checklist clients can use before a meeting, application or decision." },
    { id: "case_lesson", label: "Lesson from work", description: "Anonymous, no invented results", formats: ["Photo", "Carousel"], idea: "Share one practical lesson from your work without inventing client results." },
    { id: "meet_team", label: "Meet the team", description: "Credibility through people", formats: ["Photo", "Reel"], idea: "Introduce one team member, their focus and how to reach the team." },
    { id: "invite", label: "Start a conversation", description: "Soft call to action", formats: ["Photo", "Story"], idea: "Invite prospects to book an intro conversation using your real booking link." },
  ],
  general: [
    { id: "service_spotlight", label: "What we do", description: "Explain one service clearly", formats: ["Carousel", "Photo"], idea: "Spotlight one service from your list: who it is for, what to expect and how to get started." },
    { id: "behind_scenes", label: "Behind the scenes", description: "Show the real work", formats: ["Reel", "Photo"], idea: "Show a short, honest behind-the-scenes clip of a normal day." },
    { id: "tips", label: "Helpful tip", description: "Teach something small", formats: ["Reel", "Carousel"], idea: "Share one practical tip a customer can use today." },
    { id: "faq", label: "FAQ", description: "Answer a real question", formats: ["Reel", "Photo"], idea: "Answer one question customers ask before working with you." },
    { id: "meet_team", label: "Meet the people", description: "Faces and roles", formats: ["Photo", "Reel"], idea: "Introduce one person on the team and what they help customers with." },
    { id: "proof", label: "Owner-supplied proof", description: "Only verified facts", formats: ["Photo", "Carousel"], idea: "Share one verified proof point from your profile, with the context around it." },
    { id: "invite", label: "Simple invitation", description: "One clear next step", formats: ["Photo", "Story"], idea: "Invite followers to take one clear next step: book, call, message or visit." },
  ],
};

export function contentPillarsFor(kind: BusinessKind): ContentPillar[] {
  return PILLARS[kind] ?? PILLARS.general;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function buildWeeklyPlan(
  input: {
    startDate?: string;
    platforms?: string[];
    profile?: SocialProfileContext;
    local?: { services?: Array<{ name?: string; description?: string; active?: boolean }>; kind?: string; faq?: Array<{ q?: string; a?: string }> };
    focus?: string;
    now?: Date;
  } = {},
): { kind: BusinessKind; items: SocialPlanItem[]; pillars: ContentPillar[] } {
  const profile = input.profile ?? {};
  const localServices = (input.local?.services ?? []).filter((s) => s.active !== false && String(s.name ?? "").trim());
  const text = [
    profile.companyName, profile.description, ...(profile.whatWeSell ?? []), ...(profile.targetCustomers ?? []),
    input.local?.kind, ...localServices.map((s) => s.name),
  ].filter(Boolean).join(" ");
  const kind = detectBusinessKind(text);
  const pillars = contentPillarsFor(kind);
  const platforms = (Array.isArray(input.platforms) && input.platforms.length ? input.platforms : ["instagram", "facebook", "tiktok"])
    .filter((p) => SOCIAL_PLAN_PLATFORMS.includes(p));
  const chosenPlatforms = platforms.length ? platforms : ["instagram"];
  const company = String(profile.companyName ?? "").trim() || "your business";
  const start = input.startDate && /^\d{4}-\d{2}-\d{2}$/.test(input.startDate)
    ? new Date(`${input.startDate}T00:00:00.000Z`)
    : (() => {
        const now = input.now ?? new Date();
        const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        return base;
      })();
  const createdAt = new Date().toISOString();
  const focus = String(input.focus ?? "").trim();
  const items: SocialPlanItem[] = [];
  const dayCount = 7;
  let pillarOffset = 0;
  for (let i = 0; i < dayCount; i += 1) {
    const date = addDays(start, i);
    const dayLabel = DAY_LABELS[date.getUTCDay()]!;
    // Sunday is a light day: use an FAQ / community pillar instead of skipping,
    // so a seven-day calendar always has a calm, useful idea.
    let pillar = pillars[pillarOffset % pillars.length]!;
    if (dayLabel === "Sunday") {
      pillar = pillars.find((p) => /faq|community|local|reminder|invite|care|tips/i.test(p.id)) ?? pillar;
    } else {
      pillarOffset += 1;
    }
    const service = localServices.length ? localServices[i % localServices.length] : null;
    const serviceName = String(service?.name ?? "").trim();
    const serviceDescription = String(service?.description ?? "").trim();
    let idea = pillar.idea;
    if (serviceName && /service_spotlight|dish|listing|product_spotlight|class_spotlight|explain/i.test(pillar.id)) {
      idea = `Spotlight "${serviceName}"${serviceDescription ? `: ${serviceDescription}` : ""}. Who it suits, what to expect and how to book.`;
    }
    const highlights = (profile.proof ?? []).map((p) => p.trim()).filter(Boolean);
    if (pillar.id === "proof" && highlights.length) idea = `Share a verified proof point with context: ${highlights[i % highlights.length]}`;
    if (focus) idea = `${idea} This week's focus: ${focus}.`;
    const format = pillar.formats[i % pillar.formats.length] ?? "Photo";
    const cta = profile.bookingLink ? `Book or learn more: ${profile.bookingLink}` : "Message us to get started.";
    const serviceLine = serviceName ? ` ${serviceName} is one of the ways we help.` : "";
    const captionMap: Record<string, string> = {
      instagram: `${pillar.label} at ${company}.\n\n${idea}${serviceLine ? `\n${serviceLine.trim()}` : ""}\n\n${cta}`,
      facebook: `${pillar.label} at ${company}.\n\n${idea}${serviceLine ? ` ${serviceLine.trim()}` : ""}\n\nIf this is on your list, ${cta.charAt(0).toLowerCase()}${cta.slice(1)}`,
      threads: `${pillar.label}: ${idea} ${cta}`,
      tiktok: `HOOK: ${pillar.label} at ${company}\nCAPTION: ${idea} ${cta}\nSHOTS: ${format} opening shot | close detail of the work | owner or team speaking to camera | clear call to action`,
    };
    items.push({
      id: `sp_${i}_${Math.random().toString(36).slice(2, 8)}`,
      date: isoDate(date),
      dayLabel,
      pillarId: pillar.id,
      pillar: pillar.label,
      format,
      platforms: chosenPlatforms,
      idea,
      caption: captionMap[chosenPlatforms[0] ?? "instagram"] ?? captionMap.instagram!,
      status: "planned",
      postId: null,
      createdAt,
    });
  }
  return { kind, items, pillars };
}

export function normalizePlanItem(raw: unknown): SocialPlanItem | null {
  if (typeof raw !== "object" || raw === null) return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id.trim() : "";
  const date = typeof row.date === "string" ? row.date.trim() : "";
  if (!id || !date) return null;
  const statusRaw = String(row.status ?? "planned");
  const status = ["planned", "drafted", "posted", "skipped"].includes(statusRaw) ? statusRaw : "planned";
  return {
    id,
    date,
    dayLabel: String(row.dayLabel ?? ""),
    pillarId: String(row.pillarId ?? ""),
    pillar: String(row.pillar ?? ""),
    format: String(row.format ?? "Photo"),
    platforms: Array.isArray(row.platforms) ? row.platforms.map(String).filter((p) => SOCIAL_PLAN_PLATFORMS.includes(p)) : [],
    idea: String(row.idea ?? ""),
    caption: String(row.caption ?? ""),
    status: status as SocialPlanItem["status"],
    postId: typeof row.postId === "string" ? row.postId : null,
    createdAt: String(row.createdAt ?? ""),
  };
}
