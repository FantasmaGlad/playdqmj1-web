import { DsAudioEngine } from "./audio.js";
import { createBridge } from "./bridge.js";
import { bindF3Shortcuts, renderF3Overlay } from "./debug-f3.js";
import {
  populateSelect,
  queryShellDom,
  renderPacingButton,
  type ShellActions,
  wireDomEvents,
} from "./dom.js";
import { FrameScheduler } from "./loop.js";
import { OpfsCache } from "./opfs.js";
import { type FramePacingName, ShellPacing } from "./pacing.js";
import { attachRomDigest, loadRomFile, loadRomIntoSession } from "./rom.js";
import type {
  DebugSnapshot,
  DisplayModeName,
  QualityPresetName,
  WasmModuleExports,
  WasmSession,
} from "./types.js";
import { applyViewportLayout, detectGpuCapabilities } from "./viewport.js";

async function loadWasmModule(): Promise<WasmModuleExports | null> {
  try {
    const wasmPath = "/wasm/playdqmj1_wasm.js";
    const mod = (await import(wasmPath)) as WasmModuleExports;
    await mod.default();
    return mod;
  } catch {
    return null;
  }
}

function collectModelNames(session: WasmSession): string[] {
  const names: string[] = [];
  for (let i = 0; i < session.model_count(); i += 1) {
    const name = session.model_name(i);
    if (name !== undefined) {
      names.push(name);
    }
  }
  return names;
}

function collectSequenceNames(session: WasmSession): string[] {
  const names: string[] = [];
  for (let i = 0; i < session.sequence_count(); i += 1) {
    const name = session.sequence_name(i);
    if (name !== undefined) {
      names.push(name);
    }
  }
  return names;
}

