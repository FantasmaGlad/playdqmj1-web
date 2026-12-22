import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { brotliCompressSync, gzipSync } from "node:zlib";

import { buildApex } from "../scripts/apex.mjs";
import { renderNginxHeaders } from "../scripts/security-headers.mjs";
import { checkSite } from "../scripts/site-checks.mjs";

const NOW = Date.parse("2027-01-01T00:00:00Z");
const REVALIDATED = "public, max-age=0, must-revalidate";
const IMMUTABLE = "public, max-age=31536000, immutable";
const HOURLY = "public, max-age=3600";
const SECURITY = Object.fromEntries(
  [...renderNginxHeaders().matchAll(/^add_header (\S+) "(.*)" always;$/gm)].map(([, name, value]) => [name.toLowerCase(), value]),
);
const CONTACT = "/.well-known/security.txt";
const SITE = {
  "/": ["index.html", "text/html", REVALIDATED, "<title>home</title>"],
  "/status": ["status/index.html", "text/html", REVALIDATED, "<title>status</title>"],
  "/secondary.html": ["secondary.html", "text/html", REVALIDATED, "<title>second screen</title>"],
  "/version.json": ["version.json", "application/json", REVALIDATED, '{"version":"0.1.0+0123abc"}'],
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json", REVALIDATED, "{}"],
  "/assets/shell-0.js": ["assets/shell-0.js", "application/javascript", IMMUTABLE, "void 0;"],
  "/assets/engine-0.wasm": ["assets/engine-0.wasm", "application/wasm", IMMUTABLE, "\0asm"],
  "/robots.txt": ["robots.txt", "text/plain", HOURLY, "User-agent: *\n"],
  "/sitemap.xml": ["sitemap.xml", "text/xml", HOURLY, "<urlset />"],
  [CONTACT]: [".well-known/security.txt", "text/plain", HOURLY, "Expires: 2027-12-20T00:00:00.000Z\n"],
};

function resource(type, cache, body, status = 200) {
  return { status, body, headers: { ...SECURITY, "content-type": type, "cache-control": cache } };
}

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), "playdqmj1-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function deployedSite(t, contents = {}) {
  const root = scratch(t);
  const resources = {};
  for (const [path, [file, type, cache, original]] of Object.entries(SITE)) {
    const body = Buffer.from(contents[path] ?? original);
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), body);
    writeFileSync(join(root, `${file}.br`), brotliCompressSync(body));
    resources[path] = resource(type, cache, body);
  }
  return { root, resources };
}

