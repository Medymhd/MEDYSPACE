import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableSlots,
  buildBookingIcs,
  defaultLocalConfig,
  deterministicLocalQuickReply,
  normaliseLocalConfig,
  normaliseLocalState,
  publicConfig,
  todayEat,
  validateBookingRequest,
  type LocalBooking,
  type LocalConfig,
} from "./booking.js";
import { LOCAL_TEMPLATES, localTemplate, suggestLocalTemplate } from "./templates.js";
import { buildBookingPageHtml } from "./publicPage.js";

function salonConfig(): LocalConfig {
  const base = defaultLocalConfig();
  base.displayName = "Tidy Touch Salon";
  base.phone = "+254700000001";
  base.whatsapp = "0700000001";
  base.email = "hello@tidytouch.co.ke";
  base.address = "Westlands, Nairobi";
  base.reviewLink = "https://g.page/r/tidytouch/review";
  base.hours = {
    mon: { open: "09:00", close: "12:00", closed: false },
    tue: { open: "09:00", close: "12:00", closed: false },
    wed: { open: "09:00", close: "12:00", closed: false },
    thu: { open: "09:00", close: "12:00", closed: false },
    fri: { open: "09:00", close: "12:00", closed: false },
    sat: { open: "09:00", close: "12:00", closed: false },
    sun: { open: "09:00", close: "12:00", closed: true },
  };
  base.slotStepMinutes = 30;
  base.bufferMinutes = 0;
  base.capacity = 1;
  base.leadTimeHours = 2;
  base.maxDaysAhead = 14;
  base.services = [
    { id: "svc_cut", name: "Haircut", description: "Wash, cut and finish.", price: "KES 1,500", durationMinutes: 45, kind: "service", active: true, cycleDays: 28, depositPct: 0 },
    { id: "svc_call", name: "Discovery call", description: "Chat about your hair goals.", price: "", durationMinutes: 30, kind: "meeting", active: true, cycleDays: null, depositPct: null },
  ];
  base.faq = [
    { id: "f1", q: "Do I need to book?", a: "Yes, booking online is the fastest way to reserve a chair." },
    { id: "f2", q: "Unanswered", a: "" },
  ];
  return base;
}

function booking(date: string, time: string, duration = 45): LocalBooking {
  return {
    id: "bk_1", ref: "BK-00001", serviceId: "svc_cut", serviceName: "Haircut", kind: "service",
    date, time, durationMinutes: duration, customerName: "Ann", phone: "0700000001", email: "",
    notes: "", status: "confirmed", leadId: null, createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z", reminderSentAt: null, source: "public_page",
  };
}

test("booking slots respect opening hours, duration, overlap, capacity and lead time in EAT", () => {
  const config = salonConfig();
  const now = new Date("2027-01-04T10:00:00Z"); // Mon 13:00 EAT
  const free = availableSlots(config, [], "2027-01-05", "svc_cut", now);
  assert.deepEqual(free.slots, ["09:00", "09:30", "10:00", "10:30", "11:00"]); // 45min must end by 12:00

  const withBooking = availableSlots(config, [booking("2027-01-05", "09:00")], "2027-01-05", "svc_cut", now);
  assert.ok(!withBooking.slots.includes("09:00"));
  assert.ok(!withBooking.slots.includes("09:30")); // overlaps 09:00-09:45
  assert.ok(withBooking.slots.includes("10:00"));

  const twoCapacity = { ...config, capacity: 2 };
  const double = availableSlots(twoCapacity, [booking("2027-01-05", "09:00")], "2027-01-05", "svc_cut", now);
  assert.ok(double.slots.includes("09:00"));

  const closedSun = availableSlots(config, [], "2027-01-10", "svc_cut", now);
  assert.deepEqual(closedSun.slots, []);
  assert.equal(closedSun.reason, "closed");

  const outside = availableSlots(config, [], "2027-03-01", "svc_cut", now);
  assert.equal(outside.reason, "outside_window");

  // Same-day lead time: 08:00 + 2h = earliest 10:00.
  const later = new Date("2027-01-05T05:30:00Z"); // 08:30 EAT + 2h lead = earliest 10:30
  const sameDay = availableSlots(config, [], "2027-01-05", "svc_cut", later);
  assert.ok(!sameDay.slots.includes("10:00"));
  assert.ok(sameDay.slots.includes("10:30"));
  assert.ok(sameDay.slots.includes("11:00"));

  // Cancelled bookings free the slot again.
  const cancelled = { ...booking("2027-01-05", "09:00"), status: "cancelled" as const };
  assert.ok(availableSlots(config, [cancelled], "2027-01-05", "svc_cut", now).slots.includes("09:00"));

  const meeting = availableSlots(config, [], "2027-01-05", "svc_call", now);
  assert.equal(meeting.slots[0], "09:00");
  assert.ok(meeting.slots.includes("11:30"));
  assert.equal(todayEat(new Date("2027-01-05T22:30:00Z")), "2027-01-06"); // 01:30 EAT next day
});

