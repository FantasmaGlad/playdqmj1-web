import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";

import { PictureWatch } from "../build/js/shell/picture-watch.js";
import { FakePopup, FakeResizeObserver } from "./fakes/dom.mjs";
import { cached, empty, mountShell } from "./fakes/shell.mjs";

const FRAME_MS = 16;
const LOST = /^The browser lost the graphics device/;

function watch() {
  const told = [];
  const stalls = [];
  let followedMs = 0;
  const picture = new PictureWatch({
    lost: () => told.push("lost"),
    stalled: () => stalls.push(followedMs),
    returned: () => told.push("returned"),
  });
  const follow = (ms, hasPicture) => {
    for (const end = followedMs + ms; followedMs < end;) {
      followedMs += 100;
      picture.follow(100, hasPicture);
    }
  };
  return { told, stalls, picture, follow };
}

async function play(settings = null, answer = cached) {
  const mounted = mountShell(answer, settings);
  await mounted.start();
  let now = performance.now();
  const run = (ms) => {
    for (const end = now + ms; now < end;) mounted.view.frame(now += FRAME_MS);
  };
  run(FRAME_MS);
  return { ...mounted, run };
}

test("a picture missing for three seconds is told once, and its steady return too", () => {
  const { told, follow } = watch();
  follow(2_900, false);
  assert.deepEqual(told, []);
  follow(5_000, false);
  assert.deepEqual(told, ["lost"]);
  follow(900, true);
  assert.deepEqual(told, ["lost"]);
  follow(100, true);
  follow(2_900, false);
  assert.deepEqual(told, ["lost", "returned"]);
  follow(100, false);
  assert.deepEqual(told, ["lost", "returned", "lost"]);
});

test("a missing picture stalls at intervals that double up to thirty seconds, until it holds", () => {
  const { told, stalls, follow } = watch();
  follow(140_000, false);
  assert.deepEqual(stalls, [3_000, 9_000, 21_000, 45_000, 75_000, 105_000, 135_000]);
  assert.deepEqual(told, ["lost"]);
  follow(1_000, true);
  follow(3_000, false);
  assert.equal(stalls.at(-1), 144_000);
});

test("a restarted wait begins again at three seconds and delays no message", () => {
  const { told, stalls, picture, follow } = watch();
  follow(2_900, false);
  picture.restart();
  follow(100, false);
  assert.deepEqual([told, stalls], [["lost"], []]);
  follow(2_900, false);
  assert.deepEqual(stalls, [5_900]);
  follow(3_000, false);
  picture.restart();
  follow(3_000, false);
  assert.deepEqual(stalls, [5_900, 11_900]);
});

test("a picture that flashes counts as missing", () => {
  const { told, follow } = watch();
  for (let flash = 0; flash < 10; flash += 1) {
    follow(300, false);
    follow(100, true);
  }
  assert.deepEqual(told, ["lost"]);
});

test("one long frame is no proof of a missing picture", () => {
  const { told, picture } = watch();
  picture.follow(60_000, false);
  picture.follow(60_000, false);
  assert.deepEqual(told, []);
  picture.follow(60_000, false);
  assert.deepEqual(told, ["lost"]);
});

test("a game without a picture says so over the game with a reload, until the picture returns", async () => {
  const { session, dom, run } = await play();
  assert.equal(dom.panel.hidden, true);
  session.picture = "returning";
  run(2_800);
  assert.equal(dom.panel.hidden, true);
  run(400);
  assert.deepEqual([dom.panel.hidden, dom.error.hidden, dom.reload.hidden], [false, false, false]);
  assert.match(dom.error.textContent, LOST);
  session.picture = "shown";
  run(1_100);
  assert.deepEqual([dom.panel.hidden, dom.error.textContent, dom.reload.hidden], [true, "", true]);
});

test("a browser that stops calling frames is not told as a loss while the engine has a picture", async () => {
  const { view, session, dom } = await play();
  const start = performance.now();
  for (let past = 1_100; past < 8_000; past += 100) view.silence(start + past);
  assert.notEqual(session.frames.length, 1);
  assert.deepEqual([dom.panel.hidden, dom.error.textContent], [true, ""]);
  session.picture = "returning";
  for (let past = 8_000; past < 12_000; past += 100) view.silence(start + past);
  assert.match(dom.error.textContent, LOST);
});

