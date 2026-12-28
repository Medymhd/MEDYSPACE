import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import type { PrismaClient } from "@prisma/client";
import { conceptRoutes } from "../routes/concepts.js";
import { buildFallbackCopy } from "./previewBuilder.js";

function fakeConceptDb() {
  const copy = buildFallbackCopy({ business: "Vimak Dental", category: "dental", city: "Westlands" });
  const row: Record<string, any> = {
    id: "p1",
    workspaceId: "ws1",
    leadId: null,
    business: "Vimak Dental",
    category: "dental",
    city: "Westlands",
    title: "Vimak Dental - gentle care",
    artDirection: "cinematic_noir",
    signatureMoment: "cinematic_reveal",
    tier: "flagship",
    status: "approved",
    shareStatus: "approved_to_share",
    briefJson: {
      business: "Vimak Dental", category: "dental", city: "Westlands",
      email: "hello@vimak.co.ke", phone: "+254700000001", website: "https://vimak.co.ke",
      summary: "Gentle family dental clinic.", findings: [], evidence: [],
      highlights: ["12 years | serving Westlands families"], themeDefault: "dark",
    },
    copyJson: copy,
    tokensJson: { defaultTheme: "dark" },
    storyboardJson: {},
    modelRoutingJson: {},
    memoryJson: {},
    similarityJson: {},
    qaJson: {},
    feedbackJson: {},
    previewHtml: "",
    shareTokenHash: null,
    shareTokenIssuedAt: null,
    shareTokenExpiresAt: null,
    approvedAt: new Date(),
    approvedBy: "u1",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const state = { policy: {} as Record<string, any>, leads: [] as Array<Record<string, any>> };
  const matchWhere = (where: Record<string, any>): boolean => {
    if (where.id && where.id !== row.id) return false;
    if (where.workspaceId && where.workspaceId !== row.workspaceId) return false;
    const path = where.feedbackJson?.path as string[] | undefined;
    if (path?.join(".") === "site.slug") return row.feedbackJson?.site?.slug === where.feedbackJson.equals;
    return true;
  };
  const db = {
    workspace: {
      findUnique: async () => ({ id: "ws1", policyJson: state.policy }),
      update: async ({ data }: { data: { policyJson?: Record<string, unknown> } }) => {
        if (data.policyJson) state.policy = JSON.parse(JSON.stringify(data.policyJson));
        return { id: "ws1" };
      },
    },
    conceptProject: {
      findFirst: async ({ where }: { where: Record<string, any> }) => (matchWhere(where) ? JSON.parse(JSON.stringify(row)) : null),
      findMany: async () => [],
      update: async ({ data }: { data: Record<string, any> }) => {
        for (const [key, value] of Object.entries(data)) row[key] = value;
        return JSON.parse(JSON.stringify(row));
      },
    },
    conceptAsset: {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    deskLead: {
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, any> }) => {
        const lead = { id: `lead_${state.leads.length + 1}`, ...data };
        state.leads.push(lead);
        return { id: lead.id };
      },
    },
  };
  return { db: db as unknown as PrismaClient, row, state };
}