async function serve(t, resources, encode = { name: "br", pack: brotliCompressSync }) {
  const absent = resource("text/html", "no-store", "missing", 404);
  const server = createServer((request, response) => {
    const { status, headers, body } = resources[request.url] ?? resources.absent?.() ?? absent;
    response.writeHead(status, { ...headers, "content-encoding": encode.name });
    response.end(encode.pack(body));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

async function failuresOf(t, { root, resources }, { encode, now = NOW } = {}) {
  const lines = [];
  const failures = await checkSite({ origin: await serve(t, resources, encode), root, now, report: (line) => lines.push(line) });
  return { failures, lines };
}

test("a domain that serves the package passes, file by file", async (t) => {
  const { failures, lines } = await failuresOf(t, deployedSite(t));
  assert.deepEqual(failures, []);
  const checked = lines.filter((line) => / 200 br \d+ bytes$/.test(line)).map((line) => line.split(" ", 1)[0]);
  assert.deepEqual(checked.toSorted(), Object.keys(SITE).toSorted());
  assert.ok(lines.some((line) => line.startsWith("/assets/absent-00000000.js 404")));
  assert.equal(lines.at(-1), `${CONTACT} expires in 353 days`);
});

test("every altered or missing file is reported", async (t) => {
  for (const path of Object.keys(SITE)) {
    for (const [change, cause] of [[{ status: 404 }, /status is 404, expected 200/], [{ body: "altered" }, /the content differs from the package/]]) {
      const site = deployedSite(t);
      Object.assign(site.resources[path], change);
      const { failures } = await failuresOf(t, site);
      assert.equal(failures.length, 1, path);
      assert.ok(failures[0].startsWith(`${path}: `), failures[0]);
      assert.match(failures[0], cause);
    }
  }
});

test("every wrong header is reported with the expected value", async (t) => {
  const cases = [
    ["cache-control", HOURLY, /Cache-Control is public, max-age=3600, expected public, max-age=0, must-revalidate/],
    ["content-type", "text/plain", /Content-Type is text\/plain/],
    ["access-control-allow-origin", "*", /Access-Control-Allow-Origin is \*, expected none/],
    ["set-cookie", "visitor=1", /Set-Cookie is visitor=1, expected none/],
    ["content-security-policy", `${SECURITY["content-security-policy"]} 'unsafe-inline'`, /form-action is/],
    ["cross-origin-opener-policy", undefined, /Cross-Origin-Opener-Policy is missing/],
  ];
  for (const [name, value, cause] of cases) {
    const site = deployedSite(t);
    const { headers } = site.resources["/secondary.html"];
    if (value === undefined) delete headers[name];
    else headers[name] = value;
    const { failures } = await failuresOf(t, site);
    assert.equal(failures.length, 1, name);
    assert.match(failures[0], /^\/secondary\.html: /);
    assert.match(failures[0], cause);
  }
  const { failures } = await failuresOf(t, deployedSite(t), { encode: { name: "gzip", pack: gzipSync } });
  assert.equal(failures.length, Object.keys(SITE).length);
  assert.match(failures[0], /Content-Encoding is gzip, expected br/);
});

test("a cached 404 answer is reported, on the second request too", async (t) => {
  const site = deployedSite(t);
  const answers = ["MISS", "HIT"];
  site.resources.absent = () => {
    const answer = resource("text/html", "no-store", "missing", 404);
    answer.headers["cf-cache-status"] = answers.shift();
    return answer;
  };
  assert.deepEqual((await failuresOf(t, site)).failures, ["/assets/absent-00000000.js: the edge caches the 404 answer (HIT)"]);
  site.resources.absent = () => resource("text/html", HOURLY, "missing", 404);
  assert.match((await failuresOf(t, site)).failures[0], /Cache-Control is public, max-age=3600, expected no-store/);
});

test("the contact file is renewed a month before it expires", async (t) => {
  const site = deployedSite(t, { [CONTACT]: "Expires: 2027-01-30T00:00:00Z\n" });
  assert.deepEqual((await failuresOf(t, site)).failures, [`${CONTACT}: expires in 29 days, renew it 30 days ahead`]);
  await assert.rejects(failuresOf(t, deployedSite(t, { [CONTACT]: "Contact: none\n" })), /no readable Expires/);
});

test("the bare domain serves its key directory to other origins", async (t) => {
  const root = scratch(t);
  await buildApex(root);
  const read = (file) => readFileSync(join(root, file));
  const html = read("index.html");
  const style = /\/assets\/apex-[A-Z0-9]+\.css/.exec(html)[0];
  const key = "/.well-known/openpgpkey/hu/t5s8ztdbon8yzntexy6oz5y48etqsnbb";
  const resources = {
    "/": resource("text/html", REVALIDATED, html),
    [style]: resource("text/css", IMMUTABLE, read(style)),
    "/robots.txt": resource("text/plain", HOURLY, read("robots.txt")),
    "/sitemap.xml": resource("text/xml", HOURLY, read("sitemap.xml")),
    "/security.asc": resource("application/pgp-keys", HOURLY, read("security.asc")),
    [CONTACT]: resource("text/plain", HOURLY, read(CONTACT)),
    "/.well-known/openpgpkey/policy": resource("application/octet-stream", HOURLY, ""),
    [key]: resource("application/octet-stream", HOURLY, read(key)),
  };
  for (const path of [key, "/.well-known/openpgpkey/policy"]) resources[path].headers["access-control-allow-origin"] = "*";
  assert.deepEqual((await failuresOf(t, { root, resources })).failures, []);
  delete resources[key].headers["access-control-allow-origin"];
  assert.deepEqual((await failuresOf(t, { root, resources })).failures, [`${key}: Access-Control-Allow-Origin is missing, expected *`]);
});

async function command(...args) {
  const child = spawn(process.execPath, ["scripts/check-site.mjs", ...args]);
  const output = { stdout: "", stderr: "" };
  for (const stream of ["stdout", "stderr"]) child[stream].on("data", (chunk) => (output[stream] += chunk));
  const [code] = await once(child, "close");
  return { code, ...output };
}

test("the command lists every failure and names a silent address", async (t) => {
  const { root, resources } = deployedSite(t);
  resources["/robots.txt"].body = "User-agent: *\nDisallow: /\n";
  resources["/status"].status = 301;
  const origin = await serve(t, resources);
  const { code, stdout, stderr } = await command(origin, root);
  assert.equal(code, 1);
  assert.match(stdout, /^ok \/version\.json 200 br \d+ bytes$/m);
  assert.match(stderr, /^FAILED \/robots\.txt: the content differs/m);
  assert.match(stderr, /^FAILED \/status: status is 301/m);

  const unreachable = await command("http://127.0.0.1:1", root);
  assert.equal(unreachable.code, 1);
  assert.match(unreachable.stderr, /^FAILED \/\S*: connect ECONNREFUSED/);
  assert.equal((await command(origin)).code, 2);
  assert.equal((await command(`${origin}/status`, root)).code, 2);
  assert.match((await command(origin, tmpdir())).stderr, /holds no version\.json/);
});
