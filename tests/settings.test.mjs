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
  denied.follow("quality_preset=high\n");
  denied.follow("quality_preset=high\n");
  assert.deepEqual(said, ["Stored settings ignored: SecurityError: denied", "Settings not stored: SecurityError: denied"]);
});

test("a change leaves what another tab stored", async () => {
  const { shell, start, storage } = mountShell(cached);
  await start();
  storage.settings = "quality_preset=high\nmaster_volume=0\nunknown=1\n";
  assert.equal(shell.setSetting("master_volume", "50"), true);
  assert.equal(storage.settings, "display_mode=adaptive\nquality_preset=high\nvsync_mode=auto\nmaster_volume=50\n");
});

test("a value that the engine takes back by itself is stored without the others", async () => {
  const { view, session, shell, start, storage } = mountShell(cached);
  await start();
  view.frame(16);
  assert.equal(storage.settings, null);
  shell.setSetting("quality_preset", "classic");
  storage.settings = storage.settings.replace("master_volume=100", "master_volume=0");
  session.tick_frame = () => session.set_setting("quality_preset", "high");
  view.frame(32);
  assert.equal(storage.settings, "display_mode=adaptive\nquality_preset=high\nvsync_mode=auto\nmaster_volume=0\n");
});

test("a choice equal to the value in use replaces another one that was stored", async () => {
  const { canvas, view, shell, start, storage } = mountShell(cached, DUAL);
  await start();
  canvas.dispatchEvent(new Event("pointerup"));
  view.frame(16);
  assert.match(storage.settings, /^display_mode=dual_window$/m);
  assert.equal(shell.setSetting("display_mode", "adaptive"), true);
  assert.match(storage.settings, /^display_mode=adaptive$/m);
});

test("stored text that the engine would refuse for its size is replaced", async () => {
  const { session, shell, start, storage } = mountShell(cached);
  await start();
  storage.settings = `quality_preset=${"x".repeat(4 << 10)}\n`;
  assert.equal(shell.setSetting("master_volume", "50"), true);
  assert.equal(storage.settings, session.preferences());
});

test("a stored Dual Window opens at the first gesture on the screen, once", async () => {
  const { view, canvas, shell, start, dom } = mountShell(cached, DUAL);
  await start();
  view.frame(16);
  assert.equal(shell.settings().display_mode, "dual_window");
  assert.equal(dom.error.textContent, "");
  const popup = view.popup = new FakePopup();
  view.dispatchEvent(new Event("pointerup"));
  assert.equal(view.opened, 0);
  canvas.dispatchEvent(new Event("pointerup"));
  view.frame(32);
  canvas.dispatchEvent(new Event("pointerup"));
  assert.equal(view.opened, 1);
  assert.deepEqual([popup.focused, shell.settings().display_mode], [false, "dual_window"]);
});

test("a stored Dual Window that the browser blocks is explained once and stays stored", async () => {
  const { view, canvas, session, shell, start, storage, dom } = mountShell(cached, DUAL);
  await start();
  view.frame(16);
  canvas.dispatchEvent(new Event("pointerup"));
  assert.match(dom.notice.textContent, /pop-ups/);
  assert.equal(shell.settings().display_mode, "adaptive");
  assert.equal(storage.settings, DUAL);
  shell.setSetting("master_volume", "50");
  session.key_down = () => {
    session.set_setting("display_mode", "dual_window");
    return JSON.stringify({ event: "setting_changed", setting: "display_mode", value: "dual_window" });
  };
  shell.keyDown("ArrowRight", false, false);
  assert.equal(shell.settings().display_mode, "adaptive");
  assert.match(storage.settings, /^display_mode=dual_window$/m);
  assert.match(storage.settings, /^master_volume=50$/m);
  view.popup = new FakePopup();
  canvas.dispatchEvent(new Event("pointerup"));
  assert.equal(shell.settings().display_mode, "adaptive");
});

test("a gesture that cannot open a window leaves the stored Dual Window to the next one", async () => {
  const { view, canvas, shell, start, dom } = mountShell(cached, DUAL);
  await start();
  view.frame(16);
  view.navigator.userActivation.isActive = false;
  view.dispatchEvent(Object.assign(new Event("keydown"), { code: "Escape" }));
  canvas.dispatchEvent(new Event("pointerup"));
  assert.deepEqual([view.opened, shell.settings().display_mode], [0, "dual_window"]);
  assert.doesNotMatch(dom.error.textContent, /pop-ups/);
  view.navigator.userActivation.isActive = true;
  view.popup = new FakePopup();
  canvas.dispatchEvent(new Event("pointerup"));
  assert.equal(view.opened, 1);
});

test("a stopped engine opens no window", async () => {
  const { view, canvas, session, start } = mountShell(cached, DUAL);
  await start();
  session.tick_frame = () => { throw new Error("unreachable"); };
  view.frame(16);
  canvas.dispatchEvent(new Event("pointerup"));
  assert.equal(view.opened, 0);
});

test("a key reaches the engine with all that was held or repeated", async () => {
  const { view, session, start } = mountShell(cached);
  await start();
  const pressed = [];
  session.key_down = (...press) => { pressed.push(press); };
  const press = (code, more) => view.dispatchEvent(Object.assign(new Event("keydown"), { code, repeat: false, ctrlKey: false, metaKey: false, shiftKey: false, ...more }));
  press("ArrowRight", { shiftKey: true });
  press("ArrowRight", { repeat: true });
  press("KeyO", { ctrlKey: true });
  assert.deepEqual(pressed, [
    ["ArrowRight", false, false, true],
    ["ArrowRight", true, false, false],
    ["KeyO", false, true, false],
  ]);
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
