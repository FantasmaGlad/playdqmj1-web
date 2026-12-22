import { existsSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";

import { filesUnder } from "./file-tree.mjs";
import { probe } from "./http-probe.mjs";
import { headerDifferences, transportDifferences } from "./security-headers.mjs";

const REVALIDATED = "public, max-age=0, must-revalidate";
const NOT_CACHED = "no-store";
const CACHE_RULES = [
  [/^\/assets\//, "public, max-age=31536000, immutable"],
  [/^\/(\.well-known\/|(robots\.txt|sitemap\.xml|security\.asc)$)/, "public, max-age=3600"],
];
const TYPES = {
  "": /^application\/octet-stream$/,
  ".asc": /^application\/pgp-keys\b/,
  ".css": /^text\/css\b/,
  ".html": /^text\/html\b/,
  ".js": /^(application|text)\/javascript\b/,
  ".json": /^application\/json\b/,
  ".txt": /^text\/plain\b/,
  ".wasm": /^application\/wasm$/,
  ".webmanifest": /^application\/manifest\+json\b/,
  ".xml": /^(application|text)\/xml\b/,
};
const KEY_DIRECTORY = "/.well-known/openpgpkey/";
const SECURITY_CONTACT = ".well-known/security.txt";
const ABSENT_ASSET = "/assets/absent-00000000.js";
const EDGE_NOT_CACHED = new Set([undefined, "BYPASS", "DYNAMIC", "MISS"]);
const MIN_CONTACT_DAYS = 30;
const DAY_MS = 86_400_000;

function servedFiles(root) {
  const files = filesUnder(root).filter((file) => !/\.(br|gz)$/.test(file));
  return files.map((file) => {
    const path = `/${relative(root, file).replace(/(^|\/)index\.html$/, "")}`;
    const type = TYPES[extname(file)];
    if (!type) throw new Error(`${file}: no content type is known for this file`);
    return {
      path,
      type,
      body: readFileSync(file),
      cache: CACHE_RULES.find(([pattern]) => pattern.test(path))?.[1] ?? REVALIDATED,
      encoding: existsSync(`${file}.br`) ? "br" : undefined,
      readers: path.startsWith(KEY_DIRECTORY) ? "*" : undefined,
    };
  });
}

function differences({ status, headers, encoding, body }, expected) {
  const found = [];
  const compare = (name, actual, wanted) => {
    if (actual !== wanted) found.push(`${name} is ${actual ?? "missing"}, expected ${wanted ?? "none"}`);
  };
  compare("status", status, expected.status ?? 200);
  compare("Cache-Control", headers["cache-control"], expected.cache);
  compare("Access-Control-Allow-Origin", headers["access-control-allow-origin"], expected.readers);
  compare("Set-Cookie", headers["set-cookie"]?.join(", "), undefined);
  if (expected.type && !expected.type.test(headers["content-type"] ?? "")) found.push(`Content-Type is ${headers["content-type"]}`);
  if (expected.encoding) compare("Content-Encoding", encoding, expected.encoding);
  if (expected.body && !body.equals(expected.body)) {
    found.push(`the content differs from the package (${body.length} bytes, expected ${expected.body.length})`);
  }
  return found;
}

async function compareResource(origin, expected) {
  const url = new URL(expected.path, origin);
  const response = await probe(url).catch((error) => {
    throw new Error(`${expected.path}: ${error.message}`, { cause: error });
  });
  const found = [...differences(response, expected), ...headerDifferences(response.headers)];
  if (url.protocol === "https:") found.push(...transportDifferences(response.headers));
  return { response, found };
}

async function compareAbsentAsset(origin) {
  const expected = { path: ABSENT_ASSET, status: 404, cache: NOT_CACHED };
  await compareResource(origin, expected);
  const { response, found } = await compareResource(origin, expected);
  const edge = response.headers["cf-cache-status"];
  if (!EDGE_NOT_CACHED.has(edge)) found.push(`the edge caches the 404 answer (${edge})`);
  return { response, found };
}

function contactDays(root, now) {
  const text = readFileSync(join(root, SECURITY_CONTACT), "utf8");
  const expires = Date.parse(/^Expires: (\S+)$/m.exec(text)?.[1] ?? "");
  if (Number.isNaN(expires)) throw new Error(`${SECURITY_CONTACT} has no readable Expires field`);
  return Math.floor((expires - now) / DAY_MS);
}

export async function checkSite({ origin, root, now, report }) {
  const failures = [];
  const record = (path, { response, found }) => {
    if (found.length > 0) failures.push(`${path}: ${found.join("; ")}`);
    else report(`${path} ${response.status} ${response.encoding ?? "identity"} ${response.receivedBytes} bytes`);
  };
  for (const expected of servedFiles(root)) record(expected.path, await compareResource(origin, expected));
  record(ABSENT_ASSET, await compareAbsentAsset(origin));
  const days = contactDays(root, now);
  if (days < MIN_CONTACT_DAYS) failures.push(`/${SECURITY_CONTACT}: expires in ${days} days, renew it ${MIN_CONTACT_DAYS} days ahead`);
  else report(`/${SECURITY_CONTACT} expires in ${days} days`);
  return failures;
}
