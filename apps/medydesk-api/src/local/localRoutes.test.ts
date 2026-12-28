import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import type { PrismaClient } from "@prisma/client";
import { localRoutes } from "../routes/local.js";

function fakeLocalDb() {
  const state = {
    policy: {} as Record<string, any>,
    leads: [] as Array<Record<string, any>>,
  };
  const workspace = { id: "ws1", name: "Tidy Touch", plan: "free", createdAt: new Date() };
  const db = {
    workspace: {
      findUnique: async ({ where }: { where: { id: string }; select?: unknown }) =>
        where.id === workspace.id ? { ...workspace, policyJson: state.policy } : null,
      findFirst: async ({ where }: { where: { policyJson?: { path?: string[]; equals?: string } } }) => {
        const filter = where?.policyJson;
        if (filter?.path?.join(".") === "local.bookingToken" && filter.equals) {
          const stored = state.policy.local?.bookingToken;
          if (stored === filter.equals) return { id: workspace.id, policyJson: state.policy };
        }
        return null;
      },
      update: async ({ data }: { where: { id: string }; data: { policyJson?: Record<string, unknown> } }) => {
        if (data.policyJson) state.policy = JSON.parse(JSON.stringify(data.policyJson));
        return { ...workspace, policyJson: state.policy };
      },
    },
    workspaceProfile: { findUnique: async () => null },
    workspaceMember: { findUnique: async () => ({ workspaceId: "ws1", userId: "u1", role: "owner" }) },
    deskLead: {
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, any> }) => {
        const row = { id: `lead_${state.leads.length + 1}`, ...data };
        state.leads.push(row);
        return { id: row.id };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, any> }) => ({ id: where.id, ...data }),
    },
  };
  return { db: db as unknown as PrismaClient, state };
}

