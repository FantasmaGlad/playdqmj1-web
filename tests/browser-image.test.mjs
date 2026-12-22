import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { filesUnder } from "../scripts/file-tree.mjs";

test("every browser image is pinned to the locked version of the test runner", () => {
  const locked = /^ {2}'@playwright\/test@(\d+\.\d+\.\d+)':$/m.exec(readFileSync("pnpm-lock.yaml", "utf8"))?.[1];
  const workflows = filesUnder(".github/workflows").map((file) => readFileSync(file, "utf8")).join("\n");
  const images = workflows.match(/\bmcr\.microsoft\.com\/playwright\S*/g);
  assert.ok(locked);
  assert.ok(images);
  for (const image of images) {
    assert.equal(/^\S+\/playwright:v([\d.]+)-noble@sha256:[0-9a-f]{64}$/.exec(image)?.[1], locked, image);
  }
});
