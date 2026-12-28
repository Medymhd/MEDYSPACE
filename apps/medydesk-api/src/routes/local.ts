/**
 * Local growth ("Front Desk") routes: service menu, opening hours, public
 * booking page, appointments, customers, reminders and tasks.
 *
 * Config lives in Workspace.policyJson.local and state in .localState so no
 * migration is needed. Every public booking creates or links a Desk lead and
 * appends a plain-language notification; no message is sent automatically.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { env } from "../env.js";
import {
  asJsonObject,
  cleanText,
  emailLooksValid,
  phoneDigits,
  pushWorkspaceNotification,
  savePolicySection,
  whatsappNumber,
  type Json,
} from "../workspaceState.js";
import {
  availableSlots,
  bookingRef,
  buildBookingIcs,
  defaultLocalConfig,
  deterministicLocalQuickReply,
  newBookingToken,
  normaliseLocalConfig,
  normaliseLocalState,
  publicConfig,
  reminderMessage,
  rebookMessage,
  todayEat,
  validateBookingRequest,
  type BookingRequest,
  type LocalBooking,
  type LocalConfig,
  type LocalCustomer,
  type LocalService,
  type LocalState,
  type LocalTask,
} from "../local/booking.js";
import { LOCAL_TEMPLATES, localTemplate, suggestLocalTemplate } from "../local/templates.js";
import { bookingPageHeaders, buildBookingPageHtml } from "../local/publicPage.js";
import { assertRole } from "./workspaces.js";
import { mergeTruthFromLocal } from "../growth/truth.js";
import { attributionFromRequest, recordGrowthEvent } from "../growth/events.js";

interface LeadAttribution {
  source: string;
  medium: string;
  campaign: string;
  content: string;
  referrer: string;
}

type BookingWithWorkspace = { workspaceId: string; config: LocalConfig; state: LocalState };

function bodyOf(req: FastifyRequest): Json {
  const body = (req.body ?? {}) as unknown;
  return typeof body === "object" && body !== null ? (body as Json) : {};
}

function queryOf(req: FastifyRequest): Json {
  const query = (req.query ?? {}) as unknown;
  return typeof query === "object" && query !== null ? (query as Json) : {};
}

function workspaceOf(req: FastifyRequest, body: Json = {}): string {
  const q = queryOf(req);
  if (typeof q.workspaceId === "string" && q.workspaceId.trim()) return q.workspaceId.trim();
  if (typeof body.workspaceId === "string" && body.workspaceId.trim()) return body.workspaceId.trim();
  return "";
}

function nowIso(): string {
  return new Date().toISOString();
}

async function readLocal(db: PrismaClient, workspaceId: string): Promise<{ config: LocalConfig; state: LocalState; policy: Json }> {
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { policyJson: true } });
  const policy = asJsonObject(workspace?.policyJson);
  const config = normaliseLocalConfig(policy.local, defaultLocalConfig());
  const state = normaliseLocalState(policy.localState);
  return { config, state, policy };
}

async function writeConfig(db: PrismaClient, workspaceId: string, config: LocalConfig): Promise<void> {
  await savePolicySection(db, workspaceId, "local", config);
}

async function writeState(db: PrismaClient, workspaceId: string, state: LocalState): Promise<void> {
  state.updatedAt = nowIso();
  await savePolicySection(db, workspaceId, "localState", state);
}

async function findWorkspaceByBookingToken(db: PrismaClient, token: string): Promise<{ workspaceId: string; config: LocalConfig; state: LocalState } | null> {
  if (!token || token.length < 8) return null;
  const workspace = await db.workspace.findFirst({
    where: { policyJson: { path: ["local", "bookingToken"], equals: token } },
    select: { id: true, policyJson: true },
  });
  if (!workspace) return null;
  const policy = asJsonObject(workspace.policyJson);
  const config = normaliseLocalConfig(policy.local, defaultLocalConfig());
  if (config.bookingToken !== token) return null;
  return { workspaceId: workspace.id, config, state: normaliseLocalState(policy.localState) };
}

/** In-memory public booking rate limiter (per token + IP). */
const bookingHits = new Map<string, { count: number; resetAt: number }>();
function publicRateLimited(key: string, limit = 12, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const entry = bookingHits.get(key);
  if (!entry || entry.resetAt < now) {
    bookingHits.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

function publicBookingView(booking: LocalBooking) {
  return {
    id: booking.id,
    ref: booking.ref,
    serviceId: booking.serviceId,
    serviceName: booking.serviceName,
    kind: booking.kind,
    date: booking.date,
    time: booking.time,
    durationMinutes: booking.durationMinutes,
    status: booking.status,
  };
}

function contactLinksFor(config: LocalConfig, message: string, to?: { phone?: string | null; email?: string | null; name?: string | null }) {
  const waNumber = whatsappNumber(to?.phone || config.whatsapp || config.phone);
  const email = String(to?.email || "").trim();
  const subject = config.displayName ? `${config.displayName}` : "Message";
  const links: Array<{ label: string; href: string }> = [];
  if (waNumber) links.push({ label: "WhatsApp", href: `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}` });
  const smsNumber = phoneDigits(to?.phone || config.phone);
  if (smsNumber) links.push({ label: "SMS", href: `sms:${smsNumber}?body=${encodeURIComponent(message)}` });
  if (email && emailLooksValid(email)) links.push({ label: "Email", href: `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}` });
  else if (config.email && emailLooksValid(config.email)) links.push({ label: "Email business", href: `mailto:${config.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}` });
  return links;
}

function upsertCustomer(state: LocalState, booking: Pick<LocalBooking, "customerName" | "phone" | "email">): LocalCustomer {
  const phone = phoneDigits(booking.phone);
  const email = booking.email.trim().toLowerCase();
  let customer = state.customers.find((c) =>
    (email && c.email.toLowerCase() === email) || (phone && phoneDigits(c.phone) === phone),
  );
  if (!customer) {
    customer = {
      id: `cus_${randomUUID().slice(0, 10)}`,
      name: booking.customerName,
      phone: booking.phone,
      email: booking.email,
      tags: [],
      notes: "",
      lastVisitDate: null,
      totalBookings: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.customers.unshift(customer);
  } else {
    customer.name = booking.customerName || customer.name;
    customer.phone = booking.phone || customer.phone;
    customer.email = booking.email || customer.email;
    customer.updatedAt = nowIso();
  }
  customer.totalBookings += 1;
  return customer;
}

async function createOrLinkLead(
  db: PrismaClient,
  workspaceId: string,
  config: LocalConfig,
  booking: LocalBooking,
  attribution?: LeadAttribution,
): Promise<string | null> {
  try {
    const email = booking.email.trim().toLowerCase();
    const phone = phoneDigits(booking.phone);
    const or: Array<Record<string, unknown>> = [];
    if (email) or.push({ email });
    if (phone) or.push({ phone: booking.phone });
    const existing = or.length
      ? await db.deskLead.findFirst({ where: { workspaceId, OR: or as never }, orderBy: { updatedAt: "desc" } })
      : null;
    const bookingLine = `Booking ${booking.ref}: ${booking.serviceName} on ${booking.date} at ${booking.time}${booking.notes ? ` - ${booking.notes}` : ""}`;
    if (existing) {
      const qualification = asJsonObject(existing.qualificationJson);
      const nextQualification = {
        ...qualification,
        booking: { ref: booking.ref, serviceId: booking.serviceId, serviceName: booking.serviceName, date: booking.date, time: booking.time, kind: booking.kind },
        ...(attribution ? { attribution: { ...(asJsonObject(qualification.attribution)), ...attribution } } : {}),
      };
      const stage = booking.kind === "meeting" && ["New", ""].includes(existing.stage)
        ? "Call booked"
        : existing.stage;
      await db.deskLead.update({
        where: { id: existing.id },
        data: {
          stage,
          notes: existing.notes ? `${existing.notes}\n${bookingLine}` : bookingLine,
          qualificationJson: nextQualification as never,
        },
      });
      return existing.id;
    }
    const created = await db.deskLead.create({
      data: {
        workspaceId,
        business: booking.customerName,
        category: config.category || booking.serviceName,
        area: config.address || null,
        source: "Booking page",
        stage: booking.kind === "meeting" ? "Call booked" : "New",
        contactName: booking.customerName,
        email: booking.email || null,
        phone: booking.phone || null,
        notes: bookingLine,
        qualificationJson: {
          booking: { ref: booking.ref, serviceId: booking.serviceId, serviceName: booking.serviceName, date: booking.date, time: booking.time, kind: booking.kind },
          ...(attribution ? { attribution } : {}),
        } as never,
      },
      select: { id: true },
    });
    return created.id;
  } catch {
    return null;
  }
}

interface PersistBookingInput {
  workspaceId: string;
  config: LocalConfig;
  state: LocalState;
  service: LocalService;
  request: BookingRequest;
  source: LocalBooking["source"];
  attribution?: LeadAttribution;
  skipSlotCheck?: boolean;
  now?: Date;
}

async function persistBooking(db: PrismaClient, input: PersistBookingInput): Promise<{ booking: LocalBooking; state: LocalState }> {
  const { config, state, service, request, workspaceId } = input;
  const now = input.now ?? new Date();
  if (!input.skipSlotCheck) {
    const slots = availableSlots(config, state.bookings, request.date, service.id, now);
    if (!slots.slots.includes(request.time)) {
      const reason = !slots.slots.length && slots.reason === "closed"
        ? "The business is closed on that day."
        : !slots.slots.length && slots.reason === "outside_window"
          ? "That date is outside the booking window."
          : "That time is no longer available.";
      throw Object.assign(new Error("slot_unavailable"), { statusCode: 409, hint: reason });
    }
  }
  const id = `bk_${randomUUID().slice(0, 12)}`;
  const booking: LocalBooking = {
    id,
    ref: bookingRef(id),
    serviceId: service.id,
    serviceName: service.name,
    kind: service.kind,
    date: request.date,
    time: request.time,
    durationMinutes: service.durationMinutes,
    customerName: request.customerName,
    phone: request.phone ?? "",
    email: request.email ?? "",
    notes: request.notes ?? "",
    status: input.source === "manual" ? "confirmed" : "pending",
    leadId: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    reminderSentAt: null,
    source: input.source,
  };
  state.bookings.unshift(booking);
  upsertCustomer(state, booking);
  await writeState(db, workspaceId, state);
  const leadId = await createOrLinkLead(db, workspaceId, config, booking, input.attribution);
  if (leadId) {
    booking.leadId = leadId;
    await writeState(db, workspaceId, state);
  }
  await recordGrowthEvent(db, workspaceId, {
    type: "booking_request",
    source: input.attribution?.source || (input.source === "manual" ? "front_desk" : "booking_page"),
    medium: input.attribution?.medium || (input.source === "manual" ? "manual" : "owned"),
    campaign: input.attribution?.campaign || "",
    content: input.attribution?.content || "",
    path: `/book/${config.bookingToken}`,
    leadId,
    metadata: { bookingId: booking.id, ref: booking.ref, serviceName: booking.serviceName, kind: booking.kind, date: booking.date, time: booking.time },
  });
  await pushWorkspaceNotification(db, workspaceId, {
    kind: "booking",
    title: `New ${booking.kind === "meeting" ? "meeting" : "booking"}: ${booking.serviceName}`,
    detail: `${booking.customerName} · ${booking.date} at ${booking.time} · ${booking.ref}`,
    href: "frontdesk",
  });
  return { booking, state };
}

export function localRoutes(app: FastifyInstance, db: PrismaClient): void {
  // -------------------------------------------------------------------------
  // Authenticated workspace API
  // -------------------------------------------------------------------------

  app.get("/v1/local/overview", async (req, reply) => {
    const workspaceId = workspaceOf(req);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    let { config, state, policy } = await readLocal(db, workspaceId);
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } });
    const profile = await db.workspaceProfile.findUnique({ where: { workspaceId } }).catch(() => null);
    const profileText = [profile?.companyName, profile?.description].filter(Boolean).join(" ");
    let dirty = false;
    if (!asJsonObject(policy.local).bookingToken) {
      dirty = true;
    }
    if (!config.displayName) {
      config.displayName = profile?.companyName?.trim() || workspace?.name?.trim() || "";
      dirty = true;
    }
    if (dirty) await writeConfig(db, workspaceId, config);
    const today = todayEat();
    const activeBookings = state.bookings.filter((b) => b.status !== "cancelled");
    const upcoming = activeBookings
      .filter((b) => b.date >= today && b.status !== "completed")
      .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`))
      .slice(0, 40);
    const todayBookings = upcoming.filter((b) => b.date === today);
    const past = [...state.bookings]
      .filter((b) => b.date < today || b.status === "completed")
      .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))
      .slice(0, 25);
    const notifications = Array.isArray(policy.notifications) ? (policy.notifications as unknown[]).slice(0, 12) : [];
    return reply.send({
      config,
      publicUrl: `${env.publicUrl.replace(/\/$/, "")}/book/${config.bookingToken}`,
      today,
      upcoming,
      todayBookings,
      past,
      customers: state.customers.slice(0, 200),
      tasks: state.tasks.slice(0, 100),
      notifications,
      templates: LOCAL_TEMPLATES.map((t) => ({ key: t.key, label: t.label, description: t.description, services: t.seed.services, hours: t.seed.hours, tagline: t.seed.tagline, about: t.seed.about, category: t.seed.category, faqQuestions: t.seed.faqQuestions })),
      suggestedTemplate: suggestLocalTemplate(profileText),
      counts: {
        upcoming: upcoming.length,
        today: todayBookings.length,
        openTasks: state.tasks.filter((t) => !t.done).length,
        customers: state.customers.length,
      },
    });
  });

  app.patch("/v1/local/config", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const allowed = await assertRole(db, req.user!.userId, workspaceId, ["owner", "admin"]);
    if (!allowed) return reply.status(403).send({ error: "owner or admin required" });
    const current = await readLocal(db, workspaceId);
    let next = normaliseLocalConfig(body, current.config);
    const templateKey = cleanText(body.applyTemplate, 40);
    if (templateKey) {
      const template = localTemplate(templateKey);
      if (!template) return reply.status(400).send({ error: "unknown_template" });
      const seed = template.seed;
      next = normaliseLocalConfig({
        ...next,
        template: template.key,
        category: next.category || seed.category || "",
        tagline: cleanText(body.tagline, 240) || seed.tagline,
        about: cleanText(body.about, 1200) || seed.about,
        hours: seed.hours,
        services: seed.services.map((s, index) => ({
          id: `svc_${template.key}_${index + 1}`,
          name: s.name,
          description: s.description,
          price: "",
          durationMinutes: s.durationMinutes,
          kind: s.kind,
          active: true,
          cycleDays: s.cycleDays ?? null,
          depositPct: null,
        })),
        faq: seed.faqQuestions.map((q, index) => ({ id: `faq_${template.key}_${index + 1}`, q, a: "" })),
      }, { ...defaultLocalConfig(), bookingToken: next.bookingToken || current.config.bookingToken, displayName: next.displayName, phone: next.phone, whatsapp: next.whatsapp, email: next.email, address: next.address, mapUrl: next.mapUrl, reviewLink: next.reviewLink, currency: next.currency });
    }
    if (body.regenerateToken === true) {
      next.bookingToken = newBookingToken();
    }
    await writeConfig(db, workspaceId, next);
    await mergeTruthFromLocal(db, workspaceId, next).catch(() => null);
    return reply.send({
      config: next,
      publicUrl: `${env.publicUrl.replace(/\/$/, "")}/book/${next.bookingToken}`,
      note: "Saved. The public booking page uses this config immediately and Business Truth stays in sync.",
    });
  });

  app.post("/v1/local/bookings", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const { config, state } = await readLocal(db, workspaceId);
    const request = validateBookingRequest(body);
    if (!request.ok) return reply.status(400).send({ error: request.error, fields: request.fields });
    const service = config.services.find((s) => s.id === request.value.serviceId && s.active);
    if (!service) return reply.status(404).send({ error: "service_not_found", hint: "Add an active service in Front Desk setup first." });
    try {
      const created = await persistBooking(db, {
        workspaceId, config, state, service, request: request.value, source: "manual",
        skipSlotCheck: body.override === true,
      });
      return reply.status(201).send({ booking: created.booking, state: created.state });
    } catch (error) {
      const err = error as Error & { statusCode?: number; hint?: string };
      return reply.status(err.statusCode ?? 500).send({ error: err.message, ...(err.hint ? { hint: err.hint } : {}) });
    }
  });

  app.patch("/v1/local/bookings/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { config, state } = await readLocal(db, workspaceId);
    const booking = state.bookings.find((b) => b.id === id);
    if (!booking) return reply.status(404).send({ error: "booking_not_found" });
    if (typeof body.status === "string") {
      const allowedStatuses = ["pending", "confirmed", "completed", "cancelled", "no_show"];
      if (!allowedStatuses.includes(body.status)) return reply.status(400).send({ error: "invalid_status" });
      booking.status = body.status as LocalBooking["status"];
      if (booking.status === "completed") {
        const customer = state.customers.find((c) => (booking.email && c.email.toLowerCase() === booking.email.toLowerCase()) || (booking.phone && phoneDigits(c.phone) === phoneDigits(booking.phone)));
        if (customer) {
          customer.lastVisitDate = booking.date;
          customer.updatedAt = nowIso();
        }
      }
    }
    if (typeof body.notes === "string") booking.notes = cleanText(body.notes, 1000);
    if (body.reminderSentAt === true) booking.reminderSentAt = nowIso();
    if (body.reminderSentAt === null) booking.reminderSentAt = null;
    booking.updatedAt = nowIso();
    await writeState(db, workspaceId, state);
    return reply.send({ booking, state });
  });

  app.post("/v1/local/bookings/:id/reminder", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { config, state } = await readLocal(db, workspaceId);
    const booking = state.bookings.find((b) => b.id === id);
    if (!booking) return reply.status(404).send({ error: "booking_not_found" });
    const message = reminderMessage(booking, config);
    return reply.send({
      message,
      links: contactLinksFor(config, message, { phone: booking.phone, email: booking.email, name: booking.customerName }),
      note: "Nothing was sent. Open WhatsApp, SMS or email to send it yourself, then mark the reminder as sent.",
    });
  });

  app.patch("/v1/local/customers/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { state } = await readLocal(db, workspaceId);
    const customer = state.customers.find((c) => c.id === id);
    if (!customer) return reply.status(404).send({ error: "customer_not_found" });
    if (typeof body.notes === "string") customer.notes = cleanText(body.notes, 1000);
    if (Array.isArray(body.tags)) customer.tags = body.tags.map((t) => cleanText(t, 40)).filter(Boolean).slice(0, 12);
    if (typeof body.name === "string" && body.name.trim()) customer.name = cleanText(body.name, 140);
    if (typeof body.phone === "string") customer.phone = cleanText(body.phone, 60);
    if (typeof body.email === "string") customer.email = cleanText(body.email, 160);
    customer.updatedAt = nowIso();
    await writeState(db, workspaceId, state);
    return reply.send({ customer });
  });

  app.post("/v1/local/customers/:id/rebook-message", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { config, state } = await readLocal(db, workspaceId);
    const customer = state.customers.find((c) => c.id === id);
    if (!customer) return reply.status(404).send({ error: "customer_not_found" });
    const lastBooking = state.bookings
      .filter((b) => (customer.phone && phoneDigits(b.phone) === phoneDigits(customer.phone)) || (customer.email && b.email.toLowerCase() === customer.email.toLowerCase()))
      .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))[0];
    const message = rebookMessage(customer, config, lastBooking?.serviceName ?? null);
    return reply.send({ message, links: contactLinksFor(config, message, { phone: customer.phone, email: customer.email, name: customer.name }) });
  });

  app.post("/v1/local/quick-reply", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const question = cleanText(body.question, 1000);
    if (!question) return reply.status(400).send({ error: "question_required" });
    const { config } = await readLocal(db, workspaceId);
    const bookingUrl = `${env.publicUrl.replace(/\/$/, "")}/book/${config.bookingToken}`;
    const replyText = deterministicLocalQuickReply(question, {
      displayName: config.displayName,
      phone: config.phone,
      whatsapp: config.whatsapp,
      email: config.email,
      address: config.address,
      mapUrl: config.mapUrl,
      hours: config.hours,
      services: config.services,
      faq: config.faq,
      bookingLinkFallback: bookingUrl,
    });
    return reply.send({
      reply: replyText,
      links: contactLinksFor(config, replyText, {}),
      note: "Drafted from your Front Desk facts only. Nothing was sent.",
    });
  });

  app.post("/v1/local/tasks", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const title = cleanText(body.title, 200);
    if (!title) return reply.status(400).send({ error: "title_required" });
    const { state } = await readLocal(db, workspaceId);
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(cleanText(body.dueDate, 10)) ? cleanText(body.dueDate, 10) : todayEat();
    const task: LocalTask = {
      id: `task_${randomUUID().slice(0, 10)}`,
      title,
      dueDate,
      leadId: cleanText(body.leadId, 80) || null,
      done: false,
      createdAt: nowIso(),
      completedAt: null,
    };
    state.tasks.unshift(task);
    await writeState(db, workspaceId, state);
    return reply.status(201).send({ task });
  });

  app.patch("/v1/local/tasks/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { state } = await readLocal(db, workspaceId);
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return reply.status(404).send({ error: "task_not_found" });
    if (typeof body.title === "string" && body.title.trim()) task.title = cleanText(body.title, 200);
    if (typeof body.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate)) task.dueDate = body.dueDate;
    if (typeof body.done === "boolean") {
      task.done = body.done;
      task.completedAt = body.done ? nowIso() : null;
    }
    await writeState(db, workspaceId, state);
    return reply.send({ task });
  });

  app.delete("/v1/local/tasks/:id", async (req, reply) => {
    const body = bodyOf(req);
    const workspaceId = workspaceOf(req, body);
    if (!workspaceId) return reply.status(400).send({ error: "workspaceId required" });
    const id = String((req.params as { id?: string }).id ?? "");
    const { state } = await readLocal(db, workspaceId);
    const before = state.tasks.length;
    state.tasks = state.tasks.filter((t) => t.id !== id);
    if (state.tasks.length === before) return reply.status(404).send({ error: "task_not_found" });
    await writeState(db, workspaceId, state);
    return reply.send({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Public booking page + endpoints (token is the capability)
  // -------------------------------------------------------------------------

  app.get("/book/:token", async (req, reply) => {
    const token = String((req.params as { token?: string }).token ?? "");
    const found = await findWorkspaceByBookingToken(db, token).catch(() => null);
    if (!found) return reply.status(404).type("text/plain").send("This booking link is not available.");
    return reply.headers(bookingPageHeaders()).send(buildBookingPageHtml(found.config, token));
  });

  app.get("/book/:token/data", async (req, reply) => {
    const token = String((req.params as { token?: string }).token ?? "");
    const found = await findWorkspaceByBookingToken(db, token).catch(() => null);
    if (!found) return reply.status(404).send({ error: "booking_not_found" });
    return reply.header("cache-control", "no-store").send({ config: publicConfig(found.config) });
  });

  app.get("/book/:token/slots", async (req, reply) => {
    const token = String((req.params as { token?: string }).token ?? "");
    const q = queryOf(req);
    const date = cleanText(q.date, 10);
    const serviceId = cleanText(q.serviceId, 80);
    const found = await findWorkspaceByBookingToken(db, token).catch(() => null);
    if (!found) return reply.status(404).send({ error: "booking_not_found" });
    const info = availableSlots(found.config, found.state.bookings, date, serviceId);
    return reply.header("cache-control", "no-store").send(info);
  });

  app.post("/book/:token/book", async (req, reply) => {
    const token = String((req.params as { token?: string }).token ?? "");
    const ip = String(req.ip ?? "unknown");
    if (publicRateLimited(`${token}:${ip}`)) {
      return reply.status(429).send({ ok: false, error: "rate_limited", message: "Too many requests. Please wait a few minutes and try again." });
    }
    const found = await findWorkspaceByBookingToken(db, token).catch(() => null);
    if (!found) return reply.status(404).send({ ok: false, error: "booking_not_found" });
    const parsed = validateBookingRequest(req.body);
    if (!parsed.ok) {
      return reply.status(400).send({ ok: false, error: parsed.error, message: "Please check the highlighted details and try again." });
    }
    const service = found.config.services.find((s) => s.id === parsed.value.serviceId && s.active);
    if (!service) return reply.status(404).send({ ok: false, error: "service_not_found", message: "That service is no longer available." });
    const attribution = attributionFromRequest({
      body: (req.body ?? {}) as Record<string, unknown>,
      referrer: typeof req.headers.referer === "string" ? req.headers.referer : null,
      path: `/book/${token}`,
      fallbackSource: "booking_page",
    });
    try {
      const created = await persistBooking(db, {
        workspaceId: found.workspaceId,
        config: found.config,
        state: found.state,
        service,
        request: parsed.value,
        source: "public_page",
        attribution,
      });
      return reply.status(201).send({ ok: true, booking: publicBookingView(created.booking) });
    } catch (error) {
      const err = error as Error & { statusCode?: number; hint?: string };
      const status = err.statusCode ?? 500;
      return reply.status(status).send({
        ok: false,
        error: err.message,
        message: status === 409 ? (err.hint || "That time is no longer available. Please pick another slot.") : "Could not save the booking right now. Please try again or contact the business directly.",
      });
    }
  });

  app.get("/book/:token/ics/:bookingId", async (req, reply) => {
    const token = String((req.params as { token?: string }).token ?? "");
    const bookingId = String((req.params as { bookingId?: string }).bookingId ?? "");
    const found = await findWorkspaceByBookingToken(db, token).catch(() => null);
    if (!found) return reply.status(404).type("text/plain").send("Not found");
    const booking = found.state.bookings.find((b) => b.id === bookingId);
    if (!booking) return reply.status(404).type("text/plain").send("Not found");
    const ics = buildBookingIcs(booking, found.config);
    return reply
      .header("content-type", "text/calendar; charset=utf-8")
      .header("content-disposition", `attachment; filename="${booking.ref.replace(/[^A-Za-z0-9-]/g, "")}.ics"`)
      .header("cache-control", "no-store")
      .send(ics);
  });
}
