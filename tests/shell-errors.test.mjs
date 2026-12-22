import assert from "node:assert/strict";
import test from "node:test";

import { cached, empty, mountShell } from "./fakes/shell.mjs";

test("a GPU failure stays visible with its cause, with or without a stored ROM", async () => {
  for (const answer of [empty, cached]) {
    const { view, session, dom, start } = mountShell(answer);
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
  const { view, dom, start } = mountShell(cached);
  await start();
  assert.equal(dom.panel.hidden, false);
  view.frame(16);
  assert.equal(dom.panel.hidden, true);
  assert.equal(dom.error.hidden, true);
});

test("an unreadable stored ROM keeps its cause beside the prompt", async () => {
  const { dom, start } = mountShell(({ id }) => ({ id, kind: "error", stage: "storage", detail: "NotReadableError: disk" }));
  await start();
  assert.match(dom.error.textContent, /could not be read.*NotReadableError: disk/);
  assert.match(dom.status.textContent, /^Open a Dragon Quest/);
});

test("an engine stop is permanent and offers a reload", async () => {
  const { view, session, dom, start } = mountShell(cached);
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
  const { view, dom, shell, start } = mountShell((request) => (request.kind === "open_file"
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
