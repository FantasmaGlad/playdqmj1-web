import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";
import test from "node:test";

import { answersLatency, AudioOutput } from "../build/js/shell/audio.js";
import { said as english } from "./fakes/text.mjs";

function setup(t, { addModule = async () => {}, fetchModule = async () => ({}), deviceRate = 48_000, readsLatency = true } = {}) {
  const contexts = [];
  const nodes = [];
  const clock = { now: 0 };
  t.mock.method(performance, "now", () => clock.now);
  globalThis.AudioContext = class extends EventTarget {
    state = "suspended";
    audioWorklet = { addModule };
    destination = {};
    baseLatency = 0.25;
    constructor({ sampleRate = deviceRate } = {}) { super(); this.sampleRate = sampleRate; contexts.push(this); }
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
  const sent = [];
  const calls = [];
  const sink = {
    next_audio_command: () => {
      const message = queue.shift();
      if (message) sent.push(message);
      return message;
    },
    replay_audio: () => queue.unshift(...sent.splice(0)),
    report_audio: (words, latency) => { calls.push(["report", ...words, latency]); return words[0] !== 0; },
    clear_audio_report: () => calls.push(["clear"]),
  };
  const said = [];
  const events = {
    failed: (message, cause) => said.push(english(message, cause)),
    working: () => calls.push(["working"]),
    log: (message) => said.push(`log: ${message}`),
  };
  const audio = new AudioOutput({ scriptUrl: "/audio.js", fetchModule }, sink, events, readsLatency);
  const command = (tag, payload) => queue.push({ tag: () => tag, take_payload: () => new Uint8Array(payload), free() {} });
  const gesture = async (seconds = 0) => {
    clock.now += seconds * 1_000;
    audio.resume();
    await nextTurn();
  };
  return { audio, contexts, nodes, calls, said, queue, command, gesture };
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
  command(5, []);
  command(2, [8, 7]);
  audio.pump();
  assert.deepEqual(nodes[0].heard, [[3, [2]], [5, []], [2, [8, 7]]]);
  nodes[0].onprocessorerror(processorError("unreachable"));
  assert.deepEqual(calls.at(-1), ["clear"]);
  assert.deepEqual(said, ["Audio unavailable: unreachable"]);
  nodes[0].port.onmessage({ data: new Uint32Array([1]) });
  assert.deepEqual(calls.at(-1), ["clear"]);
  command(4, [9]);
  audio.pump();
  await gesture();
  audio.pump();
  assert.equal(contexts.length, 2);
  assert.deepEqual(nodes[1].heard, [[3, [2]], [5, []], [2, [8, 7]], [4, [9]]]);
});

test("the engine is asked for its sounds before an output exists, which then receives them once", async (t) => {
  const { audio, nodes, queue, command, gesture } = setup(t);
  command(3, [2]);
  command(5, []);
  audio.pump();
  assert.equal(queue.length, 0);
  await gesture();
  command(2, [8, 7]);
  audio.pump();
  assert.deepEqual(nodes[0].heard, [[3, [2]], [5, []], [2, [8, 7]]]);
});

test("a command leaves nothing in the engine and is moved to the processor, not copied", async (t) => {
  const { audio, nodes, queue, gesture } = setup(t);
  await gesture();
  const payload = new Uint8Array([8, 7]);
  let freed = 0;
  queue.push({ tag: () => 2, take_payload: () => payload, free: () => { freed += 1; } });
  audio.pump();
  assert.deepEqual(nodes[0].heard, [[2, [8, 7]]]);
  assert.equal(freed, 1);
  assert.equal(payload.buffer.detached, true);
});

test("an output faster than the synthesizer follows is opened again at its fastest rate", async (t) => {
  const { contexts, nodes, gesture } = setup(t, { deviceRate: 384_000 });
  await gesture();
  assert.deepEqual(contexts.map(({ sampleRate, state }) => [sampleRate, state]), [[384_000, "closed"], [192_000, "running"]]);
  assert.equal(nodes[0].context, contexts[1]);
});

test("the latency is never read outside Chromium, where the read can freeze the page, and its absence is explained", async (t) => {
  const { contexts, nodes, calls, said, gesture } = setup(t, { readsLatency: false });
  await gesture();
  const reads = [];
  for (const name of ["baseLatency", "outputLatency", "getOutputTimestamp"]) {
    Object.defineProperty(contexts[0], name, { get: () => { reads.push(name); return 0.5; } });
  }
  nodes[0].port.onmessage({ data: new Uint32Array([1]) });
  assert.deepEqual(calls.find(([name]) => name === "report"), ["report", 1, undefined]);
  assert.deepEqual(reads, []);
  assert.deepEqual(said, ["log: Audio latency not measured: outside Chromium, reading it can freeze the page"]);
});

test("only a browser that names Chromium is asked for its latency", () => {
  const brands = (...names) => ({ userAgentData: { brands: names.map((brand) => ({ brand, version: "1" })) } });
  assert.equal(answersLatency(brands("Not A Brand", "Chromium")), true);
  assert.equal(answersLatency(brands("Other")), false);
  assert.equal(answersLatency({ userAgent: "Mozilla/5.0 Gecko/20100101 Firefox/162.0" }), false);
});

test("a report carries the latency of the output, or none where the browser hides it", async (t) => {
  const { contexts, nodes, calls, gesture } = setup(t);
  await gesture();
  nodes[0].port.onmessage({ data: new Uint32Array([1]) });
  contexts[0].outputLatency = 0.5;
  nodes[0].port.onmessage({ data: new Uint32Array([1]) });
  const latencies = calls.filter(([name]) => name === "report").map((report) => report.at(-1));
  assert.deepEqual(latencies, [undefined, 0.75]);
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
