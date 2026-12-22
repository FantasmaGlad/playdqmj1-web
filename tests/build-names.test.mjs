import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { bundle } from "../scripts/bundle.mjs";
import { stageModules } from "../scripts/engine-modules.mjs";

const pinned = JSON.parse(readFileSync("package.json", "utf8")).config.client_revision;

test("asset names do not depend on the directory of the engine modules", async (t) => {
  const engine = process.env.PLAYDQMJ1_WASM_DIR;
  if (!engine || !existsSync(join(engine, "client-revision"))) {
    t.skip("PLAYDQMJ1_WASM_DIR is not set");
    return;
  }
  const scratch = mkdtempSync(join(tmpdir(), "playdqmj1-names-"));
  const out = "build/test-names";
  t.after(() => {
    rmSync(scratch, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  });
  const copy = join(scratch, "nested", "modules");
  cpSync(engine, copy, { recursive: true });
  const first = await bundle(stageModules(engine, pinned), out);
  const second = await bundle(stageModules(copy, pinned), out);
  assert.deepEqual(second, first);
});

test("engine modules from another client revision are refused", (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "playdqmj1-revision-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  assert.throws(() => stageModules(undefined, pinned), /PLAYDQMJ1_WASM_DIR must point/);
  assert.throws(() => stageModules(scratch, pinned), /playdqmj1_wasm\.js is missing/);
});
