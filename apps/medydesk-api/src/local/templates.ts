/**
 * Local-service playbook templates. They seed service names, sensible
 * durations and opening hours only - never prices, claims or reviews. Owners
 * edit everything before sharing their booking page.
 */
export type LocalTemplateKey = "salon" | "laundromat" | "dental" | "general";

export interface LocalTemplateSeed {
  key: LocalTemplateKey;
  label: string;
  description: string;
  seed: {
    displayName?: string;
    tagline: string;
    about: string;
    category?: string;
    hours: Record<string, { open: string; close: string; closed: boolean }>;
    services: Array<{ name: string; description: string; durationMinutes: number; kind: "service" | "meeting"; cycleDays?: number | null }>;
    faqQuestions: string[];
  };
}

export const LOCAL_TEMPLATES: LocalTemplateSeed[] = [
  {
    key: "salon",
    label: "Salon / barber / spa",
    description: "Hair, beauty and grooming services with rebooking cycles.",
    seed: {
      tagline: "Hair, beauty and grooming - booked around your day.",
      about: "Tell customers what makes your salon different, what services you offer and where to find you.",
      category: "Salon & beauty",
      hours: {
        mon: { open: "09:00", close: "19:00", closed: false },
        tue: { open: "09:00", close: "19:00", closed: false },
        wed: { open: "09:00", close: "19:00", closed: false },
        thu: { open: "09:00", close: "19:00", closed: false },
        fri: { open: "09:00", close: "20:00", closed: false },
        sat: { open: "09:00", close: "20:00", closed: false },
        sun: { open: "10:00", close: "16:00", closed: true },
      },
      services: [
        { name: "Haircut & styling", description: "Consultation, wash, cut and finish.", durationMinutes: 45, kind: "service", cycleDays: 28 },
        { name: "Colour service", description: "Full colour, highlights or root touch-up.", durationMinutes: 90, kind: "service", cycleDays: 42 },
        { name: "Braids & protective styles", description: "Box braids, cornrows and protective styling.", durationMinutes: 120, kind: "service", cycleDays: 35 },
        { name: "Facial / grooming treatment", description: "Cleanse, treatment and finish.", durationMinutes: 60, kind: "service", cycleDays: 30 },
      ],
      faqQuestions: [
        "Do I need to book in advance?",
        "How should I prepare for my appointment?",
        "Do you take walk-ins?",
        "How do I reschedule?",
      ],
    },
  },
  {
    key: "laundromat",
    label: "Laundromat / laundry & dry cleaning",
    description: "Wash & fold, dry cleaning and pickup/delivery.",
    seed: {
      tagline: "Fresh laundry, folded and delivered on time.",
      about: "Explain your pickup and delivery area, turnaround and how customers should prepare their laundry.",
      category: "Laundry & dry cleaning",
      hours: {
        mon: { open: "08:00", close: "18:00", closed: false },
        tue: { open: "08:00", close: "18:00", closed: false },
        wed: { open: "08:00", close: "18:00", closed: false },
        thu: { open: "08:00", close: "18:00", closed: false },
        fri: { open: "08:00", close: "18:00", closed: false },
        sat: { open: "08:00", close: "18:00", closed: false },
        sun: { open: "10:00", close: "16:00", closed: false },
      },
      services: [
        { name: "Wash & fold pickup", description: "Scheduled pickup slot for everyday laundry.", durationMinutes: 30, kind: "service", cycleDays: 7 },
        { name: "Dry cleaning pickup", description: "Scheduled pickup for suits, dresses, coats and delicates.", durationMinutes: 30, kind: "service", cycleDays: 14 },
        { name: "Bulky items (duvets & curtains)", description: "Drop-off or pickup slot for bulky household items.", durationMinutes: 45, kind: "service", cycleDays: 30 },
        { name: "Office / Airbnb linen pickup", description: "Recurring linen and uniform pickup slot.", durationMinutes: 45, kind: "service", cycleDays: 7 },
      ],
      faqQuestions: [
        "Which areas do you pick up from?",
        "How long does wash and fold take?",
        "How should I separate my laundry?",
        "How do I pay?",
      ],
    },
  },
  {
    key: "dental",
    label: "Dental / clinic / wellness",
    description: "Check-ups, treatments and follow-up reviews.",
    seed: {
      tagline: "Calm, clear care for every visit.",
      about: "Describe your clinic, team, approach to care and what a first visit looks like.",
      category: "Dental & wellness",
      hours: {
        mon: { open: "08:00", close: "17:00", closed: false },
        tue: { open: "08:00", close: "17:00", closed: false },
        wed: { open: "08:00", close: "17:00", closed: false },
        thu: { open: "08:00", close: "17:00", closed: false },
        fri: { open: "08:00", close: "17:00", closed: false },
        sat: { open: "09:00", close: "13:00", closed: false },
        sun: { open: "09:00", close: "13:00", closed: true },
      },
      services: [
        { name: "Consultation", description: "Discuss your needs and options with the team.", durationMinutes: 30, kind: "service", cycleDays: null },
        { name: "Check-up & cleaning", description: "Routine examination and hygiene appointment.", durationMinutes: 45, kind: "service", cycleDays: 180 },
        { name: "Treatment appointment", description: "Booked treatment slot for existing patients.", durationMinutes: 60, kind: "service", cycleDays: null },
        { name: "Follow-up review", description: "Short review after treatment.", durationMinutes: 20, kind: "service", cycleDays: 14 },
      ],
      faqQuestions: [
        "What should I bring to my first visit?",
        "How long does a check-up take?",
        "Do you handle insurance or corporate panels?",
        "How do I reschedule or cancel?",
      ],
    },
  },
  {
    key: "general",
    label: "General service / meeting bookings",
    description: "Any service business or B2B discovery calls.",
    seed: {
      tagline: "Book a service or a conversation online.",
      about: "Tell clients what you do, who you help and what happens after they book.",
      category: "Professional services",
      hours: {
        mon: { open: "09:00", close: "17:00", closed: false },
        tue: { open: "09:00", close: "17:00", closed: false },
        wed: { open: "09:00", close: "17:00", closed: false },
        thu: { open: "09:00", close: "17:00", closed: false },
        fri: { open: "09:00", close: "17:00", closed: false },
        sat: { open: "09:00", close: "13:00", closed: true },
        sun: { open: "09:00", close: "13:00", closed: true },
      },
      services: [
        { name: "Discovery call", description: "A short conversation about what you need and how we can help.", durationMinutes: 30, kind: "meeting", cycleDays: 90 },
        { name: "Standard appointment", description: "Regular service or consultation appointment.", durationMinutes: 60, kind: "service", cycleDays: 60 },
      ],
      faqQuestions: [
        "What happens after I book?",
        "How do I reschedule?",
        "Where are you located?",
      ],
    },
  },
];

export function localTemplate(key: string): LocalTemplateSeed | null {
  const normalised = String(key ?? "").trim().toLowerCase();
  const alias = normalised === "barber" || normalised === "spa" || normalised === "beauty"
    ? "salon"
    : normalised === "laundry" || normalised === "laundry_dry_cleaning"
      ? "laundromat"
      : normalised === "clinic" || normalised === "wellness"
        ? "dental"
        : normalised;
  return LOCAL_TEMPLATES.find((t) => t.key === alias) ?? null;
}

/** Suggest a template from free text (profile description/category). */
export function suggestLocalTemplate(text: string): LocalTemplateKey {
  const t = text.toLowerCase();
  if (/(salon|barber|spa|nails|braids|hair|beauty|makeup|facial|lash)/.test(t)) return "salon";
  if (/(laundromat|laundry|dry clean|wash and fold|dryclean)/.test(t)) return "laundromat";
  if (/(dental|dentist|clinic|hospital|doctor|physio|therapy|wellness|pharmacy)/.test(t)) return "dental";
  return "general";
}
