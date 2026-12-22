import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { INDEXNOW_PROOF, writeCrawlFiles } from "../scripts/crawl.mjs";
import { ADDRESSES } from "../src/pages/index.ts";

async function announce(t, status, headers = {}) {
  const received = [];
  const server = createServer(async (request, response) => {
    const body = (await request.toArray()).join("");
    received.push({ method: request.method, body: body && JSON.parse(body) });
    response.writeHead(status, headers).end();
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  return new Promise((resolve) => {
    execFile(process.execPath, ["scripts/announce.mjs", endpoint], (error, stdout, stderr) => {
      resolve({ code: error?.code ?? 0, output: stdout + stderr, received });
    });
  });
}

test("every address of the site is announced once with the key that the site publishes", async (t) => {
  const { code, received } = await announce(t, 200);
  assert.equal(code, 0);
  assert.deepEqual(received, [{ method: "POST", body: { host: "play.dqmj1.wiki", key: INDEXNOW_PROOF, urlList: [...ADDRESSES] } }]);
  const out = mkdtempSync(join(tmpdir(), "playdqmj1-key-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  writeCrawlFiles(out);
  assert.match(INDEXNOW_PROOF, /^[0-9a-f]{32}$/);
  assert.equal(readFileSync(join(out, `${INDEXNOW_PROOF}.txt`), "utf8"), INDEXNOW_PROOF);
});

test("an announcement sent elsewhere is a failure and reaches nobody else", async (t) => {
  const { code, output, received } = await announce(t, 302, { location: "/moved" });
  assert.equal(code, 1);
  assert.match(output, /^FAILED /);
  assert.deepEqual(received.map(({ method }) => method), ["POST"]);
});

test("a refused announcement is a failure that says why", async (t) => {
  const { code, output, received } = await announce(t, 403);
  assert.equal(code, 1);
  assert.match(output, /IndexNow answered HTTP 403/);
  assert.equal(received.length, 1);
});
