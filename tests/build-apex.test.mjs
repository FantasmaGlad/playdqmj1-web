import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildApex, copySecurityContact } from "../scripts/apex.mjs";
import { SITE, writeCrawlFiles } from "../scripts/crawl.mjs";
import { dearmorPublicKey, webKeyDirectoryHash } from "../scripts/openpgp.mjs";

const OLD_FORMAT_PUBLIC_KEY = 0x98;
const contact = readFileSync("apex/.well-known/security.txt", "utf8");

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "playdqmj1-apex-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fingerprint(key) {
  assert.equal(key[0], OLD_FORMAT_PUBLIC_KEY);
  const length = key[1];
  return createHash("sha1").update(Buffer.from([0x99, 0, length])).update(key.subarray(2, 2 + length)).digest("hex");
}

test("the apex page links to the game and runs no script", async (t) => {
  const out = scratch(t);
  await buildApex(out);
  const html = readFileSync(join(out, "index.html"), "utf8");
  assert.match(html, /<a href="https:\/\/play\.dqmj1\.wiki\/">/);
  assert.doesNotMatch(html, /<script|<style|\sstyle=|\son[a-z]+=/i);
  const style = /href="(\/assets\/apex-[A-Z0-9]{8}\.css)"/.exec(html);
  assert.ok(style && existsSync(join(out, style[1])));
  assert.equal(readFileSync(join(out, "robots.txt"), "utf8"), "User-agent: *\nAllow: /\n\nSitemap: https://dqmj1.wiki/sitemap.xml\n");
});

test("the key directory serves the binary key named by security.txt", async (t) => {
  const out = scratch(t);
  await buildApex(out);
  assert.equal(webKeyDirectoryHash("security"), "t5s8ztdbon8yzntexy6oz5y48etqsnbb");
  const key = readFileSync(join(out, ".well-known/openpgpkey/hu/t5s8ztdbon8yzntexy6oz5y48etqsnbb"));
  assert.ok(contact.includes(`Encryption: openpgp4fpr:${fingerprint(key)}\n`));
  assert.equal(readFileSync(join(out, ".well-known/openpgpkey/policy")).length, 0);
  assert.deepEqual(readFileSync(join(out, "security.asc")), readFileSync("apex/security.asc"));
});

test("a damaged public key is refused", () => {
  const armored = readFileSync("apex/security.asc", "utf8");
  assert.throws(() => dearmorPublicKey(armored.replace("mDMEaym0", "mDMEaym1")), /fails its checksum/);
  assert.throws(() => dearmorPublicKey(armored.slice(0, 200)), /single armored block/);
});

test("both domains serve the signed contact file unchanged", async (t) => {
  const [site, apex] = [scratch(t), scratch(t)];
  copySecurityContact(site);
  await buildApex(apex);
  for (const out of [site, apex]) assert.equal(readFileSync(join(out, ".well-known/security.txt"), "utf8"), contact);
  for (const host of ["play.dqmj1.wiki", "dqmj1.wiki"]) {
    assert.ok(contact.includes(`Canonical: https://${host}/.well-known/security.txt\n`));
  }
});

test("the site map lists the public pages and leaves the popup out", (t) => {
  const out = scratch(t);
  writeCrawlFiles(out, SITE);
  const urls = [...readFileSync(join(out, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepEqual(urls, ["", "leaderboards", "replays", "status"].map((path) => `https://play.dqmj1.wiki/${path}`));
  assert.match(readFileSync(join(out, "robots.txt"), "utf8"), /^Disallow: \/ws$/m);
});

test("neither domain ships an image", async (t) => {
  const out = scratch(t);
  await buildApex(out);
  const shipped = [...readdirSync("public", { recursive: true }), ...readdirSync(out, { recursive: true })];
  assert.deepEqual(shipped.filter((file) => /\.(avif|gif|ico|jpe?g|png|svg|webp)$/i.test(file)), []);
  assert.equal("icons" in JSON.parse(readFileSync("public/manifest.webmanifest", "utf8")), false);
});
