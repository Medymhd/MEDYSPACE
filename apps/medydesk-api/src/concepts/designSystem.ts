/**
 * Concept Studio design system: art directions, signature moments and the
 * section library. These are premium primitives — not fixed page templates.
 * The concept director composes a storyboard per business from this system.
 */
export interface ArtPalette {
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  accentInk: string;
  line: string;
  glow: string;
}

export interface ArtDirection {
  key: string;
  label: string;
  description: string;
  bestFor: string[];
  mood: string;
  fonts: { display: string; body: string; mono?: string; google: string };
  /** Paper (default) palette. Every concept ships paper-first with a client dark toggle. */
  palette: ArtPalette;
  darkPalette: ArtPalette;
  shape: { radius: string; cardRadius: string; buttonRadius: string };
  motion: { pace: "slow" | "measured" | "energetic"; ease: string; reveal: "rise" | "fade" | "clip" };
  hero: { align: "left" | "center" | "split"; kickerCase: "upper" | "sentence"; headlineScale: string };
  motifs: string[];
  preferredMoments: string[];
  /** Optional default theme for cinematic directions (paper stays the fallback). */
  defaultTheme?: "paper" | "dark";
}

export interface SignatureMoment {
  key: string;
  label: string;
  description: string;
  mood: string;
}

