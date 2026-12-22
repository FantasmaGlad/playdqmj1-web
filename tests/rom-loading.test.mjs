import assert from "node:assert/strict";
import test from "node:test";

import { RomClient, RomError } from "../build/js/shell/rom-client.js";
import { RomLoader } from "../build/js/shell/rom-loader.js";
import { FakePort } from "./fakes/port.mjs";

function romReply(id, bytes) {
  return { id, kind: "rom", bytes: new Uint8Array(bytes).buffer, sha256: "ab".repeat(32), source: "file", storageError: null };
}

function fakeEngine() {
  const loaded = [];
  return {
    loaded,
    load_rom(bytes) {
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
  await assert.rejects(client.openCached(), /ROM worker failed: Error: blocked/);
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
  const loader = new RomLoader(new RomClient(() => port), engine, validator, (message) => said.push(message));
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
  const loader = new RomLoader(new RomClient(() => port), fakeEngine(), validator, (message) => said.push(message));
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
  const loader = new RomLoader(client, fakeEngine(), validator, () => {});
  ports[0].crash("404");
  assert.equal(await loader.restore(), false);
  assert.equal(await loader.open(new Blob(["rom"])), true);
});