test("booking request validation and normalisation reject bad input", () => {
  assert.equal(validateBookingRequest({ serviceId: "svc_cut", date: "2027-01-05", time: "09:00", name: "A" }).ok, false);
  const noContact = validateBookingRequest({ serviceId: "svc_cut", date: "2027-01-05", time: "09:00", name: "Ann" });
  assert.equal(noContact.ok, false);
  if (!noContact.ok) assert.ok(noContact.fields?.includes("contact"));
  const ok = validateBookingRequest({ serviceId: "svc_cut", date: "2027-01-05", time: "09:00", name: "Ann Wanjiku", phone: "0700000001", notes: "  First visit  " });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.notes, "First visit");
  const config = normaliseLocalConfig({ displayName: "Salon", services: [{ name: "Cut", durationMinutes: 9999, kind: "weird" }], slotStepMinutes: 1, capacity: 99 });
  assert.equal(config.services[0]!.durationMinutes, 720);
  assert.equal(config.services[0]!.kind, "service");
  assert.equal(config.slotStepMinutes, 10);
  assert.equal(config.capacity, 20);
  assert.ok(config.bookingToken.length >= 12);
  const kept = normaliseLocalConfig({ bookingToken: "fixed_token_1234", displayName: "Salon" });
  assert.equal(kept.bookingToken, "fixed_token_1234");
  assert.equal(normaliseLocalConfig(kept, kept).bookingToken, "fixed_token_1234");
  const state = normaliseLocalState({ bookings: [{ id: "b1", date: "2027-01-05", time: "09:00", status: "bogus" }] });
  assert.equal(state.bookings.length, 1);
  assert.equal(state.bookings[0]!.status, "pending");
});

test("calendar ICS converts EAT to UTC and includes grounded booking details", () => {
  const config = salonConfig();
  const ics = buildBookingIcs(booking("2027-01-05", "09:00"), config);
  assert.match(ics, /DTSTART:20270105T060000Z/);
  assert.match(ics, /DTEND:20270105T064500Z/);
  assert.match(ics, /SUMMARY:Tidy Touch Salon - Haircut/);
  assert.match(ics, /LOCATION:Westlands\\, Nairobi/);
  assert.match(ics, /BK-00001/);
  assert.match(ics, /BEGIN:VEVENT/);
});

test("templates seed service menus without inventing prices", () => {
  assert.equal(LOCAL_TEMPLATES.length, 4);
  const salon = localTemplate("salon");
  assert.ok(salon);
  assert.equal(salon!.seed.services.length >= 4, true);
  const laundromat = localTemplate("laundry");
  assert.equal(laundromat?.key, "laundromat");
  assert.equal(suggestLocalTemplate("Luxury salon and spa in Nairobi"), "salon");
  assert.equal(suggestLocalTemplate("Pickup laundry and dry cleaning"), "laundromat");
  const config = normaliseLocalConfig({ services: localTemplate("laundromat")!.seed.services.map((s) => ({ ...s, price: "" })) });
  assert.ok(config.services.every((s) => s.price === ""));
});

test("quick replies answer only from configured facts", () => {
  const config = salonConfig();
  const pub = { ...config, bookingLinkFallback: "https://api.example/book/tok" };
  const price = deterministicLocalQuickReply("How much is a haircut?", pub);
  assert.match(price, /KES 1,500/);
  assert.match(deterministicLocalQuickReply("Do I need to book?", pub), /booking online is the fastest/);
  const hours = deterministicLocalQuickReply("Are you open today?", pub);
  assert.match(hours, /Today we are open 09:00 - 12:00|Today we are open/);
  const where = deterministicLocalQuickReply("Where are you located?", pub);
  assert.match(where, /Westlands, Nairobi/);
  const unknown = deterministicLocalQuickReply("Do you sell cars?", pub);
  assert.match(unknown, /Tidy Touch Salon/);
  assert.ok(!/Unanswered/.test(unknown));
  const publicView = publicConfig(config) as { faq: unknown[]; services: unknown[] };
  assert.equal(publicView.faq.length, 1); // empty answers are not shown publicly
  assert.equal(publicView.services.length, 2);
});

test("public booking page embeds valid JavaScript and calls token-scoped endpoints", () => {
  const config = salonConfig();
  const html = buildBookingPageHtml(config, config.bookingToken);
  assert.match(html, /Tidy Touch Salon/);
  assert.match(html, /KES 1,500/);
  assert.ok(html.includes("'/' + encodeURIComponent(token)") || html.includes("'/book/' + encodeURIComponent(token)"));
  assert.ok(html.includes("basePath + '/slots?date='"));
  assert.ok(html.includes("basePath + '/book'"));
  assert.match(html, /application\/json/);
  assert.ok(!/<script[^>]+src=/i.test(html), "no external scripts");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  assert.ok(scripts.length >= 1);
  for (const script of scripts) new Function(script);
  const boot = html.match(/<script id="booking-bootstrap" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(boot);
  const parsed = JSON.parse(boot![1]!) as { config: { services: unknown[] } };
  assert.equal(parsed.config.services.length, 2);
  assert.ok(!html.includes("bookingToken"), "token appears only in the URL path, not duplicated inside config");
});
