import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

import { cacheControl, NOT_CACHED } from "../../../scripts/cache-rules.mjs";
import { SECURITY_HEADERS } from "../../../scripts/security-headers.mjs";

const TYPES = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
};

function fileFor(root, path) {
  const file = join(root, normalize(path));
  for (const candidate of extname(file) ? [file] : [join(file, "index.html")]) {
    try {
      return { body: readFileSync(candidate), type: TYPES[extname(candidate)] ?? "application/octet-stream" };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return null;
}

export async function startSite(root) {
  const requests = [];
  const gone = [];
  const held = [];
  const prologues = [];
  const replies = new Map();
  const absent = { body: readFileSync(join(root, "404.html")), type: TYPES[".html"] };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    requests.push(url.pathname + url.search);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
    const reply = replies.get(url.pathname);
    if (reply) {
      const { status = 200, headers = {}, body } = await reply(url);
      response.writeHead(status, { "Content-Type": "application/json", ...headers });
      response.end(typeof body === "string" ? body : JSON.stringify(body));
      return;
    }
    await Promise.all(held.filter(({ pattern }) => pattern.test(url.pathname)).map(({ released }) => released));
    const found = gone.some((pattern) => pattern.test(url.pathname)) ? null : fileFor(root, url.pathname);
    const added = prologues.filter(({ pattern }) => pattern.test(url.pathname));
    response.setHeader("Cache-Control", found && added.length === 0 ? cacheControl(url.pathname) : NOT_CACHED);
    const { body, type } = found ?? absent;
    response.writeHead(found ? 200 : 404, { "Content-Type": type });
    for (const { code } of added) response.write(code);
    response.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    requests,
    gone,
    replies,
    hold(pattern) {
      const { promise, resolve } = Promise.withResolvers();
      held.push({ pattern, released: promise });
      return resolve;
    },
    prepend(pattern, code) {
      prologues.push({ pattern, code });
    },
    reset() {
      requests.length = 0;
      gone.length = 0;
      held.length = 0;
      prologues.length = 0;
      replies.clear();
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
