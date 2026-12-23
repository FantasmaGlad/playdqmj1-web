import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { FASTEST_OUTPUT_HZ } from "../build/js/shell/audio-protocol.js";
import { ContractValidator } from "../build/js/shell/contract.js";
import { MAX_ROM_BYTES } from "../build/js/shell/rom-protocol.js";
import { ENGINE_FILES } from "../scripts/engine-modules.mjs";

const dir = process.env.PLAYDQMJ1_WASM_DIR;
const skip = dir ? false : "PLAYDQMJ1_WASM_DIR is not set";
const file = (name) => join(resolve(dir), ENGINE_FILES[name]);

async function openEngine() {
  const { initSync, PlayDqmj1Session } = await import(pathToFileURL(file("playdqmj1-wasm")).href);
  initSync({ module: readFileSync(file("playdqmj1-wasm-binary")) });
  const validator = new ContractValidator(JSON.parse(readFileSync(file("playdqmj1-contract"), "utf8")));
  return { PlayDqmj1Session, validator, session: new PlayDqmj1Session(0) };
}

function sounds(session) {
  const sent = [];
  for (let message = session.next_audio_command(); message; message = session.next_audio_command()) {
    sent.push([message.tag(), [...message.take_payload()]]);
    message.free();
  }
  return sent;
}

test("the page and the engine accept ROM files up to the same size", { skip }, async () => {
  const { PlayDqmj1Session } = await openEngine();
  assert.equal(PlayDqmj1Session.max_rom_bytes(), MAX_ROM_BYTES);
});

test("the synthesizer follows an output up to the rate that the page asks for", { skip }, async () => {
  const { initSync, WorkletPlayer } = await import(pathToFileURL(file("playdqmj1-worklet")).href);
  initSync({ module: readFileSync(file("playdqmj1-worklet-binary")) });
  new WorkletPlayer(FASTEST_OUTPUT_HZ).free();
  assert.throws(() => new WorkletPlayer(FASTEST_OUTPUT_HZ + 1), (reason) => reason === "no sound at 192001 Hz");
});

test("the settings of the engine follow the contract and come back from their stored text", { skip }, async () => {
  const { PlayDqmj1Session, session, validator } = await openEngine();
  const chosen = { display_mode: "split_screen", quality_preset: "classic", vsync_mode: "unlocked", master_volume: "35" };
  for (const [id, value] of Object.entries(chosen)) assert.equal(session.set_setting(id, value), true);
  assert.equal(session.set_setting("quality_preset", "cinema"), false);
  assert.deepEqual(validator.parse("settings", session.settings_json()), chosen);
  const next = new PlayDqmj1Session(1);
  next.restore_preferences(session.preferences());
  assert.deepEqual(validator.parse("settings", next.settings_json()), chosen);
});

test("the engine without a display follows the contract", { skip }, async () => {
  const { session, validator } = await openEngine();
  assert.equal(session.tick_frame(16, 1), false);
  assert.equal(validator.parse("debug_snapshot", session.debug_snapshot_json()).rom_region, "unloaded");
  assert.deepEqual(validator.parse("ui_event", session.key_down("KeyO", false, true)), { event: "open_rom" });
  assert.equal(session.key_down("Enter", false, false), undefined);
  session.key_down("Escape", false, false);
  assert.equal(session.is_menu_open(), true);
});

test("both Enter keys choose the same entries of the menu", { skip }, async () => {
  for (const code of ["Enter", "NumpadEnter"]) {
    const { session, validator } = await openEngine();
    session.key_down("Escape", false, false);
    const events = Array.from({ length: 10 }, () => {
      session.key_down("ArrowDown", false, false);
      return session.key_down(code, false, false);
    });
    const opened = events.filter((json) => json !== undefined && validator.parse("ui_event", json).event === "open_rom");
    assert.notEqual(opened.length, 0, code);
  }
});

test("a new audio output receives the quality and the volume again", { skip }, async () => {
  const { session } = await openEngine();
  assert.equal(session.set_setting("master_volume", "35"), true);
  const first = sounds(session);
  assert.notEqual(first.length, 0);
  assert.deepEqual(sounds(session), []);
  session.replay_audio();
  const again = sounds(session);
  assert.deepEqual(again, [...new Map(first)].sort(([a], [b]) => a - b));
});