export const ART_DIRECTIONS: Record<string, ArtDirection> = {
  monochrome_precision: {
    key: "monochrome_precision",
    label: "Monochrome Precision",
    description: "Swiss discipline, quiet confidence and exacting detail for clinical, professional, technology and specialist businesses.",
    bestFor: ["dental", "healthcare", "professional", "industrial", "automotive", "hardware"],
    mood: "Calm, precise, expensive restraint. One clear message, immaculate spacing, subtle luminous accents.",
    fonts: {
      display: "Manrope",
      body: "Manrope",
      mono: "IBM Plex Mono",
      google: "family=Manrope:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500",
    },
    palette: {
      bg: "#f5f6f4",
      surface: "#ffffff",
      ink: "#0b1117",
      muted: "#5b6774",
      accent: "#0d7468",
      accentInk: "#f7fffc",
      line: "rgba(11,17,23,0.14)",
      glow: "rgba(13,116,104,0.18)",
    },
    darkPalette: {
      bg: "#07090c",
      surface: "#0e131a",
      ink: "#f4f7fa",
      muted: "#98a4b4",
      accent: "#b9f5e5",
      accentInk: "#07110f",
      line: "rgba(255,255,255,0.13)",
      glow: "rgba(147,224,255,0.24)",
    },
    shape: { radius: "0px", cardRadius: "18px", buttonRadius: "999px" },
    motion: { pace: "measured", ease: "cubic-bezier(.22,1,.36,1)", reveal: "rise" },
    hero: { align: "left", kickerCase: "upper", headlineScale: "clamp(3rem, 8.4vw, 8rem)" },
    motifs: ["hairline grid", "frosted glass", "luminous orbit", "micro-labels", "generous negative space"],
    preferredMoments: ["spatial_orbit", "kinetic_type"],
  },
  editorial_luxury: {
    key: "editorial_luxury",
    label: "Editorial Luxury",
    description: "Warm, image-led storytelling with gallery pacing for hospitality, property, interiors, wellness and high-ticket local brands.",
    bestFor: ["property", "interior", "design", "architecture", "real estate", "hospitality", "creative", "salon", "restaurant", "dental"],
    mood: "Slow cinema. Tactile warmth, oversized serif, layered editorial crops, quiet self-assurance.",
    fonts: {
      display: "Fraunces",
      body: "Manrope",
      google: "family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=Manrope:wght@400;500;600;700",
    },
    palette: {
      bg: "#f3eee5",
      surface: "#e9e1d4",
      ink: "#181410",
      muted: "#6d6358",
      accent: "#a94f2c",
      accentInk: "#fff8ef",
      line: "rgba(24,20,16,0.16)",
      glow: "rgba(169,79,44,0.2)",
    },
    darkPalette: {
      bg: "#17130f",
      surface: "#211b15",
      ink: "#f7efe3",
      muted: "#b8a996",
      accent: "#e59365",
      accentInk: "#21130b",
      line: "rgba(247,239,227,0.16)",
      glow: "rgba(229,147,101,0.22)",
    },
    shape: { radius: "0px", cardRadius: "2px", buttonRadius: "999px" },
    motion: { pace: "slow", ease: "cubic-bezier(.16,1,.3,1)", reveal: "clip" },
    hero: { align: "split", kickerCase: "upper", headlineScale: "clamp(3.4rem, 9vw, 9rem)" },
    motifs: ["archival paper grain", "oversized serif", "editorial rules", "layered frames", "warm spotlight"],
    preferredMoments: ["editorial_collage", "kinetic_type"],
  },
  bold_pioneer: {
    key: "bold_pioneer",
    label: "Bold Pioneer",
    description: "Confident colour, kinetic type and modern clarity for education, ambitious services, health and growing local brands.",
    bestFor: ["education", "school", "academy", "learning", "training", "college", "healthcare", "professional", "hospitality", "other"],
    mood: "Optimistic and unmistakably present. Strong geometry, saturated accent, energetic rhythm without noise.",
    fonts: {
      display: "Sora",
      body: "Manrope",
      mono: "IBM Plex Mono",
      google: "family=Sora:wght@400;500;600;700;800&family=Manrope:wght@400;500;600;700",
    },
    palette: {
      bg: "#f7f2e8",
      surface: "#ffffff",
      ink: "#0c1b3f",
      muted: "#586383",
      accent: "#ff5b37",
      accentInk: "#fff9f3",
      line: "rgba(12,27,63,0.14)",
      glow: "rgba(255,91,55,0.22)",
    },
    darkPalette: {
      bg: "#08142e",
      surface: "#0f1f46",
      ink: "#f5f7ff",
      muted: "#9faece",
      accent: "#ff7656",
      accentInk: "#210c06",
      line: "rgba(245,247,255,0.16)",
      glow: "rgba(255,118,86,0.25)",
    },
    shape: { radius: "0px", cardRadius: "24px", buttonRadius: "16px" },
    motion: { pace: "energetic", ease: "cubic-bezier(.2,.9,.2,1)", reveal: "rise" },
    hero: { align: "center", kickerCase: "upper", headlineScale: "clamp(3.2rem, 8.8vw, 8.2rem)" },
    motifs: ["colour blocking", "kinetic headline", "bold index numbers", "cut-paper shapes", "clean geometry"],
    preferredMoments: ["kinetic_type", "spatial_orbit"],
  },
  cinematic_noir: {
    key: "cinematic_noir",
    label: "Cinematic Noir",
    description: "An Apple-grade dark product stage with filmic storytelling, luminous cobalt/copper accents and oversized editorial type for premium, automotive, technology and hospitality brands.",
    bestFor: ["automotive", "autogas", "technology", "software", "agency", "professional", "hardware", "hospitality", "property"],
    mood: "Deep ink, luminous cobalt and copper light, slow cinematic reveals, oversized display type, full-bleed media and product-stage mockups.",
    fonts: {
      display: "Sora",
      body: "Manrope",
      mono: "IBM Plex Mono",
      google: "family=Sora:wght@400;500;600;700;800&family=Manrope:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500",
    },
    palette: {
      bg: "#f2f1ec",
      surface: "#ffffff",
      ink: "#07111c",
      muted: "#5b6676",
      accent: "#1f4fd8",
      accentInk: "#f7f9ff",
      line: "rgba(7,17,28,0.14)",
      glow: "rgba(31,79,216,0.18)",
    },
    darkPalette: {
      bg: "#05070a",
      surface: "#0b1017",
      ink: "#f4f6f8",
      muted: "#94a0b3",
      accent: "#6ea8ff",
      accentInk: "#04101f",
      line: "rgba(244,246,248,0.14)",
      glow: "rgba(110,168,255,0.24)",
    },
    shape: { radius: "0px", cardRadius: "22px", buttonRadius: "999px" },
    motion: { pace: "slow", ease: "cubic-bezier(.16,1,.3,1)", reveal: "clip" },
    hero: { align: "left", kickerCase: "upper", headlineScale: "clamp(3.4rem, 9vw, 9.2rem)" },
    motifs: ["cinematic light", "glass product stage", "oversized type", "chapter markers", "cobalt and copper glow"],
    preferredMoments: ["cinematic_reveal", "bento_stage"],
    defaultTheme: "dark",
  },
  organic_modern: {
    key: "organic_modern",
    label: "Organic Modern",
    description: "Warm, tactile and human: sand and olive tones, generous curves, editorial serif type and calm gallery pacing for wellness, food, hospitality, interiors and clinics.",
    bestFor: ["wellness", "salon", "spa", "restaurant", "cafe", "hospitality", "interior", "property", "healthcare", "dental", "education"],
    mood: "Warm, tactile, calm and optimistic. Rounded frames, soft shadows, natural texture, generous white space and a human editorial voice.",
    fonts: {
      display: "Fraunces",
      body: "Manrope",
      google: "family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=Manrope:wght@400;500;600;700",
    },
    palette: {
      bg: "#f7f3ec",
      surface: "#fffdf8",
      ink: "#1f2a22",
      muted: "#667065",
      accent: "#4f6b4a",
      accentInk: "#f8fbf4",
      line: "rgba(31,42,34,0.14)",
      glow: "rgba(217,119,87,0.2)",
    },
    darkPalette: {
      bg: "#121712",
      surface: "#1b231b",
      ink: "#f4f1e8",
      muted: "#b7b9aa",
      accent: "#e6a17c",
      accentInk: "#1a120c",
      line: "rgba(244,241,232,0.16)",
      glow: "rgba(230,161,124,0.24)",
    },
    shape: { radius: "26px", cardRadius: "30px", buttonRadius: "999px" },
    motion: { pace: "measured", ease: "cubic-bezier(.22,1,.36,1)", reveal: "rise" },
    hero: { align: "split", kickerCase: "sentence", headlineScale: "clamp(3rem, 8vw, 7.6rem)" },
    motifs: ["rounded frames", "earthy texture", "editorial serif", "soft shadows", "clay accents"],
    preferredMoments: ["editorial_collage", "bento_stage"],
  },
};

