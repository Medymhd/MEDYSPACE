import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDeskApp } from "./deskApp.js";

test("standalone MedyDesk API mounts Desk routes and guards them", async () => {
  const app = await buildDeskApp();
  try {
    const health = await app.inject({ method: "GET", url: "/v1/health" });
    assert.equal(health.statusCode, 200);
    assert.deepEqual(health.json(), { ok: true, service: "desk-api" });

    for (const url of [
      "/v1/desk/leads?workspaceId=ws_test",
      "/v1/verticals/desk/leads?workspaceId=ws_test",
      "/v1/desk/threads?workspaceId=ws_test",
      "/v1/desk/drafts?workspaceId=ws_test",
      "/v1/desk/campaigns?workspaceId=ws_test",
      "/v1/social/posts?workspaceId=ws_test",
      "/v1/concepts/models?workspaceId=ws_test",
      "/v1/closing/lead_test?workspaceId=ws_test",
    ]) {
      const res = await app.inject({ method: "GET", url });
      assert.equal(res.statusCode, 401, `${url} should be auth-guarded, got ${res.statusCode}`);
    }
  } finally {
    await app.close();
  }
});
