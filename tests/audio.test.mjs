import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";
import test from "node:test";

import { AudioOutput } from "../build/js/shell/audio.js";
import { said as english } from "./fakes/text.mjs";

function setup(t, { addModule = async () => {}, fetchModule = async () => ({}) } = {}) {
  const contexts = [];
  const nodes = [];
  const clock = { now: 0 };
  t.mock.method(performance, "now", () => clock.now);
  globalThis.AudioContext = class extends EventTarget {
    state = "suspended";
    audioWorklet = { addModule };
    destination = {};
    constructor() { super(); contexts.push(this); }
    change(state) { this.state = state; this.dispatchEvent(new Event("statechange")); }
    async resume() { if (this.state !== "running") this.change("running"); }
    async close() { this.change("closed"); }
  };
  globalThis.AudioWorkletNode = class {
    received = [];
    output = null;
    constructor(context) { this.context = context; nodes.push(this); }
    port = {
      postMessage: (command, transfer) => {
        const { tag, payload } = structuredClone(command, { transfer });
        this.received.push([tag, [...payload]]);
      },
    };
    connect(target) { this.output = target; }
    get heard() { return this.output === this.context.destination ? this.received : null; }
  };
  t.after(() => { delete globalThis.AudioContext; delete globalThis.AudioWorkletNode; });
  const queue = [];
  const calls = [];
  const sink = {
    next_audio_command: () => queue.shift(),
    report_audio: (words) => { calls.push(["report", ...words]); return words[0] !== 0; },
    clear_audio_report: () => calls.push(["clear"]),
  };
  const said = [];
  const state = { rom: new Uint8Array([9, 8, 7, 6]) };
  const events = {
    failed: (message, cause) => said.push(english(message, cause)),
    working: () => calls.push(["working"]),
    log: (message) => said.push(`log: ${message}`),
  };
  const audio = new AudioOutput({ scriptUrl: "/audio.js", fetchModule }, sink, () => state.rom, events);
  const command = (tag, payload, start = 0, end = 0) => queue.push({
    tag: () => tag, rom_start: () => start, rom_end: () => end, take_payload: () => new Uint8Array(payload), free() {},
  });
  const gesture = async (seconds = 0) => {
    clock.now += seconds * 1_000;
    audio.resume();
    await nextTurn();
  };
  return { audio, contexts, nodes, calls, said, state, command, gesture };
}

function processorError(message) {
  return Object.assign(new Event("processorerror"), { message });
}

test("a failed worklet is retried at the next gesture", async (t) => {
  let attempts = 0;
  const { audio, contexts, nodes, said, gesture } = setup(t, { addModule: async () => { if (++attempts === 1) throw new Error("404"); } });
  await gesture();
  assert.deepEqual(said, ["Audio unavailable: 404"]);
  assert.equal(contexts[0].state, "closed");
  await gesture();
  audio.resume();
  assert.deepEqual([attempts, contexts.length, nodes.length], [2, 2, 1]);
});

test("a browser without audio support is told once", async (t) => {
  const { said, gesture } = setup(t);
  delete globalThis.AudioContext;
  await gesture();
  await gesture(1);
  const cause = "ReferenceError: AudioContext is not defined";
  assert.deepEqual(said, [`Audio unavailable: ${cause}`, `log: audio_unavailable: ${cause}`]);
});

test("a lasting failure is retried at growing intervals and announced once", async (t) => {
  const { contexts, said, gesture } = setup(t, { addModule: async () => { throw new Error("404"); } });
  const attempts = [];
  for (let second = 0; second < 300; second += 1) {
    const before = contexts.length;
    await gesture(second === 0 ? 0 : 1);
    if (contexts.length > before) attempts.push(second);
  }
  assert.deepEqual(attempts, [0, 1, 2, 4, 8, 16, 32, 64, 124, 184, 244]);
  assert.deepEqual(said.filter((message) => !message.startsWith("log: ")), ["Audio unavailable: 404"]);
  assert.equal(said.length, attempts.length);
});

test("a processor that keeps dying is spaced out, and every cause is announced", async (t) => {
  const { nodes, said, gesture } = setup(t);
  await gesture();
  nodes[0].port.onmessage({ data: new Uint32Array([1]) });
  nodes[0].onprocessorerror(processorError("trap"));
  await gesture();
  nodes[1].onprocessorerror(processorError("trap"));
  await gesture();
  assert.equal(nodes.length, 2);
  await gesture(1);
  nodes[2].onprocessorerror(processorError("out of memory"));
  assert.deepEqual(said, ["Audio unavailable: trap", "log: audio_unavailable: trap", "Audio unavailable: out of memory"]);
});

test("a failure after a minute of sound is announced again and retried at once", async (t) => {
  let served = false;
  const { nodes, said, gesture } = setup(t, { addModule: async () => { if (!served) throw new Error("404"); } });
  await gesture();
  await gesture();
  served = true;
  await gesture(1);
  assert.equal(nodes.length, 1);
  await gesture(60);
  nodes[0].onprocessorerror(processorError("trap"));
  await gesture();
  assert.equal(nodes.length, 2);
  await gesture(60);
  nodes[1].onprocessorerror(processorError("trap"));
  assert.deepEqual(said, ["Audio unavailable: 404", "log: audio_unavailable: 404", "Audio unavailable: trap", "Audio unavailable: trap"]);
});

