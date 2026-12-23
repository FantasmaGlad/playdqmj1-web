import assert from "node:assert/strict";
import test from "node:test";

import { FakePopup, FakeResizeObserver } from "./fakes/dom.mjs";
import { cached, mountShell } from "./fakes/shell.mjs";

async function resized() {
  const mounted = mountShell(cached);
  const sizes = [];
  mounted.session.resize = (...size) => { sizes.push(["main", ...size]); };
  mounted.session.resize_secondary = (...size) => { sizes.push(["bottom", ...size]); };
  await mounted.start();
  return { ...mounted, sent: () => sizes.splice(0) };
}

test("a screen without pixels is told to the engine and its canvas keeps the last picture", async () => {
  const { view, canvas, sent } = await resized();
  assert.deepEqual(sent(), [["main", 10, 10, 1]]);
  for (const [width, height] of [[0, 0], [10, 0], [0, 10]]) {
    FakeResizeObserver.report(canvas, width, height);
    view.frame(16);
    assert.deepEqual(sent(), [["main", width, height, 1]]);
    assert.deepEqual([canvas.width, canvas.height], [10, 10]);
  }
  FakeResizeObserver.report(canvas, 20, 30);
  view.frame(32);
  view.frame(48);
  assert.deepEqual(sent(), [["main", 20, 30, 1]]);
  assert.deepEqual([canvas.width, canvas.height], [20, 30]);
});

test("a bottom screen that opens without pixels says so to the engine", async () => {
  const { view, shell, sent } = await resized();
  sent();
  const popup = view.popup = new FakePopup();
  popup.page.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 });
  shell.setSetting("display_mode", "dual_window");
  view.frame(16);
  assert.deepEqual(sent(), [["bottom", 0, 0]]);
  FakeResizeObserver.report(popup.page.canvas, 40, 30);
  view.frame(32);
  assert.deepEqual(sent(), [["bottom", 40, 30]]);
  assert.deepEqual([popup.page.canvas.width, popup.page.canvas.height], [40, 30]);
});
