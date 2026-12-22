import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { StatusView } from "../build/js/shell/status-view.js";
import { FakeWindow, statusDom } from "./fakes/dom.mjs";
import { cached, empty, mountShell } from "./fakes/shell.mjs";
import { shell as text } from "./fakes/text.mjs";

test("a GPU failure stays visible with its cause, with or without a stored ROM", async () => {
  for (const answer of [empty, cached]) {
    const { view, session, dom, start } = mountShell(answer);
    session.gpu = async () => { throw new Error("no adapter"); };
    await start();
    view.frame(16);
    assert.equal(dom.panel.hidden, false);
    assert.equal(dom.error.hidden, false);
    assert.equal(dom.error.textContent, "GPU unavailable: no adapter");
    assert.equal(dom.reload.hidden, false);
  }
});

test("the panel leaves only when the ROM is displayed", async () => {
  const { view, dom, start } = mountShell(cached);
  await start();
  assert.equal(dom.panel.hidden, false);
  view.frame(16);
  assert.equal(dom.panel.hidden, true);
  assert.equal(dom.error.hidden, true);
  assert.equal(dom.notice.hidden, true);
});

function answerTo({ storageError = null, ...replies }) {
  return (request) => {
    if (replies[request.kind]) return { id: request.id, ...replies[request.kind] };
    if (request.kind === "open_file") return { ...cached({ ...request, kind: "open_cached" }), name: null };
    return request.kind === "keep" ? { ...cached(request), storageError } : cached(request);
  };
}

test("an unreadable stored ROM keeps its cause beside the prompt until another opens", async () => {
  const { view, dom, shell, start } = mountShell(answerTo({
    open_cached: { kind: "error", stage: "storage", detail: "NotReadableError: disk" },
  }));
  await start();
  assert.match(dom.error.textContent, /could not be read.*NotReadableError: disk/);
  assert.match(dom.status.textContent, /^Open a Dragon Quest/);
  assert.equal(await shell.loadRom(new Blob([])), true);
  view.frame(16);
  assert.deepEqual([dom.panel.hidden, dom.error.textContent], [true, ""]);
});

test("a damaged stored ROM is reported over its own game", async () => {
  const { view, dom, start } = mountShell(answerTo({ verify: { kind: "error", stage: "integrity", detail: "altered" } }));
  await start();
  await nextTurn();
  view.frame(16);
  assert.equal(dom.panel.hidden, false);
  assert.match(dom.error.textContent, /^The stored ROM is damaged\. .*altered/);
});

test("a failure ends the progress line", async () => {
  const { view, session, dom, start } = mountShell(cached);
  await start();
  assert.match(dom.status.textContent, /^Indexing/);
  session.tick_frame = () => { throw new Error("unreachable"); };
  view.frame(16);
  assert.equal(dom.status.textContent, "");
});

test("an error raised just before the panel leaves is repeated over the game", async () => {
  const answers = { open_cached: { kind: "empty" }, storageError: "QuotaExceededError: full" };
  const { view, dom, shell, start } = mountShell((request) => answerTo(answers)(request));
  await start();
  await shell.loadRom(new Blob([]));
  await nextTurn();
  assert.equal(dom.panel.hidden, false);
  assert.match(dom.error.textContent, /^ROM not kept for the next visit\. .*full/);
  view.frame(16);
  assert.equal(dom.panel.hidden, true);
  assert.equal(dom.notice.hidden, false);
  assert.match(dom.notice.textContent, /^ROM not kept for the next visit\. .*full/);
  answers.storageError = null;
  await shell.loadRom(new Blob([]));
  await nextTurn();
  assert.equal(dom.error.textContent, "");
});

test("a silent game says why beside its progress, then over the game, until the sound works", async (t) => {
  globalThis.AudioContext = class { constructor() { throw new Error("no output device"); } };
  t.after(() => { delete globalThis.AudioContext; delete globalThis.AudioWorkletNode; });
  const { view, dom, start } = mountShell(cached);
  await start();
  view.dispatchEvent(new Event("pointerup"));
  assert.equal(dom.error.textContent, "Audio unavailable: no output device");
  assert.match(dom.status.textContent, /^Indexing/);
  view.frame(16);
  assert.deepEqual([dom.panel.hidden, dom.notice.textContent], [true, "Audio unavailable: no output device"]);
  const port = { postMessage: () => {} };
  globalThis.AudioContext = class extends EventTarget {
    state = "running";
    sampleRate = 48_000;
    audioWorklet = { addModule: async () => {} };
  };
  globalThis.AudioWorkletNode = class { port = port; connect() {} };
  view.dispatchEvent(new Event("pointerup"));
  await nextTurn();
  assert.equal(dom.error.textContent, "Audio unavailable: no output device");
  port.onmessage({ data: new Uint32Array([1]) });
  assert.equal(dom.error.textContent, "");
});

