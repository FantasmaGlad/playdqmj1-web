import assert from "node:assert/strict";
import test from "node:test";

import { FakePopup } from "./fakes/dom.mjs";
import { cached, mountShell } from "./fakes/shell.mjs";

async function dual() {
  const mounted = mountShell(cached);
  await mounted.start();
  mounted.view.popup = new FakePopup();
  assert.equal(mounted.shell.setSetting("display_mode", "dual_window"), true);
  mounted.view.frame(16);
  return { ...mounted, popup: mounted.view.popup };
}

function forward(session, popup) {
  const keys = [];
  session.key_down = (code) => { keys.push(code); };
  popup.dispatchEvent(Object.assign(new Event("keydown"), { code: "KeyC" }));
  return keys;
}

test("reloading the popup attaches its new canvas", async () => {
  const { view, session, popup } = await dual();
  const first = popup.document.canvas;
  popup.reload();
  popup.document.readyState = "loading";
  view.frame(32);
  assert.deepEqual(session.secondary, [first, null]);
  popup.document.readyState = "complete";
  view.frame(48);
  view.frame(64);
  assert.deepEqual(session.secondary, [first, null, popup.document.canvas]);
  assert.ok(forward(session, popup).length > 0);
});

test("a blocked popup refuses the setting and keeps the current mode", async () => {
  const { view, session, dom, shell, start } = mountShell(cached);
  await start();
  shell.setSetting("display_mode", "split_screen");
  assert.equal(shell.setSetting("display_mode", "dual_window"), false);
  assert.equal(shell.settings().display_mode, "split_screen");
  assert.match(dom.status.textContent, /pop-ups/);
  session.key_down = () => {
    session.set_display_mode("dual_window");
    return JSON.stringify({ event: "setting_changed", setting: "display_mode", value: "dual_window" });
  };
  shell.keyDown("ArrowRight");
  assert.equal(shell.settings().display_mode, "split_screen");
  view.popup = new FakePopup();
  shell.keyDown("ArrowRight");
  assert.equal(shell.settings().display_mode, "dual_window");
});

test("Dual Window is refused without WebGPU", async () => {
  const { view, session, shell, start } = mountShell(cached);
  session.gpu = async () => JSON.stringify({ backend: "Gl", adapter: "llvmpipe" });
  await start();
  view.popup = new FakePopup();
  assert.equal(shell.setSetting("display_mode", "dual_window"), false);
  view.frame(16);
  assert.deepEqual(session.secondary, []);
});

test("closing the popup or leaving the mode detaches the bottom screen", async () => {
  const closed = await dual();
  closed.popup.closed = true;
  closed.view.frame(32);
  assert.equal(closed.shell.settings().display_mode, "adaptive");
  assert.equal(closed.session.secondary.at(-1), null);
  const left = await dual();
  assert.equal(left.shell.setSetting("display_mode", "classic_ds"), true);
  assert.equal(left.popup.closed, true);
  assert.equal(left.shell.settings().display_mode, "classic_ds");
});

test("an unknown display mode leaves the popup open", async () => {
  const { session, popup, shell } = await dual();
  session.set_display_mode = () => false;
  assert.equal(shell.setSetting("display_mode", "triple"), false);
  assert.equal(popup.closed, false);
});
