import assert from "node:assert/strict";
import test from "node:test";

import { DualWindow } from "../build/js/shell/dual-window.js";
import { FakePopup, FakeResizeObserver } from "./fakes/dom.mjs";
import { cached, mountShell } from "./fakes/shell.mjs";
import { said as english, shell as text } from "./fakes/text.mjs";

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
  popup.press("KeyC");
  return keys;
}

test("reloading the popup attaches its new canvas", async () => {
  const { view, session, popup } = await dual();
  const first = popup.page.canvas;
  popup.reload();
  popup.page.document.readyState = "loading";
  view.frame(32);
  assert.deepEqual(session.secondary, [first, null]);
  popup.page.document.readyState = "complete";
  view.frame(48);
  view.frame(64);
  assert.deepEqual(session.secondary, [first, null, popup.page.canvas]);
  assert.deepEqual(forward(session, popup), ["KeyC"]);
});

test("the game keeps running while the popup is unreachable and takes it back once readable", async () => {
  const { view, session, dom, shell, popup } = await dual();
  const first = popup.page.canvas;
  popup.foreign = true;
  for (const now of [32, 48]) view.frame(now);
  assert.deepEqual(session.secondary, [first, null]);
  assert.equal(session.frames.length, 3);
  assert.equal(dom.error.textContent, "");
  assert.equal(dom.panel.hidden, true);
  assert.equal(shell.settings().display_mode, "dual_window");
  popup.reload();
  popup.foreign = false;
  view.frame(64);
  assert.deepEqual(session.secondary, [first, null, popup.page.canvas]);
  assert.deepEqual(forward(session, popup), ["KeyC"]);
});

test("a popup cut off by the browser returns the game to one window for the next visits", async () => {
  const { view, session, dom, shell, storage, popup } = await dual();
  popup.foreign = true;
  view.frame(32);
  popup.closed = true;
  view.frame(48);
  view.frame(64);
  assert.equal(shell.settings().display_mode, "adaptive");
  assert.match(storage.settings, /^display_mode=adaptive$/m);
  assert.equal(session.frames.length, 4);
  assert.equal(dom.error.textContent, "");
});

test("the second window names itself and its screen in the language of the game", async () => {
  const { popup } = await dual();
  const { document, canvas } = popup.page;
  assert.deepEqual([document.documentElement.lang, document.title, canvas.ariaLabel], ["fr", "PlayDQMJ1 bottom screen", "Bottom screen"]);
});

test("Dual Window without a graphics processor says so", async () => {
  const { session, dom, shell, start } = mountShell(cached);
  session.gpu = async () => { throw new Error("no adapter"); };
  await start();
  assert.equal(shell.setSetting("display_mode", "dual_window"), false);
  assert.match(dom.error.textContent, /no GPU is available/);
});

test("the canvas has its real size when the engine receives it", async () => {
  const { session } = await dual();
  assert.deepEqual(session.secondarySize, [10, 10]);
});

test("a bottom screen the engine refuses closes the popup and names its cause", async () => {
  const mounted = mountShell(cached);
  await mounted.start();
  const popup = mounted.view.popup = new FakePopup();
  mounted.session.attach_secondary_canvas = () => { throw new Error("no surface"); };
  mounted.shell.setSetting("display_mode", "dual_window");
  mounted.view.frame(16);
  assert.equal(popup.closed, true);
  assert.equal(mounted.shell.settings().display_mode, "adaptive");
  assert.equal(mounted.dom.error.textContent, "Dual Window surface failed: no surface");
  assert.equal(mounted.shell.setSetting("display_mode", "cinema"), false);
  assert.equal(mounted.dom.error.textContent, "Dual Window surface failed: no surface");
  mounted.shell.setSetting("display_mode", "classic_ds");
  assert.equal(mounted.dom.error.textContent, "");
});

test("a bottom screen that cannot be attached is closed before its owner hears of it", () => {
  const popup = new FakePopup();
  const surface = { attach_secondary_canvas: () => { throw new Error("no surface"); }, detach_secondary_canvas: () => {} };
  const heard = [];
  const watched = FakeResizeObserver.active.size;
  const opener = { open: () => popup.window, document: { documentElement: { lang: "en" } } };
  const dual = new DualWindow(surface, opener, {
    attached: () => heard.push("attached"),
    closed: () => heard.push(`closed ${popup.closed}`),
    failed: (message, cause) => heard.push(english(message, cause)),
  }, text);
  assert.equal(dual.open(), true);
  dual.frame();
  dual.frame();
  assert.deepEqual(heard, ["closed true", "Dual Window surface failed: no surface"]);
  assert.equal(FakeResizeObserver.active.size, watched);
});

test("a bottom screen that leaves is no longer measured", async () => {
  const { view, popup } = await dual();
  const watched = FakeResizeObserver.active.size;
  popup.closed = true;
  view.frame(32);
  assert.equal(FakeResizeObserver.active.size, watched - 1);
});

test("choosing Dual Window again brings its popup to the front", async () => {
  const { shell, popup } = await dual();
  assert.equal(popup.focused, false);
  assert.equal(shell.setSetting("display_mode", "dual_window"), true);
  assert.equal(popup.focused, true);
});

test("a popup that the player just closed is opened again, not brought to the front", async () => {
  const { view, shell, popup } = await dual();
  popup.closed = true;
  view.popup = new FakePopup();
  assert.equal(shell.setSetting("display_mode", "dual_window"), true);
  assert.deepEqual([popup.focused, view.opened], [false, 2]);
});

test("the engine hears that either window lost the focus", async () => {
  const { view, session, popup } = await dual();
  let lost = 0;
  session.focus_lost = () => { lost += 1; };
  view.dispatchEvent(new Event("blur"));
  popup.page.dispatchEvent(new Event("blur"));
  assert.equal(lost, 2);
});

test("a popup that shows another page of the site waits for the bottom screen", async () => {
  const { view, session, shell, popup } = await dual();
  const first = popup.page.canvas;
  popup.reload();
  popup.page.location.pathname = "/status";
  popup.page.document.getElementById = () => null;
  view.frame(32);
  view.frame(48);
  assert.deepEqual(session.secondary, [first, null]);
  assert.equal(popup.closed, false);
  assert.equal(shell.settings().display_mode, "dual_window");
});

test("a blocked popup refuses the setting and keeps the current mode", async () => {
  const { view, session, dom, shell, start } = mountShell(cached);
  await start();
  shell.setSetting("display_mode", "split_screen");
  assert.equal(shell.setSetting("display_mode", "dual_window"), false);
  assert.equal(shell.settings().display_mode, "split_screen");
  assert.match(dom.error.textContent, /pop-ups/);
  assert.match(dom.status.textContent, /^Indexing/);
  session.key_down = () => {
    session.set_setting("display_mode", "dual_window");
    return JSON.stringify({ event: "setting_changed", setting: "display_mode", value: "dual_window" });
  };
  shell.keyDown("ArrowRight", false, false);
  assert.equal(shell.settings().display_mode, "split_screen");
  view.popup = new FakePopup();
  shell.keyDown("ArrowRight", false, false);
  assert.equal(shell.settings().display_mode, "dual_window");
});

test("Dual Window is refused without WebGPU", async () => {
  const { view, session, shell, start } = mountShell(cached);
  session.gpu = async () => JSON.stringify({ backend: "webgl2", adapter: "llvmpipe" });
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
  session.set_setting = () => false;
  assert.equal(shell.setSetting("display_mode", "triple"), false);
  assert.equal(popup.closed, false);
});