test("concept site routes: publish approved concept, render live page, accept real enquiries as leads, edit copy", async () => {
  const app = Fastify({ logger: false });
  const { db, row, state } = fakeConceptDb();
  conceptRoutes(app, db);
  try {
    const publish = await app.inject({ method: "POST", url: "/v1/concepts/projects/p1/publish", payload: { workspaceId: "ws1" } });
    assert.equal(publish.statusCode, 200, publish.body);
    const published = publish.json();
    assert.equal(published.site.status, "live");
    assert.match(published.site.slug, /^s_/);
    assert.match(published.site.url, /\/sites\/s_/);
    const slug = published.site.slug as string;

    const page = await app.inject({ method: "GET", url: `/sites/${slug}` });
    assert.equal(page.statusCode, 200);
    assert.match(page.headers["content-type"] as string, /text\/html/);
    assert.match(page.headers["content-security-policy"] as string, /connect-src 'self'/);
    assert.match(page.body, /data-endpoint="\/sites\/[^"]+\/enquiry"/);
    assert.match(page.body, /Vimak Dental/);
    assert.match(page.body, /12 years/);
    assert.ok(!/<script[^>]+src=/i.test(page.body));
    const scripts = [...page.body.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    for (const script of scripts) assert.doesNotThrow(() => new Function(script));

    const enquiry = await app.inject({
      method: "POST", url: `/sites/${slug}/enquiry`,
      payload: { name: "Beatrice Mwangi", contact: "bea@example.com", service: "Check-ups", message: "Please call me about a Saturday appointment." },
    });
    assert.equal(enquiry.statusCode, 201, enquiry.body);
    assert.equal(enquiry.json().ok, true);
    assert.match(enquiry.json().reference, /^ENQ-/);
    assert.equal(state.leads.length, 1);
    const lead = state.leads[0]!;
    assert.equal(lead.workspaceId, "ws1");
    assert.equal(lead.business, "Beatrice Mwangi");
    assert.equal(lead.email, "bea@example.com");
    assert.equal(lead.source, "Website form");
    assert.equal(lead.stage, "New");
    assert.equal(lead.category, "Check-ups");
    assert.match(lead.notes, /Website enquiry via Vimak Dental/);
    assert.equal(lead.qualificationJson.websiteEnquiry.service, "Check-ups");
    assert.ok(Array.isArray(state.policy.notifications) && state.policy.notifications[0].kind === "enquiry");

    const phoneEnquiry = await app.inject({
      method: "POST", url: `/sites/${slug}/enquiry`,
      payload: { name: "John K", contact: "+254 711 222 333", message: "Do you take new patients?" },
    });
    assert.equal(phoneEnquiry.statusCode, 201);
    assert.equal(state.leads.length, 2);
    assert.equal(state.leads[1]!.phone, "+254711222333");
    assert.equal(state.leads[1]!.email, null);

    const honeypot = await app.inject({
      method: "POST", url: `/sites/${slug}/enquiry`,
      payload: { name: "Bot", contact: "spam@example.com", message: "buy now", _hp: "filled" },
    });
    assert.equal(honeypot.statusCode, 200);
    assert.equal(state.leads.length, 2, "honeypot submissions are not stored");

    const invalid = await app.inject({ method: "POST", url: `/sites/${slug}/enquiry`, payload: { name: "", contact: "" } });
    assert.equal(invalid.statusCode, 400);

    const missing = await app.inject({ method: "GET", url: "/sites/s_missing_slug" });
    assert.equal(missing.statusCode, 404);

    const edit = await app.inject({
      method: "PATCH", url: "/v1/concepts/projects/p1/copy",
      payload: {
        workspaceId: "ws1",
        copy: { headline: "Calm dental care", headlineAccent: "for the whole family", primaryCta: "Book a visit" },
        brief: { phone: "+254700000009" },
      },
    });
    assert.equal(edit.statusCode, 200, edit.body);
    const editBody = edit.json();
    assert.equal(editBody.project.status, "draft");
    assert.equal(editBody.project.copyJson.headline, "Calm dental care");
    assert.equal(row.briefJson.phone, "+254700000009");
    assert.match(row.previewHtml, /Calm dental care/);
    assert.match(row.previewHtml, /\+254700000009/);

    const liveAfterEdit = await app.inject({ method: "GET", url: `/sites/${slug}` });
    assert.equal(liveAfterEdit.statusCode, 200);
    assert.match(liveAfterEdit.body, /Calm dental care/);
    assert.match(liveAfterEdit.body, /\+254700000009/);

    const invalidCopy = await app.inject({
      method: "PATCH", url: "/v1/concepts/projects/p1/copy",
      payload: { workspaceId: "ws1", copy: { headline: "Guaranteed best dental care 100%" } },
    });
    assert.equal(invalidCopy.statusCode, 422);
    assert.equal(invalidCopy.json().error, "copy_invalid");

    const unpublish = await app.inject({ method: "POST", url: "/v1/concepts/projects/p1/unpublish", payload: { workspaceId: "ws1" } });
    assert.equal(unpublish.statusCode, 200);
    const gone = await app.inject({ method: "GET", url: `/sites/${slug}` });
    assert.equal(gone.statusCode, 404);
  } finally {
    await app.close();
  }
});
