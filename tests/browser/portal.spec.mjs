import { expect, test } from "./support/fixtures.mjs";

const updatedAt = "2026-01-01T00:00:00Z";
const totals = { rankedPlayers: 12, rankedMatches: 34 };
const NEXT = { "": "beef", beef: "cafe", cafe: null };

function ranking(url) {
  const cursor = url.searchParams.get("cursor") ?? "";
  const first = Object.keys(NEXT).indexOf(cursor) * 50 + 1;
  const items = Array.from({ length: 50 }, (_, index) => ({
    rank: first + index, player: `Scout ${first + index}`, playerId: (first + index).toString(16).padStart(32, "0"),
    rating: 1000, wins: 1, losses: 0, draws: 0, winningTeam: [7, 42],
  }));
  return { body: { league: url.searchParams.get("league"), updatedAt, stale: false, items, nextCursor: NEXT[cursor] } };
}

function serveStatus(site, playersOnline) {
  site.replies.set("/api/v1/status", () => ({ body: { status: "ok", playersOnline, activeMatches: 1, version: "0.1.0", updatedAt } }));
  site.replies.set("/api/v1/stats", () => ({ body: { updatedAt, stale: false, vanilla: totals, untested: totals } }));
}

function apiRequests(site) {
  return site.requests.filter((path) => path.startsWith("/api/"));
}

test("the first ranking uses its preloaded response and a double click opens one page", async ({ page, site }) => {
  site.replies.set("/api/v1/leaderboards", ranking);
  await page.goto(`${site.origin}/leaderboards`);
  await expect(page.locator("#results")).toContainText("Scout 50");
  expect(apiRequests(site)).toEqual(["/api/v1/leaderboards?league=vanilla"]);
  await page.locator("#next").evaluate((button) => { button.click(); button.click(); });
  await expect(page.locator("#position")).toHaveText("Page 2");
  await expect(page.locator("#results")).toContainText("Scout 51");
  await expect(page.locator("#message")).toBeEmpty();
});

test("an outage keeps the last ranking marked as outdated until it ends", async ({ page, site }) => {
  site.replies.set("/api/v1/leaderboards", ranking);
  await page.goto(`${site.origin}/leaderboards`);
  await expect(page.locator("#results")).toContainText("Scout 50");
  site.replies.set("/api/v1/leaderboards", () => ({ status: 502, body: {} }));
  await page.locator("#refresh").click();
  await expect(page.locator("#message")).toContainText("HTTP 502");
  await expect(page.locator("#results")).toContainText("Scout 50");
  await expect(page.locator(".outdated")).toBeVisible();
  site.replies.set("/api/v1/leaderboards", ranking);
  await page.locator("#refresh").click();
  await expect(page.locator(".outdated")).toHaveCount(0);
});

test("the status and the totals fail independently", async ({ page, site }) => {
  serveStatus(site, 4);
  site.replies.set("/api/v1/stats", () => ({ status: 500, body: {} }));
  await page.goto(`${site.origin}/status`);
  await expect(page.locator("dl")).toContainText("Operational");
  await expect(page.locator("#message")).toContainText("HTTP 500");
  serveStatus(site, 7);
  await page.locator("#refresh").click();
  await expect(page.locator("table")).toContainText("Ranked players");
  site.replies.set("/api/v1/status", () => ({ status: 500, body: {} }));
  await page.locator("#refresh").click();
  await expect(page.locator(".outdated")).toHaveCount(1);
  await expect(page.locator("dl")).toContainText("7");
});

test("a page opened in the background shows current results when it is displayed", async ({ page, site }) => {
  await page.addInitScript(() => {
    let hidden = true;
    Object.defineProperty(Document.prototype, "hidden", { get: () => hidden });
    window.display = () => {
      hidden = false;
      document.dispatchEvent(new Event("visibilitychange"));
    };
  });
  serveStatus(site, 1);
  await page.goto(`${site.origin}/status`);
  await expect.poll(() => apiRequests(site)).toEqual(expect.arrayContaining(["/api/v1/status", "/api/v1/stats"]));
  serveStatus(site, 9);
  await page.evaluate(() => window.display());
  await expect(page.locator("dl")).toContainText(/Players online\s*9/);
  expect(apiRequests(site)).toHaveLength(4);
});

test("a rate limit never exceeds the quota window", async ({ page, site }) => {
  site.replies.set("/api/v1/replays", () => ({ status: 429, headers: { "Retry-After": "9999999999" }, body: {} }));
  await page.goto(`${site.origin}/replays`);
  await expect(page.locator("#message")).toHaveText("Service busy. Try again in 60 seconds.");
  await expect(page.locator("#refresh")).toBeDisabled();
});

test("the current tab stays readable under the pointer", async ({ page, site }) => {
  serveStatus(site, 1);
  await page.goto(`${site.origin}/status`);
  const current = page.locator(".tabs [aria-current]");
  const colors = () => current.evaluate((tab) => [getComputedStyle(tab).color, getComputedStyle(tab).backgroundColor]);
  const rest = await colors();
  await current.hover();
  expect(await colors()).toEqual(rest);
});