export interface QualityBenchmark {
  key: string;
  label: string;
  url: string;
  lessons: string[];
}

/** Reference quality bar for concept direction/copy prompts; never copied as content. */
export const QUALITY_BENCHMARKS: QualityBenchmark[] = [
  {
    key: "medyspace",
    label: "MEDYSPACE",
    url: "https://medyspace.co.ke",
    lessons: [
      "Apple-style dark product stage with working UI mockups instead of stock illustrations",
      "Clear chapter rhythm, generous spacing and oversized editorial typography",
      "Honest labelling of live work vs product previews",
      "Proof strip, interactive demos and a single unmistakable next step",
    ],
  },
  {
    key: "otodrive",
    label: "OTODRIVE",
    url: "https://otodriveafrica.com",
    lessons: [
      "Cinematic full-bleed hero with client film, keyword rotator and quiet proof band",
      "Proof-led story sections, numbered service rows and project photography",
      "Interactive estimator/installment steps that make the offer tangible",
      "Strong contact/booking journey with locations and human proof",
    ],
  },
];

export const SIGNATURE_MOMENTS: Record<string, SignatureMoment> = {
  spatial_orbit: {
    key: "spatial_orbit",
    label: "Spatial Orbit",
    description: "A living 3D-feeling orbit of glass planes and light that responds gently to pointer and scroll.",
    mood: "Premium, dimensional, technical.",
  },
  kinetic_type: {
    key: "kinetic_type",
    label: "Kinetic Type",
    description: "Oversized typographic bands that slide, mask and re-compose with scroll and hover.",
    mood: "Confident, editorial, contemporary.",
  },
  editorial_collage: {
    key: "editorial_collage",
    label: "Editorial Collage",
    description: "Layered tonal panels and typographic frames that reveal with gallery pacing and parallax.",
    mood: "Warm, cultured, cinematic.",
  },
  cinematic_reveal: {
    key: "cinematic_reveal",
    label: "Cinematic Reveal",
    description: "Full-bleed film or photography hero with letterbox pacing, layered scrim, rotating keywords and scroll progress.",
    mood: "Filmic, immersive, premium.",
  },
  bento_stage: {
    key: "bento_stage",
    label: "Bento Stage",
    description: "Layered bento cards and a product-stage composition with pointer depth, live-feel UI details and calm motion.",
    mood: "Contemporary, product-led, tactile.",
  },
};

export interface SectionDefinition {
  key: string;
  label: string;
  purpose: string;
}

