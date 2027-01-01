import assert from "node:assert/strict";
import test from "node:test";

import { FrameLoop } from "../build/js/shell/frame-loop.js";
import { FakeWindow } from "./fakes/dom.mjs";

function run() {
  const view = new FakeWindow();
  view.performance = { now: () => 100 };
  const frames = [];
  const errors = [];
  const loop = new FrameLoop(view, (dt, isShown) => frames.push(isShown ? dt : [dt]), (error) => errors.push(error));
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

test("a browser that calls no frame for a second is followed by a timer until it calls again", () => {
  const { view, frames, loop } = run();
  loop.start();
  view.frame(116);
  view.silence(1_099);
  assert.deepEqual(frames, [16]);
  view.silence(1_100);
  view.silence(1_200);
  assert.deepEqual(frames, [16, [984], [100]]);
  view.frame(1_216);
  view.silence(1_300);
  assert.deepEqual(frames, [16, [984], [100], 16]);
});

test("a browser that owes an image is followed after a tenth of a second, until it calls again", () => {
  const { view, frames, loop } = run();
  loop.start();
  view.frame(116);
  loop.hurry();
  view.silence(199);
  assert.deepEqual(frames, [16]);
  view.silence(200);
  view.silence(300);
  assert.deepEqual(frames, [16, [84], [100]]);
  view.frame(316);
  view.silence(1_299);
  assert.deepEqual(frames, [16, [84], [100], 16]);
  view.silence(1_300);
  assert.equal(frames.length, 5);
});

test("a hurry never delays the timer of a silent browser", () => {
  const { view, frames, loop } = run();
  loop.start();
  view.silence(1_050);
  loop.hurry();
  view.silence(1_100);
  assert.deepEqual(frames, [[1_000]]);
});

test("a browser frame older than the timer adds no time", () => {
  const { view, frames, loop } = run();
  loop.start();
  view.silence(1_600);
  view.frame(1_584);
  view.frame(1_616);
  assert.deepEqual(frames, [[1_500], 0, 16]);
});

test("a hidden page is not followed by the timer, nor right after it is shown", () => {
  const { view, frames, loop, hide } = run();
  loop.start();
  hide(true);
  view.silence(60_000);
  hide(false);
  view.silence(60_999);
  assert.deepEqual(frames, []);
  view.silence(61_000);
  view.silence(61_100);
  assert.deepEqual(frames, [[100]]);
});

test("a page opened in the background is not followed before it is shown", () => {
  const { view, frames, loop, hide } = run();
  hide(true);
  loop.start();
  view.silence(5_000);
  assert.deepEqual(frames, []);
  hide(false);
  view.frame(5_016);
  view.frame(5_032);
  assert.deepEqual(frames, [16]);
});

test("a frame that fails in the timer ends the loop once", () => {
  const { view, errors } = run();
  const calls = [];
  const fail = () => { calls.push("frame"); throw new Error("unreachable"); };
  new FrameLoop(view, fail, (error) => errors.push(error.message)).start();
  view.silence(1_100);
  view.silence(1_200);
  view.frame(1_216);
  assert.deepEqual([errors, calls, view.watches.size, view.frames.length], [["unreachable"], ["frame"], 0, 0]);
});
