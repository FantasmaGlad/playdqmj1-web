import assert from "node:assert/strict";
import test from "node:test";

import { DsAudioEngine } from "../dist/js/shell/audio.js";
import { formatLeftColumn, formatRightColumn } from "../dist/js/shell/debug-f3.js";

function measured() {
  return {
    version: "0.1.0+abc",
    target: "wasm32",
    rom_region: "Eur",
    rom_sha256_prefix: "9c6295eb",
    rom_files: 3845,
    instance_id: 0,
    frame_index: 42,
    gpu_backend: "BrowserWebGpu",
    gpu_adapter: "",
    fps_instant: 60,
    fps_min: 58.5,
    fps_one_percent_low: 59,
    cpu_ms: 0.8,
    cpu_scope: "tick_frame call",
    gpu_ms: 0.25,
    gpu_timing: "timestamp-query",
    draw_calls: 1,
    triangles: 76,
    gpu_textures: 3,
    gpu_allocated_bytes: 3 * 1024 * 1024,
    model_path: "bd001.nsbmd",
    model_triangles: 76,
    model_textures: 4,
    width: 1280,
    height: 720,
    dpi_scale: 1,
    display_mode: "Adaptive",
    quality_preset: "Ultra",
    vsync_mode: "VSync Auto",
    texture_filter: "linear",
    audio_sseq_id: 33,
    audio_sbnk_id: 0,
    audio_active_channels: 2,
    audio_sample_rate: 48000,
    audio_underruns: 3,
    audio_interpolation: "4-point cubic",
    audio_pan_law: "equal-power",
    audio_modulation: true,
    camera_target: [0, 1, 0],
    wasm_memory_bytes: 32 * 1024 * 1024,
  };
}

function unmeasured() {
  return {
    ...measured(),
    fps_instant: null,
    fps_min: null,
    fps_one_percent_low: null,
    gpu_ms: null,
    gpu_timing: "unsupported by adapter",
    draw_calls: null,
    triangles: null,
    gpu_textures: null,
    gpu_allocated_bytes: null,
    width: null,
    height: null,
    dpi_scale: null,
    audio_underruns: null,
    camera_target: null,
    wasm_memory_bytes: null,
  };
}

test("measured values are printed with their units", () => {
  const text = `${formatLeftColumn(measured())}\n${formatRightColumn(measured(), "display")}`;
  for (const expected of [
    "GPU 0.25 ms (timestamp-query)",
    "Draw: 1 calls | 76 tris",
    "GPU memory: 3 textures | 3.00 MiB allocated by engine",
    "underruns 3",
    "WASM memory: 32.0 MiB",
    "tex linear | audio 4-point cubic, pan equal-power, LFO on",
  ]) {
    assert.ok(text.includes(expected), `${expected} missing from:\n${text}`);
  }
});

test("missing measurements print n/a with their cause and never a number", () => {
  const text = `${formatLeftColumn(unmeasured())}\n${formatRightColumn(unmeasured(), "display")}`;
  for (const expected of [
    "FPS: n/a (no frame yet)",
    "GPU n/a (unsupported by adapter)",
    "Draw: n/a (no frame presented)",
    "GPU memory: n/a (no gpu surface)",
    "underruns n/a (audio off)",
    "Display: n/a (no gpu surface)",
    "WASM memory: n/a",
    "Battle, network, replay: n/a (not implemented in this client)",
  ]) {
    assert.ok(text.includes(expected), `${expected} missing from:\n${text}`);
  }
  assert.ok(!text.includes("NaN"));
  assert.ok(!text.includes("null"));
  for (const removed of ["Heap", "OPFS assets", "League", "Net:"]) {
    assert.ok(!text.includes(removed), `${removed} has no producer`);
  }
});

test("worklet underrun counts reach the session and are cleared when audio stops", async () => {
  class Port {
    constructor() {
      this.onmessage = null;
    }
    postMessage() {}
  }
  class Ctx {
    constructor() {
      this.state = "suspended";
      this.destination = {};
      this.audioWorklet = { addModule: async () => {} };
    }
    async resume() {
      this.state = "running";
    }
    async suspend() {
      this.state = "suspended";
    }
    async close() {}
  }
  let node = null;
  globalThis.AudioContext = Ctx;
  globalThis.AudioWorkletNode = class {
    constructor() {
      this.port = new Port();
      node = this;
    }
    connect() {}
  };
  const reports = [];
  const session = {
    render_audio_block: (frames) => new Float32Array(frames * 2),
    report_audio_underruns: (count) => reports.push(count),
    clear_audio_output: () => reports.push("cleared"),
  };
  const engine = new DsAudioEngine(
    () => {},
    () => {},
  );
  engine.toggle(session);
  await new Promise((resolve) => setTimeout(resolve, 0));
  node.port.onmessage({ data: { type: "need", frames: 512, underruns: 4 } });
  node.port.onmessage({ data: { type: "need", frames: 512, underruns: -1 } });
  engine.toggle(session);
  assert.deepEqual(reports, [4, "cleared"]);
});
