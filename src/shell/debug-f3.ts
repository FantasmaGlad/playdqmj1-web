import { type FramePacingName, pacingSyncLabel } from "./pacing.js";
import type { DebugSnapshot } from "./types.js";

const MIB = 1024 * 1024;

function measured(value: number | null, digits: number, cause: string): string {
  return value === null ? `n/a (${cause})` : value.toFixed(digits);
}

function fpsLine(snap: DebugSnapshot): string {
  const { fps_instant: now, fps_min: min, fps_one_percent_low: low } = snap;
  if (now === null || min === null || low === null) {
    return "FPS: n/a (no frame yet)";
  }
  return `FPS: ${now.toFixed(1)} (min ${min.toFixed(1)} | 1% low ${low.toFixed(1)})`;
}

function timingLine(snap: DebugSnapshot): string {
  const gpu =
    snap.gpu_ms === null
      ? `GPU n/a (${snap.gpu_timing})`
      : `GPU ${snap.gpu_ms.toFixed(2)} ms (${snap.gpu_timing})`;
  return `Frame: CPU ${snap.cpu_ms.toFixed(2)} ms (${snap.cpu_scope}) | ${gpu}`;
}

function drawLines(snap: DebugSnapshot): string[] {
  const draw =
    snap.draw_calls === null || snap.triangles === null
      ? "Draw: n/a (no frame presented)"
      : `Draw: ${snap.draw_calls} calls | ${snap.triangles} tris`;
  const memory =
    snap.gpu_textures === null || snap.gpu_allocated_bytes === null
      ? "GPU memory: n/a (no gpu surface)"
      : `GPU memory: ${snap.gpu_textures} textures | ${(snap.gpu_allocated_bytes / MIB).toFixed(2)} MiB allocated by engine`;
  return [draw, memory];
}

function audioLine(snap: DebugSnapshot): string {
  const sseq = snap.audio_sseq_id ?? "none";
  const sbnk = snap.audio_sbnk_id ?? "none";
  const underruns = measured(snap.audio_underruns, 0, "audio off");
  return `Audio: SSEQ ${sseq} | SBNK ${sbnk} | ${snap.audio_active_channels}/16 ch @ ${snap.audio_sample_rate} Hz | underruns ${underruns}`;
}

export function formatLeftColumn(snap: DebugSnapshot): string {
  return [
    `${snap.version} (${snap.target})`,
    `ROM: ${snap.rom_region} [${snap.rom_sha256_prefix}] | ${snap.rom_files} files`,
    `Instance: ${snap.instance_id} | Frame: ${snap.frame_index}`,
    fpsLine(snap),
    timingLine(snap),
    ...drawLines(snap),
    `Model: ${snap.model_path || "none"} | ${snap.model_triangles} tris | ${snap.model_textures} textures decoded`,
    audioLine(snap),
  ].join("\n");
}

function displayLine(snap: DebugSnapshot): string {
  const { width, height, dpi_scale: dpi } = snap;
  if (width === null || height === null || dpi === null) {
    return `Display: n/a (no gpu surface) (${snap.display_mode})`;
  }
  return `Display: ${width}x${height} @ ${dpi.toFixed(2)}x (${snap.display_mode})`;
}

function qualityLine(snap: DebugSnapshot): string {
  const lfo = snap.audio_modulation ? "on" : "off";
  return `Quality: ${snap.quality_preset} = tex ${snap.texture_filter} | audio ${snap.audio_interpolation}, pan ${snap.audio_pan_law}, LFO ${lfo}`;
}

export function formatRightColumn(snap: DebugSnapshot, pacing: FramePacingName): string {
  const memory =
    snap.wasm_memory_bytes === null ? "n/a" : `${(snap.wasm_memory_bytes / MIB).toFixed(1)} MiB`;
  return [
    `GPU: ${snap.gpu_backend}`,
    `Adapter: ${snap.gpu_adapter || "not reported by browser"}`,
    displayLine(snap),
    qualityLine(snap),
    `Sync: ${pacingSyncLabel(snap, pacing)}`,
    `WASM memory: ${memory}`,
    "Battle, network, replay: n/a (not implemented in this client)",
    "Keys: F3 toggle | F3+P/G/B/R/D | F3+C copy JSON",
  ].join("\n");
}

export function renderF3Overlay(
  container: HTMLElement,
  snap: DebugSnapshot,
  visible: boolean,
  pacing: FramePacingName,
): void {
  container.hidden = !visible;
  if (!visible) {
    container.replaceChildren();
    return;
  }
  container.replaceChildren();
  const left = document.createElement("pre");
  left.className = "f3-column";
  left.textContent = formatLeftColumn(snap);

  const right = document.createElement("pre");
  right.className = "f3-column";
  right.textContent = formatRightColumn(snap, pacing);

  container.append(left, right);
}

export function bindF3Shortcuts(onCombo: (combo: string) => void): () => void {
  let f3Held = false;
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) {
      return;
    }
    if (event.key === "F3") {
      event.preventDefault();
      f3Held = true;
      onCombo("F3");
      return;
    }
    if (f3Held) {
      const upper = event.key.toUpperCase();
      if (["P", "G", "B", "R", "C", "D"].includes(upper)) {
        event.preventDefault();
        onCombo(`F3+${upper}`);
      }
    }
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === "F3") {
      f3Held = false;
    }
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
  };
}
