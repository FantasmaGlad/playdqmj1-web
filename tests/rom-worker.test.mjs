import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { recordName } from "../build/js/shell/rom-protocol.js";
import { FakeLocks } from "./fakes/locks.mjs";
import { FakeOpfs } from "./fakes/opfs.mjs";
import { loadWorker, posted } from "./fakes/worker.mjs";

const opfs = new FakeOpfs();
const locks = new FakeLocks();
const ask = await loadWorker(opfs, locks);
const askElsewhere = await loadWorker(opfs, locks, "second");
const askStuck = await loadWorker(opfs, locks, "third");
const good = new Uint8Array(20 << 20).fill(1);
const other = new Uint8Array(100).fill(9);
const UNRECORDED = "dqmj1-rom.nds";
const PART = "dqmj1-rom.part";

function nameOf(bytes) {
  return recordName({ size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
}

function reset(...stored) {
  opfs.files.clear();
  opfs.locked.clear();
  opfs.quota = 1 << 30;
  opfs.limit = Infinity;
  opfs.longestWrite = Infinity;
  opfs.stopWritesAt = Infinity;
  opfs.denied = false;
  locks.denied = false;
  for (const bytes of stored) opfs.put(nameOf(bytes), bytes);
}

test("the ROM worker answers an invalid request with an error", async () => {
  for (const request of [{ id: 6, kind: "open_file", file: "rom.nds" }, { id: 7, kind: "delete" }]) {
    assert.deepEqual(await ask(request), { id: request.id, kind: "error", stage: "request", detail: "not a ROM request" });
  }
});

test("the ROM worker ignores a message that another origin sent", async (t) => {
  reset();
  const errors = t.mock.method(console, "error", () => {});
  ask.deliver({ origin: "https://example.org", data: { id: 77, kind: "open_cached" } });
  await ask({ kind: "open_cached" });
  assert.equal(posted.some(({ reply }) => reply.id === 77), false);
  assert.equal(errors.mock.callCount(), 1);
});

test("the bytes of a ROM are handed over without a copy", async () => {
  reset(other);
  for (const request of [{ kind: "open_cached" }, { kind: "open_file", file: new Blob([other]) }]) {
    const { bytes } = await ask(request);
    assert.equal(posted.at(-1).transfer[0], bytes);
  }
});

test("a file that changes size while it is read is refused", async () => {
  reset();
  const file = Object.assign(new Blob([other]), { arrayBuffer: async () => new ArrayBuffer(60) });
  const reply = await ask({ kind: "open_file", file });
  assert.deepEqual([reply.kind, reply.stage, reply.detail], ["error", "read", "read 60 of 100 bytes"]);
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

test("an interrupted write keeps the previous copy and leaves no partial file", async () => {
  reset(other);
  opfs.stopWritesAt = 16 << 20;
  const reply = await ask({ id: 1, kind: "keep", file: new Blob([good]) });
  assert.match(reply.storageError, /tab closed/);
  assert.deepEqual(opfs.names(), [nameOf(other)]);
  opfs.stopWritesAt = Infinity;
  assert.equal((await ask({ id: 2, kind: "open_cached" })).name, nameOf(other));
  await ask({ id: 3, kind: "keep", file: new Blob([good]) });
  assert.deepEqual(opfs.names(), [nameOf(good)]);
});

test("a write that runs out of space or falls short names its cause and leaves no partial file", async () => {
  reset(other);
  opfs.quota = 10 * (1 << 30);
  opfs.limit = 10 << 20;
  const full = await ask({ kind: "keep", file: new Blob([good]) });
  assert.equal(full.storageError, "QuotaExceededError: no space available");
  assert.deepEqual(opfs.names(), [nameOf(other)]);
  reset(other);
  opfs.longestWrite = 4 << 20;
  const short = await ask({ kind: "keep", file: new Blob([good]) });
  assert.equal(short.storageError, "short write at 0");
  assert.deepEqual(opfs.names(), [nameOf(other)]);
});

test("a partial file left by a closed tab is removed at the next opening", async () => {
  reset(other);
  opfs.put(PART, good);
  assert.equal((await ask({ kind: "open_cached" })).name, nameOf(other));
  assert.deepEqual(opfs.names(), [nameOf(other)]);
  reset();
  opfs.put(PART, good);
  assert.equal((await ask({ kind: "open_cached" })).kind, "empty");
  assert.deepEqual(opfs.names(), []);
});

test("a partial file in use by a tab that takes no lock is left to it", async () => {
  reset(other);
  opfs.put(PART, good);
  opfs.locked.add(PART);
  assert.equal((await ask({ kind: "open_cached" })).name, nameOf(other));
  assert.match((await ask({ kind: "keep", file: new Blob([good]) })).storageError, /^NoModificationAllowedError/);
  assert.deepEqual(opfs.names(), [nameOf(other), PART].sort());
});

test("a copy that cannot take its name leaves no partial file", async () => {
  reset();
  opfs.put(nameOf(good), other);
  opfs.locked.add(nameOf(good));
  assert.match((await ask({ kind: "keep", file: new Blob([good]) })).storageError, /^NoModificationAllowedError/);
  assert.deepEqual(opfs.names(), [nameOf(good)]);
});

test("a ROM is kept even when another tab still reads the previous copy", async () => {
  reset(good);
  opfs.locked.add(nameOf(good));
  assert.equal((await ask({ kind: "keep", file: new Blob([other]) })).storageError, null);
  assert.equal((await ask({ kind: "open_cached" })).name, nameOf(other));
});

test("a kept copy survives a power cut", async () => {
  reset();
  await ask({ kind: "keep", file: new Blob([other]) });
  opfs.powerCut();
  assert.equal((await ask({ kind: "open_cached" })).bytes?.byteLength, other.length);
});

test("a ROM already stored is not written again, unless its copy is truncated or altered", async () => {
  reset(good);
  const stored = opfs.files.get(nameOf(good));
  await ask({ kind: "keep", file: new Blob([good]) });
  assert.equal(opfs.files.get(nameOf(good)), stored);
  for (const damaged of [other, good.with(5, 2), new Uint8Array(0)]) {
    opfs.put(nameOf(good), damaged);
    assert.equal((await ask({ kind: "keep", file: new Blob([good]) })).storageError, null);
    assert.equal((await ask({ kind: "verify", name: nameOf(good) })).kind, "digest");
  }
});

test("two tabs that keep different ROMs leave the last one", async () => {
  reset(good, other);
  const requests = [ask({ kind: "keep", file: new Blob([good]) }), askElsewhere({ kind: "keep", file: new Blob([other]) })];
  assert.deepEqual((await Promise.all(requests)).map((reply) => reply.storageError), [null, null]);
  assert.equal(opfs.names().length, 1);
  assert.equal([nameOf(good), nameOf(other)].includes((await ask({ kind: "open_cached" })).name), true);
});

function holdTheCopy() {
  const { promise, resolve } = Promise.withResolvers();
  locks.request("playdqmj1.rom", { signal: new AbortController().signal }, () => promise);
  return resolve;
}

test("a chosen file that never answers keeps no other tab waiting", async () => {
  reset(other);
  void askStuck({ kind: "keep", file: Object.assign(new Blob([good]), { arrayBuffer: () => new Promise(() => {}) }) });
  assert.equal((await askElsewhere({ kind: "open_cached" })).name, nameOf(other));
});

test("a tab that opens while another changes the stored copy waits for the new one", async () => {
  reset(other);
  const release = holdTheCopy();
  const opened = askElsewhere({ kind: "open_cached" });
  await nextTurn();
  opfs.put(nameOf(good), good);
  release();
  assert.equal((await opened).name, nameOf(good));
});

test("a chosen file is read while another tab uses the stored copy, which only changes afterwards", async () => {
  reset(good);
  const release = holdTheCopy();
  const discarded = askElsewhere({ kind: "discard", name: nameOf(good) });
  assert.equal((await askElsewhere({ kind: "open_file", file: new Blob([other]) })).kind, "rom");
  assert.deepEqual(opfs.names(), [nameOf(good)]);
  release();
  assert.equal((await discarded).kind, "discarded");
  assert.deepEqual(opfs.names(), []);
});

test("a tab that waits too long for the stored copy says so", async (t) => {
  reset(good);
  const clock = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => clock.signal);
  const release = holdTheCopy();
  const [opened, kept] = [askElsewhere({ kind: "open_cached" }), askElsewhere({ kind: "keep", file: new Blob([other]) })];
  clock.abort(new DOMException("timed out", "TimeoutError"));
  const { stage, detail } = await opened;
  assert.deepEqual([stage, detail], ["storage", "another tab has been using the stored ROM for 30 seconds"]);
  assert.equal((await kept).storageError, detail);
  release();
});

test("a failed operation lets the next one run", async () => {
  reset(good);
  const [missing, opened] = await Promise.all([ask({ kind: "verify", name: nameOf(other) }), askElsewhere({ kind: "open_cached" })]);
  assert.deepEqual([missing.kind, missing.stage], ["error", "storage"]);
  assert.equal(opened.name, nameOf(good));
});

test("close requests to keep files store them in order", async () => {
  reset();
  await Promise.all([ask({ id: 1, kind: "keep", file: new Blob([good]) }), ask({ id: 2, kind: "keep", file: new Blob([other]) })]);
  assert.deepEqual(opfs.names(), [nameOf(other)]);
});

test("a ROM kept while its altered copy is verified replaces that copy", async () => {
  reset();
  opfs.put(nameOf(good), good.with(5, 2));
  const [verified, kept] = await Promise.all([ask({ kind: "verify", name: nameOf(good) }), ask({ kind: "keep", file: new Blob([good]) })]);
  assert.deepEqual([verified.kind, verified.stage], ["error", "integrity"]);
  assert.equal(kept.storageError, null);
  assert.deepEqual(opfs.names(), [nameOf(good)]);
  assert.equal((await ask({ kind: "verify", name: nameOf(good) })).kind, "digest");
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

test("a verified copy replaces the older ones and leaves a newer one", async () => {
  reset(good);
  opfs.put(UNRECORDED, other);
  const { sha256 } = await ask({ kind: "verify", name: UNRECORDED });
  assert.equal(recordName({ size: other.length, sha256 }), nameOf(other));
  assert.deepEqual(opfs.names(), [nameOf(other)]);
  opfs.put(nameOf(good), good);
  assert.equal((await ask({ kind: "verify", name: nameOf(other) })).kind, "digest");
  assert.deepEqual(opfs.names(), [nameOf(good), nameOf(other)].sort());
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

test("a copy that disappears while the copies are listed is passed over", async () => {
  reset(other);
  const { entries } = opfs;
  opfs.entries = async function* () {
    yield [nameOf(good), this.handle(nameOf(good))];
    yield* entries.call(this);
  };
  const opened = await ask({ kind: "open_cached" });
  opfs.entries = entries;
  assert.equal(opened.name, nameOf(other));
});

test("the most recent copy opens, whatever its name", async () => {
  reset(good, other);
  assert.equal((await ask({ kind: "open_cached" })).name, nameOf(other));
  opfs.put(UNRECORDED, good);
  assert.equal((await ask({ kind: "open_cached" })).name, UNRECORDED);
});

test("a copy that another tab records opens under its new name", async () => {
  reset();
  opfs.put(UNRECORDED, other);
  const [, opened] = await Promise.all([askElsewhere({ kind: "verify", name: UNRECORDED }), ask({ kind: "open_cached" })]);
  assert.equal(opened.name, nameOf(other));
});

test("reading the stored copy takes no exclusive lock", async () => {
  reset(good);
  opfs.locked.add(nameOf(good));
  const replies = await Promise.all([ask({ id: 1, kind: "open_cached" }), ask({ id: 2, kind: "open_cached" })]);
  assert.deepEqual(replies.map((reply) => reply.kind), ["rom", "rom"]);
});

test("a file larger than the quota the browser announces is refused before any write", async () => {
  reset(other);
  opfs.quota = 10 << 20;
  const reply = await ask({ id: 1, kind: "keep", file: new Blob([good]) });
  assert.equal(reply.storageError, "20 MiB needed, 9 MiB available in this browser");
  assert.deepEqual(opfs.names(), [nameOf(other)]);
  opfs.quota = 30 << 20;
  opfs.put(PART, good);
  assert.equal((await ask({ id: 2, kind: "keep", file: new Blob([good]) })).storageError, null);
  reset(new Uint8Array(15 << 20).fill(3));
  opfs.quota = 30 << 20;
  const occupied = await ask({ id: 3, kind: "keep", file: new Blob([good]) });
  assert.equal(occupied.storageError, "20 MiB needed, 15 MiB available in this browser");
});

test("a browser that denies file storage is told apart from a failure of the storage", async () => {
  reset(good);
  opfs.denied = true;
  const opened = await ask({ kind: "open_cached" });
  assert.deepEqual([opened.kind, opened.stage, opened.detail], ["error", "storage access", "SecurityError: denied by the browser"]);
  const kept = await ask({ kind: "keep", file: new Blob([other]) });
  assert.deepEqual([kept.kind, kept.storageError], ["digest", "SecurityError: denied by the browser"]);
  opfs.denied = false;
  locks.denied = true;
  const refused = await ask({ kind: "open_cached" });
  assert.deepEqual([refused.kind, refused.stage, refused.detail], ["error", "storage access", "SecurityError: no locks for this page"]);
});

test("discarding a copy is idempotent and a copy in use is reported", async () => {
  reset(good);
  opfs.locked.add(nameOf(good));
  const refused = await ask({ kind: "discard", name: nameOf(good) });
  assert.deepEqual([refused.kind, refused.stage], ["error", "storage"]);
  opfs.locked.clear();
  for (const id of [1, 2]) assert.equal((await ask({ id, kind: "discard", name: nameOf(good) })).kind, "discarded");
  assert.deepEqual(opfs.names(), []);
});
