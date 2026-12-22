import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { writeCrawlFiles } from "../scripts/crawl.mjs";
import { ADDRESSES } from "../src/pages/index.ts";

const KEY = readdirSync("public").find((name) => /^[0-9a-f]{32}\.txt$/.test(name)).slice(0, -4);

async function announce(t, { status = 200, key = KEY, content = key, map = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "playdqmj1-announce-"));
  const received = [];
  const server = createServer(async (request, response) => {
    received.push({ method: request.method, body: JSON.parse((await request.toArray()).join("")) });
    response.writeHead(status).end();
  }).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  await once(server, "listening");
  if (map) writeCrawlFiles(root);
  if (key) writeFileSync(join(root, `${key}.txt`), content);
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  return new Promise((resolve) => {
    execFile(process.execPath, ["scripts/announce.mjs", root, endpoint], (error, stdout, stderr) => {
      resolve({ code: error?.code ?? 0, output: stdout + stderr, received });
    });
  });
}

test("every address of the site map is announced once with the key of the site", async (t) => {
  const { code, received } = await announce(t);
  assert.equal(code, 0);
  assert.deepEqual(received, [{ method: "POST", body: { host: "play.dqmj1.wiki", key: KEY, urlList: [...ADDRESSES] } }]);
});

test("a refused announcement, a missing key and a missing site map are failures that say why", async (t) => {
  for (const [setup, reason, sent] of [
    [{ status: 403 }, /IndexNow answered HTTP 403/, 1],
    [{ key: null }, /must hold one IndexNow key file/, 0],
    [{ content: "another" }, /must hold one IndexNow key file/, 0],
    [{ map: false }, /sitemap\.xml/, 0],
  ]) {
    const { code, output, received } = await announce(t, setup);
    assert.equal(code, 1, String(reason));
    assert.match(output, reason);
    assert.equal(received.length, sent);
  }
});
