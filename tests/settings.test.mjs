import assert from "node:assert/strict";
import test from "node:test";

import { SettingsStore } from "../build/js/shell/settings-store.js";
import { FakePopup } from "./fakes/dom.mjs";
import { cached, mountShell } from "./fakes/shell.mjs";

const stored = { display_mode: "split_screen", quality_preset: "classic", vsync_mode: "unlocked" };

test("accepted settings are stored and applied at the next visit", async () => {
  const first = mountShell(cached);
  await first.start();
  assert.equal(first.storage.document, null);
  for (const [id, value] of Object.entries(stored)) assert.equal(first.shell.setSetting(id, value), true);
  assert.deepEqual(first.storage.document, stored);
  const next = mountShell(cached, first.storage.document);
  let duringProbe;
  next.session.gpu = async () => { duringProbe = { ...next.session.settings }; return JSON.stringify({ backend: "Gl", adapter: "" }); };
  await next.start();
  assert.deepEqual(next.shell.settings(), stored);
  assert.equal(duringProbe.vsync_mode, "unlocked");
});

test("a setting the engine refuses is not stored", async () => {
  const { shell, start, storage } = mountShell(cached);
  await start();
  assert.equal(shell.setSetting("quality_preset", "cinema"), false);
  assert.equal(storage.document, null);
});

test("a change made in the engine menu is stored", async () => {
  const { session, shell, start, storage } = mountShell(cached);
  await start();
  session.key_down = () => {
    session.set_quality("high");
    return JSON.stringify({ event: "setting_changed", setting: "quality_preset", value: "high" });
  };
  shell.keyDown("ArrowRight");
  assert.equal(storage.document.quality_preset, "high");
});

test("unknown settings and values are ignored and logged one by one", async () => {
  const { shell, start, log } = mountShell(cached, { ...stored, quality_preset: "cinema", volume: 3 });
  await start();
  assert.deepEqual(shell.settings(), { ...stored, quality_preset: "ultra" });
  assert.equal(log.length, 2);
  assert.match(log[0], /quality_preset: value "cinema" not in enum/);
  assert.match(log[1], /unknown setting volume/);
});

test("an unreadable document or storage never stops the page", async () => {
  for (const document of ["{", "null", "[1]"]) {
    const { shell, start, log } = mountShell(cached, document);
    await start();
    assert.equal(shell.settings().display_mode, "adaptive");
    assert.equal(log.length, 1);
  }
  const said = [];
  const denied = new SettingsStore(() => { throw new DOMException("denied", "SecurityError"); }, null, (message) => said.push(message));
  assert.deepEqual(denied.read(), {});
  denied.write(stored);
  assert.deepEqual(said, ["Stored settings ignored: SecurityError: denied", "Settings not stored: SecurityError: denied"]);
});

test("a blocked Dual Window is not restored and stays stored for the next visit", async () => {
  const document = { ...stored, display_mode: "dual_window" };
  const blocked = mountShell(cached, document);
  await blocked.start();
  assert.equal(blocked.shell.settings().display_mode, "adaptive");
  assert.equal(blocked.storage.document.display_mode, "dual_window");
  const allowed = mountShell(cached, document);
  allowed.view.popup = new FakePopup();
  await allowed.start();
  assert.equal(allowed.shell.settings().display_mode, "dual_window");
});
