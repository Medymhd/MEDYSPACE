/**
 * Growth Score + Next Best Actions.
 *
 * A deterministic checkup computed from real workspace state: Business Truth,
 * live presence, visibility checklist/Google data, bookings, inbox, reviews,
 * content plan and attribution. It turns the Growth OS into a daily/weekly
 * answer to "what should I do next?".
 */
import type { PrismaClient } from "@prisma/client";
import { asJsonObject, cleanText, savePolicySection, type Json } from "../workspaceState.js";
import { loadBusinessTruth, truthHoursSummary } from "./truth.js";
import { loadWorkspacePolicy } from "../workspaceState.js";
import {
  listGoogleVisibilityConnections,
  loadVisibilityState,
  VISIBILITY_CHECKLIST,
  type VisibilityState,
} from "./visibility.js";
import { normaliseSocialPolicy } from "../social/store.js";
import { normaliseLocalState } from "../local/booking.js";
import { normaliseArrivalProjects } from "../media/arrival.js";
import { getAttributionSummary } from "./events.js";

export interface GrowthDimension {
  key: "presence" | "visibility" | "conversion" | "reputation";
  label: string;
  score: number;
  summary: string;
  wins: string[];
  gaps: string[];
}

export interface GrowthAction {
  id: string;
  title: string;
  why: string;
  area: "truth" | "presence" | "visibility" | "marketing" | "conversion" | "reputation";
  priority: number;
  screen: "growth" | "concepts" | "media" | "social" | "frontdesk" | "pipeline" | "approvals";
  tab?: string;
  link?: string;
  cta: string;
}

export interface GrowthMetrics {
  activeServices: number;
  liveSites: number;
  conceptDrafts: number;
  assets: number;
  arrivals: number;
  bookingReady: boolean;
  connectedSocialAccounts: number;
  socialPending: number;
  socialScheduled: number;
  socialPublished: number;
  socialDrafts: number;
  planItems: number;
  newInbox: number;
  totalInbox: number;
  reviews: number;
  averageRating: number | null;
  repliedReviews: number;
  reviewRequests: number;
  pendingBookings: number;
  upcomingBookings: number;
  openTasks: number;
  leads: number;
  enquiries: number;
  bookings: number;
  won: number;
  siteViews: number;
  googleBusinessConnected: boolean;
  searchConsoleConnected: boolean;
  visibilityChecklistDone: number;
  visibilityChecklistTotal: number;
  visibilitySnapshots: number;
  truthCompleteness: number;
  truthGaps: string[];
  hoursSummary: string;
}

export interface GrowthHistoryPoint {
  at: string;
  overall: number;
  presence: number;
  visibility: number;
  conversion: number;
  reputation: number;
}

export interface GrowthCheckup {
  overall: number;
  grade: "A" | "B" | "C" | "D" | "E";
  dimensions: GrowthDimension[];
  actions: GrowthAction[];
  metrics: GrowthMetrics;
  history: GrowthHistoryPoint[];
  computedAt: string;
  note: string;
}

function asObj(value: unknown): Json {
  return asJsonObject(value);
}

