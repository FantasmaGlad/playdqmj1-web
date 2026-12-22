import assert from "node:assert/strict";
import test from "node:test";

import { SettingsStore } from "../build/js/shell/settings-store.js";
import { FakePopup } from "./fakes/dom.mjs";
import { cached, mountShell } from "./fakes/shell.mjs";

const chosen = { display_mode: "split_screen", quality_preset: "classic", vsync_mode: "unlocked", master_volume: "50" };
const DUAL = "display_mode=dual_window\nquality_preset=high\n";

test("accepted settings are stored and applied at the next visit, before the display opens", async () => {
  const first = mountShell(cached);
  await first.start();
  assert.equal(first.storage.settings, null);
  for (const [id, value] of Object.entries(chosen)) assert.equal(first.shell.setSetting(id, value), true);
  assert.equal(first.storage.settings, first.session.preferences());
  const next = mountShell(cached, first.storage.settings);
  let duringProbe;
  next.session.gpu = async () => {
    duringProbe = { ...next.session.settings };
    return JSON.stringify({ backend: "webgl2", adapter: "" });
  };
  await next.start();
  assert.deepEqual(next.shell.settings(), chosen);
  assert.deepEqual(duringProbe, chosen);
});

test("a setting the engine refuses is not stored", async () => {
  const { shell, start, storage } = mountShell(cached);
  await start();
  assert.equal(shell.setSetting("quality_preset", "cinema"), false);
  assert.equal(storage.settings, null);
});

test("a change made in the engine menu is stored", async () => {
  const { session, shell, start, storage } = mountShell(cached);
  await start();
  session.key_down = () => {
    session.set_setting("master_volume", "50");
    return JSON.stringify({ event: "setting_changed", setting: "master_volume", value: "50" });
  };
  assert.equal(shell.keyDown("ArrowRight", false, false), true);
  assert.match(storage.settings, /^master_volume=50$/m);
});

test("a storage that the browser denies never stops the page", () => {
  const said = [];
  const denied = new SettingsStore(() => { throw new DOMException("denied", "SecurityError"); }, (message) => said.push(message));
  assert.equal(denied.read(), "");
  denied.write("quality_preset=high\n");
  assert.deepEqual(said, ["Stored settings ignored: SecurityError: denied", "Settings not stored: SecurityError: denied"]);
});

test("a stored Dual Window opens at the first gesture, once", async () => {
  const { view, shell, start, dom } = mountShell(cached, DUAL);
  await start();
  view.frame(16);
  assert.equal(shell.settings().display_mode, "dual_window");
  assert.equal(dom.error.textContent, "");
  const popup = view.popup = new FakePopup();
  view.dispatchEvent(new Event("pointerup"));
  view.frame(32);
  view.dispatchEvent(new Event("pointerup"));
  assert.deepEqual([popup.focused, shell.settings().display_mode], [false, "dual_window"]);
});

test("a stored Dual Window that the browser blocks is explained once and stays stored", async () => {
  const { view, shell, start, storage, dom } = mountShell(cached, DUAL);
  await start();
  view.frame(16);
  view.dispatchEvent(new Event("pointerup"));
  assert.match(dom.notice.textContent, /pop-ups/);
  assert.equal(shell.settings().display_mode, "adaptive");
  assert.equal(storage.settings, DUAL);
  view.popup = new FakePopup();
  view.dispatchEvent(new Event("pointerup"));
  assert.equal(shell.settings().display_mode, "adaptive");
});

test("the engine asks the page for a ROM, and a refused file chooser is explained", async () => {
  const { session, shell, start, chooser, dom, view } = mountShell(cached);
  await start();
  view.frame(16);
  session.key_down = () => JSON.stringify({ event: "open_rom" });
  assert.equal(shell.keyDown("KeyO", false, true), true);
  assert.equal(chooser.opened, 1);
  chooser.refusal = new DOMException("no user activation", "NotAllowedError");
  assert.equal(shell.keyDown("KeyO", false, true), true);
  assert.equal(dom.notice.textContent, "The browser did not open the file chooser. NotAllowedError: no user activation");
});
