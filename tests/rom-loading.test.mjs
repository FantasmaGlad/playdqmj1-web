import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { RomClient, RomError } from "../build/js/shell/rom-client.js";
import { bindRomInputs } from "../build/js/shell/rom-inputs.js";
import { RomLoader } from "../build/js/shell/rom-loader.js";
import { recordName } from "../build/js/shell/rom-protocol.js";
import { StoppedCopy } from "../build/js/shell/stopped-copy.js";
import { FakePort } from "./fakes/port.mjs";
import { FakeStorage } from "./fakes/shell.mjs";
import { said as english } from "./fakes/text.mjs";

const SHA256 = "ab".repeat(32);
const COPY = recordName({ size: 1, sha256: SHA256 });

const validator = { parse: (_definition, json) => JSON.parse(json) };

function romReply(id, bytes) {
  return { id, kind: "rom", bytes: new Uint8Array(bytes).buffer, name: null };
}

function events(said = []) {
  return {
    reading: () => said.push(english("reading")),
    prompt: () => said.push("prompt"),
    mounted: ({ files }) => said.push(`mounted ${files}`),
    failed: (message, cause, stored) => said.push(`${stored ? "stored" : "selected"}: ${english(message, cause)}`),
    heldBack: () => said.push("held back"),
    notKept: (cause) => said.push(`storage: ${english("not_kept", cause)}`),
    log: (message) => said.push(message),
  };
}

function detached(client, said = [], { persist = async () => true, local = new FakeStorage() } = {}) {
  const stoppedCopy = new StoppedCopy(() => local, (message) => said.push(message));
  return new RomLoader(client, validator, { persist }, stoppedCopy, events(said));
}

function attached(client, engine, said, options) {
  const loader = detached(client, said, options);
  loader.attach(engine);
  return loader;
}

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

test("an unreadable message from the worker rejects what waits for it", async () => {
  const port = new FakePort();
  const client = new RomClient(() => port);
  const waiting = client.openCached();
  port.emit("messageerror", new Event("messageerror"));
  await assert.rejects(waiting, /ROM worker failed: unreadable worker message/);
  assert.equal(port.terminated, true);
});

test("a request that cannot be sent is rejected with its cause", async () => {
  const port = new FakePort();
  port.postMessage = () => { throw new DOMException("not cloneable", "DataCloneError"); };
  await assert.rejects(new RomClient(() => port).openCached(), /ROM worker failed: DataCloneError: not cloneable/);
});

test("the last requested ROM wins whatever the order of the replies", async () => {
  const port = new FakePort();
  const engine = fakeEngine();
  const said = [];
  const loader = attached(new RomClient(() => port), engine, said);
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
  const loader = attached(new RomClient(() => port), fakeEngine(), said);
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
  const loader = attached(client, fakeEngine());
  ports[0].crash("404");
  assert.equal(await loader.restore(), false);
  assert.equal(await loader.open(new Blob(["rom"])), true);
});

