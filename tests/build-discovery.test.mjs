import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { writeCrawlFiles } from "../scripts/crawl.mjs";

test("the site map lists the public pages and leaves the popup out", (t) => {
  const out = mkdtempSync(join(tmpdir(), "playdqmj1-crawl-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  writeCrawlFiles(out);
  const urls = [...readFileSync(join(out, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepEqual(urls, ["", "leaderboards", "replays", "status"].map((path) => `https://play.dqmj1.wiki/${path}`));
  const robots = readFileSync(join(out, "robots.txt"), "utf8");
  assert.equal(robots, "User-agent: *\nAllow: /\nDisallow: /ws\n\nSitemap: https://play.dqmj1.wiki/sitemap.xml\n");
});

test("the contact file names this site among its addresses and the key that signs it", () => {
  const contact = readFileSync("public/.well-known/security.txt", "utf8");
  assert.ok(contact.includes("Canonical: https://play.dqmj1.wiki/.well-known/security.txt\n"));
  assert.ok(contact.includes("Encryption: openpgp4fpr:ee53031a96acf37a4650666ee5e2e368f2a1f706\n"));
});

test("the site ships no image", () => {
  const shipped = readdirSync("public", { recursive: true });
  assert.deepEqual(shipped.filter((file) => /\.(avif|gif|ico|jpe?g|png|svg|webp)$/i.test(file)), []);
  assert.equal("icons" in JSON.parse(readFileSync("public/manifest.webmanifest", "utf8")), false);
});