test("a report shows that the sound works, and one the engine rejects is announced once", async (t) => {
  const { nodes, calls, said, gesture } = setup(t);
  await gesture();
  for (let report = 0; report < 3; report += 1) nodes[0].port.onmessage({ data: new Uint32Array([0]) });
  assert.equal(calls.some(([name]) => name === "working"), false);
  assert.equal(said.filter((message) => message === "Audio report rejected by the engine").length, 1);
  nodes[0].port.onmessage({ data: new Uint32Array([1]) });
  assert.deepEqual(calls.at(-1), ["working"]);
});

test("a failed preload is logged and repeated by the first gesture", async (t) => {
  let attempts = 0;
  const { nodes, said, gesture } = setup(t, { fetchModule: async () => { if (++attempts === 1) throw new Error("offline"); return {}; } });
  await nextTurn();
  assert.deepEqual(said, ["log: Audio preload failed: offline"]);
  await gesture();
  assert.deepEqual([attempts, nodes.length], [2, 1]);
});

test("a processor error clears the report, names its cause and rebuilds the same sound", async (t) => {
  const { audio, contexts, nodes, calls, said, command, gesture } = setup(t);
  await gesture();
  command(3, [2]);
  command(2, [0, 0, 0, 0]);
  command(1, [], 1, 3);
  audio.pump();
  assert.deepEqual(nodes[0].heard, [[3, [2]], [2, [0, 0, 0, 0]], [1, [8, 7]]]);
  nodes[0].onprocessorerror(processorError("unreachable"));
  assert.deepEqual(calls.at(-1), ["clear"]);
  assert.deepEqual(said, ["Audio unavailable: unreachable"]);
  nodes[0].port.onmessage({ data: new Uint32Array([1]) });
  assert.deepEqual(calls.at(-1), ["clear"]);
  command(2, [1, 0, 0, 0]);
  audio.pump();
  await gesture();
  audio.pump();
  assert.equal(contexts.length, 2);
  assert.deepEqual(nodes[1].heard, [[1, [8, 7]], [3, [2]], [2, [0, 0, 0, 0]], [2, [1, 0, 0, 0]]]);
});

test("a replaced ROM never feeds its predecessor's sound archive range", async (t) => {
  const { audio, contexts, nodes, state, command, gesture } = setup(t);
  await gesture();
  command(3, [2]);
  command(1, [], 0, 4);
  audio.pump();
  state.rom = new Uint8Array(8);
  contexts[0].change("closed");
  await gesture();
  assert.deepEqual(nodes[1].heard, [[3, [2]]]);
});

test("the archive of a ROM replaced while it plays comes back after a failure", async (t) => {
  const { audio, nodes, state, command, gesture } = setup(t);
  await gesture();
  command(1, [], 0, 2);
  audio.pump();
  state.rom = new Uint8Array([5, 4, 3, 2, 1]);
  command(1, [], 1, 3);
  audio.pump();
  nodes[0].onprocessorerror(processorError("trap"));
  await gesture();
  assert.deepEqual(nodes[1].heard, [[1, [4, 3]]]);
});

test("an archive range outside the ROM is refused and announced", async (t) => {
  const { audio, nodes, said, command, gesture } = setup(t);
  await gesture();
  command(1, [], 2, 5);
  audio.pump();
  assert.deepEqual(nodes[0].heard, []);
  assert.deepEqual(said, ["Sound archive outside the loaded ROM"]);
});

test("a context closed while its worklet loads never receives a node", async (t) => {
  const loading = Promise.withResolvers();
  const { audio, contexts, nodes, command, gesture } = setup(t, { addModule: () => loading.promise });
  await gesture();
  contexts[0].change("closed");
  loading.resolve();
  await nextTurn();
  assert.equal(nodes.length, 0);
  command(3, [2]);
  await gesture();
  audio.pump();
  assert.deepEqual(nodes[0].heard, [[3, [2]]]);
});

test("the late failure of an abandoned context leaves the new one alone", async (t) => {
  const { contexts, nodes, said, gesture } = setup(t);
  await gesture();
  contexts[0].change("closed");
  await gesture();
  nodes[0].onprocessorerror(processorError("late"));
  assert.equal(contexts[1].state, "running");
  assert.deepEqual(said, ["Audio unavailable: the audio context closed"]);
  await gesture(60);
  assert.equal(contexts.length, 2);
});

test("an interrupted context clears the report and resumes at the next gesture", async (t) => {
  const { contexts, calls, gesture } = setup(t);
  await gesture();
  contexts[0].change("interrupted");
  assert.deepEqual(calls.at(-1), ["clear"]);
  await gesture();
  assert.equal(contexts[0].state, "running");
  assert.equal(contexts.length, 1);
});
