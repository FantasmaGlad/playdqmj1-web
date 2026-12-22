import assert from "node:assert/strict";
import test from "node:test";

import { FrameLoop } from "../build/js/shell/frame-loop.js";
import { FakeWindow } from "./fakes/dom.mjs";

function run() {
  const view = new FakeWindow();
  view.performance = { now: () => 100 };
  const frames = [];
  const errors = [];
  const loop = new FrameLoop(view, (dt) => frames.push(dt), (error) => errors.push(error));
  const hide = (hidden) => {
    view.document.hidden = hidden;
    view.document.dispatchEvent(new Event("visibilitychange"));
  };
  return { view, frames, errors, loop, hide };
}

test("the time spent hidden never reaches the engine", () => {
  const { view, frames, loop, hide } = run();
  loop.start();
  view.frame(116);
  view.frame(132);
  hide(true);
  hide(false);
  view.frame(60_132);
  view.frame(60_148);
  assert.deepEqual(frames, [16, 16, 16]);
});

test("a frame delivered while hidden does not become the next reference", () => {
  const { view, frames, loop, hide } = run();
  loop.start();
  view.frame(116);
  hide(true);
  view.frame(132);
  hide(false);
  view.frame(60_000);
  view.frame(60_016);
  assert.deepEqual(frames, [16, 16]);
});

test("a frame older than the start counts as no elapsed time", () => {
  const { view, frames, loop } = run();
  loop.start();
  loop.start();
  view.frame(90);
  assert.deepEqual(frames, [0]);
});

test("a failing frame stops the loop and reports its cause", () => {
  const { view, errors } = run();
  new FrameLoop(view, () => { throw new Error("unreachable"); }, (error) => errors.push(error.message)).start();
  view.frame(116);
  view.frame(132);
  assert.deepEqual(errors, ["unreachable"]);
});
