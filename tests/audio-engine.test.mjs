import assert from "node:assert/strict";
import test from "node:test";

import { DsAudioEngine } from "../dist/js/shell/audio.js";

function installFakeAudio({ failModule = false } = {}) {
  const log = { contexts: 0, calls: [] };
  class FakePort {
    constructor() {
      this.sent = [];
      this.onmessage = null;
    }
    postMessage(message) {
      this.sent.push(message);
    }
  }
  class FakeContext {
    constructor() {
      log.contexts += 1;
      this.state = "suspended";
      this.destination = {};
      this.audioWorklet = {
        addModule: async () => {
          log.calls.push("addModule");
          if (failModule) {
            throw new Error("module blocked");
          }
        },
      };
    }
    async resume() {
      log.calls.push("resume");
      this.state = "running";
    }
    async suspend() {
      log.calls.push("suspend");
      this.state = "suspended";
    }
    async close() {
      log.calls.push("close");
      this.state = "closed";
    }
  }
  class FakeNode {
    constructor() {
      this.port = new FakePort();
      log.node = this;
    }
    connect() {}
  }
  globalThis.AudioContext = FakeContext;
  globalThis.AudioWorkletNode = FakeNode;
  return log;
}

function fakeSession() {
  return {
    blocks: 0,
    render_audio_block(frames) {
      this.blocks += 1;
      return new Float32Array(frames * 2);
    },
    report_audio_underruns() {},
    clear_audio_output() {},
  };
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function engineWithStates() {
  const states = [];
  const errors = [];
  const engine = new DsAudioEngine(
    (active) => states.push(active),
    (message) => errors.push(message),
  );
  return { engine, states, errors };
}

test("toggling audio on reports the new state before any asynchronous setup", () => {
  installFakeAudio();
  const { engine, states } = engineWithStates();
  const active = engine.toggle(fakeSession());
  assert.equal(active, true);
  assert.deepEqual(states, [true]);
  assert.equal(engine.isRunning(), true);
});

test("audio graph is built once and later toggles only suspend and resume", async () => {
  const log = installFakeAudio();
  const { engine, states } = engineWithStates();
  const session = fakeSession();
  engine.toggle(session);
  await settle();
  assert.equal(engine.toggle(session), false);
  await settle();
  assert.equal(engine.toggle(session), true);
  await settle();
  assert.equal(log.contexts, 1);
  assert.deepEqual(log.calls, ["addModule", "resume", "suspend", "resume"]);
  assert.deepEqual(states, [true, false, true]);
});

test("stopping clears queued audio so a resume never replays stale blocks", async () => {
  const log = installFakeAudio();
  const { engine } = engineWithStates();
  const session = fakeSession();
  engine.toggle(session);
  await settle();
  log.node.port.sent.length = 0;
  engine.toggle(session);
  assert.deepEqual(log.node.port.sent, [{ type: "clear" }]);
});

test("failed setup reverts the button state and reports the cause", async () => {
  const log = installFakeAudio({ failModule: true });
  const { engine, states, errors } = engineWithStates();
  engine.toggle(fakeSession());
  await settle();
  await settle();
  assert.deepEqual(states, [true, false]);
  assert.equal(engine.isRunning(), false);
  assert.match(errors[0] ?? "", /module blocked/);
  assert.ok(log.calls.includes("close"));
});

test("stopping during setup leaves the context suspended", async () => {
  const log = installFakeAudio();
  const { engine, states } = engineWithStates();
  const session = fakeSession();
  engine.toggle(session);
  engine.toggle(session);
  await settle();
  await settle();
  assert.deepEqual(states, [true, false]);
  assert.equal(log.calls.includes("resume"), false);
});

test("worklet requests are served only while audio runs", async () => {
  const log = installFakeAudio();
  const { engine } = engineWithStates();
  const session = fakeSession();
  engine.toggle(session);
  await settle();
  const before = session.blocks;
  log.node.port.onmessage({ data: { type: "need", frames: 1024 } });
  assert.equal(session.blocks, before + 1);
  engine.toggle(session);
  log.node.port.onmessage({ data: { type: "need", frames: 1024 } });
  assert.equal(session.blocks, before + 1);
});