export const SECTION_LIBRARY: SectionDefinition[] = [
  { key: "hero-orbit", label: "Hero · orbit stage", purpose: "Premium split hero with an animated orbital signature visual." },
  { key: "hero-collage", label: "Hero · editorial collage", purpose: "Layered collage hero with type, frames and a tactile studio feel." },
  { key: "hero-kinetic", label: "Hero · kinetic type", purpose: "Typographic motion hero with marquee bands and a focus card." },
  { key: "hero-split-photo", label: "Hero · photo split", purpose: "Split hero led by the client's own photograph and clear next step." },
  { key: "hero-video-led", label: "Hero · video led", purpose: "Hero led by a short client video with reduced-motion fallback." },
  { key: "quick-actions-bar", label: "Quick actions bar", purpose: "Direct call, email and website routes without hunting." },
  { key: "facts-strip", label: "Facts strip", purpose: "Only verified, factual business details — no invented claims." },
  { key: "statement-editorial", label: "Statement editorial", purpose: "A concise point of view with an editorial split." },
  { key: "statement-split", label: "Statement split", purpose: "Short positioning statement paired with contact routes." },
  { key: "services-grid", label: "Services grid", purpose: "Three or four services explained in plain outcomes." },
  { key: "services-tabs", label: "Services tabs", purpose: "Interactive keyboard-accessible tabs for choosing a service." },
  { key: "services-list-editorial", label: "Services list editorial", purpose: "Rule-based editorial list for service-led brands." },
  { key: "experience-cards", label: "Experience cards", purpose: "What a visit feels like, using category-appropriate expectations." },
  { key: "process-steps-vertical", label: "Process steps vertical", purpose: "Numbered approach rows for calm, careful brands." },
  { key: "process-timeline", label: "Process timeline", purpose: "Horizontal/timeline process layout for editorial brands." },
  { key: "process-cards", label: "Process cards", purpose: "Bold card-based process steps for high-energy brands." },
  { key: "gallery-grid", label: "Gallery grid", purpose: "Client photo grid with graceful empty-state theme panels." },
  { key: "gallery-masonry", label: "Gallery masonry", purpose: "Asymmetric masonry composition for image-rich portfolios." },
  { key: "gallery-themed-panels", label: "Gallery themed panels", purpose: "Category-specific illustrated panels when no photos are uploaded." },
  { key: "gallery-video-reel", label: "Gallery video reel", purpose: "Short client video clips with accessible labels and controls." },
  { key: "editorial-band", label: "Editorial band", purpose: "Oversized typographic interlude with the core idea." },
  { key: "editorial-collage", label: "Editorial collage", purpose: "Layered brand statement composition." },
  { key: "faq-accordion", label: "FAQ accordion", purpose: "Category-relevant answers that reduce buying friction." },
  { key: "faq-two-column", label: "FAQ two column", purpose: "Compact FAQ layout for wider screens." },
  { key: "contact-closing", label: "Contact closing", purpose: "One unmistakable final call to action." },
  { key: "contact-card", label: "Contact card", purpose: "Consolidated phone, email, website and location note." },
  { key: "contact-quick-form", label: "Contact quick actions", purpose: "Pre-filled email subject route for a fast first message." },
  { key: "visit-local-presence", label: "Local presence", purpose: "Factual location/category context for local SEO clarity." },
  { key: "signature-orbit", label: "Signature · spatial orbit", purpose: "Animated orbital canvas signature moment." },
  { key: "signature-collage", label: "Signature · editorial collage", purpose: "Layered collage signature moment." },
  { key: "signature-kinetic", label: "Signature · kinetic type", purpose: "Kinetic typography signature moment." },
  { key: "footer-minimal", label: "Footer minimal", purpose: "Quiet legal and attribution footer." },
  { key: "footer-contact", label: "Footer contact", purpose: "Footer with contact route summary." },
  { key: "theme-toggle", label: "Paper / dark toggle", purpose: "Client-controlled persistent light or dark presentation." },
  { key: "ambient-sound", label: "Generative ambient sound", purpose: "Opt-in WebAudio sound bed for flagship previews; off by default." },
  { key: "generative-art", label: "Generative hero artwork", purpose: "Deterministic layered SVG artwork generated from direction and seed." },
  { key: "hero-cinema", label: "Hero · full-bleed cinema", purpose: "Filmic full-bleed video/photo hero with letterbox rhythm, scrim, rotating keywords and scroll cue." },
  { key: "hero-product-stage", label: "Hero · product stage", purpose: "Layered product/browser mockup stage with pointer depth and glass cards." },
  { key: "highlights-band", label: "Highlights / proof band", purpose: "Verified owner-supplied highlights in a quiet stat band." },
  { key: "bento-grid", label: "Bento story grid", purpose: "Asymmetric bento cards for services, proof and personality." },
  { key: "enquiry-builder", label: "Enquiry builder", purpose: "Client-side message builder that opens the visitor's email or WhatsApp with a pre-filled note." },
];

export const DIRECTION_KEYS = Object.keys(ART_DIRECTIONS);
export const MOMENT_KEYS = Object.keys(SIGNATURE_MOMENTS);

export function isArtDirectionKey(value: string): value is keyof typeof ART_DIRECTIONS {
  return Object.prototype.hasOwnProperty.call(ART_DIRECTIONS, value);
}

export function isSignatureMomentKey(value: string): value is keyof typeof SIGNATURE_MOMENTS {
  return Object.prototype.hasOwnProperty.call(SIGNATURE_MOMENTS, value);
}

export function directionForCategory(category: string | null | undefined): string {
  const c = String(category ?? "").toLowerCase();
  if (/automotive|autogas|garage|car\b|vehicle|tech|software|saas/.test(c)) return "cinematic_noir";
  if (/wellness|spa|restaurant|cafe|hospitality/.test(c)) return "organic_modern";
  const scoring = DIRECTION_KEYS.map((key) => {
    const d = ART_DIRECTIONS[key]!;
    const hit = d.bestFor.findIndex((tag) => c.includes(tag));
    return { key, score: hit === -1 ? 0 : d.bestFor.length - hit };
  }).sort((a, b) => b.score - a.score);
  return scoring[0]?.key ?? "monochrome_precision";
}
