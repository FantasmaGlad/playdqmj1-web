import assert from "node:assert/strict";
import test from "node:test";

import { PointerInput } from "../build/js/shell/pointer.js";
import { FakePopup, FakeWindow } from "./fakes/dom.mjs";
import { cached, mountShell } from "./fakes/shell.mjs";

const MOUSE = { pointerType: "mouse", pointerId: 1 };
const FINGER = { pointerType: "touch", pointerId: 2 };
const PEN = { pointerType: "pen", pointerId: 3 };

class TestCanvas extends EventTarget {
  width = 2560;
  height = 1440;
  box = { left: 10, top: 20, width: 1280, height: 720 };
  captured = [];

  getBoundingClientRect() {
    return this.box;
  }

  setPointerCapture(id) {
    this.captured.push(id);
  }
}

function send(canvas, type, x, y, more) {
  const given = { clientX: x, clientY: y, isPrimary: true, button: 0, ...more };
  const event = Object.assign(new Event(type, { cancelable: true }), given);
  canvas.dispatchEvent(event);
  return event;
}

function pointer({ open = true } = {}) {
  const canvas = new TestCanvas();
  const { document: page } = new FakeWindow();
  const calls = [];
  const menu = { open };
  const input = new PointerInput(canvas, page, {
    takesPointer: () => menu.open,
    pointerMove: (x, y) => calls.push([x, y]),
    pointerLeave: () => calls.push("leave"),
    pointerDown: () => calls.push("down"),
  });
  const sent = () => calls.splice(0);
  const frame = () => {
    input.frame();
    return sent();
  };
  return { canvas, page, menu, sent, frame, send: (type, x, y, more = MOUSE) => send(canvas, type, x, y, more) };
}

test("a position reaches the engine in its own pixels, once per frame and only when it changes", () => {
  const { send, frame, sent, canvas } = pointer();
  assert.deepEqual(frame(), ["leave"]);
  send("pointermove", 10, 20);
  send("pointermove", 110.75, 60.5);
  assert.deepEqual(sent(), []);
  assert.deepEqual(frame(), [[201, 81]]);
  assert.deepEqual(frame(), []);
  send("pointermove", 110.9, 60.6);
  assert.deepEqual(frame(), []);
  Object.assign(canvas, { width: 1280, height: 720 });
  send("pointermove", 1289, 739);
  assert.deepEqual(frame(), [[1279, 719]]);
  send("pointerleave", 1300, 739);
  assert.deepEqual(frame(), ["leave"]);
});

test("a position outside the canvas, or on one that shows nothing, is no position", () => {
  const { send, frame, canvas } = pointer();
  for (const [x, y] of [[9, 100], [1290, 100], [100, 19], [100, 740]]) {
    send("pointermove", 100, 100);
    assert.deepEqual(frame(), [[180, 160]]);
    send("pointermove", x, y);
    assert.deepEqual(frame(), ["leave"], `${x},${y}`);
  }
  send("pointermove", 100, 100);
  frame();
  canvas.box = { left: 0, top: 0, width: 0, height: 0 };
  send("pointermove", 0, 0);
  assert.deepEqual(frame(), ["leave"]);
  send("pointerdown", 0, 0);
  assert.deepEqual(frame(), []);
});

test("a mouse acts as its left button goes down, and no other button acts", () => {
  const { send, sent, canvas } = pointer();
  send("pointerdown", 20, 30);
  assert.deepEqual(sent(), [[20, 20], "down"]);
  assert.deepEqual(canvas.captured, [MOUSE.pointerId]);
  send("pointerup", 20, 30);
  for (const button of [1, 2]) send("pointerdown", 20, 30, { ...MOUSE, button });
  assert.deepEqual(sent(), []);
});

test("a finger and a pen act where they are lifted, when the browser lets the page open a window", () => {
  for (const kind of [FINGER, PEN]) {
    const { send, sent, frame, canvas } = pointer();
    send("pointerdown", 20, 30, kind);
    assert.deepEqual(frame(), [[20, 20]]);
    assert.deepEqual(canvas.captured, [kind.pointerId]);
    send("pointermove", 30, 30, kind);
    send("pointerup", 40, 30, kind);
    assert.deepEqual(sent(), [[60, 20], "down"]);
    send("lostpointercapture", 40, 30, kind);
    send("pointerleave", 40, 30, kind);
    assert.deepEqual(frame(), ["leave"]);
    send("pointerup", 40, 30, kind);
    assert.deepEqual(sent(), []);
  }
});

test("a finger lifted outside the canvas, cancelled or lost does nothing", () => {
  const { send, sent } = pointer();
  send("pointerdown", 20, 30, FINGER);
  send("pointerup", 5, 30, FINGER);
  for (const lost of ["pointercancel", "lostpointercapture"]) {
    send("pointerdown", 20, 30, FINGER);
    send(lost, 20, 30, FINGER);
    send("pointerup", 20, 30, FINGER);
  }
  assert.deepEqual(sent(), []);
});

