import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { RomClient, RomError } from "../build/js/shell/rom-client.js";
import { RomLoader } from "../build/js/shell/rom-loader.js";
import { FakePort } from "./fakes/port.mjs";

function romReply(id, bytes) {
  return { id, kind: "rom", bytes: new Uint8Array(bytes).buffer, name: null };
}

function events(said = []) {
  return {
    progress: (message) => said.push(message),
    absent: () => said.push("absent"),
    mounted: ({ files }) => said.push(`mounted ${files}`),
    failed: (message, stored) => said.push(`${stored ? "stored" : "selected"}: ${message}`),
    log: (message) => said.push(message),
  };
}

const storage = { persist: async () => true };

function fakeEngine() {
  const loaded = [];
  return {
    loaded,
    load_rom(bytes) {
      if (bytes[0] === 0) throw "rom rejected: header crc";
      loaded.push([...bytes]);
      return JSON.stringify({ game_code: "AJRP", files: 2 });
    },
    rom_generation: () => loaded.length,
    set_rom_sha256: () => true,
  };
}

const validator = { parse: (_definition, json) => JSON.parse(json) };

test("a worker that fails before the first request rejects every later request", async () => {
  const port = new FakePort();
  const client = new RomClient(() => port);
  port.crash("NetworkError: 404");
  for (const request of [client.openCached(), client.openFile(new Blob([]))]) {
    await assert.rejects(request, (error) => error instanceof RomError && error.stage === "worker" && /404/.test(error.message));
  }
  assert.equal(port.sent.length, 0);
  assert.equal(port.terminated, true);
});

test("a worker that cannot be created rejects requests instead of throwing", async () => {
  const client = new RomClient(() => { throw new Error("blocked"); });
  await assert.rejects(client.openCached(), /ROM worker failed: blocked/);
});

test("restarting after a failure creates one worker and ignores the failed one", async () => {
  const ports = [];
  const client = new RomClient(() => {
    const port = new FakePort((message) => (ports.length > 1 ? { id: message.id, kind: "empty" } : null));
    ports.push(port);
    return port;
  });
  client.restart();
  assert.equal(ports.length, 1);
  const lost = client.openCached();
  ports[0].crash("out of memory");
  await assert.rejects(lost, /out of memory/);
  client.restart();
  ports[0].crash("late event");
  assert.equal(await client.openCached(), null);
  assert.equal(ports.length, 2);
});

test("the last requested ROM wins whatever the order of the replies", async () => {
  const port = new FakePort();
  const engine = fakeEngine();
  const said = [];
  const loader = new RomLoader(new RomClient(() => port), engine, validator, storage, events(said));
  const first = loader.open(new Blob(["first"]));
  const second = loader.open(new Blob(["second"]));
  port.emit("message", { data: romReply(2, [2]) });
  assert.equal(await second, true);
  port.emit("message", { data: romReply(1, [1]) });
  assert.equal(await first, false);
  assert.deepEqual(engine.loaded, [[2]]);
  assert.deepEqual([...loader.bytes], [2]);
});

test("the failure of an abandoned request is not reported", async () => {
  const port = new FakePort();
  const said = [];
  const loader = new RomLoader(new RomClient(() => port), fakeEngine(), validator, storage, events(said));
  const cached = loader.restore();
  const chosen = loader.open(new Blob(["rom"]));
  port.emit("message", { data: { id: 1, kind: "error", stage: "storage", detail: "NotReadableError" } });
  port.emit("message", { data: romReply(2, [2]) });
  assert.equal(await cached, false);
  assert.equal(await chosen, true);
  assert.equal(said.some((message) => message.includes("NotReadableError")), false);
});

test("opening a file replaces a failed worker", async () => {
  const ports = [];
  const client = new RomClient(() => {
    ports.push(new FakePort((message) => (ports.length > 1 ? romReply(message.id, [7]) : null)));
    return ports.at(-1);
  });
  const loader = new RomLoader(client, fakeEngine(), validator, storage, events());
  ports[0].crash("404");
  assert.equal(await loader.restore(), false);
  assert.equal(await loader.open(new Blob(["rom"])), true);
});

