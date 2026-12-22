import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";
import test from "node:test";

import { AudioOutput } from "../build/js/shell/audio.js";

function setup(t, { addModule = async () => {}, fetchModule = async () => ({}) } = {}) {
  const contexts = [];
  const nodes = [];
  globalThis.AudioContext = class extends EventTarget {
    state = "suspended";
    audioWorklet = { addModule };
    constructor() { super(); contexts.push(this); }
    change(state) { this.state = state; this.dispatchEvent(new Event("statechange")); }
    async resume() { if (this.state !== "running") this.change("running"); }
    async close() { this.change("closed"); }
  };
  globalThis.AudioWorkletNode = class {
    posted = [];
    port = { postMessage: (command) => this.posted.push([command.tag, [...command.payload]]) };
    constructor() { nodes.push(this); }
    connect() {}
  };
  t.after(() => { delete globalThis.AudioContext; delete globalThis.AudioWorkletNode; });
  const queue = [];
  const calls = [];
  const sink = {
    next_audio_command: () => queue.shift(),
    report_audio: (words) => { calls.push(["report", ...words]); return true; },
    clear_audio_report: () => calls.push(["clear"]),
  };
  const said = [];
  const state = { rom: new Uint8Array([9, 8, 7, 6]) };
  const events = { report: (message) => said.push(message), log: (message) => said.push(`log: ${message}`) };
  const audio = new AudioOutput({ scriptUrl: "/audio.js", fetchModule }, sink, () => state.rom, events);
  const command = (tag, payload, start = 0, end = 0) => queue.push({
    tag: () => tag, rom_start: () => start, rom_end: () => end, take_payload: () => new Uint8Array(payload), free() {},
  });
  return { audio, contexts, nodes, calls, said, state, command };
}

test("a failed worklet is retried at the next gesture", async (t) => {
  let attempts = 0;
  const { audio, contexts, nodes, said } = setup(t, { addModule: async () => { if (++attempts === 1) throw new Error("404"); } });
  audio.resume();
  await nextTurn();
  assert.deepEqual(said, ["Audio unavailable: 404"]);
  assert.equal(contexts[0].state, "closed");
  audio.resume();
  await nextTurn();
  audio.resume();
  assert.deepEqual([attempts, contexts.length, nodes.length], [2, 2, 1]);
});

test("a failed preload is logged and repeated by the first gesture", async (t) => {
  let attempts = 0;
  const { audio, nodes, said } = setup(t, { fetchModule: async () => { if (++attempts === 1) throw new Error("offline"); return {}; } });
  await nextTurn();
  assert.deepEqual(said, ["log: Audio preload failed: offline"]);
  audio.resume();
  await nextTurn();
  assert.deepEqual([attempts, nodes.length], [2, 1]);
});

test("a processor error clears the report, names its cause and rebuilds the same sound", async (t) => {
  const { audio, contexts, nodes, calls, said, command } = setup(t);
  audio.resume();
  await nextTurn();
  command(3, [2]);
  command(2, [0, 0, 0, 0]);
  command(1, [], 1, 3);
  audio.pump();
  assert.deepEqual(nodes[0].posted, [[3, [2]], [2, [0, 0, 0, 0]], [1, [8, 7]]]);
  nodes[0].onprocessorerror(Object.assign(new Event("processorerror"), { message: "unreachable" }));
  assert.deepEqual(calls.at(-1), ["clear"]);
  assert.deepEqual(said, ["Audio unavailable: unreachable"]);
  nodes[0].port.onmessage({ data: new Uint32Array([1]) });
  assert.deepEqual(calls.at(-1), ["clear"]);
  command(2, [1, 0, 0, 0]);
  audio.pump();
  audio.resume();
  await nextTurn();
  audio.pump();
  assert.equal(contexts.length, 2);
  assert.deepEqual(nodes[1].posted, [[1, [8, 7]], [3, [2]], [2, [0, 0, 0, 0]], [2, [1, 0, 0, 0]]]);
});

test("a replaced ROM never feeds its predecessor's sound archive range", async (t) => {
  const { audio, contexts, nodes, state, command } = setup(t);
  audio.resume();
  await nextTurn();
  command(1, [], 0, 4);
  audio.pump();
  state.rom = new Uint8Array(2);
  contexts[0].change("closed");
  audio.resume();
  await nextTurn();
  assert.deepEqual(nodes[1].posted, []);
});

test("an interrupted context clears the report and resumes at the next gesture", async (t) => {
  const { audio, contexts, calls } = setup(t);
  audio.resume();
  await nextTurn();
  contexts[0].change("interrupted");
  assert.deepEqual(calls.at(-1), ["clear"]);
  audio.resume();
  assert.equal(contexts[0].state, "running");
  assert.equal(contexts.length, 1);
});
