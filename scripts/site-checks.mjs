import { APEX, SITE } from "./crawl.mjs";
import { probe } from "./http-probe.mjs";
import { dearmorPublicKey, webKeyDirectoryHash } from "./openpgp.mjs";
import { headerDifferences } from "./security-headers.mjs";

const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATED = "public, max-age=0, must-revalidate";
const HOURLY = "public, max-age=3600";
const NOT_CACHED = "no-store";
const EDGE_NOT_CACHED = new Set([undefined, "BYPASS", "DYNAMIC", "MISS"]);
const DAY_MS = 86_400_000;

const HTML = { type: /^text\/html\b/, cache: REVALIDATED, precompressed: true };
const JSON_DOCUMENT = { type: /^application\/json\b/, cache: REVALIDATED };
const ASSETS = {
  js: { type: /^(application|text)\/javascript\b/, cache: IMMUTABLE, precompressed: true },
  css: { type: /^text\/css\b/, cache: IMMUTABLE, precompressed: true },
  wasm: { type: /^application\/wasm$/, cache: IMMUTABLE, precompressed: true },
};
const PLAIN_TEXT = { type: /^text\/plain\b/, cache: HOURLY };
const XML = { type: /^(application|text)\/xml\b/, cache: HOURLY };
const MANIFEST = { type: /^application\/manifest\+json\b/, cache: REVALIDATED, precompressed: true };
const KEY = { type: /^application\/octet-stream$/, cache: HOURLY };

function differences(response, { status = 200, type, cache, precompressed = false }) {
  const found = [];
  const { headers, encoding } = response;
  if (response.status !== status) found.push(`status ${response.status}, expected ${status}`);
  if (type && !type.test(headers["content-type"] ?? "")) found.push(`content type ${headers["content-type"]}`);
  if (headers["cache-control"] !== cache) found.push(`Cache-Control is "${headers["cache-control"]}", expected "${cache}"`);
  if (precompressed && encoding !== "br") found.push(`content encoding ${encoding ?? "identity"}, expected br`);
  return [...found, ...headerDifferences(headers)];
}

export class SiteChecker {
  constructor(origin, report) {
    this.origin = origin;
    this.report = report;
  }

  async check(path, expected) {
    const response = await probe(new URL(path, this.origin));
    const found = differences(response, expected);
    if (found.length > 0) throw new Error(`${path}: ${found.join("; ")}`);
    this.report(`${path} ${response.status} ${response.encoding ?? "identity"} ${response.receivedBytes} bytes`);
    return response;
  }

  async version(expected) {
    const { version, client } = JSON.parse((await this.check("/version.json", JSON_DOCUMENT)).body.toString("utf8"));
    if (!/^\d+\.\d+\.\d+\+[0-9a-f]{7}$/.test(version) || !/^[0-9a-f]{40}$/.test(client)) {
      throw new Error(`/version.json: unreadable version ${version} and client ${client}`);
    }
    if (expected !== undefined && version !== expected) throw new Error(`/version.json: ${version} is served, expected ${expected}`);
    this.report(`version ${version}, client ${client}`);
  }

  async pages(paths) {
    const assets = new Set();
    for (const path of paths) {
      const html = (await this.check(path, HTML)).body.toString("utf8");
      for (const [, asset] of html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)) assets.add(asset);
    }
    if (assets.size === 0) throw new Error("the pages load no hashed asset");
    for (const asset of assets) {
      const kind = ASSETS[asset.split(".").at(-1)];
      if (!kind) throw new Error(`${asset}: unknown asset type`);
      await this.check(asset, kind);
    }
  }

  async discovery() {
    await this.check("/robots.txt", PLAIN_TEXT);
    await this.check("/sitemap.xml", XML);
  }

  async missingAsset() {
    const path = "/assets/absent-00000000.js";
    const { headers } = await this.check(path, { status: 404, cache: NOT_CACHED });
    const edge = headers["cf-cache-status"];
    if (!EDGE_NOT_CACHED.has(edge)) throw new Error(`${path}: the edge caches the 404 answer (${edge})`);
  }

  async securityContact(now) {
    const path = "/.well-known/security.txt";
    const text = (await this.check(path, PLAIN_TEXT)).body.toString("utf8");
    const expires = Date.parse(/^Expires: (\S+)$/m.exec(text)?.[1] ?? "");
    if (Number.isNaN(expires)) throw new Error(`${path}: no readable Expires field`);
    if (expires <= now) throw new Error(`${path}: expired on ${new Date(expires).toISOString()}`);
    this.report(`security.txt expires in ${Math.floor((expires - now) / DAY_MS)} days`);
  }

  async keyDirectory() {
    const armored = (await this.check("/security.asc", { cache: HOURLY })).body.toString("utf8");
    await this.check("/.well-known/openpgpkey/policy", { cache: HOURLY });
    const path = `/.well-known/openpgpkey/hu/${webKeyDirectoryHash("security")}`;
    const { body, headers } = await this.check(path, KEY);
    if (!body.equals(dearmorPublicKey(armored))) throw new Error(`${path}: the key differs from /security.asc`);
    if (headers["access-control-allow-origin"] !== "*") throw new Error(`${path}: cross-origin reads are refused`);
  }
}

export async function checkSite(checker, { version, apex, now }) {
  await checker.version(version);
  await checker.pages(apex ? APEX.paths : SITE.paths);
  await checker.discovery();
  if (apex) await checker.keyDirectory();
  else await checker.check("/manifest.webmanifest", MANIFEST);
  await checker.missingAsset();
  await checker.securityContact(now);
}
