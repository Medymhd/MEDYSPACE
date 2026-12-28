import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import type { PrismaClient } from "@prisma/client";

function fakeGrowthDb() {
  const state = {
    policy: {
      local: {
        displayName: "Tidy Touch Salon", tagline: "Calm care", about: "A calm salon in Westlands.", category: "Salon & beauty",
        phone: "+254700000001", email: "hello@tidytouch.co.ke", address: "Westlands", reviewLink: "https://g.page/r/tidytouch/review",
        bookingToken: "book_token_12345",
        services: [{ id: "svc_1", name: "Haircut", description: "Cut and finish", price: "KES 1,500", durationMinutes: 45, kind: "service", active: true, cycleDays: 28, depositPct: null }],
        hours: { mon: { open: "09:00", close: "18:00", closed: false } },
      },
      localState: {
        bookings: [
          { id: "bk1", ref: "BK-1", serviceId: "svc_1", serviceName: "Haircut", kind: "service", date: "2027-01-05", time: "09:00", durationMinutes: 45, customerName: "Amina", phone: "+254712345678", email: "", notes: "", status: "confirmed", leadId: "lead_booking", createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z", reminderSentAt: null, source: "public_page" },
          { id: "bk2", ref: "BK-2", serviceId: "svc_1", serviceName: "Haircut", kind: "service", date: "2027-01-06", time: "10:00", durationMinutes: 45, customerName: "Bea", phone: "+254712345679", email: "", notes: "", status: "pending", leadId: "lead_pending", createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z", reminderSentAt: null, source: "public_page" },
        ],
        customers: [],
        tasks: [{ id: "task_1", title: "Call Amina", dueDate: "2027-01-04", leadId: null, done: false, createdAt: "2027-01-01T00:00:00Z", completedAt: null }],
      },
      social: {
        plan: { generatedAt: "2027-01-01T00:00:00Z", kind: "salon", focus: "", items: [{ id: "sp1", date: "2027-01-05", dayLabel: "Tuesday", pillarId: "p", pillar: "Tips", format: "Photo", platforms: ["instagram"], idea: "Idea", caption: "Caption", status: "planned", createdAt: "2027-01-01T00:00:00Z" }] },
        inbox: [{ id: "in1", platform: "instagram", kind: "dm", fromName: "Wanjiru", text: "How much?", status: "new", source: "manual", createdAt: "2027-01-02T00:00:00Z" }],
        reviews: [{ id: "rev1", platform: "google", author: "Grace", rating: 5, text: "Lovely!", reviewedAt: "2027-01-01", status: "replied", replyDraft: "Thanks", createdAt: "2027-01-01T00:00:00Z" }],
        reviewRequests: [{ id: "rr1", customerName: "Ann", contact: "0700", channel: "whatsapp", message: "Hi", status: "sent", createdAt: "2027-01-01T00:00:00Z", sentAt: "2027-01-01T00:00:00Z" }],
        ads: { currency: "KES", maxDailyBudget: 3000, maxMonthlyBudget: 60000, metaAdAccountId: "", campaigns: [], updatedAt: "2027-01-01T00:00:00Z" },
      },
      growthVisibility: {
        checklist: { gbp_claim: true, gbp_photos: true, gsc_verify: true },
        snapshots: [{ id: "vs1", date: "2026-12-20", gbpViews: 400, gbpSearches: 120, gbpCalls: 12, gbpDirections: 30, websiteVisits: 90, notes: "Dec", createdAt: "2026-12-20T00:00:00Z" }],
        googleBusiness: null, searchConsole: null,
      },
      mediaArrivals: [{ id: "arr_1", token: "visit_demo12345", businessName: "Tidy Touch Salon", tagline: "", address: "Westlands", destinationQuery: "Westlands", originQuery: "Museum Hill", entranceAssetId: null, interiorAssetIds: [], logoAssetId: null, videoAssetId: null, phone: "", whatsapp: "", email: "", bookingUrl: "", mapUrl: "", route: null, routeError: "origin_required", createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z" }],
    } as Record<string, any>,
    profile: {
      workspaceId: "ws1", companyName: "Tidy Touch", website: "https://tidytouch.example", description: "A calm salon in Westlands for hair and beauty.",
      profileJson: { whatWeSell: ["Haircut", "Colour"], valueProps: ["Calm space"], offers: ["Free consultation"], proof: [], bannedClaims: ["guaranteed"], tone: ["warm", "calm"], signature: "Tidy Touch", senderEmail: "", bookingLink: "", targetCustomers: ["Westlands professionals"] },
      createdAt: new Date(), updatedAt: new Date(),
    } as Record<string, any>,
    facts: [] as Array<Record<string, any>>,
    connections: [] as Array<Record<string, any>>,
    concepts: [
      { id: "p1", workspaceId: "ws1", business: "Tidy Touch Salon", status: "approved", shareStatus: "approved_to_share", updatedAt: new Date(), feedbackJson: { site: { slug: "s_live123", status: "live", publishedAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z" } }, previewHtml: "<html>" },
      { id: "p2", workspaceId: "ws1", business: "Tidy Touch Salon", status: "draft", shareStatus: "not_shared", updatedAt: new Date(), feedbackJson: {}, previewHtml: "<html>" },
    ] as Array<Record<string, any>>,
    posts: [
      { id: "post1", workspaceId: "ws1", status: "published", platforms: ["instagram"] },
      { id: "post2", workspaceId: "ws1", status: "pending_approval", platforms: ["facebook"] },
    ] as Array<Record<string, any>>,
    accounts: [{ platform: "instagram", status: "connected" }],
    assetsCount: 4,
    threads: [{ id: "th1", workspaceId: "ws1", leadId: "lead_thread", channel: "email", subject: "Re: quote", status: "needs_reply", lastActivityAt: new Date("2027-01-03T00:00:00Z") }],
    leads: [
      { id: "lead_booking", workspaceId: "ws1", business: "Amina", source: "Booking page", stage: "New", contactName: "Amina", createdAt: new Date("2027-01-02T00:00:00Z"), updatedAt: new Date(), notes: "", qualificationJson: { booking: { ref: "BK-1", serviceName: "Haircut", date: "2027-01-05", time: "09:00" }, attribution: { source: "instagram", medium: "bio", campaign: "launch" } } },
      { id: "lead_website", workspaceId: "ws1", business: "Njeri", source: "Website form", stage: "Replied", contactName: "Njeri", createdAt: new Date("2027-01-02T00:00:00Z"), updatedAt: new Date(), notes: "", qualificationJson: { websiteEnquiry: { reference: "ENQ-1", service: "Colour", message: "Interested" }, attribution: { source: "google", medium: "organic", campaign: "" } } },
      { id: "lead_csv", workspaceId: "ws1", business: "Aurora Spa", source: "Import", stage: "New", contactName: "", createdAt: new Date("2027-01-01T00:00:00Z"), updatedAt: new Date(), notes: "", qualificationJson: {} },
    ] as Array<Record<string, any>>,
    audit: [] as Array<Record<string, any>>,
  };

  const workspace = { id: "ws1", name: "Tidy Touch", plan: "free" };
  const db = {
    workspace: {
      findUnique: async ({ select }: { select?: Record<string, boolean> } = {}) => {
        const base: Record<string, any> = { ...workspace, policyJson: state.policy };
        if (select && !select.policyJson) return { id: workspace.id, name: workspace.name };
        if (select && !select.name) return { id: workspace.id, policyJson: state.policy };
        return base;
      },
      update: async ({ data }: { data: { policyJson?: Record<string, unknown> } }) => {
        if (data.policyJson) state.policy = JSON.parse(JSON.stringify(data.policyJson));
        return { ...workspace, policyJson: state.policy };
      },
      findMany: async () => [{ id: "ws1", policyJson: state.policy }],
    },
    workspaceMember: { findUnique: async () => ({ workspaceId: "ws1", userId: "u1", role: "owner" }) },
    workspaceProfile: {
      findUnique: async () => state.profile,
      upsert: async ({ update, create }: { update: Record<string, any>; create: Record<string, any> }) => {
        state.profile = { ...state.profile, ...update, profileJson: update.profileJson ?? create.profileJson };
        return state.profile;
      },
    },
    workspaceFact: {
      findMany: async () => state.facts,
      upsert: async ({ where, create }: { where: { workspaceId_kind_title: { workspaceId: string; kind: string; title: string } }; create: Record<string, any> }) => {
        const key = where.workspaceId_kind_title;
        const existing = state.facts.find((f) => f.workspaceId === key.workspaceId && f.kind === key.kind && f.title === key.title);
        if (existing) Object.assign(existing, create);
        else state.facts.push({ id: `fact_${state.facts.length + 1}`, ...create });
        return existing ?? state.facts[state.facts.length - 1];
      },
    },
    providerConnection: {
      findMany: async ({ where }: { where: Record<string, any> }) => state.connections.filter((c) => {
        if (where.workspaceId && c.workspaceId !== where.workspaceId) return false;
        if (where.provider?.in && !where.provider.in.includes(c.provider)) return false;
        return true;
      }),
      findFirst: async ({ where }: { where: Record<string, any> }) => state.connections.find((c) => (!where.workspaceId || c.workspaceId === where.workspaceId) && (!where.provider || (typeof where.provider === "string" ? c.provider === where.provider : true))) ?? null,
      create: async ({ data }: { data: Record<string, any> }) => { const row = { id: `pc_${state.connections.length + 1}`, createdAt: new Date(), ...data }; state.connections.push(row); return row; },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, any> }) => { const row = state.connections.find((c) => c.id === where.id)!; Object.assign(row, data); return row; },
      deleteMany: async () => ({ count: 0 }),
    },
    conceptProject: {
      findMany: async () => state.concepts.map((c) => ({ ...c })),
      findFirst: async ({ where }: { where: Record<string, any> }) => state.concepts.find((c) => {
        if (where.workspaceId && c.workspaceId !== where.workspaceId) return false;
        const path = where.feedbackJson?.path as string[] | undefined;
        if (path?.join(".") === "site.slug") return c.feedbackJson?.site?.slug === where.feedbackJson.equals;
        return !where.id || c.id === where.id;
      }) ?? null,
    },
    conceptAsset: { count: async () => state.assetsCount },
    socialAccount: { findMany: async () => state.accounts },
    socialPost: { findMany: async () => state.posts },
    deskLead: { findMany: async () => state.leads },
    deskThread: { findMany: async () => state.threads },
    auditEvent: { create: async ({ data }: { data: Record<string, any> }) => { state.audit.push(data); return data; } },
  };
  return { db: db as unknown as PrismaClient, state };
}

test("growth routes: unified overview, truth sync, visibility checklist/snapshots, attribution and inbox", async () => {
  const { growthRoutes } = await import("./growth.js");
  const app = Fastify({ logger: false });
  app.addHook("preHandler", async (req) => {
    (req as unknown as { user?: { userId: string } }).user = { userId: "u1" };
  });
  const { db, state } = fakeGrowthDb();
  growthRoutes(app, db);
  try {
    const overview = await app.inject({ method: "GET", url: "/v1/growth/overview?workspaceId=ws1" });
    assert.equal(overview.statusCode, 200, overview.body);
    const body = overview.json();
    assert.equal(body.truth.companyName, "Tidy Touch Salon");
    assert.equal(body.checkup.overall > 0, true);
    assert.equal(body.checkup.dimensions.length, 4);
    assert.equal(body.checkup.metrics.liveSites, 1);
    assert.equal(body.checkup.metrics.reviews, 1);
    assert.equal(body.checkup.metrics.pendingBookings, 1);
    assert.equal(body.checkup.metrics.newInbox, 1);
    assert.equal(body.checkup.metrics.socialPending, 1);
    assert.ok(body.checkup.actions.some((a: { id: string }) => a.id === "confirm_bookings"));
    assert.ok(body.checkup.actions.some((a: { id: string }) => a.id === "reply_inbox"));
    assert.ok(body.checkup.actions.some((a: { id: string }) => a.id === "approve_social"));
    assert.equal(body.links.booking, "http://localhost:8787/book/book_token_12345");
    assert.equal(body.links.sites.length, 1);
    assert.equal(body.links.sites[0].slug, "s_live123");
    assert.equal(body.links.arrivals.length, 1);
    assert.equal(body.visibility.checklist.length >= 10, true);
    assert.equal(body.visibility.providers.find((p: { provider: string }) => p.provider === "google_business").configured, false);
    assert.equal(body.attribution.totals.leads, 3);
    assert.equal(body.attribution.totals.bookings, 1);
    assert.equal(body.attribution.totals.enquiries, 1);
    assert.ok(body.attribution.sources.some((s: { source: string; leads: number; bookings: number }) => s.source === "Instagram" && s.leads === 1 && s.bookings === 1));
    assert.ok(body.attribution.campaigns.some((c: { campaign: string; leads: number }) => c.campaign === "launch" && c.leads === 1));
    assert.equal(body.inbox.items.some((i: { kind: string }) => i.kind === "thread"), true);
    assert.equal(body.inbox.items.some((i: { kind: string }) => i.kind === "social"), true);
    assert.equal(body.inbox.items.some((i: { kind: string }) => i.kind === "website_enquiry"), true);
    assert.equal(body.inbox.items.some((i: { kind: string }) => i.kind === "booking_request"), true);
    assert.ok(Array.isArray(state.policy.growthHistory) && state.policy.growthHistory.length >= 1);

    // Save Business Truth and verify mirrors into Brand profile + policy.local.
    const truthSave = await app.inject({
      method: "PUT", url: "/v1/growth/truth",
      payload: {
        workspaceId: "ws1",
        companyName: "Tidy Touch Studio",
        tagline: "Calm hair care, booked around your day",
        description: "A calm salon in Westlands focused on gentle care and clear pricing conversations.",
        category: "Salon & beauty", website: "https://tidytouch.example", email: "hello@tidytouch.co.ke", phone: "+254700000001",
        address: "Mpaka Road, Westlands", reviewLink: "https://g.page/r/tidytouch/review",
        whatWeSell: ["Haircut", "Colour", "Braids"],
        tone: ["warm", "calm", "clear"], offers: ["Free consultation"], proof: ["6 days open"], highlights: ["6 days | Open Mon-Sat"],
        targetCustomers: ["Westlands professionals"],
        services: [{ id: "svc_1", name: "Haircut & styling", description: "Wash, cut and finish", price: "KES 1,500", durationMinutes: 45, kind: "service", active: true, cycleDays: 28 }],
        hours: { mon: { open: "09:00", close: "18:00", closed: false }, sun: { open: "10:00", close: "16:00", closed: true } },
      },
    });
    assert.equal(truthSave.statusCode, 200, truthSave.body);
    assert.equal(truthSave.json().truth.companyName, "Tidy Touch Studio");
    assert.equal(truthSave.json().truth.services[0].name, "Haircut & styling");
    assert.equal(state.profile.companyName, "Tidy Touch Studio");
    assert.equal(state.profile.description.includes("gentle care"), true);
    assert.equal(state.profile.profileJson.whatWeSell.includes("Braids"), true);
    assert.equal(state.policy.local.displayName, "Tidy Touch Studio");
    assert.equal(state.policy.local.tagline, "Calm hair care, booked around your day");
    assert.equal(state.policy.local.services[0].name, "Haircut & styling");
    assert.equal(state.policy.businessTruth.companyName, "Tidy Touch Studio");
    assert.equal(state.policy.local.bookingToken, "book_token_12345", "booking token preserved");

    // Checklist + snapshot.
    const check = await app.inject({ method: "PATCH", url: "/v1/growth/visibility/checklist", payload: { workspaceId: "ws1", id: "gbp_services", checked: true } });
    assert.equal(check.statusCode, 200);
    assert.equal(check.json().checklist.find((i: { id: string }) => i.id === "gbp_services").checked, true);
    const snapshot = await app.inject({ method: "POST", url: "/v1/growth/visibility/snapshot", payload: { workspaceId: "ws1", date: "2026-12-27", gbpViews: 510, gbpSearches: 160, gbpCalls: 18, gbpDirections: 42, websiteVisits: 120, notes: "Week 4" } });
    assert.equal(snapshot.statusCode, 200);
    assert.equal(snapshot.json().snapshots[0].date, "2026-12-27");
    const snapshotId = snapshot.json().snapshots[0].id as string;
    const removed = await app.inject({ method: "DELETE", url: `/v1/growth/visibility/snapshot/${snapshotId}`, payload: { workspaceId: "ws1" } });
    assert.equal(removed.statusCode, 200);
    assert.equal(removed.json().snapshots.some((s: { id: string }) => s.id === snapshotId), false);

    // OAuth missing config and sync without connection are explicit.
    const oauthStart = await app.inject({ method: "GET", url: "/v1/growth/visibility/oauth/search_console/start?workspaceId=ws1" });
    assert.equal(oauthStart.statusCode, 503);
    assert.equal(oauthStart.json().error, "oauth_not_configured");
    assert.deepEqual(oauthStart.json().missing, ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]);
    const syncMissing = await app.inject({ method: "POST", url: "/v1/growth/visibility/sync", payload: { workspaceId: "ws1", provider: "search_console" } });
    assert.equal(syncMissing.statusCode, 409);
    assert.equal(syncMissing.json().error, "visibility_not_connected");

    // Checkup POST records a history point.
    const checkup = await app.inject({ method: "POST", url: "/v1/growth/checkup", payload: { workspaceId: "ws1" } });
    assert.equal(checkup.statusCode, 200, checkup.body);
    assert.ok(checkup.json().checkup.history.length >= 1);
    assert.equal(checkup.json().checkup.metrics.truthCompleteness, 100);
  } finally {
    await app.close();
  }
});
