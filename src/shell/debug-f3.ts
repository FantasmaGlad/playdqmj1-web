import { type FramePacingName, pacingSyncLabel } from "./pacing.js";
import type { DebugSnapshot } from "./types.js";

export function formatLeftColumn(snap: DebugSnapshot): string {
  return [
    `${snap.version} (${snap.target})`,
    `ROM: ${snap.rom_region} [${snap.rom_sha256_prefix}]`,
    `Instance: ${snap.instance_id} | Tick: ${snap.logic_tick}`,
    `FPS: ${snap.fps_instant.toFixed(1)} (min ${snap.fps_min.toFixed(1)} | 1% ${snap.fps_one_percent_low.toFixed(1)})`,
    `Frame: CPU ${snap.cpu_ms.toFixed(2)} ms | GPU ${snap.gpu_ms.toFixed(2)} ms`,
    `Mesh: ${snap.draw_calls} draws | ${snap.triangles} tris | ${snap.active_textures} tex (${snap.vram_kb} KiB)`,
    `Audio: SSEQ ${snap.audio_sseq_id ?? "none"} | SBNK ${snap.audio_sbnk_id ?? "none"} | ${snap.audio_active_channels}/16 ch @ ${snap.audio_sample_rate} Hz`,
    `Asset: ${snap.map_name || "none"}`,
  ].join("\n");
}

export function formatRightColumn(snap: DebugSnapshot, pacing: FramePacingName): string {
  const syncLabel = pacingSyncLabel(snap, pacing);
  return [
    `GPU: ${snap.gpu_backend}`,
    `Adapter: ${snap.gpu_adapter || "default"}`,
    `Display: ${snap.width}x${snap.height} @ ${snap.dpi_scale.toFixed(2)}x (${snap.display_mode})`,
    `Quality: ${snap.quality_preset} | Sync: ${syncLabel}`,
    `Heap: ${snap.heap_mib.toFixed(1)} MiB | OPFS assets: ${snap.opfs_cached_assets}`,
    `Net: ${snap.net_rtt_ms === null ? "offline" : `${snap.net_rtt_ms} ms`} | League: ${snap.league}`,
    `Keys: F3 toggle | F3+P/G/B/R/D | F3+C copy JSON`,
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
