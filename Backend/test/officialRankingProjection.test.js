import assert from "node:assert/strict";
import test from "node:test";

import {
  buildOfficialRankingProjectionURL,
  officialRankingReadiness
} from "../src/officialRankingProjection.js";

test("official ranking readiness requires endpoint and API key", () => {
  assert.equal(officialRankingReadiness({}).readyForOfficialProjection, false);
  assert.equal(officialRankingReadiness({
    OFFICIAL_RANKING_PROJECTION_URL: "https://rankings.example.com/live-projection"
  }).readyForOfficialProjection, false);
  assert.equal(officialRankingReadiness({
    OFFICIAL_RANKING_PROJECTION_URL: "https://rankings.example.com/live-projection",
    OFFICIAL_RANKING_API_KEY: "ranking-key"
  }).readyForOfficialProjection, true);
});

test("official ranking proxy accepts only https upstream URL", () => {
  assert.throws(
    () => buildOfficialRankingProjectionURL(
      "/rankings/live-projection?tour=ATP",
      { OFFICIAL_RANKING_PROJECTION_URL: "http://rankings.example.com/live-projection" }
    ),
    /OFFICIAL_RANKING_PROJECTION_URL must be an https URL/
  );
});

test("official ranking proxy forwards only allowlisted query parameters", () => {
  const url = buildOfficialRankingProjectionURL(
    "/rankings/live-projection?tour=ATP&tournament_key=wimbledon&player_key=p1&api_key=client-leak",
    {
      OFFICIAL_RANKING_PROJECTION_URL: "https://rankings.example.com/live-projection?format=match-point"
    }
  );

  assert.equal(url.origin, "https://rankings.example.com");
  assert.equal(url.pathname, "/live-projection");
  assert.equal(url.searchParams.get("format"), "match-point");
  assert.equal(url.searchParams.get("tour"), "ATP");
  assert.equal(url.searchParams.get("tournament_key"), "wimbledon");
  assert.equal(url.searchParams.get("player_key"), "p1");
  assert.equal(url.searchParams.has("api_key"), false);
});

test("unconfigured official projection and invalid proxy request do not terminate HTTP server", { timeout: 12000 }, async t => {
  const { spawn } = await import("node:child_process");
  const { createServer } = await import("node:net");
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  // Only the public basic endpoint is exercised. Never inherit credentials.
  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: new URL("../", import.meta.url),
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port), START_API_TENNIS_INGESTER: "false", RANKING_SNAPSHOTS_ENABLED: "true" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  t.after(() => { child.kill(); });
  const base = "http://127.0.0.1:" + port;
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try { ready = (await fetch(base + "/production/readiness")).ok; } catch {}
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready);
  const projection = await fetch(base + "/rankings/live-projection?tour=ATP");
  assert.equal(projection.status, 503);
  assert.equal((await projection.json()).code, "official_projection_unavailable");
  const variant = await fetch(base + "/tennis?method=get_standings&event_type=ATP&ranking_type=doubles");
  assert.equal(variant.status, 400);
  assert.equal((await variant.json()).code, "ranking_modality_unavailable");
  const proxy = await fetch(base + "/tennis?method=unsupported");
  assert.equal(proxy.status, 400);
  assert.equal((await fetch(base + "/production/readiness")).status, 200);
});
