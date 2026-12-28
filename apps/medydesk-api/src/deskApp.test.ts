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
      "/v1/concepts/projects/proj_test/chat?workspaceId=ws_test",
      "/v1/desk/analytics?workspaceId=ws_test",
      "/v1/agents/evals?workspaceId=ws_test",
      "/v1/agents/leads/lead_test/dossier?workspaceId=ws_test",
      "/v1/memory/search?workspaceId=ws_test&q=test",
      "/v1/recon/discovery/queue?workspaceId=ws_test",
      "/v1/workspaces/ws_test/sending",
      "/v1/closing/lead_test?workspaceId=ws_test",
      "/v1/social/studio?workspaceId=ws_test",
      "/v1/social/media?workspaceId=ws_test",
      "/v1/social/oauth/meta/start?workspaceId=ws_test",
      "/v1/local/overview?workspaceId=ws_test",
      "/v1/media/studio?workspaceId=ws_test",
      "/v1/media/assets?workspaceId=ws_test",
      "/v1/growth/overview?workspaceId=ws_test",
      "/v1/growth/truth?workspaceId=ws_test",
      "/v1/growth/visibility?workspaceId=ws_test",
      "/v1/growth/attribution?workspaceId=ws_test",
      "/v1/growth/inbox?workspaceId=ws_test",
      "/v1/desk/suppressions?workspaceId=ws_test",
      "/v1/desk/workspace-export?workspaceId=ws_test",
    ]) {
      const res = await app.inject({ method: "GET", url });
      assert.equal(res.statusCode, 401, `${url} should be auth-guarded, got ${res.statusCode}`);
    }
  } finally {
    await app.close();
  }
});
