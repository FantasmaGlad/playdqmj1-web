import assert from "node:assert/strict";
import test from "node:test";

import { RomClient } from "../build/js/shell/rom-client.js";
import { RomLoader } from "../build/js/shell/rom-loader.js";
import { romStatus } from "../build/js/shell/rom-status.js";
import { Shell } from "../build/js/shell/shell.js";
import { StatusView } from "../build/js/shell/status-view.js";
import { FakeElement, FakeWindow, statusDom } from "./fakes/dom.mjs";
import { FakePort } from "./fakes/port.mjs";
import { FakeSession } from "./fakes/session.mjs";

function mount(answer) {
  const view = new FakeWindow();
  const session = new FakeSession();
  const dom = statusDom();
  const status = new StatusView(dom, view);
  const validator = { parse: (_definition, json) => JSON.parse(json) };
  const loader = new RomLoader(new RomClient(() => new FakePort(answer)), validator, view.navigator.storage, romStatus(status, () => {}));
  const shell = new Shell({ session, canvas: new FakeElement(), status, loader, validator, worklet: null, workletUrl: "" }, view);
  const start = async () => {
    const restored = loader.restore();
    await shell.start();
    await restored;
  };
  return { view, session, dom, shell, start };
}

const empty = ({ id }) => ({ id, kind: "empty" });
const cached = ({ id, kind }) => (kind === "open_cached"
  ? { id, kind: "rom", bytes: new Uint8Array([1]).buffer, name: "copy" }
  : { id, kind: "digest", sha256: "ab", storageError: null });

test("a GPU failure stays visible with its cause, with or without a stored ROM", async () => {
  for (const answer of [empty, cached]) {
    const { view, session, dom, start } = mount(answer);
    session.gpu = async () => { throw new Error("no adapter"); };
    await start();
    view.frame(16);
    assert.equal(dom.panel.hidden, false);
    assert.equal(dom.error.hidden, false);
    assert.equal(dom.error.textContent, "GPU unavailable: no adapter");
    assert.equal(dom.reload.hidden, false);
  }
});

test("the panel leaves only when the ROM is displayed", async () => {
  const { view, dom, start } = mount(cached);
  await start();
  assert.equal(dom.panel.hidden, false);
  view.frame(16);
  assert.equal(dom.panel.hidden, true);
  assert.equal(dom.error.hidden, true);
});

test("an unreadable stored ROM keeps its cause beside the prompt", async () => {
  const { dom, start } = mount(({ id }) => ({ id, kind: "error", stage: "storage", detail: "NotReadableError: disk" }));
  await start();
  assert.match(dom.error.textContent, /could not be read.*NotReadableError: disk/);
  assert.match(dom.status.textContent, /^Open a Dragon Quest/);
});

test("an engine stop is permanent and offers a reload", async () => {
  const { view, session, dom, start } = mount(cached);
  await start();
  view.frame(16);
  session.tick_frame = () => { throw new Error("unreachable"); };
  view.frame(32);
  view.elapse();
  assert.equal(dom.panel.hidden, false);
  assert.equal(dom.error.textContent, "Engine stopped: unreachable");
  assert.equal(dom.reload.hidden, false);
  dom.reload.click();
  assert.equal(view.reloads, 1);
});

test("a refused file leaves the running game in place and a valid one clears the error", async () => {
  let bytes = [0];
  const { view, dom, shell, start } = mount((request) => (request.kind === "open_file"
    ? { id: request.id, kind: "rom", bytes: new Uint8Array(bytes).buffer, name: null }
    : cached(request)));
  await start();
  view.frame(16);
  assert.equal(await shell.loadRom(new Blob([])), false);
  assert.equal(dom.panel.hidden, true);
  assert.equal(dom.notice.hidden, false);
  assert.match(dom.notice.textContent, /refused the selected file/);
  assert.match(dom.error.textContent, /header crc/);
  bytes = [1];
  assert.equal(await shell.loadRom(new Blob([])), true);
  assert.equal(dom.error.textContent, "");
});