test("a file refused before the game starts is explained over the stored ROM", async () => {
  const refused = { kind: "rom", bytes: new Uint8Array([0]).buffer, name: null };
  const { view, dom, shell, start } = mountShell(answerTo({ open_file: refused }));
  const started = start();
  assert.equal(await shell.loadRom(new Blob([])), false);
  await started;
  view.frame(16);
  assert.equal(dom.panel.hidden, true);
  assert.equal(dom.notice.hidden, false);
  assert.match(dom.notice.textContent, /^The engine refused the selected file\. .*header crc/);
});

test("an error is announced over the game once, not again when another is resolved", () => {
  const view = new FakeWindow();
  const dom = statusDom();
  const status = new StatusView(dom, text, view);
  status.play(true);
  status.fail("rom", "file_refused", { cause: "header crc" });
  status.fail("storage", "not_kept", { cause: "full" });
  status.say("copied");
  status.resolve("storage");
  assert.equal(dom.notice.textContent, "Diagnostics copied");
});

test("an alert is not written again when nothing changed", () => {
  const dom = statusDom();
  const status = new StatusView(dom, text, new FakeWindow());
  status.fail("gpu", "gpu_unavailable", { cause: "no adapter" });
  const written = [];
  Object.defineProperty(dom.error, "textContent", { set: (text) => written.push(text) });
  status.resolve("audio");
  assert.deepEqual(written, []);
});

test("a notice keeps its whole time when it replaces another", () => {
  const view = new FakeWindow();
  const dom = statusDom();
  dom.panel.hidden = true;
  const status = new StatusView(dom, text, view);
  status.say("reading");
  status.say("copied");
  view.timers[0]?.();
  assert.deepEqual([dom.notice.hidden, dom.notice.textContent], [false, "Diagnostics copied"]);
  view.timers[1]();
  assert.equal(dom.notice.hidden, true);
});

test("an engine stop is permanent and offers a reload", async () => {
  const { view, session, dom, shell, start } = mountShell(cached);
  await start();
  view.frame(16);
  session.tick_frame = () => { throw new Error("unreachable"); };
  view.frame(32);
  view.elapse();
  assert.equal(dom.panel.hidden, false);
  assert.equal(dom.error.textContent, "Engine stopped: unreachable");
  assert.equal(dom.reload.hidden, false);
  assert.equal(await shell.loadRom(new Blob([])), false);
  assert.match(dom.error.textContent, /^Engine stopped: unreachable\nThe ROM was not opened/);
  assert.equal(dom.status.textContent, "");
  dom.reload.click();
  assert.equal(view.reloads, 1);
});

test("a ROM that stopped the engine is explained at the next visit and offered again", async () => {
  const first = mountShell(cached);
  await first.start();
  first.session.tick_frame = () => { throw new Error("unreachable"); };
  first.view.frame(16);
  assert.equal(first.dom.retry.hidden, true);
  const { view, session, dom, loader, start } = mountShell(cached, null, first.storage);
  await start();
  view.frame(16);
  assert.equal(session.generation, 0);
  assert.equal(dom.panel.hidden, false);
  assert.match(dom.error.textContent, /^The engine stopped while it ran the stored ROM/);
  assert.match(dom.status.textContent, /^Open a Dragon Quest/);
  assert.deepEqual([dom.retry.hidden, dom.reload.hidden], [false, true]);
  assert.equal(await loader.retry(), true);
  view.frame(32);
  assert.deepEqual([dom.panel.hidden, dom.retry.hidden, dom.error.textContent], [true, true, ""]);
});

test("a refused file leaves the running game in place and a valid one clears the error", async () => {
  let bytes = [0];
  const { view, dom, shell, start } = mountShell((request) => (request.kind === "open_file"
    ? { id: request.id, kind: "rom", bytes: new Uint8Array(bytes).buffer, name: null }
    : cached(request)));
  await start();
  view.frame(16);
  assert.equal(await shell.loadRom(new Blob([])), false);
  assert.equal(dom.panel.hidden, true);
  assert.equal(dom.notice.hidden, false);
  assert.match(dom.notice.textContent, /refused the selected file/);
  assert.match(dom.error.textContent, /header crc/);
  bytes = [1];
  assert.equal(await shell.loadRom(new Blob([])), true);
  assert.equal(dom.error.textContent, "");
});