function clamp(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function normaliseHistory(raw: unknown): GrowthHistoryPoint[] {
  if (!Array.isArray(raw)) return [];
  const out: GrowthHistoryPoint[] = [];
  for (const item of raw) {
    const row = asObj(item);
    const at = cleanText(row.at, 40);
    if (!at) continue;
    out.push({
      at,
      overall: clamp(Number(row.overall) || 0),
      presence: clamp(Number(row.presence) || 0),
      visibility: clamp(Number(row.visibility) || 0),
      conversion: clamp(Number(row.conversion) || 0),
      reputation: clamp(Number(row.reputation) || 0),
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(-30);
}

export async function recordGrowthSnapshot(db: PrismaClient, workspaceId: string, checkup: GrowthCheckup): Promise<GrowthHistoryPoint[]> {
  const policy = await loadWorkspacePolicy(db, workspaceId);
  const history = normaliseHistory(policy.growthHistory);
  const latest = history[history.length - 1];
  const point: GrowthHistoryPoint = {
    at: checkup.computedAt,
    overall: checkup.overall,
    presence: checkup.dimensions.find((d) => d.key === "presence")?.score ?? 0,
    visibility: checkup.dimensions.find((d) => d.key === "visibility")?.score ?? 0,
    conversion: checkup.dimensions.find((d) => d.key === "conversion")?.score ?? 0,
    reputation: checkup.dimensions.find((d) => d.key === "reputation")?.score ?? 0,
  };
  // Avoid duplicate same-day/same-score entries when overview auto-records.
  if (latest && latest.at.slice(0, 10) === point.at.slice(0, 10) && latest.overall === point.overall
    && latest.presence === point.presence && latest.visibility === point.visibility
    && latest.conversion === point.conversion && latest.reputation === point.reputation) {
    return history;
  }
  const next = [...history, point].slice(-30);
  await savePolicySection(db, workspaceId, "growthHistory", next).catch(() => null);
  checkup.history = next;
  return next;
}

export async function computeGrowthCheckup(db: PrismaClient, workspaceId: string): Promise<GrowthCheckup> {
  const [truth, policy, visibility, socialAccounts, socialPosts, concepts, assetsCount, leads, attribution] = await Promise.all([
    loadBusinessTruth(db, workspaceId),
    loadWorkspacePolicy(db, workspaceId),
    loadVisibilityState(db, workspaceId),
    db.socialAccount.findMany({ where: { workspaceId, status: "connected" }, select: { platform: true } }).catch(() => []),
    db.socialPost.findMany({ where: { workspaceId }, select: { status: true, platforms: true }, take: 300 }).catch(() => []),
    db.conceptProject.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: { id: true, business: true, status: true, shareStatus: true, feedbackJson: true, previewHtml: true },
    }).catch(() => []),
    db.conceptAsset.count({ where: { workspaceId, kind: { in: ["media", "generated", "social", "logo", "photo", "brand", "video"] } } }).catch(() => 0),
    db.deskLead.findMany({ where: { workspaceId }, select: { stage: true, qualificationJson: true, source: true, createdAt: true } }).catch(() => []),
    getAttributionSummary(db, workspaceId),
  ]);
  const social = normaliseSocialPolicy(policy.social);
  const localState = normaliseLocalState(policy.localState);
  const arrivals = normaliseArrivalProjects(policy.mediaArrivals);
  const connections = await listGoogleVisibilityConnections(db, workspaceId);
  const history = normaliseHistory(policy.growthHistory);

  const activeServices = truth.services.filter((service) => service.active);
  const openHours = Object.values(truth.hours).filter((entry) => entry && !entry.closed);
  const liveSites = concepts.filter((concept) => asObj(asObj(concept.feedbackJson).site).status === "live").length;
  const conceptDrafts = concepts.filter((concept) => concept.status === "draft").length;
  const bookingReady = activeServices.length > 0 && Boolean(truth.phone || truth.email);
  const connectedSocialAccounts = socialAccounts.length;
  const socialPending = socialPosts.filter((post) => post.status === "pending_approval").length;
  const socialScheduled = socialPosts.filter((post) => post.status === "scheduled").length;
  const socialPublished = socialPosts.filter((post) => post.status === "published").length;
  const socialDrafts = socialPosts.filter((post) => post.status === "draft").length;
  const planItems = social.plan.items.length;
  const newInbox = social.inbox.filter((item) => item.status === "new").length;
  const draftedInbox = social.inbox.filter((item) => item.status === "drafted").length;
  const reviews = social.reviews;
  const gb = visibility.googleBusiness;
  const reviewTotal = Math.max(reviews.length, gb?.reviewCount ?? 0);
  const socialRating = reviews.length ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length : null;
  const averageRating = gb?.averageRating ?? socialRating;
  const repliedReviews = reviews.filter((review) => review.status === "replied").length;
  const upcomingBookings = localState.bookings.filter((booking) => booking.status === "pending" || booking.status === "confirmed");
  const pendingBookings = upcomingBookings.filter((booking) => booking.status === "pending").length;
  const openTasks = localState.tasks.filter((task) => !task.done).length;
  const checklistDone = VISIBILITY_CHECKLIST.filter((item) => visibility.checklist[item.id]).length;
  const checklistTotal = VISIBILITY_CHECKLIST.length;
  const today = new Date().toISOString().slice(0, 10);
  const upcomingVirtual = upcomingBookings.filter((booking) => booking.date >= today).length;

  // Business Truth completeness
  const truthChecks: Array<[string, boolean, string]> = [
    ["business name", Boolean(truth.companyName && truth.companyName !== "Your business"), "Add your business name"],
    ["description", truth.description.trim().length >= 40, "Add a 2-sentence description of what you do"],
    ["category", Boolean(truth.category.trim()), "Add your business category"],
    ["contact route", Boolean(truth.phone.trim() || truth.email.trim()), "Add a phone or email"],
    ["address", Boolean(truth.address.trim()), "Add your address / area"],
    ["opening hours", openHours.length > 0, "Set opening hours"],
    ["bookable services", activeServices.length > 0, "Add at least one active service or meeting type"],
    ["what you sell", truth.whatWeSell.length > 0, "List what you sell"],
    ["brand voice", truth.tone.length > 0, "Add 2–3 brand voice words"],
    ["proof or offer", truth.proof.length > 0 || truth.offers.length > 0 || truth.highlights.length > 0, "Add a verified proof point or real offer"],
  ];
  const truthPassed = truthChecks.filter(([, ok]) => ok);
  const truthGaps = truthChecks.filter(([, ok]) => !ok).map(([, , gap]) => gap);
  const truthCompleteness = Math.round((truthPassed.length / truthChecks.length) * 100);

  // ---- Presence ----
  const presenceWins: string[] = [];
  const presenceGaps: string[] = [];
  const truthPts = (truthPassed.length / truthChecks.length) * 20;
  if (truthCompleteness === 100) presenceWins.push("Business Truth is complete");
  else presenceGaps.push(`${truthGaps.length} Business Truth gap${truthGaps.length === 1 ? "" : "s"}`);
  const liveSitePts = liveSites > 0 ? 20 : concepts.length > 0 ? 6 : 0;
  if (liveSites > 0) presenceWins.push(`${liveSites} live website${liveSites === 1 ? "" : "s"}`);
  else presenceGaps.push(concepts.length > 0 ? "Approved concept not published yet" : "No website concept yet");
  const bookingPts = bookingReady ? 15 : 0;
  if (bookingReady) presenceWins.push("Booking page has active services and contact details");
  else presenceGaps.push("Public booking page not ready");
  const libraryPts = assetsCount >= 3 ? 10 : assetsCount >= 1 ? 6 : 0;
  if (assetsCount >= 3) presenceWins.push(`${assetsCount} real media assets in library`);
  else presenceGaps.push(assetsCount ? `Only ${assetsCount} media asset${assetsCount === 1 ? "" : "s"} — add more real photos` : "No photos/video in Media Library");
  const arrivalPts = arrivals.length > 0 ? 10 : 0;
  if (arrivals.length) presenceWins.push(`${arrivals.length} arrival page${arrivals.length === 1 ? "" : "s"}`);
  else presenceGaps.push("No How to find us arrival page");
  const reviewLinkPts = truth.reviewLink ? 10 : 0;
  if (truth.reviewLink) presenceWins.push("Review link configured");
  else presenceGaps.push("No review link on file");
  const socialPresencePts = connectedSocialAccounts > 0 ? 5 : 0;
  if (connectedSocialAccounts > 0) presenceWins.push(`${connectedSocialAccounts} social account${connectedSocialAccounts === 1 ? "" : "s"} connected`);
  else presenceGaps.push("No social account connected");
  const gbpPresencePts = connections.google_business.connected || visibility.checklist.gbp_claim ? 10 : 0;
  if (gbpPresencePts) presenceWins.push(connections.google_business.connected ? "Google Business Profile connected" : "Google Business Profile claimed");
  else presenceGaps.push("Google Business Profile not claimed/connected");
  const presenceScore = clamp(truthPts + liveSitePts + bookingPts + libraryPts + arrivalPts + reviewLinkPts + socialPresencePts + gbpPresencePts);

  // ---- Visibility ----
  const visibilityWins: string[] = [];
  const visibilityGaps: string[] = [];
  const checklistPts = (checklistDone / checklistTotal) * 15;
  if (checklistDone > 0) visibilityWins.push(`${checklistDone}/${checklistTotal} visibility checklist steps done`);
  if (checklistDone < checklistTotal) visibilityGaps.push(`${checklistTotal - checklistDone} visibility steps left`);
  const gbpPts = connections.google_business.connected ? 15 : 0;
  if (connections.google_business.connected) visibilityWins.push("Google Business Profile connected");
  else visibilityGaps.push("Connect Google Business Profile for reviews/posts visibility data");
  const gscPts = connections.search_console.connected ? 10 : 0;
  if (connections.search_console.connected) visibilityWins.push("Search Console connected");
  else visibilityGaps.push("Search Console not connected");
  const socialPublishPts = socialPublished > 0 ? 15 : socialScheduled > 0 ? 8 : connectedSocialAccounts > 0 ? 5 : 0;
  if (socialPublished > 0) visibilityWins.push(`${socialPublished} social post${socialPublished === 1 ? "" : "s"} published`);
  else if (socialScheduled > 0) visibilityWins.push(`${socialScheduled} social post${socialScheduled === 1 ? "" : "s"} scheduled`);
  else visibilityGaps.push("No social posts published yet");
  const planPts = planItems > 0 ? 10 : 0;
  if (planItems > 0) visibilityWins.push(`${planItems}-item content calendar`);
  else visibilityGaps.push("No weekly content plan");
  const reviewVisibilityPts = reviewTotal >= 3 ? 15 : reviewTotal >= 1 ? 8 : 0;
  if (reviewTotal >= 3) visibilityWins.push(`${reviewTotal} reviews/ratings on record`);
  else visibilityGaps.push(reviewTotal ? `Only ${reviewTotal} review — aim for 5+` : "No reviews logged yet");
  const liveSiteVisibilityPts = liveSites > 0 ? 10 : 0;
  if (liveSites === 0) visibilityGaps.push("No live website for search visibility");
  const arrivalVisibilityPts = arrivals.length > 0 ? 5 : 0;
  const latestSnapshot = visibility.snapshots[0];
  const snapshotRecent = latestSnapshot ? (Date.now() - new Date(latestSnapshot.date).getTime()) < 35 * 86_400_000 : false;
  const snapshotPts = snapshotRecent ? 5 : 0;
  if (snapshotRecent) visibilityWins.push("Recent visibility numbers logged");
  else visibilityGaps.push("No recent visibility snapshot (Google/website numbers)");
  const visibilityScore = clamp(checklistPts + gbpPts + gscPts + socialPublishPts + planPts + reviewVisibilityPts + liveSiteVisibilityPts + arrivalVisibilityPts + snapshotPts);

  // ---- Conversion ----
  const conversionWins: string[] = [];
  const conversionGaps: string[] = [];
  const bookingPagePts = bookingReady ? 20 : 0;
  const liveSiteConversionPts = liveSites > 0 ? 15 : 0;
  const enquiries = attribution.totals.enquiries;
  const bookingsViaSite = attribution.totals.bookings;
  const demandPts = (enquiries > 0 ? 10 : 0) + (bookingsViaSite > 0 ? 10 : 0);
  if (enquiries > 0) conversionWins.push(`${enquiries} website enquir${enquiries === 1 ? "y" : "ies"}`);
  else conversionGaps.push("No website enquiries captured yet");
  if (bookingsViaSite > 0) conversionWins.push(`${bookingsViaSite} public booking${bookingsViaSite === 1 ? "" : "s"}`);
  else conversionGaps.push("No public page bookings yet");
  const confirmedBookings = localState.bookings.filter((booking) => booking.status === "confirmed" || booking.status === "completed").length;
  const confirmedPts = confirmedBookings > 0 ? 15 : upcomingBookings.length > 0 ? 5 : 0;
  if (confirmedBookings > 0) conversionWins.push(`${confirmedBookings} confirmed/completed booking${confirmedBookings === 1 ? "" : "s"}`);
  else conversionGaps.push("No confirmed bookings yet");
  const inboxHandledPts = social.inbox.length === 0 ? 15 : newInbox === 0 ? 15 : draftedInbox > 0 ? 10 : 0;
  if (newInbox > 0) conversionGaps.push(`${newInbox} new social message${newInbox === 1 ? "" : "s"} waiting for reply`);
  else if (social.inbox.length > 0) conversionWins.push("Social inbox handled");
  const activeLeadStages = leads.filter((lead) => lead.stage && lead.stage !== "New" && lead.stage !== "Lost").length;
  const pipelinePts = activeLeadStages > 0 ? 15 : 0;
  if (activeLeadStages > 0) conversionWins.push(`${activeLeadStages} lead${activeLeadStages === 1 ? "" : "s"} progressed past New`);
  else conversionGaps.push("No leads progressed yet");
  if (!bookingReady) conversionGaps.push("Booking page not ready to convert visitors");
  if (liveSites === 0) conversionGaps.push("No live website enquiry form yet");
  const conversionScore = clamp(bookingPagePts + liveSiteConversionPts + demandPts + confirmedPts + inboxHandledPts + pipelinePts);

  // ---- Reputation ----
  const reputationWins: string[] = [];
  const reputationGaps: string[] = [];
  const reviewLinkRepPts = truth.reviewLink ? 20 : 0;
  if (truth.reviewLink) reputationWins.push("Review request link saved");
  else reputationGaps.push("Add your Google/Facebook review link");
  const requestCount = social.reviewRequests.length;
  const sentRequests = social.reviewRequests.filter((request) => request.status === "sent" || request.status === "done").length;
  const requestPts = sentRequests > 0 ? 15 : requestCount > 0 ? 8 : 0;
  if (sentRequests > 0) reputationWins.push(`${sentRequests} review request${sentRequests === 1 ? "" : "s"} sent`);
  else reputationGaps.push("No review requests sent yet");
  const reviewCountPts = reviewTotal >= 5 ? 25 : reviewTotal >= 1 ? 15 : 0;
  if (reviewTotal >= 5) reputationWins.push(`${reviewTotal} reviews collected`);
  else if (reviewTotal === 0) reputationGaps.push("No reviews collected yet");
  const ratingValue = averageRating;
  const ratingPts = ratingValue == null ? 0 : ratingValue >= 4.5 ? 20 : ratingValue >= 4 ? 15 : ratingValue >= 3 ? 8 : 4;
  if (ratingValue != null) reputationWins.push(`Average rating ${ratingValue.toFixed(1)}★`);
  else reputationGaps.push("No review rating yet");
  let replyRate = 0;
  if (reviews.length > 0) replyRate = repliedReviews / reviews.length;
  else if (gb?.recentReviews?.length) replyRate = 0.5;
  const replyPts = Math.round(replyRate * 20);
  if (reviews.length > 0 && repliedReviews < reviews.length) reputationGaps.push(`${reviews.length - repliedReviews} review${reviews.length - repliedReviews === 1 ? "" : "s"} awaiting a reply`);
  else if (reviews.length > 0 && repliedReviews === reviews.length) reputationWins.push("All logged reviews answered");
  if (!reviews.length) reputationGaps.push("Log reviews you receive so replies can be drafted");
  const reputationScore = clamp(reviewLinkRepPts + requestPts + reviewCountPts + ratingPts + replyPts);

  const dimensions: GrowthDimension[] = [
    { key: "presence", label: "Presence", score: presenceScore, summary: "How credible and complete your business looks everywhere customers check.", wins: presenceWins, gaps: presenceGaps },
    { key: "visibility", label: "Visibility", score: visibilityScore, summary: "How discoverable you are on Google, search and social.", wins: visibilityWins, gaps: visibilityGaps },
    { key: "conversion", label: "Conversion", score: conversionScore, summary: "How well attention turns into enquiries and confirmed bookings.", wins: conversionWins, gaps: conversionGaps },
    { key: "reputation", label: "Reputation", score: reputationScore, summary: "Reviews collected, answered and requested over time.", wins: reputationWins, gaps: reputationGaps },
  ];
  const overall = clamp(presenceScore * 0.25 + visibilityScore * 0.30 + conversionScore * 0.25 + reputationScore * 0.20);
  const grade: GrowthCheckup["grade"] = overall >= 85 ? "A" : overall >= 70 ? "B" : overall >= 55 ? "C" : overall >= 40 ? "D" : "E";

  // ---- Next Best Actions ----
  const actions: GrowthAction[] = [];
  const add = (action: Omit<GrowthAction, "priority"> & { priority: number }) => actions.push(action);
  if (truthGaps.length > 0) {
    add({ id: "truth_complete", title: `Finish Business Truth (${truthGaps.length} gap${truthGaps.length === 1 ? "" : "s"})`, why: truthGaps.slice(0, 3).join("; "), area: "truth", priority: 95, screen: "growth", tab: "truth", cta: "Edit Business Truth" });
  }
  if (liveSites === 0) {
    add({
      id: "publish_site",
      title: concepts.length > 0 ? "Approve and publish your website concept" : "Create your first website concept",
      why: concepts.length > 0 ? "A concept exists but is not live yet — publish it so customers can find and enquire." : "A live site gives customers a credible place to understand and contact you.",
      area: "presence", priority: 90, screen: "concepts", cta: concepts.length > 0 ? "Open Concept Studio" : "Build a concept",
    });
  }
  if (!bookingReady) {
    add({ id: "booking_setup", title: "Finish Front Desk booking setup", why: "Add active services and a phone/email so customers can book online.", area: "conversion", priority: 88, screen: "frontdesk", tab: "setup", cta: "Open Front Desk setup" });
  }
  if (newInbox > 0) {
    add({ id: "reply_inbox", title: `Reply to ${newInbox} new social message${newInbox === 1 ? "" : "s"}`, why: "Fast replies turn DMs and comments into bookings while interest is warm.", area: "marketing", priority: 92, screen: "social", tab: "inbox", cta: "Open inbox" });
  }
  if (pendingBookings > 0) {
    add({ id: "confirm_bookings", title: `Confirm ${pendingBookings} pending booking${pendingBookings === 1 ? "" : "s"}`, why: "Pending bookings need a human confirmation before they become appointments.", area: "conversion", priority: 86, screen: "frontdesk", tab: "bookings", cta: "Open bookings" });
  }
  if (socialPending > 0) {
    add({ id: "approve_social", title: `Review ${socialPending} social draft${socialPending === 1 ? "" : "s"}`, why: "Drafts waiting approval are not published yet.", area: "marketing", priority: 80, screen: "social", tab: "compose", cta: "Review drafts" });
  }
  if (assetsCount === 0) {
    add({ id: "upload_media", title: "Upload real photos to Media Library", why: "Real product/place/entrance photos power concepts, offer cards, arrival pages and social posts.", area: "presence", priority: 78, screen: "media", tab: "library", cta: "Upload photos" });
  }
  if (!truth.reviewLink) {
    add({ id: "review_link", title: "Add your Google review link", why: "Without a review link, review requests cannot include somewhere to click.", area: "reputation", priority: 74, screen: "growth", tab: "truth", cta: "Add review link" });
  }
  if (connectedSocialAccounts === 0) {
    add({ id: "connect_social", title: "Connect a social account", why: "Link Instagram, Facebook or TikTok (or log messages manually) so content and replies can flow.", area: "marketing", priority: 70, screen: "social", tab: "compose", cta: "Connect accounts" });
  }
  const newReviews = reviews.filter((review) => review.status === "new").length;
  if (newReviews > 0) {
    add({ id: "answer_reviews", title: `Reply to ${newReviews} review${newReviews === 1 ? "" : "s"}`, why: "Answering reviews builds trust and shows future customers you care.", area: "reputation", priority: 68, screen: "social", tab: "reviews", cta: "Open reviews" });
  }
  if (planItems === 0) {
    add({ id: "content_plan", title: "Generate your weekly content plan", why: "A plan turns your services and hours into a week of grounded post ideas — no blank page.", area: "visibility", priority: 64, screen: "social", tab: "calendar", cta: "Plan content" });
  }
  const unchecked = VISIBILITY_CHECKLIST.filter((item) => !visibility.checklist[item.id]);
  for (const item of unchecked.slice(0, 2)) {
    add({ id: `checklist:${item.id}`, title: `Visibility: ${item.title}`, why: item.detail, area: "visibility", priority: item.area === "google_business" ? 66 : 58, screen: "growth", tab: "visibility", ...(item.link ? { link: item.link } : {}), cta: "Open visibility" });
  }
  if (arrivals.length === 0) {
    add({ id: "arrival_page", title: "Build a How to find us arrival page", why: "Help customers find your entrance with a route, entrance photo and interior tour.", area: "presence", priority: 56, screen: "media", tab: "arrival", cta: "Build arrival page" });
  }
  if (sentRequests === 0) {
    add({ id: "review_requests", title: "Ask happy customers for reviews", why: truth.reviewLink ? "Draft personal review requests with your real review link; send them yourself, then mark sent." : "First add your review link in Business Truth, then request reviews.", area: "reputation", priority: 52, screen: "social", tab: "reviews", cta: "Draft review request" });
  }
  if (openTasks > 0) {
    add({ id: "finish_tasks", title: `Finish ${openTasks} Front Desk task${openTasks === 1 ? "" : "s"}`, why: "Small follow-ups like reminders and callbacks keep bookings from slipping.", area: "conversion", priority: 48, screen: "frontdesk", tab: "tools", cta: "Open tasks" });
  }
  const taggedLead = leads.some((lead) => {
    const att = asObj(asObj(lead.qualificationJson).attribution);
    return Boolean(cleanText(att.source, 80) || cleanText(att.campaign, 120) || cleanText(att.medium, 80));
  });
  if (!taggedLead) {
    add({ id: "tracked_links", title: "Share a tracked link for your website or booking page", why: "Add UTM parameters so you can see which channel brings enquiries and bookings.", area: "marketing", priority: 46, screen: "growth", tab: "attribution", cta: "Build a tracked link" });
  }
  if (!snapshotRecent) {
    add({ id: "visibility_snapshot", title: "Log this month's Google & website numbers", why: "Record Google views, calls, direction requests and website visits to track visibility trends.", area: "visibility", priority: 42, screen: "growth", tab: "visibility", cta: "Log numbers" });
  }
  actions.sort((a, b) => b.priority - a.priority);
  // De-duplicate by title and keep the list scannable.
  const seen = new Set<string>();
  const topActions = actions.filter((action) => {
    if (seen.has(action.id)) return false;
    seen.add(action.id);
    return true;
  }).slice(0, 10);

  const metrics: GrowthMetrics = {
    activeServices: activeServices.length,
    liveSites,
    conceptDrafts,
    assets: assetsCount,
    arrivals: arrivals.length,
    bookingReady,
    connectedSocialAccounts,
    socialPending,
    socialScheduled,
    socialPublished,
    socialDrafts,
    planItems,
    newInbox,
    totalInbox: social.inbox.length,
    reviews: reviewTotal,
    averageRating: averageRating ?? null,
    repliedReviews,
    reviewRequests: requestCount,
    pendingBookings,
    upcomingBookings: upcomingVirtual,
    openTasks,
    leads: attribution.totals.leads,
    enquiries,
    bookings: attribution.totals.bookings,
    won: attribution.totals.won,
    siteViews: attribution.totals.siteViews,
    googleBusinessConnected: connections.google_business.connected,
    searchConsoleConnected: connections.search_console.connected,
    visibilityChecklistDone: checklistDone,
    visibilityChecklistTotal: checklistTotal,
    visibilitySnapshots: visibility.snapshots.length,
    truthCompleteness,
    truthGaps,
    hoursSummary: truthHoursSummary(truth),
  };

  return {
    overall,
    grade,
    dimensions,
    actions: topActions,
    metrics,
    history,
    computedAt: new Date().toISOString(),
    note: "Your Growth Score is based on your profile, presence, visibility, customer activity and reviews. Follow the priority actions to improve it.",
  };
}

export type { VisibilityState };