test("the prompt for a ROM stays beside a lost picture and after its return", async () => {
  const { session, dom, run } = await play(null, empty);
  assert.match(dom.status.textContent, /^Open a Dragon Quest/);
  session.picture = "returning";
  run(4_000);
  assert.match(dom.error.textContent, LOST);
  assert.match(dom.status.textContent, /^Open a Dragon Quest/);
  session.picture = "shown";
  run(1_100);
  assert.deepEqual([dom.error.textContent, dom.panel.hidden], ["", false]);
  assert.match(dom.status.textContent, /^Open a Dragon Quest/);
});

test("an engine that leaves its bottom window closes it and says why", async () => {
  const { view, session, storage, dom, shell, run } = await play();
  view.popup = new FakePopup();
  assert.equal(shell.setSetting("display_mode", "dual_window"), true);
  run(FRAME_MS);
  session.set_setting("display_mode", "adaptive");
  run(FRAME_MS);
  assert.equal(view.popup.closed, true);
  assert.equal(dom.error.textContent, "The bottom window lost its picture, so the game is back in one window");
  assert.match(storage.settings, /^display_mode=adaptive$/m);
});

test("the canvas is released once the browser calls no frame and the engine has no picture", async () => {
  const { view, session, canvas, run } = await play();
  const start = performance.now();
  view.silence(start + 2_000);
  assert.equal(canvas.isConfigured, true);
  session.picture = "returning";
  run(FRAME_MS);
  assert.equal(canvas.isConfigured, true);
  view.silence(start + 3_000);
  assert.equal(canvas.isConfigured, false);
});

test("a device that is lost is followed at once, and its canvas released", async () => {
  const { view, session, canvas, start } = mountShell(cached);
  const devices = [];
  const open = () => {
    const { promise: lost, resolve: destroy } = Promise.withResolvers();
    devices.push({ lost, destroy });
  };
  canvas.getContext = () => ({
    unconfigure: () => { canvas.isConfigured = false; },
    getConfiguration: () => ({ device: devices.at(-1) }),
  });
  open();
  let now = 1_000;
  const clock = { now: () => now };
  view.performance = clock;
  await start();
  for (let loss = 0; loss < 3; loss += 1) {
    view.performance = clock;
    session.picture = "returning";
    view.frame(now += FRAME_MS);
    open();
    session.picture = "shown";
    view.frame(now += FRAME_MS);
    canvas.isConfigured = true;
    devices.at(-1).destroy();
    await new Promise(setImmediate);
    session.picture = "returning";
    view.silence(now + 99);
    assert.equal(canvas.isConfigured, true);
    view.silence(now += 100);
    assert.equal(canvas.isConfigured, false);
  }
});

test("a device that a new one has replaced hurries nobody", async () => {
  const { view, session, canvas, start } = mountShell(cached);
  const { promise: lost, resolve: destroy } = Promise.withResolvers();
  let device = { lost };
  canvas.getContext = () => ({ unconfigure() {}, getConfiguration: () => ({ device }) });
  let now = 1_000;
  view.performance = { now: () => now };
  await start();
  view.frame(now += FRAME_MS);
  session.picture = "returning";
  view.frame(now += FRAME_MS);
  device = { lost: new Promise(() => {}) };
  session.picture = "shown";
  view.frame(now += FRAME_MS);
  destroy();
  await new Promise(setImmediate);
  const drawn = session.frames.length;
  view.silence(now + 999);
  assert.equal(session.frames.length, drawn);
});

test("a missing GPU keeps its own message", async () => {
  const { view, session, dom, start } = mountShell(cached);
  session.gpu = async () => { throw new Error("no adapter"); };
  session.picture = "returning";
  await start();
  for (let now = performance.now(), end = now + 5_000; now < end; now += FRAME_MS) view.frame(now);
  assert.equal(dom.error.textContent, "GPU unavailable: no adapter");
});

test("an engine that needs another canvas receives a fresh one with its size and its pointer", async () => {
  const { view, session, canvas, run } = await play();
  const sizes = [];
  const pressed = [];
  session.resize = (...size) => sizes.push(size);
  session.pointer_target = () => "menu";
  session.pointer_down = () => { pressed.push("down"); };
  session.picture = "canvas";
  run(FRAME_MS);
  const [fresh] = session.canvases;
  assert.notEqual(fresh, canvas);
  assert.deepEqual([canvas.next, canvas.isConfigured, session.canvases.length], [fresh, false, 1]);
  assert.deepEqual(sizes, [[10, 10, view.devicePixelRatio]]);
  fresh.press();
  assert.deepEqual(pressed, ["down"]);
  run(1_000);
  assert.equal(session.canvases.length, 1);
});

