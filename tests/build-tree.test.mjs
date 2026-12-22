import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { filesUnder, replaceTree } from "../scripts/file-tree.mjs";

test("a staged tree replaces the published one without leftovers", (t) => {
  const root = mkdtempSync(join(tmpdir(), "playdqmj1-tree-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const staged = join(root, "stage");
  const target = join(root, "dist");
  mkdirSync(join(target, "assets"), { recursive: true });
  writeFileSync(join(target, "assets", "old.js"), "old");
  mkdirSync(join(staged, "assets"), { recursive: true });
  writeFileSync(join(staged, "assets", "new.js"), "new");

  replaceTree(staged, target);

  assert.deepEqual(filesUnder(root), [join(target, "assets", "new.js")]);
  assert.equal(readFileSync(join(target, "assets", "new.js"), "utf8"), "new");
  assert.equal(existsSync(staged), false);
});

test("a tree that failed to build leaves the published one in place", (t) => {
  const root = mkdtempSync(join(tmpdir(), "playdqmj1-tree-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const target = join(root, "dist");
  mkdirSync(target);
  writeFileSync(join(target, "index.html"), "published");
  assert.throws(() => replaceTree(join(root, "absent"), target), { code: "ENOENT" });
  assert.equal(readFileSync(join(target, "index.html"), "utf8"), "published");
});
