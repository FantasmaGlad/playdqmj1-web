import assert from "node:assert/strict";
import test from "node:test";

import { bindKeyboard } from "../build/js/shell/keyboard.js";

function keyboard({ captures = false, handles = () => false } = {}) {
  const view = new EventTarget();
  const calls = [];
  bindKeyboard(view, {
    gesture: () => calls.push("gesture"),
    keyDown: (code, repeat, command) => {
      calls.push(["down", command && "command", repeat && "repeat", code].filter(Boolean).join(" "));
      return handles(code, command);
    },
    keyUp: (code) => calls.push(`up ${code}`),
    focusLost: () => calls.push("focus lost"),
    capturesKeys: () => captures,
  });
  const send = (type, code, more = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { code, ...more });
    view.dispatchEvent(event);
    return { calls: calls.splice(0), prevented: event.defaultPrevented };
  };
  return { send };
}

test("a held key is one gesture, and the engine hears that it repeats", () => {
  const { send } = keyboard();
  assert.deepEqual(send("keydown", "ArrowDown").calls, ["gesture", "down ArrowDown"]);
  assert.deepEqual(send("keydown", "ArrowDown", { repeat: true }).calls, ["down repeat ArrowDown"]);
  assert.deepEqual(send("keydown", "Escape", { repeat: true }).calls, ["down repeat Escape"]);
  assert.deepEqual(send("keydown", "Digit1").calls, ["gesture"]);
  assert.deepEqual(send("pointerup").calls, ["gesture"]);
});

test("the browser keeps its shortcuts, except those that the engine takes", () => {
  const { send } = keyboard({ captures: true, handles: (code, command) => command && code === "KeyO" });
  for (const modifier of ["ctrlKey", "metaKey"]) {
    assert.deepEqual(send("keydown", "KeyO", { [modifier]: true }), { calls: ["gesture", "down command KeyO"], prevented: true });
    assert.deepEqual(send("keydown", "KeyR", { [modifier]: true }), { calls: ["gesture", "down command KeyR"], prevented: false });
  }
  assert.deepEqual(send("keydown", "KeyO", { ctrlKey: true, altKey: true }), { calls: ["gesture"], prevented: false });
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
