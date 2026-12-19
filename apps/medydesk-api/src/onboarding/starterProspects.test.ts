import { test } from "node:test";
import assert from "node:assert/strict";
import { rankStarterCards, type RankableCard } from "./starterProspects.js";

const cards: RankableCard[] = [
  { cardId: "rc_1", name: "Dent Options", categoryGroup: "dental", area: "Westlands", summary: "Dental clinic in Westlands", opportunity: 99, accountFit: 80, priority: 90, contactQuality: 70, value: 80 },
  { cardId: "rc_2", name: "Glow Salon", categoryGroup: "salon", area: "Kilimani", summary: "Beauty salon and spa in Kilimani", opportunity: 92, accountFit: 70, priority: 80, contactQuality: 60, value: 70 },
  { cardId: "rc_3", name: "Gikomba Hardware", categoryGroup: "hardware", area: "Gikomba", summary: "Hardware shop", opportunity: 98, accountFit: 90, priority: 95, contactQuality: 80, value: 90 },
  { cardId: "rc_4", name: "Java House", categoryGroup: "restaurant", area: "Nairobi", summary: "Restaurant and cafe in Nairobi", opportunity: 94, accountFit: 75, priority: 70, contactQuality: 55, value: 65 },
];

test("starter prospect ranking matches the workspace ICP categories and area", () => {
  const ranked = rankStarterCards(cards, "Tidy Touch is a cleaning company serving offices, clinics, salons and restaurants across Nairobi. We clean dental clinics and spas.", 4);
  assert.equal(ranked.length, 4);
  const topThree = ranked.slice(0, 3).map((card) => card.categoryGroup);
  assert.ok(topThree.includes("dental"));
  assert.ok(topThree.includes("salon"));
  assert.ok(topThree.includes("restaurant"));
  assert.equal(ranked[3]?.categoryGroup, "hardware");
});

test("starter prospect ranking still returns a fallback shortlist for a generic workspace", () => {
  const ranked = rankStarterCards(cards, "A B2B company in Kenya", 2);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0]?.cardId, "rc_3");
});
