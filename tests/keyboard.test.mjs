import assert from "node:assert/strict";
import test from "node:test";

import { bindKeyboard } from "../build/js/shell/keyboard.js";

function keyboard({ captures = false, handles = () => false } = {}) {
  const view = new EventTarget();
  const calls = [];
  const menu = { open: captures };
  bindKeyboard(view, {
    gesture: () => calls.push("gesture"),
    displayGesture: () => calls.push("display gesture"),
    keyDown: (code, repeat, command, shift) => {
      calls.push(["down", command && "command", shift && "shift", repeat && "repeat", code].filter(Boolean).join(" "));
      if (code === "Escape") menu.open = !menu.open;
      return handles(code, command);
    },
    keyUp: (code) => calls.push(`up ${code}`),
    focusLost: () => calls.push("focus lost"),
    capturesKeys: () => menu.open,
  });
  const send = (type, code, { on = null, ...more } = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { code, ...more });
    if (on) Object.defineProperty(event, "target", { value: { matches: (selector) => selector.split(", ").includes(on) } });
    view.dispatchEvent(event);
    return { calls: calls.splice(0), prevented: event.defaultPrevented };
  };
  return { send, menu };
}

test("a held key is one gesture, and the engine hears that it repeats", () => {
  const { send } = keyboard();
  assert.deepEqual(send("keydown", "ArrowDown").calls, ["gesture", "down ArrowDown", "display gesture"]);
  assert.deepEqual(send("keydown", "ArrowDown", { repeat: true }).calls, ["down repeat ArrowDown"]);
  assert.deepEqual(send("keydown", "Escape", { repeat: true }).calls, ["down repeat Escape"]);
  assert.deepEqual(send("keydown", "ArrowRight", { repeat: true, shiftKey: true }).calls, ["down shift repeat ArrowRight"]);
  assert.deepEqual(send("keydown", "Digit1").calls, ["gesture"]);
  assert.deepEqual(send("pointerup").calls, ["gesture"]);
});

test("a key shows the second window only when nothing else uses it", () => {
  const { send } = keyboard({ handles: (code, command) => command || code === "ArrowRight" });
  const shows = (code, more) => send("keydown", code, more).calls.includes("display gesture");
  assert.equal(shows("ArrowDown"), true);
  assert.equal(shows("Enter", { on: "body" }), true);
  for (const on of ["a", "button", "input"]) assert.equal(shows("Enter", { on }), false);
  assert.equal(shows("ArrowDown", { repeat: true }), false);
  assert.equal(shows("ArrowRight"), false);
  assert.equal(shows("KeyO", { ctrlKey: true }), false);
  assert.equal(shows("Tab"), false);
  assert.equal(shows("F3"), false);
  assert.equal(shows("KeyC"), false);
});

test("a key that serves the menu, opens it or closes it never shows the second window", () => {
  const { send, menu } = keyboard();
  const shows = (code) => send("keydown", code).calls.includes("display gesture");
  assert.equal(shows("ArrowDown"), true);
  assert.equal(shows("Escape"), false);
  assert.equal(menu.open, true);
  for (const code of ["ArrowDown", "Enter", "KeyR"]) assert.equal(shows(code), false, code);
  assert.equal(shows("Escape"), false);
  assert.equal(menu.open, false);
  assert.equal(shows("ArrowDown"), true);
});

test("the browser keeps its shortcuts, except those that the engine takes", () => {
  const { send } = keyboard({ captures: true, handles: (code, command) => command && code === "KeyO" });
  for (const modifier of ["ctrlKey", "metaKey"]) {
    assert.deepEqual(send("keydown", "KeyO", { [modifier]: true }), { calls: ["gesture", "down command KeyO"], prevented: true });
    assert.deepEqual(send("keydown", "KeyR", { [modifier]: true }), { calls: ["gesture", "down command KeyR"], prevented: false });
  }
  for (const more of ["altKey", "shiftKey"]) {
    assert.deepEqual(send("keydown", "KeyO", { ctrlKey: true, [more]: true }), { calls: ["gesture"], prevented: false });
  }
  assert.equal(send("keydown", "KeyR").prevented, true);
});

test("F3 keeps the keys pressed with it until it is released or the page loses the focus", () => {
  const { send } = keyboard();
  assert.equal(send("keydown", "KeyC").prevented, false);
  assert.equal(send("keydown", "F3").prevented, true);
  assert.equal(send("keydown", "KeyC").prevented, true);
  assert.deepEqual(send("keyup", "F3").calls, ["up F3"]);
  assert.equal(send("keydown", "KeyC").prevented, false);
  send("keydown", "F3");
  assert.deepEqual(send("blur").calls, ["focus lost"]);
  assert.equal(send("keydown", "KeyC").prevented, false);
});