test("only the first finger is followed", () => {
  const { send, sent, frame } = pointer();
  const second = { pointerType: "touch", pointerId: 9, isPrimary: false };
  send("pointerdown", 20, 30, FINGER);
  frame();
  for (const type of ["pointerdown", "pointermove", "pointerup", "lostpointercapture", "pointerleave"]) send(type, 200, 300, second);
  assert.deepEqual(frame(), []);
  send("pointerup", 20, 30, FINGER);
  assert.deepEqual(sent(), ["down"]);
});

test("nothing passes while the menu is closed, and an opened menu learns where the pointer is", () => {
  const { send, frame, sent, menu } = pointer({ open: false });
  for (const kind of [MOUSE, FINGER, PEN]) {
    for (const type of ["pointermove", "pointerdown", "pointerup", "pointerleave"]) send(type, 20, 30, kind);
  }
  assert.deepEqual([...frame(), ...sent()], []);
  send("pointermove", 20, 30);
  menu.open = true;
  assert.deepEqual(frame(), [[20, 20]]);
  menu.open = false;
  assert.deepEqual(frame(), []);
  menu.open = true;
  assert.deepEqual(frame(), [[20, 20]]);
});

test("a finger acts only on the menu that it touched", () => {
  const { send, frame, sent, menu } = pointer({ open: false });
  send("pointerdown", 20, 30, FINGER);
  menu.open = true;
  send("pointerup", 20, 30, FINGER);
  assert.deepEqual(sent(), []);
  send("pointerdown", 20, 30, FINGER);
  menu.open = false;
  send("pointerup", 20, 30, FINGER);
  assert.deepEqual(sent(), []);
  menu.open = true;
  send("pointerdown", 20, 30, FINGER);
  menu.open = false;
  frame();
  menu.open = true;
  sent();
  send("pointerup", 20, 30, FINGER);
  assert.deepEqual(sent(), []);
});

test("a hidden page forgets the pointer and the finger that it held", () => {
  const { send, frame, sent, page } = pointer();
  send("pointerdown", 20, 30, FINGER);
  frame();
  page.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(frame(), []);
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(frame(), ["leave"]);
  send("pointerup", 20, 30, FINGER);
  assert.deepEqual(sent(), []);
});

test("the wheel neither scrolls nor zooms a page from its screens", async () => {
  const { send } = pointer();
  assert.equal(send("wheel", 20, 30, { ctrlKey: true }).defaultPrevented, true);
  const { view, shell, start } = mountShell(cached);
  await start();
  view.popup = new FakePopup();
  shell.setSetting("display_mode", "dual_window");
  view.frame(16);
  const wheel = new Event("wheel", { cancelable: true });
  view.popup.page.canvas.dispatchEvent(wheel);
  assert.equal(wheel.defaultPrevented, true);
});

async function menuOpen() {
  const mounted = mountShell(cached);
  await mounted.start();
  const { canvas, session, view } = mounted;
  const calls = [];
  session.is_menu_open = () => true;
  session.pointer_move = (x, y) => { calls.push([x, y]); };
  session.pointer_leave = () => { calls.push("leave"); };
  session.pointer_down = () => { calls.push("down"); };
  view.frame(16);
  return { ...mounted, calls, click: () => send(canvas, "pointerdown", 4, 5, MOUSE) };
}

test("what the menu answers to a click is done by the page", async () => {
  const { session, shell, chooser, storage, calls, click } = await menuOpen();
  assert.deepEqual(calls.splice(0), ["leave"]);
  click();
  assert.deepEqual(calls, [[4, 5], "down"]);
  session.pointer_down = () => JSON.stringify({ event: "open_rom" });
  click();
  assert.equal(chooser.opened, 1);
  session.pointer_down = () => {
    session.set_setting("quality_preset", "classic");
    return JSON.stringify({ event: "setting_changed", setting: "quality_preset", value: "classic" });
  };
  click();
  assert.equal(shell.settings().quality_preset, "classic");
  assert.match(storage.settings, /^quality_preset=classic$/m);
});

test("an engine that still opens its display receives no pointer", async () => {
  const { session, canvas, start, view } = mountShell(cached);
  const calls = [];
  for (const name of ["is_menu_open", "pointer_move", "pointer_leave", "pointer_down"]) {
    session[name] = () => { calls.push(name); };
  }
  const summary = await session.gpu();
  let give;
  session.gpu = () => new Promise((resolve) => { give = resolve; });
  const started = start();
  for (const kind of [MOUSE, FINGER, PEN]) {
    for (const type of ["pointermove", "pointerdown", "pointerup", "pointerleave"]) send(canvas, type, 4, 5, kind);
  }
  assert.deepEqual(calls, []);
  give(summary);
  await started;
  view.frame(16);
  assert.notDeepEqual(calls, []);
});

test("a stopped engine receives no pointer", async () => {
  const { view, session, calls, click } = await menuOpen();
  session.tick_frame = () => { throw new Error("unreachable"); };
  view.frame(32);
  calls.length = 0;
  click();
  assert.deepEqual(calls, []);
});