test("a WebGL canvas without a picture is replaced at each loss, then at longer and longer intervals", async () => {
  const { session, dom, run } = await play();
  session.picture = "canvas";
  run(FRAME_MS);
  session.picture = "shown";
  run(1_100);
  for (const first of [2, 5]) {
    session.picture = "returning";
    for (const [ms, canvases] of [[2_800, first - 1], [400, first], [5_600, first], [400, first + 1], [11_600, first + 1], [400, first + 2]]) {
      run(ms);
      assert.equal(session.canvases.length, canvases);
    }
    assert.match(dom.error.textContent, LOST);
    session.picture = "shown";
    run(1_100);
    assert.deepEqual([dom.panel.hidden, dom.error.textContent], [true, ""]);
  }
});

test("a canvas that the engine asks for has three seconds before the shell gives another", async () => {
  const { session, run } = await play();
  session.picture = "returning";
  run(1_600);
  session.picture = "canvas";
  run(2_800);
  assert.equal(session.canvases.length, 1);
  run(400);
  assert.equal(session.canvases.length, 2);
});

test("a replaced canvas keeps no listener on the page, no pointer and no size observer", async () => {
  const { view, session, canvas, run } = await play();
  const pressed = [];
  session.pointer_target = () => "menu";
  session.pointer_down = () => { pressed.push("down"); };
  const listeners = () => [view, view.document].flatMap((target) => ["visibilitychange", "keydown", "keyup", "blur", "pointerup"].map((type) => getEventListeners(target, type).length));
  const before = listeners();
  const observed = FakeResizeObserver.active.size;
  session.picture = "canvas";
  run(20_000);
  assert.equal(session.canvases.length, 3);
  assert.deepEqual(listeners(), before);
  assert.equal(FakeResizeObserver.active.size, observed);
  for (const worn of [canvas, ...session.canvases.slice(0, -1)]) worn.press();
  assert.deepEqual(pressed, []);
  session.canvases.at(-1).press();
  assert.deepEqual(pressed, ["down"]);
});

test("a WebGL canvas lost before its loss is taken back is replaced too", async () => {
  const { session, run } = await play();
  session.picture = "returning";
  run(3_200);
  session.picture = "canvas";
  run(FRAME_MS);
  session.picture = "shown";
  run(200);
  session.picture = "returning";
  run(3_000);
  assert.equal(session.canvases.length, 2);
});

test("a picture that WebGPU is slow to bring back keeps its canvas", async () => {
  const { session, dom, run } = await play();
  session.picture = "returning";
  run(10_000);
  assert.match(dom.error.textContent, LOST);
  assert.deepEqual(session.canvases, []);
});

test("the canvas that waits for WebGL is never bound by a browser that calls no frame", async () => {
  const { view, session, run } = await play();
  session.picture = "canvas";
  run(FRAME_MS);
  const [fresh] = session.canvases;
  view.silence(performance.now() + 60_000);
  assert.equal(fresh.contextKind, null);
  assert.notEqual(fresh.getContext("webgl2"), null);
});

test("a first canvas on WebGL is replaced without another context", async () => {
  const { view, session, canvas, start } = mountShell(cached);
  session.gpu = async () => JSON.stringify({ backend: "webgl2", adapter: "" });
  await start();
  const asked = [];
  canvas.getContext = (kind) => { asked.push(kind); return null; };
  session.picture = "canvas";
  view.frame(performance.now() + FRAME_MS);
  assert.deepEqual([canvas.next, asked], [session.canvases[0], []]);
});

test("the bottom window closes with the canvas that WebGPU drew", async () => {
  const { view, session, canvas, dom, shell, run } = await play();
  view.popup = new FakePopup();
  assert.equal(shell.setSetting("display_mode", "dual_window"), true);
  run(FRAME_MS);
  assert.equal(session.secondary.length, 1);
  session.picture = "canvas";
  run(FRAME_MS);
  assert.deepEqual([view.popup.closed, session.settings.display_mode], [true, "adaptive"]);
  assert.equal(session.secondary.at(-1), null);
  assert.equal(dom.error.textContent, "Dual Window needs WebGPU, the display uses webgl2");
  canvas.next.press();
  assert.equal(shell.setSetting("display_mode", "dual_window"), false);
  assert.equal(view.opened, 1);
});
