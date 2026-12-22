import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { recordName } from "../build/js/shell/rom-protocol.js";
import { FakeOpfs } from "./fakes/opfs.mjs";
import { loadWorker } from "./fakes/worker.mjs";

const opfs = new FakeOpfs();
const ask = await loadWorker(opfs);
const askElsewhere = await loadWorker(opfs, "second");
const good = new Uint8Array(20 << 20).fill(1);
const other = new Uint8Array(100).fill(9);
const UNRECORDED = "dqmj1-rom.nds";

function nameOf(bytes) {
  return recordName({ size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
}

function reset(...stored) {
  opfs.files.clear();
  opfs.locked.clear();
  opfs.quota = 1 << 30;
  opfs.stopWritesAt = Infinity;
  opfs.beforeRead = async () => {};
  for (const bytes of stored) opfs.put(nameOf(bytes), bytes);
}

test("the ROM worker answers an invalid request with an error", async () => {
  for (const request of [{ id: 6, kind: "open_file", file: "rom.nds" }, { id: 7, kind: "delete" }]) {
    assert.deepEqual(await ask(request), { id: request.id, kind: "error", stage: "request", detail: "not a ROM request" });
  }
});

test("reading a file leaves the stored copy untouched", async () => {
  reset(good);
  const reply = await ask({ id: 1, kind: "open_file", file: new Blob([other]) });
  assert.equal(reply.bytes.byteLength, other.length);
  assert.deepEqual(opfs.names(), [nameOf(good)]);
});

test("keeping a file replaces the stored copy under its size and digest", async () => {
  reset(good);
  const reply = await ask({ id: 1, kind: "keep", file: new Blob([other]) });
  assert.deepEqual([reply.kind, reply.storageError], ["digest", null]);
  assert.deepEqual(opfs.names(), [nameOf(other)]);
  const cached = await ask({ id: 2, kind: "open_cached" });
  assert.deepEqual([cached.name, cached.bytes.byteLength], [nameOf(other), other.length]);
  assert.equal((await ask({ id: 3, kind: "verify", name: cached.name })).sha256, reply.sha256);
});

test("an interrupted write keeps the previous copy", async () => {
  reset(other);
  opfs.stopWritesAt = 16 << 20;
  const reply = await ask({ id: 1, kind: "keep", file: new Blob([good]) });
  assert.match(reply.storageError, /tab closed/);
  opfs.stopWritesAt = Infinity;
  assert.equal((await ask({ id: 2, kind: "open_cached" })).name, nameOf(other));
  await ask({ id: 3, kind: "keep", file: new Blob([good]) });
  assert.deepEqual(opfs.names(), [nameOf(good)]);
});

test("close requests to keep files store them in order", async () => {
  reset();
  await Promise.all([ask({ id: 1, kind: "keep", file: new Blob([good]) }), ask({ id: 2, kind: "keep", file: new Blob([other]) })]);
  assert.deepEqual(opfs.names(), [nameOf(other)]);
});

test("a truncated, empty or altered copy is removed with its cause", async () => {
  reset();
  opfs.put(nameOf(good), good.slice(0, 16 << 20));
  const truncated = await ask({ id: 1, kind: "open_cached" });
  assert.deepEqual([truncated.stage, truncated.detail], ["integrity", "the stored copy has 16777216 of 20971520 bytes and was removed"]);
  opfs.put(UNRECORDED, new Uint8Array(0));
  assert.match((await ask({ id: 2, kind: "open_cached" })).detail, /no content and was removed/);
  opfs.put(nameOf(good), good.with(5, 2));
  assert.equal((await ask({ id: 3, kind: "open_cached" })).kind, "rom");
  const altered = await ask({ id: 4, kind: "verify", name: nameOf(good) });
  assert.deepEqual([altered.kind, altered.stage], ["error", "integrity"]);
  assert.deepEqual(opfs.names(), []);
  assert.equal((await ask({ id: 5, kind: "open_cached" })).kind, "empty");
});

test("a copy stored without a record keeps its name until it is verified, then carries its size and digest", async () => {
  reset();
  opfs.put(UNRECORDED, other);
  const opened = await ask({ kind: "open_cached" });
  assert.deepEqual([opened.name, new Uint8Array(opened.bytes)], [UNRECORDED, other]);
  assert.deepEqual(opfs.names(), [UNRECORDED]);
  const { sha256 } = await ask({ kind: "verify", name: UNRECORDED });
  assert.equal(recordName({ size: other.length, sha256 }), nameOf(other));
  assert.deepEqual(opfs.names(), [nameOf(other)]);
  assert.equal((await ask({ kind: "open_cached" })).name, nameOf(other));
});

test("a refused copy without a record is discarded, and keeping another ROM replaces it", async () => {
  reset();
  opfs.put(UNRECORDED, good);
  assert.equal((await ask({ kind: "discard", name: UNRECORDED })).kind, "discarded");
  assert.deepEqual(opfs.names(), []);
  opfs.put(UNRECORDED, good);
  await ask({ kind: "keep", file: new Blob([other]) });
  assert.deepEqual(opfs.names(), [nameOf(other)]);
});

test("the most recent copy opens, whatever its name", async () => {
  reset(good, other);
  assert.equal((await ask({ kind: "open_cached" })).name, nameOf(other));
  opfs.put(UNRECORDED, good);
  assert.equal((await ask({ kind: "open_cached" })).name, UNRECORDED);
});

test("a copy that another tab records while this one reads it opens under its new name", async () => {
  reset();
  opfs.put(UNRECORDED, other);
  opfs.beforeRead = async () => {
    opfs.beforeRead = async () => {};
    await askElsewhere({ kind: "verify", name: UNRECORDED });
  };
  assert.equal((await ask({ kind: "open_cached" })).name, nameOf(other));
});

test("reading the stored copy takes no exclusive lock", async () => {
  reset(good);
  opfs.locked.add(nameOf(good));
  const replies = await Promise.all([ask({ id: 1, kind: "open_cached" }), ask({ id: 2, kind: "open_cached" })]);
  assert.deepEqual(replies.map((reply) => reply.kind), ["rom", "rom"]);
});

test("a file larger than the free quota is refused before any write", async () => {
  reset(other);
  opfs.quota = 10 << 20;
  const reply = await ask({ id: 1, kind: "keep", file: new Blob([good]) });
  assert.equal(reply.storageError, "20 MiB needed, 9 MiB available in this browser");
  assert.deepEqual(opfs.names(), [nameOf(other)]);
  opfs.quota = 30 << 20;
  opfs.put("dqmj1-rom.part", good);
  assert.equal((await ask({ id: 2, kind: "keep", file: new Blob([good]) })).storageError, null);
});

test("discarding a copy is idempotent", async () => {
  reset(good);
  for (const id of [1, 2]) assert.equal((await ask({ id, kind: "discard", name: nameOf(good) })).kind, "discarded");
  assert.deepEqual(opfs.names(), []);
});
