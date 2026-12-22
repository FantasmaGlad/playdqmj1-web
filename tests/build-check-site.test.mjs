import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { brotliCompressSync, gzipSync } from "node:zlib";

import { buildApex } from "../scripts/apex.mjs";
import { renderNginxHeaders } from "../scripts/security-headers.mjs";
import { checkSite, SiteChecker } from "../scripts/site-checks.mjs";

const VERSION = "0.1.0+0123abc";
const NOW = Date.parse("2027-01-01T00:00:00Z");
const REVALIDATED = "public, max-age=0, must-revalidate";
const IMMUTABLE = "public, max-age=31536000, immutable";
const HOURLY = "public, max-age=3600";
const SECURITY = Object.fromEntries(
  [...renderNginxHeaders().matchAll(/^add_header (\S+) "(.*)" always;$/gm)].map(([, name, value]) => [name.toLowerCase(), value]),
);
const PAGE = '<script type="module" src="/assets/shell-0.js"></script><link href="/assets/engine-0.wasm" />';

function resource(type, cache, body, status = 200) {
  return { status, body, headers: { ...SECURITY, "content-type": type, "cache-control": cache } };
}

function healthySite() {
  const site = {
    "/version.json": resource("application/json", REVALIDATED, JSON.stringify({ version: VERSION, client: "a".repeat(40) })),
    "/assets/shell-0.js": resource("application/javascript", IMMUTABLE, "void 0;"),
    "/assets/engine-0.wasm": resource("application/wasm", IMMUTABLE, "\0asm"),
    "/robots.txt": resource("text/plain", HOURLY, "User-agent: *\n"),
    "/sitemap.xml": resource("text/xml", HOURLY, "<urlset />"),
    "/manifest.webmanifest": resource("application/manifest+json", REVALIDATED, "{}"),
    "/.well-known/security.txt": resource("text/plain", HOURLY, "Expires: 2027-12-20T00:00:00.000Z\n"),
  };
  for (const path of ["/", "/leaderboards", "/replays", "/status"]) site[path] = resource("text/html", REVALIDATED, PAGE);
  return site;
}

async function serve(t, site, encode = { name: "br", pack: brotliCompressSync }) {
  const absent = resource("text/html", "no-store", "missing", 404);
  const server = createServer((request, response) => {
    const { status, headers, body } = site[request.url] ?? site.absent ?? absent;
    response.writeHead(status, { ...headers, "content-encoding": encode.name });
    response.end(encode.pack(body));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

async function run(t, site, options = {}, encode = undefined) {
  const lines = [];
  const checker = new SiteChecker(await serve(t, site, encode), (line) => lines.push(line));
  await checkSite(checker, { version: VERSION, apex: false, now: NOW, ...options });
  return lines;
}

test("a deployment that follows the package passes every check", async (t) => {
  const lines = await run(t, healthySite());
  assert.ok(lines.includes(`version ${VERSION}, client ${"a".repeat(40)}`));
  assert.ok(lines.includes("security.txt expires in 353 days"));
  assert.ok(lines.some((line) => line.startsWith("/assets/absent-00000000.js 404")));
});

test("each deviation stops the check with its path and cause", async (t) => {
  const weak = { ...SECURITY, "content-security-policy": `${SECURITY["content-security-policy"]} 'unsafe-inline'` };
  const cases = [
    ["/", { headers: { ...weak, "content-type": "text/html", "cache-control": REVALIDATED } }, /^\/: .*form-action/],
    ["/status", { status: 301 }, /^\/status: status 301/],
    ["/assets/shell-0.js", { headers: { ...SECURITY, "content-type": "application/javascript", "cache-control": HOURLY } }, /Cache-Control/],
    ["/manifest.webmanifest", { headers: { ...SECURITY, "content-type": "application/octet-stream", "cache-control": REVALIDATED } }, /content type/],
    ["/version.json", { body: "{}" }, /unreadable version/],
    ["/.well-known/security.txt", { status: 404 }, /security\.txt: status 404/],
    ["/.well-known/security.txt", { body: "Expires: 2026-12-31T00:00:00Z\n" }, /expired on 2026-12-31/],
    ["/.well-known/security.txt", { body: "Contact: none\n" }, /no readable Expires/],
  ];
  for (const [path, change, message] of cases) {
    const site = healthySite();
    site[path] = { ...site[path], ...change };
    await assert.rejects(run(t, site), { message }, path);
  }
});

test("another version, a cached 404 and a gzip answer are refused", async (t) => {
  await assert.rejects(run(t, healthySite(), { version: "0.1.0+fffffff" }), /is served, expected 0\.1\.0\+fffffff/);
  const cached = resource("text/html", HOURLY, "missing", 404);
  await assert.rejects(run(t, { ...healthySite(), absent: cached }), /absent-00000000\.js: Cache-Control/);
  const edge = resource("text/html", "no-store", "missing", 404);
  edge.headers["cf-cache-status"] = "HIT";
  await assert.rejects(run(t, { ...healthySite(), absent: edge }), /the edge caches the 404/);
  await assert.rejects(run(t, healthySite(), {}, { name: "gzip", pack: gzipSync }), /content encoding gzip, expected br/);
});

async function healthyApex(t) {
  const out = mkdtempSync(join(tmpdir(), "playdqmj1-check-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  await buildApex(out);
  const { "/version.json": version } = healthySite();
  const read = (path) => readFileSync(join(out, path));
  const html = read("index.html").toString();
  const key = "/.well-known/openpgpkey/hu/t5s8ztdbon8yzntexy6oz5y48etqsnbb";
  const site = {
    "/version.json": version,
    "/": resource("text/html", REVALIDATED, html),
    "/robots.txt": resource("text/plain", HOURLY, read("robots.txt")),
    "/sitemap.xml": resource("text/xml", HOURLY, read("sitemap.xml")),
    "/security.asc": resource("application/pgp-keys", HOURLY, read("security.asc")),
    "/.well-known/security.txt": resource("text/plain", HOURLY, read(".well-known/security.txt")),
    "/.well-known/openpgpkey/policy": resource("application/octet-stream", HOURLY, ""),
    [key]: resource("application/octet-stream", HOURLY, read(key)),
  };
  site[key].headers["access-control-allow-origin"] = "*";
  const style = /\/assets\/apex-[A-Z0-9]+\.css/.exec(html)[0];
  site[style] = resource("text/css", IMMUTABLE, read(style));
  return { site, key };
}

test("the apex check covers the page, the key directory and the contact file", async (t) => {
  const { site, key } = await healthyApex(t);
  const lines = await run(t, site, { apex: true });
  assert.ok(lines.some((line) => line.startsWith(`${key} 200`)));
  site[key] = { ...site[key], body: Buffer.alloc(8) };
  await assert.rejects(run(t, site, { apex: true }), /the key differs from \/security\.asc/);
});

test("the command prints each result and fails with a readable cause", async (t) => {
  const site = healthySite();
  site["/robots.txt"] = resource("text/plain", REVALIDATED, "");
  const child = spawn(process.execPath, ["scripts/check-site.mjs", await serve(t, site)]);
  const output = { stdout: "", stderr: "" };
  for (const stream of ["stdout", "stderr"]) child[stream].on("data", (chunk) => (output[stream] += chunk));
  const [code] = await once(child, "close");
  assert.equal(code, 1);
  assert.match(output.stdout, /^ok \/version\.json 200 br \d+ bytes$/m);
  assert.match(output.stderr, /^FAILED \/robots\.txt: Cache-Control is/);
});
