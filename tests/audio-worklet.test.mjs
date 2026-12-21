import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

function loadProcessor() {
  const sent = [];
  const context = vm.createContext({
    Float32Array,
    AudioWorkletProcessor: class {
      constructor() {
        this.port = { postMessage: (msg) => sent.push(msg), onmessage: null };
      }
    },
    registerProcessor(_name, ctor) {
      context.Processor = ctor;
    },
  });
  vm.runInContext(readFileSync("public/audio-worklet.js", "utf8"), context);
  vm.runInContext("globalThis.proc = new Processor();", context);
  const deliver = (data) => context.proc.port.onmessage({ data });
  const render = (frames) => {
    context.left = new Float32Array(frames).fill(9);
    context.right = new Float32Array(frames).fill(9);
    vm.runInContext("globalThis.alive = proc.process([], [[left, right]]);", context, {
      timeout: 1000,
    });
    return { left: Array.from(context.left), right: Array.from(context.right), alive: context.alive };
  };
  return { deliver, render, sent };
}

test("odd-length PCM blocks are dropped instead of stalling the audio thread", () => {
  const worklet = loadProcessor();
  worklet.deliver(new Float32Array([0.5, -0.5, 0.25]));
  worklet.deliver(new Float32Array([0.1, 0.2, 0.3, 0.4]));
  const out = worklet.render(4);
  assert.equal(out.alive, true);
  assert.deepEqual(out.left.map((v) => Math.round(v * 10) / 10), [0.1, 0.3, 0, 0]);
  assert.deepEqual(out.right.map((v) => Math.round(v * 10) / 10), [0.2, 0.4, 0, 0]);
});

test("a starved quantum is silent, counted and requests more data once", () => {
  const worklet = loadProcessor();
  const first = worklet.render(128);
  assert.ok(first.left.every((v) => v === 0) && first.right.every((v) => v === 0));
  worklet.render(128);
  const needs = worklet.sent.filter((m) => m.type === "need");
  assert.equal(needs.length, 1);
  assert.equal(needs[0].underruns, 1);
  worklet.deliver(new Float32Array(512));
  worklet.render(128);
  const later = worklet.sent.filter((m) => m.type === "need");
  assert.equal(later.at(-1).underruns, 2);
});

test("non-PCM messages are ignored", () => {
  const worklet = loadProcessor();
  for (const data of [null, 3, "pcm", new Float64Array(4), new Float32Array(0)]) {
    worklet.deliver(data);
  }
  const out = worklet.render(2);
  assert.deepEqual(out.left, [0, 0]);
});
