import assert from "node:assert/strict";
import test from "node:test";

import { bindKeyboard } from "../build/js/shell/keyboard.js";

function keyboard(captures = false) {
  const view = new EventTarget();
  const calls = [];
  bindKeyboard(view, {
    gesture: () => calls.push("gesture"),
    keyDown: (code) => calls.push(`down ${code}`),
    keyUp: (code) => calls.push(`up ${code}`),
    capturesKeys: () => captures,
  });
  const send = (type, code, more = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { code, ...more });
    view.dispatchEvent(event);
    return { calls: calls.splice(0), prevented: event.defaultPrevented };
  };
  return { send };
}

test("a held key is one gesture, repeated for the engine only where it navigates", () => {
  const { send } = keyboard();
  assert.deepEqual(send("keydown", "ArrowDown").calls, ["gesture", "down ArrowDown"]);
  assert.deepEqual(send("keydown", "ArrowDown", { repeat: true }).calls, ["down ArrowDown"]);
  assert.deepEqual(send("keydown", "KeyZ", { repeat: true }).calls, ["down KeyZ"]);
  assert.deepEqual(send("keydown", "Escape", { repeat: true }).calls, []);
  assert.deepEqual(send("keydown", "Digit1").calls, ["gesture"]);
  assert.deepEqual(send("pointerdown").calls, ["gesture"]);
});

test("F3 is released once when the page loses the focus", () => {
  const { send } = keyboard();
  send("keydown", "F3");
  assert.deepEqual(send("blur").calls, ["up F3"]);
  assert.deepEqual(send("blur").calls, []);
  assert.equal(send("keydown", "KeyC").prevented, false);
});