function futureOpenDate(): string {
  const d = new Date(Date.now() + 180 * 60_000);
  d.setUTCDate(d.getUTCDate() + 2);
  while (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

test("local routes: configure from template, share booking page, book publicly and update the customer", async () => {
  const app = Fastify({ logger: false });
  app.addHook("preHandler", async (req) => {
    (req as unknown as { user?: { userId: string } }).user = { userId: "u1" };
  });
  const { db, state } = fakeLocalDb();
  localRoutes(app, db);
  try {
    const first = await app.inject({ method: "GET", url: "/v1/local/overview?workspaceId=ws1" });
    assert.equal(first.statusCode, 200);
    const firstBody = first.json();
    assert.equal(firstBody.config.displayName, "Tidy Touch");
    const token = firstBody.config.bookingToken as string;
    assert.ok(token.length >= 8);
    assert.equal(state.policy.local.bookingToken, token);

    const configured = await app.inject({
      method: "PATCH",
      url: "/v1/local/config",
      payload: {
        workspaceId: "ws1", applyTemplate: "salon", displayName: "Tidy Touch Salon",
        phone: "+254700000001", whatsapp: "0700000001", email: "hello@tidytouch.co.ke",
        address: "Westlands, Nairobi",
      },
    });
    assert.equal(configured.statusCode, 200);
    const configuredBody = configured.json();
    assert.equal(configuredBody.config.bookingToken, token);
    assert.equal(configuredBody.config.services.length, 4);
    assert.equal(configuredBody.config.services[0].price, "");
    assert.equal(configuredBody.config.category, "Salon & beauty");
    assert.ok(configuredBody.publicUrl.endsWith(`/book/${token}`));

    const overview = await app.inject({ method: "GET", url: "/v1/local/overview?workspaceId=ws1" });
    assert.equal(overview.json().config.bookingToken, token);
    assert.equal(overview.json().config.services[0].id, "svc_salon_1");

    const page = await app.inject({ method: "GET", url: `/book/${token}` });
    assert.equal(page.statusCode, 200);
    assert.match(page.headers["content-type"] as string, /text\/html/);
    assert.match(page.body, /Tidy Touch Salon/);
    assert.match(page.body, /KES|Haircut &amp; styling|Haircut & styling/);

    const date = futureOpenDate();
    const slots = await app.inject({ method: "GET", url: `/book/${token}/slots?date=${date}&serviceId=svc_salon_1` });
    assert.equal(slots.statusCode, 200);
    assert.ok(slots.json().slots.includes("09:00"), JSON.stringify(slots.json()));

    const booked = await app.inject({
      method: "POST", url: `/book/${token}/book`,
      payload: { serviceId: "svc_salon_1", date, time: "09:00", customerName: "Ann Wanjiku", phone: "0700000001", notes: "First visit" },
    });
    assert.equal(booked.statusCode, 201, booked.body);
    assert.equal(booked.json().ok, true);
    const booking = booked.json().booking;
    assert.match(booking.ref, /^BK-/);
    assert.equal(state.leads.length, 1);
    assert.equal(state.leads[0]!.workspaceId, "ws1");
    assert.equal(state.leads[0]!.source, "Booking page");
    assert.equal(state.leads[0]!.phone, "0700000001");
    assert.match(String(state.leads[0]!.notes), /Booking BK-/);
    assert.equal(state.policy.localState.bookings.length, 1);
    assert.equal(state.policy.localState.bookings[0].leadId, "lead_1");
    assert.equal(state.policy.localState.customers.length, 1);
    assert.equal(state.policy.localState.customers[0].name, "Ann Wanjiku");
    assert.ok(Array.isArray(state.policy.notifications) && state.policy.notifications[0].kind === "booking");

    const conflict = await app.inject({
      method: "POST", url: `/book/${token}/book`,
      payload: { serviceId: "svc_salon_1", date, time: "09:00", customerName: "Other Person", phone: "0700000002" },
    });
    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.json().ok, false);

    const ics = await app.inject({ method: "GET", url: `/book/${token}/ics/${booking.id}` });
    assert.equal(ics.statusCode, 200);
    assert.match(ics.headers["content-type"] as string, /text\/calendar/);
    assert.match(ics.body, /BEGIN:VCALENDAR/);
    assert.match(ics.body, /SUMMARY:Tidy Touch Salon - Haircut &amp; styling|SUMMARY:Tidy Touch Salon - Haircut & styling/);

    const completed = await app.inject({ method: "PATCH", url: `/v1/local/bookings/${booking.id}`, payload: { workspaceId: "ws1", status: "completed" } });
    assert.equal(completed.statusCode, 200);
    assert.equal(state.policy.localState.customers[0].lastVisitDate, date);

    const reminder = await app.inject({ method: "POST", url: `/v1/local/bookings/${booking.id}/reminder`, payload: { workspaceId: "ws1" } });
    assert.equal(reminder.statusCode, 200);
    assert.match(reminder.json().message, /Tidy Touch Salon/);
    assert.ok(reminder.json().links.some((link: { label: string }) => link.label === "WhatsApp"));

    const quick = await app.inject({ method: "POST", url: "/v1/local/quick-reply", payload: { workspaceId: "ws1", question: "How much is a haircut?" } });
    assert.equal(quick.statusCode, 200);
    assert.match(quick.json().reply, /Prices depend|Tidy Touch Salon/);
    assert.equal(quick.json().links.length >= 0, true);

    const task = await app.inject({ method: "POST", url: "/v1/local/tasks", payload: { workspaceId: "ws1", title: "Call Ann before Saturday" } });
    assert.equal(task.statusCode, 201);
    const taskId = task.json().task.id;
    const done = await app.inject({ method: "PATCH", url: `/v1/local/tasks/${taskId}`, payload: { workspaceId: "ws1", done: true } });
    assert.equal(done.json().task.done, true);
    const removed = await app.inject({ method: "DELETE", url: `/v1/local/tasks/${taskId}`, payload: { workspaceId: "ws1" } });
    assert.equal(removed.statusCode, 200);

    const badToken = await app.inject({ method: "GET", url: "/book/not-a-real-token-123" });
    assert.equal(badToken.statusCode, 404);
  } finally {
    await app.close();
  }
});
