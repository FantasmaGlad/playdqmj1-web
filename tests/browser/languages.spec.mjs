import { expect, test } from "./support/fixtures.mjs";

const updatedAt = "2026-01-05T15:04:00Z";
const totals = { rankedPlayers: 12, rankedMatches: 34 };
const LANGUAGES = [
  { prefix: "", name: "English", online: "Players online", state: "Operational", game: "Game", prompt: "Open a Dragon Quest Monsters: Joker ROM to start" },
  { prefix: "/fr", name: "Français", online: "Joueurs en ligne", state: "Opérationnel", game: "Jeu", prompt: "Ouvrez une ROM de Dragon Quest Monsters: Joker pour commencer" },
  { prefix: "/ja", name: "日本語", online: "オンラインのプレイヤー", state: "正常", game: "ゲーム", prompt: "『ドラゴンクエストモンスターズ ジョーカー』の ROM を開いてください" },
];

function serveStatus(site) {
  site.replies.set("/api/v1/status", () => ({ body: { status: "ok", playersOnline: 1_234, activeMatches: 1, version: "0.1.0", updatedAt } }));
  site.replies.set("/api/v1/stats", () => ({ body: { updatedAt, stale: false, vanilla: totals, untested: totals } }));
}

test("the portal speaks the language of its address and keeps its reader there", async ({ page, site }) => {
  serveStatus(site);
  for (const { prefix, online, state } of LANGUAGES) {
    await page.goto(`${site.origin}${prefix}/status`);
    await expect(page.locator("dl")).toContainText(online);
    await expect(page.locator("dl")).toContainText(state);
    await expect(page.locator(".tabs a").first()).toHaveAttribute("href", `${prefix}/`);
    await expect(page.locator(".tabs [aria-current]")).toHaveAttribute("href", `${prefix}/status`);
  }
});

test("a language link opens the same page in the other language", async ({ page, site }) => {
  serveStatus(site);
  await page.goto(`${site.origin}/status`);
  for (const { prefix, name, online } of LANGUAGES.slice(1)) {
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(`${site.origin}${prefix}/status`);
    await expect(page.locator("dl")).toContainText(online);
  }
});

test("the foot of a portal page stays in the column of its text", async ({ page, site }) => {
  serveStatus(site);
  await page.goto(`${site.origin}/fr/status`);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    const [text, foot] = await Promise.all(["main h1", "footer nav"].map((selector) => page.locator(selector).boundingBox()));
    expect(foot.x).toBe(text.x);
  }
});

test("the game asks for a ROM in the language of its address", async ({ page, site }) => {
  for (const { prefix, prompt } of LANGUAGES) {
    await page.goto(`${site.origin}${prefix}/`);
    await expect(page.locator("#status")).toHaveText(prompt);
  }
});

test("an absent address answers 404 and leads to the game in every language", async ({ page, site }) => {
  for (const { prefix, game } of LANGUAGES) {
    const response = await page.goto(`${site.origin}${prefix}/absent`);
    expect(response.status()).toBe(404);
    await page.getByRole("link", { name: game, exact: true }).click();
    await expect(page).toHaveURL(`${site.origin}${prefix}/`);
  }
});
