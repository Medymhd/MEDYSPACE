/**
 * Local growth / front desk domain: services, opening hours, booking slots,
 * calendar files and customer messaging. Pure functions so they are testable
 * without a database. All business times are East Africa Time (UTC+3,
 * Africa/Nairobi, no daylight saving).
 */
import { randomBytes } from "node:crypto";

export const EAT_OFFSET_MINUTES = 180;
export const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type DayKey = (typeof DAY_KEYS)[number];
export const DAY_LABELS: Record<DayKey, string> = {
  mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday",
};

export interface DayHours {
  open: string;
  close: string;
  closed: boolean;
}

export interface LocalService {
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

export interface LocalFaq {
  id: string;
  q: string;
  a: string;
}

export interface LocalConfig {
  displayName: string;
  tagline: string;
  about: string;
  category: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  mapUrl: string;
  reviewLink: string;
  currency: string;
  hours: Record<DayKey, DayHours>;
  slotStepMinutes: number;
  bufferMinutes: number;
  capacity: number;
  leadTimeHours: number;
  maxDaysAhead: number;
  bookingToken: string;
  services: LocalService[];
  faq: LocalFaq[];
  template: string;
  updatedAt: string;
}

export type BookingStatus = "pending" | "confirmed" | "completed" | "cancelled" | "no_show";

export interface LocalBooking {
  id: string;
  ref: string;
  serviceId: string;
  serviceName: string;
  kind: "service" | "meeting";
  date: string;
  time: string;
  durationMinutes: number;
  customerName: string;
  phone: string;
  email: string;
  notes: string;
  status: BookingStatus;
  leadId: string | null;
  createdAt: string;
  updatedAt: string;
  reminderSentAt: string | null;
  source: "public_page" | "manual";
}

export interface LocalCustomer {
  id: string;
  name: string;
  phone: string;
  email: string;
  tags: string[];
  notes: string;
  lastVisitDate: string | null;
  totalBookings: number;
  createdAt: string;
  updatedAt: string;
}

export interface LocalTask {
  id: string;
  title: string;
  dueDate: string;
  leadId: string | null;
  done: boolean;
  createdAt: string;
  completedAt: string | null;
}

export interface LocalState {
  bookings: LocalBooking[];
  customers: LocalCustomer[];
  tasks: LocalTask[];
  updatedAt: string;
}

function obj(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

export function hhmmValid(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [h, m] = value.split(":").map(Number);
  return Number(h) >= 0 && Number(h) <= 23 && Number(m) >= 0 && Number(m) <= 59;
}

export function defaultHours(): Record<DayKey, DayHours> {
  return {
    mon: { open: "09:00", close: "17:00", closed: false },
    tue: { open: "09:00", close: "17:00", closed: false },
    wed: { open: "09:00", close: "17:00", closed: false },
    thu: { open: "09:00", close: "17:00", closed: false },
    fri: { open: "09:00", close: "17:00", closed: false },
    sat: { open: "09:00", close: "13:00", closed: true },
    sun: { open: "09:00", close: "13:00", closed: true },
  };
}

export function defaultLocalConfig(): LocalConfig {
  return {
    displayName: "",
    tagline: "",
    about: "",
    category: "",
    phone: "",
    whatsapp: "",
    email: "",
    address: "",
    mapUrl: "",
    reviewLink: "",
    currency: "KES",
    hours: defaultHours(),
    slotStepMinutes: 30,
    bufferMinutes: 0,
    capacity: 1,
    leadTimeHours: 2,
    maxDaysAhead: 45,
    bookingToken: newBookingToken(),
    services: [],
    faq: [],
    template: "general",
    updatedAt: new Date().toISOString(),
  };
}

export function newBookingToken(): string {
  return randomBytes(12).toString("base64url");
}

function normaliseHours(raw: unknown, fallback: Record<DayKey, DayHours>): Record<DayKey, DayHours> {
  const row = obj(raw);
  const out = { ...fallback };
  for (const day of DAY_KEYS) {
    const value = obj(row[day]);
    if (!Object.keys(value).length) continue;
    const base = fallback[day] ?? { open: "09:00", close: "17:00", closed: true };
    const open = text(value.open, 5) || base.open;
    const close = text(value.close, 5) || base.close;
    const closed = typeof value.closed === "boolean" ? value.closed : base.closed;
    out[day] = {
      open: hhmmValid(open) ? open : base.open,
      close: hhmmValid(close) ? close : base.close,
      closed,
    };
  }
  return out;
}

function normaliseService(raw: unknown, index: number): LocalService | null {
  const row = obj(raw);
  const name = text(row.name, 120);
  if (!name) return null;
  return {
    id: text(row.id, 60) || `svc_${randomBytes(5).toString("hex")}_${index}`,
    name,
    description: text(row.description, 400),
    price: text(row.price, 60),
    durationMinutes: intIn(row.durationMinutes, 10, 720, 30),
    kind: row.kind === "meeting" ? "meeting" : "service",
    active: row.active !== false,
    cycleDays: row.cycleDays === null || row.cycleDays === "" || row.cycleDays === undefined
      ? null
      : intIn(row.cycleDays, 1, 730, 30),
    depositPct: row.depositPct === null || row.depositPct === "" || row.depositPct === undefined
      ? null
      : intIn(row.depositPct, 0, 100, 0),
  };
}

function normaliseFaq(raw: unknown, index: number): LocalFaq | null {
  const row = obj(raw);
  const q = text(row.q, 200);
  if (!q) return null;
  return {
    id: text(row.id, 60) || `faq_${randomBytes(4).toString("hex")}_${index}`,
    q,
    a: text(row.a, 1000),
  };
}

export function normaliseLocalConfig(raw: unknown, base: LocalConfig = defaultLocalConfig()): LocalConfig {
  const row = obj(raw);
  const has = (key: string) => Object.prototype.hasOwnProperty.call(row, key);
  const pick = (key: string, max: number, fallback: string) => (has(key) ? text(row[key], max) : fallback);
  const services = has("services") && Array.isArray(row.services)
    ? row.services.map(normaliseService).filter((s): s is LocalService => Boolean(s)).slice(0, 40)
    : base.services;
  const faq = has("faq") && Array.isArray(row.faq)
    ? row.faq.map(normaliseFaq).filter((f): f is LocalFaq => Boolean(f)).slice(0, 40)
    : base.faq;
  return {
    displayName: pick("displayName", 140, base.displayName),
    tagline: pick("tagline", 220, base.tagline),
    about: pick("about", 1200, base.about),
    category: pick("category", 100, base.category),
    phone: pick("phone", 60, base.phone),
    whatsapp: pick("whatsapp", 60, base.whatsapp),
    email: pick("email", 160, base.email),
    address: pick("address", 240, base.address),
    mapUrl: pick("mapUrl", 400, base.mapUrl),
    reviewLink: pick("reviewLink", 400, base.reviewLink),
    currency: pick("currency", 8, base.currency) || "KES",
    hours: has("hours") ? normaliseHours(row.hours, base.hours) : base.hours,
    slotStepMinutes: has("slotStepMinutes") ? intIn(row.slotStepMinutes, 10, 240, base.slotStepMinutes) : base.slotStepMinutes,
    bufferMinutes: has("bufferMinutes") ? intIn(row.bufferMinutes, 0, 240, base.bufferMinutes) : base.bufferMinutes,
    capacity: has("capacity") ? intIn(row.capacity, 1, 20, base.capacity) : base.capacity,
    leadTimeHours: has("leadTimeHours") ? intIn(row.leadTimeHours, 0, 336, base.leadTimeHours) : base.leadTimeHours,
    maxDaysAhead: has("maxDaysAhead") ? intIn(row.maxDaysAhead, 1, 180, base.maxDaysAhead) : base.maxDaysAhead,
    bookingToken: (has("bookingToken") && typeof row.bookingToken === "string" && row.bookingToken.trim().length >= 8
      ? text(row.bookingToken, 80)
      : base.bookingToken) || newBookingToken(),
    services,
    faq,
    template: pick("template", 40, base.template) || base.template,
    updatedAt: new Date().toISOString(),
  };
}

export function normaliseLocalBooking(raw: unknown): LocalBooking | null {
  const row = obj(raw);
  const id = text(row.id, 80);
  const date = text(row.date, 10);
  const time = text(row.time, 5);
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !hhmmValid(time)) return null;
  const statusRaw = text(row.status, 20);
  const status: BookingStatus = ["pending", "confirmed", "completed", "cancelled", "no_show"].includes(statusRaw)
    ? (statusRaw as BookingStatus)
    : "pending";
  return {
    id,
    ref: text(row.ref, 30) || bookingRef(id),
    serviceId: text(row.serviceId, 80),
    serviceName: text(row.serviceName, 140) || "Appointment",
    kind: row.kind === "meeting" ? "meeting" : "service",
    date,
    time,
    durationMinutes: intIn(row.durationMinutes, 10, 720, 30),
    customerName: text(row.customerName, 140) || "Customer",
    phone: text(row.phone, 60),
    email: text(row.email, 160),
    notes: text(row.notes, 1000),
    status,
    leadId: text(row.leadId, 80) || null,
    createdAt: text(row.createdAt, 40) || new Date().toISOString(),
    updatedAt: text(row.updatedAt, 40) || new Date().toISOString(),
    reminderSentAt: text(row.reminderSentAt, 40) || null,
    source: row.source === "manual" ? "manual" : "public_page",
  };
}

export function normaliseLocalCustomer(raw: unknown): LocalCustomer | null {
  const row = obj(raw);
  const id = text(row.id, 80);
  if (!id) return null;
  return {
    id,
    name: text(row.name, 140) || "Customer",
    phone: text(row.phone, 60),
    email: text(row.email, 160),
    tags: Array.isArray(row.tags) ? row.tags.map((t) => text(t, 40)).filter(Boolean).slice(0, 12) : [],
    notes: text(row.notes, 1000),
    lastVisitDate: text(row.lastVisitDate, 10) || null,
    totalBookings: intIn(row.totalBookings, 0, 100000, 0),
    createdAt: text(row.createdAt, 40) || new Date().toISOString(),
    updatedAt: text(row.updatedAt, 40) || new Date().toISOString(),
  };
}

export function normaliseLocalTask(raw: unknown): LocalTask | null {
  const row = obj(raw);
  const id = text(row.id, 80);
  const title = text(row.title, 200);
  if (!id || !title) return null;
  return {
    id,
    title,
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(text(row.dueDate, 10)) ? text(row.dueDate, 10) : "",
    leadId: text(row.leadId, 80) || null,
    done: row.done === true,
    createdAt: text(row.createdAt, 40) || new Date().toISOString(),
    completedAt: text(row.completedAt, 40) || null,
  };
}

export function normaliseLocalState(raw: unknown): LocalState {
  const row = obj(raw);
  return {
    bookings: Array.isArray(row.bookings)
      ? row.bookings.map(normaliseLocalBooking).filter((b): b is LocalBooking => Boolean(b)).slice(0, 1000)
      : [],
    customers: Array.isArray(row.customers)
      ? row.customers.map(normaliseLocalCustomer).filter((c): c is LocalCustomer => Boolean(c)).slice(0, 1000)
      : [],
    tasks: Array.isArray(row.tasks)
      ? row.tasks.map(normaliseLocalTask).filter((t): t is LocalTask => Boolean(t)).slice(0, 500)
      : [],
    updatedAt: text(row.updatedAt, 40) || new Date().toISOString(),
  };
}

export function bookingRef(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return `BK-${hash.toString(36).toUpperCase().slice(0, 5).padStart(5, "0")}`;
}

// ---------------------------------------------------------------------------
// Dates and slots (EAT)
// ---------------------------------------------------------------------------

export function eatDateParts(now: Date): { date: string; minutes: number } {
  const shifted = new Date(now.getTime() + EAT_OFFSET_MINUTES * 60_000);
  const date = shifted.toISOString().slice(0, 10);
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  return { date, minutes };
}

export function todayEat(now: Date = new Date()): string {
  return eatDateParts(now).date;
}

export function addDaysIso(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekdayKey(date: string): DayKey {
  const d = new Date(`${date}T00:00:00.000Z`);
  return DAY_KEYS[d.getUTCDay()] ?? "sun";
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function hhmmOf(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export interface SlotInfo {
  date: string;
  serviceId: string;
  slots: string[];
  reason?: "invalid_date" | "closed" | "outside_window" | "full" | "past";
}

/** Compute bookable start times for one service on one date (EAT). */
export function availableSlots(
  config: LocalConfig,
  bookings: LocalBooking[],
  date: string,
  serviceId: string,
  now: Date = new Date(),
): SlotInfo {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { date, serviceId, slots: [], reason: "invalid_date" };
  const service = config.services.find((s) => s.id === serviceId && s.active);
  if (!service) return { date, serviceId, slots: [], reason: "invalid_date" };
  const today = todayEat(now);
  const maxDate = addDaysIso(today, config.maxDaysAhead);
  if (date < today || date > maxDate) return { date, serviceId, slots: [], reason: "outside_window" };
  const day = config.hours[weekdayKey(date)];
  if (!day || day.closed) return { date, serviceId, slots: [], reason: "closed" };
  const openMin = minutesOf(day.open);
  const closeMin = minutesOf(day.close);
  if (closeMin <= openMin) return { date, serviceId, slots: [], reason: "closed" };
  const step = Math.max(10, config.slotStepMinutes || 30);
  const duration = service.durationMinutes;
  const buffer = Math.max(0, config.bufferMinutes || 0);
  const nowParts = eatDateParts(now);
  const earliest = date === today ? nowParts.minutes + Math.max(0, config.leadTimeHours || 0) * 60 : -1;
  const active = bookings.filter(
    (b) => b.date === date && !["cancelled", "no_show"].includes(b.status) && b.serviceId !== "__blocked__",
  );
  const slots: string[] = [];
  for (let start = openMin; start + duration <= closeMin; start += step) {
    if (date === today && start < earliest) continue;
    const end = start + duration;
    let overlapping = 0;
    for (const b of active) {
      const bStart = minutesOf(b.time);
      const bEnd = bStart + b.durationMinutes + buffer;
      const candidateEnd = end + buffer;
      if (start < bEnd && bStart < candidateEnd) overlapping += 1;
    }
    if (overlapping < Math.max(1, config.capacity || 1)) slots.push(hhmmOf(start));
  }
  return slots.length
    ? { date, serviceId, slots }
    : { date, serviceId, slots, reason: "full" };
}

export interface BookingRequest {
  serviceId: string;
  date: string;
  time: string;
  customerName: string;
  phone?: string;
  email?: string;
  notes?: string;
}

export function validateBookingRequest(
  raw: unknown,
): { ok: true; value: BookingRequest } | { ok: false; error: string; fields?: string[] } {
  const row = obj(raw);
  const serviceId = text(row.serviceId, 80);
  const date = text(row.date, 10);
  const time = text(row.time, 5);
  const customerName = text(row.customerName ?? row.name, 140);
  const phone = text(row.phone, 60);
  const email = text(row.email, 160);
  const notes = text(row.notes ?? row.message, 1000);
  const fields: string[] = [];
  if (!serviceId) fields.push("serviceId");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fields.push("date");
  if (!hhmmValid(time)) fields.push("time");
  if (customerName.length < 2) fields.push("name");
  if (!phone && !email) fields.push("contact");
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fields.push("email");
  if (fields.length) return { ok: false, error: "invalid_booking", fields };
  return { ok: true, value: { serviceId, date, time, customerName, phone, email, notes } };
}

export function publicConfig(config: LocalConfig): Record<string, unknown> {
  return {
    displayName: config.displayName,
    tagline: config.tagline,
    about: config.about,
    category: config.category,
    phone: config.phone,
    whatsapp: config.whatsapp,
    email: config.email,
    address: config.address,
    mapUrl: config.mapUrl,
    reviewLink: config.reviewLink,
    currency: config.currency,
    hours: config.hours,
    slotStepMinutes: config.slotStepMinutes,
    leadTimeHours: config.leadTimeHours,
    maxDaysAhead: config.maxDaysAhead,
    services: config.services.filter((s) => s.active).map((s) => ({
      id: s.id, name: s.name, description: s.description, price: s.price,
      durationMinutes: s.durationMinutes, kind: s.kind, depositPct: s.depositPct, cycleDays: s.cycleDays,
    })),
    faq: config.faq.filter((f) => f.a.trim()).map((f) => ({ q: f.q, a: f.a })),
    today: todayEat(),
  };
}

export function icsEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsUtc(date: string, minutes: number): string {
  const utcMinutes = minutes - EAT_OFFSET_MINUTES;
  const base = new Date(`${date}T00:00:00.000Z`);
  base.setUTCMinutes(base.getUTCMinutes() + utcMinutes);
  return `${base.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`;
}

/** RFC 5545 calendar file for a booking (EAT converted to UTC). */
export function buildBookingIcs(booking: LocalBooking, config: LocalConfig): string {
  const startMin = minutesOf(booking.time);
  const start = icsUtc(booking.date, startMin);
  const end = icsUtc(booking.date, startMin + booking.durationMinutes);
  const title = `${config.displayName || "Appointment"} - ${booking.serviceName}`;
  const location = config.address || "";
  const description = [
    `Booking reference: ${booking.ref}`,
    config.phone ? `Phone: ${config.phone}` : "",
    booking.notes ? `Notes: ${booking.notes}` : "",
  ].filter(Boolean).join("\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MEDYSPACE Desk//Booking//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${booking.id}@medyspace.desk`,
    `DTSTAMP:${icsUtc(todayEat(new Date()), 0)}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${icsEscape(title)}`,
    ...(location ? [`LOCATION:${icsEscape(location)}`] : []),
    `DESCRIPTION:${icsEscape(description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export function formatDayHours(day: DayHours): string {
  return day.closed ? "Closed" : `${day.open} - ${day.close}`;
}

export function bookingWhen(booking: Pick<LocalBooking, "date" | "time" | "durationMinutes">): string {
  return `${booking.date} at ${booking.time}`;
}

export function reminderMessage(booking: Pick<LocalBooking, "customerName" | "serviceName" | "date" | "time" | "ref">, config: LocalConfig): string {
  const business = config.displayName || "us";
  return `Hi ${booking.customerName}, this is a reminder of your ${booking.serviceName} appointment at ${business} on ${booking.date} at ${booking.time} (ref ${booking.ref}). Reply here if you need to reschedule.`;
}

export function rebookMessage(customer: Pick<LocalCustomer, "name" | "lastVisitDate">, config: LocalConfig, serviceName?: string | null): string {
  const business = config.displayName || "us";
  return `Hi ${customer.name}, thank you for visiting ${business}${serviceName ? ` for ${serviceName}` : ""}${customer.lastVisitDate ? ` on ${customer.lastVisitDate}` : ""}. It may be time for your next visit - reply here or book online and we will reserve a slot that suits you.`;
}

export function paymentNote(service: Pick<LocalService, "price" | "depositPct">, currency: string): string {
  const parts: string[] = [];
  if (service.price) parts.push(`Price: ${service.price}`);
  if (service.depositPct && service.depositPct > 0) parts.push(`Deposit: ${service.depositPct}%`);
  if (!parts.length) return "";
  return `${parts.join(" · ")} (${currency})`;
}

/** Quick reply for a customer question using only configured facts. */
export interface LocalQuickReplyFacts {
  displayName: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  mapUrl: string;
  hours: Record<DayKey, DayHours>;
  services: LocalService[];
  faq: LocalFaq[];
  bookingLinkFallback?: string;
}

export function deterministicLocalQuickReply(question: string, config: LocalQuickReplyFacts): string {
  const q = question.toLowerCase().trim();
  const business = config.displayName || "us";
  const answered = config.faq.find((f) => f.a.trim() && q.includes(f.q.toLowerCase().slice(0, Math.min(12, f.q.length))));
  if (answered) return answered.a;
  for (const f of config.faq) {
    if (!f.a.trim()) continue;
    const keywords = f.q.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
    if (keywords.some((k) => q.includes(k))) return f.a;
  }
  const day = config.hours[weekdayKey(todayEat())];
  const hoursToday = day?.closed ? "We are closed today" : day ? `Today we are open ${day.open} - ${day.close}` : "";
  const contact = [config.whatsapp || config.phone ? `WhatsApp/call ${config.whatsapp || config.phone}` : "", config.email ? `email ${config.email}` : ""].filter(Boolean).join(" or ");
  if (/open|hours|time|when|closed/.test(q)) {
    const week = DAY_KEYS.map((k) => `${DAY_LABELS[k].slice(0, 3)} ${formatDayHours(config.hours[k])}`).join(", ");
    return `${hoursToday ? `${hoursToday}. ` : ""}Our hours: ${week}.`;
  }
  if (/where|location|address|direction|find/.test(q)) {
    return config.address ? `We are at ${config.address}.${config.mapUrl ? ` Map: ${config.mapUrl}` : ""}` : "Reply here and we will share exact directions.";
  }
  if (/price|cost|how much|charge|fee/.test(q)) {
    const priced = config.services.filter((s) => s.active && s.price).slice(0, 4).map((s) => `${s.name}: ${s.price}`).join("; ");
    return priced ? `Our listed prices: ${priced}. ${contact ? `For a specific request, ${contact}.` : ""}` : `Prices depend on the service - ${contact || "send us details"} and we will confirm before you book.`;
  }
  if (/book|appointment|slot|available|schedule/.test(q)) {
    const services = config.services.filter((s) => s.active).slice(0, 5).map((s) => s.name).join(", ");
    return `You can book online${config.bookingLinkFallback ? ` here: ${config.bookingLinkFallback}` : ""}.${services ? ` Services: ${services}.` : ""}${contact ? ` Or ${contact}.` : ""}`;
  }
  if (/service|offer|do you/.test(q)) {
    const services = config.services.filter((s) => s.active).slice(0, 6).map((s) => `${s.name}${s.price ? ` (${s.price})` : ""}`).join(", ");
    return services ? `At ${business} we offer: ${services}.${contact ? ` ${contact} to book.` : ""}` : `Send us a message and we will share what we offer at ${business}.`;
  }
  return `Hi, thanks for contacting ${business}. ${contact ? `You can reach us on ${contact}.` : "Reply here"} We will help with your question right away.`;
}
