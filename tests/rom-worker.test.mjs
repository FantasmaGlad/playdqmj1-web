import assert from "node:assert/strict";
import test from "node:test";

import { loadWorker } from "./fakes/worker.mjs";

const ask = await loadWorker({});

test("the ROM worker answers an invalid request with an error", async () => {
  for (const request of [{ id: 6, kind: "open_file", file: "rom.nds" }, { id: 7, kind: "delete" }]) {
    assert.deepEqual(await ask(request), { id: request.id, kind: "error", stage: "request", detail: "not a ROM request" });
  }
});
