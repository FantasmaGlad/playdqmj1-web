import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

import { compressTree, servedBytes } from "../scripts/compress.mjs";

const page = "<!doctype html><title>PlayDQMJ1</title>".repeat(40);

function tree(t) {
  const dir = mkdtempSync(join(tmpdir(), "playdqmj1-compress-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "index.html"), page);
  writeFileSync(join(dir, "robots.txt"), "a");
  writeFileSync(join(dir, "icon.png"), page);
  writeFileSync(join(dir, "module.wasm"), page);
  return dir;
}

test("compressed files decode to the original and repeat byte for byte", (t) => {
  const [first, second] = [tree(t), tree(t)];
  compressTree(first);
  compressTree(second);
  for (const [suffix, decode] of [[".br", brotliDecompressSync], [".gz", gunzipSync]]) {
    const packed = readFileSync(join(first, `index.html${suffix}`));
    assert.equal(decode(packed).toString(), page);
    assert.deepEqual(readFileSync(join(second, `index.html${suffix}`)), packed);
  }
  const gzip = readFileSync(join(first, "index.html.gz"));
  assert.equal(gzip.readUInt32LE(4), 0);
  assert.equal(gzip[9], 255);
});

test("files that do not shrink are served as they are", (t) => {
  const dir = tree(t);
  compressTree(dir);
  for (const file of ["robots.txt.br", "robots.txt.gz", "icon.png.br"]) assert.equal(existsSync(join(dir, file)), false);
});

test("the budget counts the file a browser receives and leaves out the modules and the share images", (t) => {
  const dir = tree(t);
  mkdirSync(join(dir, "share"));
  writeFileSync(join(dir, "share/en.png"), page);
  compressTree(dir);
  assert.equal(servedBytes(dir), readFileSync(join(dir, "index.html.br")).length + page.length + 1);
});
