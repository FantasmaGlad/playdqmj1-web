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
  const chosen = {
    display_mode: "split_screen", picture_format: "17:9", quality_preset: "classic", render_resolution: "75",
    vsync_mode: "unlocked", frame_limit: "144", master_volume: "35",
  };
  for (const [id, value] of Object.entries(chosen)) assert.equal(session.set_setting(id, value), true);
  for (const [id, value] of [["quality_preset", "cinema"], ["picture_format", "0:1"], ["render_resolution", "80"], ["frame_limit", "29"]]) {
    assert.equal(session.set_setting(id, value), false, `${id}=${value}`);
  }
  assert.deepEqual(validator.parse("settings", session.settings_json()), chosen);
  const next = new PlayDqmj1Session(1);
  next.restore_preferences(session.preferences());
  assert.deepEqual(validator.parse("settings", next.settings_json()), chosen);
});

test("the engine without a display follows the contract", { skip }, async () => {
  const { session, validator } = await openEngine();
  assert.equal(session.tick_frame(16), false);
  const snapshot = validator.parse("debug_snapshot", session.debug_snapshot_json());
  assert.equal(snapshot.rom_region, "unloaded");
  const measures = ["fps_mean", "render_percent", "auto_target_ms", "stable_fps"];
  assert.deepEqual(measures.map((name) => snapshot[name]), [null, null, null, null]);
  assert.deepEqual(measures.filter((name) => !snapshot.unavailable.some(({ field }) => field === name)), []);
  assert.deepEqual(validator.parse("ui_event", session.key_down("KeyO", false, true, false)), { event: "open_rom" });
  assert.equal(session.key_down("Enter", false, false, false), undefined);
  session.key_down("Escape", false, false, false);
  assert.equal(session.is_menu_open(), true);
});

test("both Enter keys choose the same entries of the menu", { skip }, async () => {
  for (const code of ["Enter", "NumpadEnter"]) {
    const { session, validator } = await openEngine();
    session.key_down("Escape", false, false, false);
    const events = Array.from({ length: 10 }, () => {
      session.key_down("ArrowDown", false, false, false);
      return session.key_down(code, false, false, false);
    });
    const opened = events.filter((json) => json !== undefined && validator.parse("ui_event", json).event === "open_rom");
    assert.notEqual(opened.length, 0, code);
  }
});

test("Shift moves the frame limit by one image where the arrow alone takes the next listed one", { skip }, async () => {
  for (const [shift, expected] of [[false, "75"], [true, "61"]]) {
    const { session, validator } = await openEngine();
    session.set_setting("frame_limit", "60");
    session.key_down("Escape", false, false, false);
    for (let row = 0; row < 5; row += 1) session.key_down("ArrowDown", false, false, false);
    const event = validator.parse("ui_event", session.key_down("ArrowRight", false, false, shift));
    assert.deepEqual(event, { event: "setting_changed", setting: "frame_limit", value: expected });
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