async function boot(): Promise<void> {
  const dom = queryShellDom();
  const gpu = detectGpuCapabilities();
  const opfs = new OpfsCache();
  const audio = new DsAudioEngine();
  const syncChannel =
    typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("dual-screen-sync") : null;
  let session: WasmSession | null = null;
  let currentMode: DisplayModeName = "adaptive";
  let lastCpuMs = 0;
  let lastOverlayMs = 0;
  let secondaryAttached = false;

  const syncLayout = (): void => {
    const spec = applyViewportLayout(dom.stageRoot, dom.canvas, dom.secondary, currentMode);
    session?.resize(spec.primaryWidth, spec.primaryHeight, window.devicePixelRatio || 1);
  };

  const refreshOverlay = (force = true, nowMs = performance.now()): void => {
    if (!session) {
      return;
    }
    if (!force && nowMs - lastOverlayMs < 100) {
      return;
    }
    lastOverlayMs = nowMs;
    const snap = JSON.parse(session.debug_snapshot_json()) as DebugSnapshot;
    renderF3Overlay(dom.f3El, snap, session.is_f3_visible(), pacing.current());
    if (currentMode === "dual_window" && syncChannel) {
      syncChannel.postMessage({ snap, pacing: pacing.current() });
    }
  };

  const scheduler = new FrameScheduler((dtMs, nowMs) => {
    if (!session) {
      return;
    }
    const cpuStart = performance.now();
    session.tick_frame(dtMs, lastCpuMs, 0);
    lastCpuMs = performance.now() - cpuStart;
    if (session.is_f3_visible() || currentMode === "dual_window") {
      refreshOverlay(false, nowMs);
    }
  });
  const pacing = new ShellPacing(scheduler, () => session);

  const actions: ShellActions = {
    async loadRomBytes(bytes: Uint8Array, persist: boolean): Promise<string> {
      if (!session) {
        return JSON.stringify({ error: "wasm-unavailable" });
      }
      const activeSession = session;
      const t0 = performance.now();
      const loaded = loadRomIntoSession(activeSession, bytes);
      if (!loaded.ok) {
        dom.statusEl.textContent = `ROM rejected: ${loaded.error}`;
        return JSON.stringify({ error: "rom-rejected", detail: loaded.error });
      }
      const elapsedMs = performance.now() - t0;
      void attachRomDigest(activeSession, bytes).then(() => refreshOverlay());
      const names = collectModelNames(session);
      populateSelect(dom.modelSelect, names);
      const seqNames = collectSequenceNames(session);
      populateSelect(dom.seqSelect, seqNames);
      if (audio.isRunning()) {
        audio.flush(session);
      }
      if (persist) {
        await opfs.saveRom(bytes);
      }
      dom.statusEl.textContent = `Loaded in ${elapsedMs.toFixed(0)} ms (${names.length} models, ${gpu.preferred})`;
      refreshOverlay();
      return loaded.summary;
    },
    loadRomFile: (file: Blob) =>
      loadRomFile(file, (bytes) => actions.loadRomBytes(bytes, true), (message) => {
        dom.statusEl.textContent = message;
      }),
    selectModel(index: number): string {
      if (!session) {
        return JSON.stringify({ error: "wasm-unavailable" });
      }
      const result = session.select_model(index);
      refreshOverlay();
      return result;
    },
    selectSequence(index: number): boolean {
      if (!session) {
        return false;
      }
      const ok = session.select_sequence(index);
      if (ok) {
        if (audio.isRunning()) {
          audio.flush(session);
        } else {
          void audio.start(session).then(() => {
            dom.audioBtn.textContent = "Audio: On";
            dom.audioBtn.classList.add("active");
            dom.audioBtn.setAttribute("aria-pressed", "true");
          });
        }
        refreshOverlay(true);
      }
      return ok;
    },
    setDisplayMode(mode: DisplayModeName): boolean {
      currentMode = mode;
      dom.modeSelect.value = mode;
      syncLayout();
      if (mode === "dual_window") {
        window.open("/secondary.html", "secondary-display", "width=768,height=576");
      } else if ((mode === "classic_ds" || mode === "split_screen") && session && !secondaryAttached) {
        secondaryAttached = true;
        const activeSession = session;
        scheduler.stop();
        void activeSession
          .attach_secondary_canvas(dom.secondary)
          .catch(() => {
            secondaryAttached = false;
          })
          .finally(() => {
            scheduler.start();
          });
      }
      const ok = session ? session.set_display_mode(mode) : true;
      refreshOverlay();
      return ok;
    },
    setQuality(preset: QualityPresetName): boolean {
      dom.qualitySelect.value = preset;
      const ok = session ? session.set_quality(preset) : true;
      refreshOverlay();
      return ok;
    },
    togglePacing(): FramePacingName {
      const mode = pacing.toggle();
      refreshOverlay(true);
      return mode;
    },
    pressF3(combo: string): string | null {
      if (!session) {
        return null;
      }
      const copied = session.handle_f3_shortcut(combo) ?? null;
      if (copied !== null && navigator.clipboard) {
        void navigator.clipboard.writeText(copied).catch(() => undefined);
      }
      refreshOverlay(true);
      const visible = session.is_f3_visible();
      dom.f3Btn.classList.toggle("active", visible);
      dom.f3Btn.setAttribute("aria-pressed", String(visible));
      return copied;
    },
    toggleAudio: () => audio.toggle(session),
    clearCache: () => opfs.clearRom(),
  };

  window.playdqmj1 = createBridge({
    getSession: () => session,
    onLoadRom: (bytes: Uint8Array) => actions.loadRomBytes(bytes, true),
    onSelectModel: actions.selectModel,
    onSelectSequence: actions.selectSequence,
    onDisplayMode: actions.setDisplayMode,
    onQuality: actions.setQuality,
    onVsync: (unlocked: boolean) => pacing.setVsyncUnlocked(unlocked),
    onFramePacing(mode: FramePacingName): void {
      renderPacingButton(dom.vsyncBtn, pacing.setFramePacing(mode));
      refreshOverlay(true);
    },
    onPressF3: actions.pressF3,
    gpu,
  });

  syncLayout();
  window.addEventListener("resize", syncLayout);
  bindF3Shortcuts((combo) => actions.pressF3(combo));
  wireDomEvents(dom, actions);

  const wasm = await loadWasmModule();
  if (!wasm) {
    dom.statusEl.textContent = `Ready (WASM unmounted, ${gpu.preferred})`;
    return;
  }
  const candidate = new wasm.PlayDqmj1Session(48_000, 0);
  const spec = applyViewportLayout(dom.stageRoot, dom.canvas, dom.secondary, currentMode);
  candidate.resize(spec.primaryWidth, spec.primaryHeight, window.devicePixelRatio || 1);
  try {
    await candidate.probe_gpu_for_canvas(dom.canvas);
  } catch {
    dom.statusEl.textContent = `Loaded without GPU surface (${gpu.preferred})`;
  }
  session = candidate;
  const cachedRom = await opfs.loadRom();
  if (cachedRom) {
    await actions.loadRomBytes(cachedRom, false);
  } else {
    dom.statusEl.textContent = `Ready (${session.version()}, ${gpu.preferred}, isolated: ${String(crossOriginIsolated)})`;
  }
  scheduler.start();
}

void boot();