function romPort({ cached = null, storageError = null } = {}) {
  return new FakePort(({ id, kind }) => {
    if (kind === "open_file") return romReply(id, [5]);
    if (kind === "open_cached") return cached ? { ...romReply(id, cached), name: "copy" } : { id, kind: "empty" };
    if (kind === "discard") return { id, kind: "discarded" };
    return { id, kind: "digest", sha256: "ab".repeat(32), storageError };
  });
}

test("a file is kept only after the engine accepts it", async () => {
  const port = romPort();
  const engine = fakeEngine();
  const order = [];
  const persisted = Promise.withResolvers();
  const load = engine.load_rom;
  engine.load_rom = (bytes) => { order.push(`load after ${port.sent.map((m) => m.kind)}`); return load(bytes); };
  const persist = async () => { persisted.resolve(port.sent.map((m) => m.kind)); return true; };
  const loader = new RomLoader(new RomClient(() => port), engine, validator, { persist }, events());
  assert.equal(await loader.open(new Blob(["rom"])), true);
  assert.deepEqual(await persisted.promise, ["open_file", "keep"]);
  assert.deepEqual(order, ["load after open_file"]);
});

test("a refused file is neither kept nor mounted", async () => {
  const port = new FakePort(({ id }) => romReply(id, [0]));
  const said = [];
  const loader = new RomLoader(new RomClient(() => port), fakeEngine(), validator, storage, events(said));
  assert.equal(await loader.open(new Blob(["rom"])), false);
  assert.deepEqual(port.sent.map((m) => m.kind), ["open_file"]);
  assert.equal(loader.bytes, null);
  assert.match(said.at(-1), /^selected: The engine refused the selected file\. .*header crc/);
});

test("absent, unreadable, refused and damaged stored copies give distinct messages", async () => {
  const restore = async (answer) => {
    const said = [];
    await new RomLoader(new RomClient(() => new FakePort(answer)), fakeEngine(), validator, storage, events(said)).restore();
    await nextTurn();
    return said.at(-1);
  };
  const detail = "the stored copy has 5 of 9 bytes and was removed";
  assert.equal(await restore(({ id }) => ({ id, kind: "empty" })), "absent");
  assert.match(await restore(({ id }) => ({ id, kind: "error", stage: "integrity", detail })), /^stored: The stored ROM could not be read\. .*5 of 9 bytes/);
  assert.match(await restore(({ id, kind }) => (kind === "open_cached" ? { ...romReply(id, [0]), name: "copy" } : { id, kind: "discarded" })), /^stored: The engine refused the stored ROM, which was removed\. .*header crc/);
  assert.match(await restore(({ id, kind }) => (kind === "open_cached" ? { ...romReply(id, [5]), name: "copy" } : { id, kind: "error", stage: "integrity", detail })), /^stored: The stored ROM is damaged\./);
});

test("a stored copy is verified after it is mounted and discarded when the engine refuses it", async () => {
  const accepted = romPort({ cached: [5] });
  assert.equal(await new RomLoader(new RomClient(() => accepted), fakeEngine(), validator, storage, events()).restore(), true);
  assert.deepEqual(accepted.sent.map(({ kind, name }) => [kind, name]), [["open_cached", undefined], ["verify", "copy"]]);
  const refused = romPort({ cached: [0] });
  assert.equal(await new RomLoader(new RomClient(() => refused), fakeEngine(), validator, storage, events()).restore(), false);
  assert.deepEqual(refused.sent.map(({ kind, name }) => [kind, name]), [["open_cached", undefined], ["discard", "copy"]]);
});

test("persistence is not requested when the ROM could not be stored", async () => {
  const said = [];
  let asked = 0;
  const persist = async () => { asked += 1; return true; };
  const loader = new RomLoader(new RomClient(() => romPort({ storageError: "200 MiB needed, 3 MiB available in this browser" })), fakeEngine(), validator, { persist }, events(said));
  assert.equal(await loader.open(new Blob(["rom"])), true);
  await nextTurn();
  assert.equal(asked, 0);
  assert.match(said.at(-1), /not kept for the next visit\. ROM storage failed: 200 MiB needed/);
});
