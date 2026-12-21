import assert from "node:assert/strict";
import test from "node:test";

import { formatRightColumn } from "../dist/js/shell/debug-f3.js";
import { ShellPacing, isFramePacing, pacingButtonLabel } from "../dist/js/shell/pacing.js";
import {
  attachRomDigest,
  errorText,
  loadRomFile,
  loadRomIntoSession,
  readRomFile,
  toHex,
} from "../dist/js/shell/rom.js";

function fakeScheduler() {
  return {
    cap: false,
    setCap30Fps(enabled) {
      this.cap = enabled;
    },
  };
}

function fakeVsyncSession() {
  return {
    calls: [],
    set_vsync(unlocked) {
      this.calls.push(unlocked);
      return true;
    },
  };
}

function snapshot(vsyncMode) {
  return {
    gpu_backend: "WebGPU",
    gpu_adapter: "",
    width: 1,
    height: 1,
    dpi_scale: 1,
    display_mode: "Adaptive",
    quality_preset: "Ultra",
    vsync_mode: vsyncMode,
    heap_mib: 0,
    opfs_cached_assets: 0,
    net_rtt_ms: null,
    league: "Solo",
    target: "wasm32",
  };
}

test("30 FPS DS pacing caps the scheduler without touching the present mode", () => {
  const scheduler = fakeScheduler();
  const session = fakeVsyncSession();
  const pacing = new ShellPacing(scheduler, () => session);
  assert.equal(pacing.toggle(), "ds30");
  assert.equal(scheduler.cap, true);
  assert.deepEqual(session.calls, []);
  assert.equal(pacing.setFramePacing("display"), "display");
  assert.equal(scheduler.cap, false);
  assert.deepEqual(session.calls, []);
});

test("unlocking vsync changes the present mode without capping the frame rate", () => {
  const scheduler = fakeScheduler();
  const session = fakeVsyncSession();
  const pacing = new ShellPacing(scheduler, () => session);
  assert.equal(pacing.setVsyncUnlocked(true), true);
  assert.equal(scheduler.cap, false);
  assert.equal(pacing.current(), "display");
  assert.deepEqual(session.calls, [true]);
});

test("F3 sync label reports pacing and vsync separately", () => {
  const displayUnlocked = formatRightColumn(snapshot("VSync Off"), "display");
  assert.ok(displayUnlocked.includes("Sync: display Hz | VSync Off"), displayUnlocked);
  assert.equal(displayUnlocked.includes("30 FPS"), false);
  const dsAuto = formatRightColumn(snapshot("VSync Auto"), "ds30");
  assert.ok(dsAuto.includes("Sync: 30 FPS DS | VSync Auto"), dsAuto);
});

test("frame pacing names are validated at the bridge boundary", () => {
  assert.equal(isFramePacing("ds30"), true);
  assert.equal(isFramePacing("display"), true);
  for (const bad of ["30", "", null, undefined, 30, {}]) {
    assert.equal(isFramePacing(bad), false);
  }
  assert.equal(pacingButtonLabel("ds30"), "Pacing: 30 FPS DS");
});

test("a rejected ROM is reported instead of throwing", () => {
  const session = {
    load_rom() {
      throw "nds error: header checksum mismatch";
    },
  };
  assert.deepEqual(loadRomIntoSession(session, new Uint8Array(4)), {
    ok: false,
    error: "nds error: header checksum mismatch",
  });
  assert.equal(errorText(new Error("boom")), "boom");
  assert.equal(errorText({}), "unknown error");
});

test("an unreadable ROM file is reported instead of rejecting", async () => {
  const file = {
    arrayBuffer: () => Promise.reject(new DOMException("NotReadableError")),
  };
  const result = await readRomFile(file);
  assert.equal(result.ok, false);
  const reports = [];
  const loads = [];
  const json = await loadRomFile(file, async (bytes) => loads.push(bytes), (msg) => reports.push(msg));
  assert.equal(JSON.parse(json).error, "rom-read-failed");
  assert.deepEqual(loads, []);
  assert.equal(reports.length, 1);
});

test("ROM digest is lowercase hex for the generation it was computed for", async () => {
  assert.equal(toHex(new Uint8Array([0x0a, 0xff, 0x00])), "0aff00");
  const accepted = [];
  let generation = 4;
  const session = {
    rom_generation: () => generation,
    set_rom_sha256(gen, hex) {
      accepted.push([gen, hex]);
      return gen === generation;
    },
  };
  const digest = async () => {
    generation = 5;
    return new Uint8Array(32).fill(0x0b).buffer;
  };
  assert.equal(await attachRomDigest(session, new Uint8Array(1), digest), false);
  assert.deepEqual(accepted, [[4, "0b".repeat(32)]]);
});

test("a failing digest leaves the ROM loaded", async () => {
  const session = {
    rom_generation: () => 1,
    set_rom_sha256: () => true,
  };
  const digest = () => Promise.reject(new Error("unsupported"));
  assert.equal(await attachRomDigest(session, new Uint8Array(1), digest), false);
  const legacy = {
    rom_generation() {
      throw new TypeError("rom_generation is not a function");
    },
    set_rom_sha256: () => true,
  };
  assert.equal(await attachRomDigest(legacy, new Uint8Array(1), async () => new ArrayBuffer(32)), false);
});