function romPort({ cached = null, chosen = [5], storageError = null } = {}) {
  return new FakePort(({ id, kind }) => {
    if (kind === "open_file") return romReply(id, chosen);
    if (kind === "open_cached") return cached ? { ...romReply(id, cached), name: COPY } : { id, kind: "empty" };
    if (kind === "discard") return { id, kind: "discarded" };
    return { id, kind: "digest", sha256: SHA256, storageError };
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
  const loader = attached(new RomClient(() => port), engine, [], { persist });
  assert.equal(await loader.open(new Blob(["rom"])), true);
  assert.deepEqual(await persisted.promise, ["open_file", "keep"]);
  assert.deepEqual(order, ["load after open_file"]);
});

test("a refused file is neither kept nor mounted", async () => {
  const port = romPort({ chosen: [0] });
  const said = [];
  const loader = attached(new RomClient(() => port), fakeEngine(), said);
  assert.equal(await loader.open(new Blob(["rom"])), false);
  assert.deepEqual(port.sent.map((m) => m.kind), ["open_file", "open_cached"]);
  assert.equal(loader.bytes, null);
  assert.match(said.at(-2), /^selected: The engine refused the selected file\. .*header crc/);
});

test("absent, denied, unreadable, refused and damaged stored copies give distinct messages", async () => {
  const restore = async (answer) => {
    const said = [];
    await attached(new RomClient(() => new FakePort(answer)), fakeEngine(), said).restore();
    await nextTurn();
    return said;
  };
  const detail = "the stored copy has 5 of 9 bytes and was removed";
  assert.deepEqual(await restore(({ id }) => ({ id, kind: "empty" })), ["prompt"]);
  assert.match((await restore(({ id }) => ({ id, kind: "error", stage: "integrity", detail }))).at(-2), /^stored: The stored ROM could not be read\. .*5 of 9 bytes/);
  const denied = await restore(({ id }) => ({ id, kind: "error", stage: "storage access", detail: "SecurityError" }));
  assert.match(denied[0], /^stored: This browser does not let the page keep files, .*SecurityError$/);
  assert.equal(denied[1], "prompt");
  assert.match((await restore(({ id, kind }) => (kind === "open_cached" ? { ...romReply(id, [0]), name: COPY } : { id, kind: "discarded" }))).at(-2), /^stored: The engine refused the stored ROM, which was removed\. .*header crc/);
  const kept = await restore(({ id, kind }) => (kind === "open_cached" ? { ...romReply(id, [0]), name: COPY } : { id, kind: "error", stage: "storage", detail: "locked" }));
  assert.match(kept.at(-2), /^stored: The engine refused the stored ROM, which could not be removed\. .*header crc/);
  assert.match((await restore(({ id, kind }) => (kind === "open_cached" ? { ...romReply(id, [5]), name: COPY } : { id, kind: "error", stage: "integrity", detail }))).at(-2), /^stored: The stored ROM is damaged\./);
});

test("a stored copy is verified after it is mounted and discarded when the engine refuses it", async () => {
  const accepted = romPort({ cached: [5] });
  assert.equal(await attached(new RomClient(() => accepted), fakeEngine()).restore(), true);
  assert.deepEqual(accepted.sent.map(({ kind, name }) => [kind, name]), [["open_cached", undefined], ["verify", COPY]]);
  const refused = romPort({ cached: [0] });
  assert.equal(await attached(new RomClient(() => refused), fakeEngine()).restore(), false);
  assert.deepEqual(refused.sent.map(({ kind, name }) => [kind, name]), [["open_cached", undefined], ["discard", COPY]]);
});

test("a digest or a damage found after another ROM opened is not attributed to it", async () => {
  for (const reply of [{ kind: "digest", sha256: SHA256, storageError: null }, { kind: "error", stage: "integrity", detail: "altered" }]) {
    const said = [];
    const port = new FakePort(({ id, kind }) => {
      if (kind === "open_cached") return { ...romReply(id, [4]), name: COPY };
      return kind === "open_file" ? romReply(id, [5]) : null;
    });
    const engine = fakeEngine();
    const shown = [];
    engine.set_rom_sha256 = (generation) => shown.push(generation);
    const loader = attached(new RomClient(() => port), engine, said);
    assert.equal(await loader.restore(), true);
    assert.equal(await loader.open(new Blob(["rom"])), true);
    port.emit("message", { data: { id: port.sent.find(({ kind }) => kind === "verify").id, ...reply } });
    await nextTurn();
    assert.deepEqual(shown, []);
    assert.equal(said.some((message) => /^stored:/.test(message)), false);
  }
});

test("a ROM the browser may evict is logged, whether persistence is denied or fails", async () => {
  for (const persist of [async () => false, async () => { throw new TypeError("unsupported"); }, async () => true]) {
    const said = [];
    const loader = attached(new RomClient(() => romPort()), fakeEngine(), said, { persist });
    assert.equal(await loader.open(new Blob(["rom"])), true);
    await nextTurn();
    assert.equal(said.includes("The browser may evict the stored ROM when space runs out"), (await persist().catch(() => false)) === false);
  }
});

test("persistence is not requested when the ROM could not be stored", async () => {
  const said = [];
  let asked = 0;
  const persist = async () => { asked += 1; return true; };
  const port = romPort({ storageError: "200 MiB needed, 3 MiB available in this browser" });
  const loader = attached(new RomClient(() => port), fakeEngine(), said, { persist });
  assert.equal(await loader.open(new Blob(["rom"])), true);
  await nextTurn();
  assert.equal(asked, 0);
  assert.match(said.at(-1), /^storage: ROM not kept for the next visit\. ROM storage failed: 200 MiB needed/);
});

test("a ROM read before the engine is ready is mounted once it is", async () => {
  const engine = fakeEngine();
  const port = romPort({ cached: [4] });
  const loader = detached(new RomClient(() => port));
  const stored = loader.restore();
  const chosen = loader.open(new Blob(["rom"]));
  await nextTurn();
  assert.deepEqual(engine.loaded, []);
  loader.attach(engine);
  assert.deepEqual(await Promise.all([stored, chosen]), [false, true]);
  assert.deepEqual(engine.loaded, [[5]]);
});

test("a ROM chosen while the stored one waits for the engine is the only one mounted", async () => {
  const engine = fakeEngine();
  const loader = detached(new RomClient(() => romPort({ cached: [4] })));
  const stored = loader.restore();
  await nextTurn();
  const chosen = loader.open(new Blob(["rom"]));
  await nextTurn();
  loader.attach(engine);
  assert.deepEqual(await Promise.all([stored, chosen]), [false, true]);
  assert.deepEqual(engine.loaded, [[5]]);
});

test("the stored ROM opens when a file chosen before the engine is refused", async () => {
  const said = [];
  const engine = fakeEngine();
  const loader = detached(new RomClient(() => romPort({ cached: [4], chosen: [0] })), said);
  const stored = loader.restore();
  const chosen = loader.open(new Blob(["rom"]));
  await nextTurn();
  loader.attach(engine);
  assert.deepEqual(await Promise.all([stored, chosen]), [false, false]);
  assert.deepEqual(engine.loaded, [[4]]);
  assert.match(said.at(-2), /^selected: The engine refused the selected file\./);
  assert.equal(said.at(-1), "mounted 2");
});

test("a refused file never reopens the stored ROM over a mounted one", async () => {
  const port = romPort({ cached: [4], chosen: [0] });
  const engine = fakeEngine();
  const loader = attached(new RomClient(() => port), engine);
  assert.equal(await loader.restore(), true);
  assert.equal(await loader.open(new Blob(["rom"])), false);
  assert.deepEqual(port.sent.map(({ kind }) => kind), ["open_cached", "verify", "open_file"]);
  assert.deepEqual(engine.loaded, [[4]]);
});

test("a ROM chosen before an engine that never starts is answered, and the stored one stays silent", async () => {
  const said = [];
  const port = romPort({ cached: [4] });
  const loader = detached(new RomClient(() => port), said);
  const stored = loader.restore();
  await nextTurn();
  loader.engineLost();
  assert.equal(await stored, false);
  assert.deepEqual(said, []);
  const waiting = detached(new RomClient(() => romPort()), said);
  const chosen = waiting.open(new Blob(["rom"]));
  await nextTurn();
  waiting.engineLost();
  assert.equal(await chosen, false);
  assert.match(said.at(-1), /^selected: The ROM was not opened because the engine is not running\. Reload the page/);
});

test("an engine that stopped refuses a file without reading it", async () => {
  const said = [];
  const port = romPort();
  const engine = fakeEngine();
  const loader = attached(new RomClient(() => port), engine, said);
  assert.equal(await loader.open(new Blob(["rom"])), true);
  await nextTurn();
  const requests = port.sent.length;
  loader.engineLost();
  assert.equal(await loader.open(new Blob(["rom"])), false);
  assert.match(said.at(-1), /^selected: .*the engine is not running/);
  assert.deepEqual([port.sent.length, engine.loaded.length], [requests, 1]);
});

test("a stored ROM that stopped the engine waits for the player at every later visit", async () => {
  const local = new FakeStorage();
  const visit = async (act) => {
    const said = [];
    const engine = fakeEngine();
    const loader = attached(new RomClient(() => romPort({ cached: [4] })), engine, said, { local });
    await loader.restore();
    await nextTurn();
    await act?.(loader);
    return { said, loaded: engine.loaded };
  };
  assert.deepEqual((await visit((loader) => loader.engineLost())).loaded, [[4]]);
  for (let later = 0; later < 2; later += 1) assert.deepEqual(await visit(), { said: ["held back", "prompt"], loaded: [] });
  assert.deepEqual((await visit((loader) => loader.retry())).loaded, [[4]]);
  assert.deepEqual((await visit()).loaded, [[4]]);
});

test("a chosen ROM that stops the engine before it is stored waits at the next visit", async () => {
  const local = new FakeStorage();
  const port = romPort();
  const loader = attached(new RomClient(() => port), fakeEngine(), [], { local });
  assert.equal(await loader.open(new Blob(["rom"])), true);
  loader.engineLost();
  await nextTurn();
  const said = [];
  const engine = fakeEngine();
  await attached(new RomClient(() => romPort({ cached: [5] })), engine, said, { local }).restore();
  assert.deepEqual([said, engine.loaded], [["held back", "prompt"], []]);
});

test("opening the stored ROM again stops the engine, holds it back and leaves the copy", async () => {
  const local = new FakeStorage();
  const said = [];
  const port = romPort({ cached: [5] });
  const engine = fakeEngine();
  engine.load_rom = () => { throw new WebAssembly.RuntimeError("unreachable"); };
  const loader = attached(new RomClient(() => port), engine, said, { local });
  assert.equal(await loader.restore(), false);
  assert.match(said.at(-1), /^stored: The engine failed while opening the ROM\. .*unreachable/);
  assert.equal(await loader.open(new Blob(["rom"])), false);
  assert.match(said.at(-1), /engine is not running/);
  assert.deepEqual(port.sent.map(({ kind }) => kind), ["open_cached"]);
  const next = fakeEngine();
  await attached(new RomClient(() => port), next, [], { local }).restore();
  assert.deepEqual(next.loaded, []);
});

async function opensAgain(local, name = COPY) {
  const port = new FakePort(({ id, kind }) => (kind === "open_cached" ? { ...romReply(id, [4]), name } : null));
  return attached(new RomClient(() => port), fakeEngine(), [], { local }).restore();
}

test("a stop before the stored copy is verified holds it back", async () => {
  const local = new FakeStorage();
  const port = new FakePort(({ id, kind }) => (kind === "open_cached" ? { ...romReply(id, [4]), name: COPY } : null));
  const loader = attached(new RomClient(() => port), fakeEngine(), [], { local });
  assert.equal(await loader.restore(), true);
  loader.engineLost();
  assert.equal(await opensAgain(local), false);
});

test("a copy that received its record during the visit is held back under it", async () => {
  const local = new FakeStorage();
  const port = new FakePort(({ id, kind }) => (kind === "open_cached"
    ? { ...romReply(id, [4]), name: "dqmj1-rom.nds" }
    : { id, kind: "digest", sha256: SHA256, storageError: null }));
  const loader = attached(new RomClient(() => port), fakeEngine(), [], { local });
  await loader.restore();
  await nextTurn();
  loader.engineLost();
  assert.equal(await opensAgain(local), false);
});

test("a chosen ROM that stops the engine never holds back the copy already stored", async () => {
  const trap = () => { throw new WebAssembly.RuntimeError("unreachable"); };
  const stops = {
    "on opening": async (loader, engine) => {
      engine.load_rom = trap;
      assert.equal(await loader.open(new Blob(["rom"])), false);
    },
    "once open, before it is stored": async (loader) => {
      assert.equal(await loader.open(new Blob(["rom"])), true);
      loader.engineLost();
    },
    "once open, after the late digest of the first one": async (loader, _engine, port) => {
      assert.equal(await loader.open(new Blob(["rom"])), true);
      const { id } = port.sent.find(({ kind }) => kind === "verify");
      port.emit("message", { data: { id, kind: "digest", sha256: SHA256, storageError: null } });
      await nextTurn();
      loader.engineLost();
    },
  };
  for (const [moment, stop] of Object.entries(stops)) {
    const local = new FakeStorage();
    const engine = fakeEngine();
    const port = new FakePort(({ id, kind }) => {
      if (kind === "open_cached") return { ...romReply(id, [4]), name: COPY };
      return kind === "open_file" ? romReply(id, [5]) : null;
    });
    const loader = attached(new RomClient(() => port), engine, [], { local });
    assert.equal(await loader.restore(), true);
    await stop(loader, engine, port);
    assert.equal(await opensAgain(local), true, moment);
  }
});

test("a mark survives a visit without an engine and only concerns its own copy", async () => {
  const local = new FakeStorage();
  const first = attached(new RomClient(() => romPort({ cached: [4] })), fakeEngine(), [], { local });
  await first.restore();
  await nextTurn();
  first.engineLost();
  detached(new RomClient(() => romPort({ cached: [4] })), [], { local }).engineLost();
  assert.equal(await opensAgain(local), false);
  assert.equal(await opensAgain(local, recordName({ size: 1, sha256: "cd".repeat(32) })), true);
});

test("an engine lost while a file is read or opened asks nothing more", async () => {
  for (const moment of ["read", "opened"]) {
    const said = [];
    const engine = fakeEngine();
    const port = romPort({ cached: [4] });
    const loader = attached(new RomClient(() => port), engine, said);
    const chosen = loader.open(new Blob(["rom"]));
    if (moment === "read") loader.engineLost();
    else engine.load_rom = () => { throw new WebAssembly.RuntimeError("unreachable"); };
    assert.equal(await chosen, false);
    assert.deepEqual(engine.loaded, []);
    assert.deepEqual(port.sent.map(({ kind }) => kind), ["open_file"]);
    assert.match(said.at(-1), moment === "read" ? /engine is not running/ : /failed while opening the ROM\. .*unreachable/);
  }
});

test("a stop is forgotten once another ROM is stored, and kept while it is not", async () => {
  for (const [storageError, loaded] of [["QuotaExceededError: full", []], [null, [[4]]]]) {
    const local = new FakeStorage();
    const first = attached(new RomClient(() => romPort({ cached: [4] })), fakeEngine(), [], { local });
    await first.restore();
    first.engineLost();
    const second = attached(new RomClient(() => romPort({ cached: [4], storageError })), fakeEngine(), [], { local });
    await second.restore();
    assert.equal(await second.open(new Blob(["rom"])), true);
    await nextTurn();
    const engine = fakeEngine();
    await attached(new RomClient(() => romPort({ cached: [4] })), engine, [], { local }).restore();
    assert.deepEqual(engine.loaded, loaded);
  }
});

test("a browser that denies local storage logs it and still opens the stored ROM", async () => {
  const said = [];
  const local = new Proxy({}, { get: () => { throw new DOMException("denied", "SecurityError"); } });
  const loader = attached(new RomClient(() => romPort({ cached: [4] })), fakeEngine(), said, { local });
  assert.equal(await loader.restore(), true);
  assert.equal(said[0], "Last engine stop unknown: SecurityError: denied");
  loader.engineLost();
  assert.equal(said.at(-1), "Last engine stop not stored: SecurityError: denied");
});

test("a file already chosen, chosen later or dropped is opened", () => {
  const view = new EventTarget();
  const input = Object.assign(new EventTarget(), { files: ["early.nds"], value: "early.nds" });
  const opened = [];
  bindRomInputs(view, input, (file) => opened.push(file));
  assert.equal(input.value, "");
  input.files = ["later.nds"];
  input.dispatchEvent(new Event("change"));
  const over = new Event("dragover", { cancelable: true });
  view.dispatchEvent(over);
  assert.equal(over.defaultPrevented, true);
  const drop = Object.assign(new Event("drop", { cancelable: true }), { dataTransfer: { files: ["dropped.nds"] } });
  view.dispatchEvent(drop);
  assert.equal(drop.defaultPrevented, true);
  assert.deepEqual(opened, ["early.nds", "later.nds", "dropped.nds"]);
});

test("an engine that stopped does not make a stored ROM look lost", async () => {
  const said = [];
  const engine = fakeEngine();
  engine.set_rom_sha256 = () => { throw new Error("recursive use of an object"); };
  assert.equal(await attached(new RomClient(() => romPort()), engine, said).open(new Blob(["rom"])), true);
  await nextTurn();
  assert.deepEqual(said.slice(1), ["mounted 2", "ROM digest not shown: recursive use of an object"]);
});

test("only a refusal by the engine removes the stored copy", async () => {
  const broken = fakeEngine();
  broken.load_rom = () => { throw new Error("unreachable"); };
  const failed = romPort({ cached: [5] });
  const said = [];
  assert.equal(await attached(new RomClient(() => failed), broken, said).restore(), false);
  assert.deepEqual(failed.sent.map(({ kind }) => kind), ["open_cached"]);
  assert.match(said.at(-1), /^stored: The engine failed while opening the ROM\. unreachable/);
  const odd = fakeEngine();
  odd.load_rom = () => "{";
  const mounted = romPort({ cached: [5] });
  assert.equal(await attached(new RomClient(() => mounted), odd, []).restore(), true);
  assert.deepEqual(mounted.sent.map(({ kind }) => kind), ["open_cached", "verify"]);
});
