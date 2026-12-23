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

function send(canvas, type, x, y, { timeStamp = 0, ...more }) {
  const given = { clientX: x, clientY: y, isPrimary: true, button: 0, ...more };
  const event = Object.assign(new Event(type, { cancelable: true }), given);
  Object.defineProperty(event, "timeStamp", { value: timeStamp });
  canvas.dispatchEvent(event);
  return event;
}

function pointer({ aimed = "menu" } = {}) {
  const canvas = new TestCanvas();
  const { document: page } = new FakeWindow();
  const calls = [];
  const engine = { aimed, runs: true };
  const input = new PointerInput(canvas, page, {
    takesPointer: () => engine.runs,
    pointerMove: (x, y) => calls.push([x, y]),
    pointerLeave: () => calls.push("leave"),
    pointerTarget: () => engine.aimed,
    pointerDown: () => calls.push("down"),
    displayGesture: () => calls.push("gesture"),
  });
  const sent = () => calls.splice(0);
  const frame = () => {
    input.frame();
    return sent();
  };
  return { canvas, page, engine, sent, frame, send: (type, x, y, more = MOUSE) => send(canvas, type, x, y, more) };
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
  assert.deepEqual(sent(), [[20, 20], "leave"]);
  for (const lost of ["pointercancel", "lostpointercapture", "pointerleave"]) {
    send("pointerdown", 20, 30, FINGER);
    send(lost, 20, 30, FINGER);
    sent();
    send("pointerup", 20, 30, FINGER);
    assert.deepEqual(sent().filter((call) => call === "down"), [], lost);
  }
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

test("the engine follows the pointer over the game, and a press there only shows the second window", () => {
  for (const kind of [MOUSE, FINGER, PEN]) {
    const { send, frame, sent, canvas } = pointer({ aimed: "game" });
    send("pointermove", 30, 30, kind);
    assert.deepEqual(frame(), [[40, 20]]);
    send("pointerdown", 20, 30, kind);
    assert.deepEqual(sent(), [[20, 20]]);
    send("pointerup", 20, 30, kind);
    assert.deepEqual(sent(), ["gesture"]);
    send("pointerup", 20, 30, kind);
    assert.deepEqual([sent(), canvas.captured], [[], []]);
  }
});

test("a press that leaves the game, or that began elsewhere, shows no second window", () => {
  const { send, sent } = pointer({ aimed: "game" });
  send("pointerup", 20, 30);
  send("pointerdown", 20, 30);
  send("pointerleave", 5, 30);
  send("pointermove", 20, 30);
  send("pointerup", 20, 30);
  assert.deepEqual(sent(), [[20, 20]]);
});

test("a press keeps the target that it began on", () => {
  for (const kind of [MOUSE, FINGER, PEN]) {
    const { send, frame, sent, engine } = pointer({ aimed: "game" });
    send("pointerdown", 20, 30, kind);
    engine.aimed = "menu_word";
    frame();
    send("pointerup", 20, 30, kind);
    assert.deepEqual(sent(), ["gesture"], kind.pointerType);
  }
  for (const [began, ended] of [["menu_word", "game"], ["menu_word", "menu"], ["menu", "game"], ["menu", "menu_word"]]) {
    const { send, sent, engine } = pointer({ aimed: began });
    send("pointerdown", 20, 30, FINGER);
    engine.aimed = ended;
    send("pointerup", 20, 30, FINGER);
    assert.deepEqual(sent(), [[20, 20]], `${began} then ${ended}`);
  }
});

test("the word and the menu are pressed once, captured, and never show the second window", () => {
  for (const aimed of ["menu_word", "menu"]) {
    for (const kind of [MOUSE, FINGER, PEN]) {
      const { send, sent, canvas } = pointer({ aimed });
      send("pointerdown", 20, 30, kind);
      send("pointerup", 20, 30, kind);
      assert.deepEqual(sent(), [[20, 20], "down"]);
      assert.deepEqual(canvas.captured, [kind.pointerId]);
    }
  }
});

test("a finger does not act on a menu that closed under it, even once it is open again", () => {
  const { send, frame, sent, engine } = pointer();
  send("pointerdown", 20, 30, FINGER);
  engine.aimed = "game";
  frame();
  engine.aimed = "menu";
  sent();
  send("pointerup", 20, 30, FINGER);
  assert.deepEqual(sent(), []);
});

test("the second press of a double click that closed the menu does nothing", () => {
  const gestures = (kind, x, y, timeStamp) => {
    const { send, sent, engine } = pointer();
    send("pointerdown", 100, 100, { ...kind, timeStamp: 1_000 });
    send("pointerup", 100, 100, { ...kind, timeStamp: 1_000 });
    engine.aimed = "game";
    sent();
    send("pointerdown", x, y, { ...kind, timeStamp });
    send("pointerup", x, y, { ...kind, timeStamp });
    return sent().filter((call) => typeof call === "string");
  };
  for (const kind of [MOUSE, FINGER, PEN]) {
    for (const [x, y] of [[100, 100], [123, 77], [77, 123]]) assert.deepEqual(gestures(kind, x, y, 1_499), []);
    for (const [x, y, time] of [[100, 100, 1_500], [124, 100, 1_100], [76, 100, 1_100], [100, 124, 1_100], [100, 76, 1_100]]) {
      assert.deepEqual(gestures(kind, x, y, time), ["gesture"], `${x},${y} at ${time}`);
    }
  }
});

test("an engine that does not run receives nothing from a press", () => {
  const { send, sent, engine } = pointer();
  engine.runs = false;
  send("pointerdown", 20, 30);
  engine.runs = true;
  send("pointerdown", 20, 30, FINGER);
  engine.runs = false;
  sent();
  send("pointerup", 30, 30, FINGER);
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

test("the screen shows a stored second window for a press on the game, never for one on the word or in the menu", async () => {
  const { session, canvas, start, view } = mountShell(cached, "display_mode=dual_window\n");
  await start();
  for (const target of ["menu_word", "menu"]) {
    session.pointer_target = () => target;
    canvas.press();
    assert.equal(view.opened, 0, target);
  }
  session.pointer_target = () => "game";
  view.popup = new FakePopup();
  canvas.press(500);
  assert.equal(view.opened, 1);
});

test("the page refuses a target that the contract does not name", async () => {
  const { session, shell, start } = mountShell(cached);
  await start();
  session.pointer_target = () => "word";
  assert.throws(() => shell.pointerTarget(), /pointer_target: value "word" not in enum/);
});

test("a stopped engine receives no pointer", async () => {
  const { view, session, calls, click } = await menuOpen();
  session.tick_frame = () => { throw new Error("unreachable"); };
  view.frame(32);
  calls.length = 0;
  click();
  assert.deepEqual(calls, []);
});
