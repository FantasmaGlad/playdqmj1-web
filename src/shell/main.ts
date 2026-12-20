import { initPortal } from "../portal/portal.js";
import { DsAudioEngine } from "./audio.js";
import { createBridge } from "./bridge.js";
import { bindF3Shortcuts, renderF3Overlay } from "./debug-f3.js";
import { OpfsCache } from "./opfs.js";
import type { DebugSnapshot, DisplayModeName, WasmModuleExports, WasmSession } from "./types.js";
import { applyViewportLayout, detectGpuCapabilities } from "./viewport.js";

interface ShellDom {
  statusEl: HTMLSpanElement;
  stageRoot: HTMLDivElement;
  canvas: HTMLCanvasElement;
  secondary: HTMLCanvasElement;
  f3El: HTMLElement;
  romInput: HTMLInputElement;
  modeSelect: HTMLSelectElement;
  modelSelect: HTMLSelectElement;
  seqSelect: HTMLSelectElement;
  audioBtn: HTMLButtonElement;
  f3Btn: HTMLButtonElement;
  clearBtn: HTMLButtonElement;
}

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing DOM element: ${id}`);
  }
  return el as T;
}

function queryShellDom(): ShellDom {
  return {
    statusEl: requireEl<HTMLSpanElement>("shell-status"),
    stageRoot: requireEl<HTMLDivElement>("stage-root"),
    canvas: requireEl<HTMLCanvasElement>("gpu-canvas"),
    secondary: requireEl<HTMLCanvasElement>("gpu-canvas-secondary"),
    f3El: requireEl<HTMLElement>("f3-overlay"),
    romInput: requireEl<HTMLInputElement>("rom-input"),
    modeSelect: requireEl<HTMLSelectElement>("display-mode"),
    modelSelect: requireEl<HTMLSelectElement>("model-select"),
    seqSelect: requireEl<HTMLSelectElement>("seq-select"),
    audioBtn: requireEl<HTMLButtonElement>("audio-toggle"),
    f3Btn: requireEl<HTMLButtonElement>("f3-toggle"),
    clearBtn: requireEl<HTMLButtonElement>("opfs-clear"),
  };
}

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

function populateSelect(select: HTMLSelectElement, items: string[]): void {
  select.replaceChildren();
  for (let i = 0; i < items.length; i += 1) {
    const option = document.createElement("option");
    option.value = String(i);
    option.textContent = items[i] ?? "";
    select.append(option);
  }
  select.disabled = items.length === 0;
}

function startRenderLoop(getSession: () => WasmSession | null, onOverlay: () => void): void {
  let lastTs = performance.now();
  let lastCpuMs = 0;
  const loop = (now: number): void => {
    const dt = Math.max(0.1, now - lastTs);
    lastTs = now;
    const session = getSession();
    if (session) {
      const cpuStart = performance.now();
      session.tick_frame(dt, lastCpuMs, 0);
      lastCpuMs = performance.now() - cpuStart;
      if (session.is_f3_visible()) {
        onOverlay();
      }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

interface ShellActions {
  loadRomBytes: (bytes: Uint8Array, persist: boolean) => Promise<string>;
  selectModel: (index: number) => string;
  selectSequence: (index: number) => boolean;
  setDisplayMode: (mode: DisplayModeName) => boolean;
  pressF3: (combo: string) => string | null;
  toggleAudio: () => Promise<boolean>;
  clearCache: () => Promise<boolean>;
}

function wireDomEvents(dom: ShellDom, actions: ShellActions): void {
  dom.romInput.addEventListener("change", () => {
    const file = dom.romInput.files?.[0];
    if (file) {
      void file.arrayBuffer().then((buf) => actions.loadRomBytes(new Uint8Array(buf), true));
    }
  });
  dom.modeSelect.addEventListener("change", () => {
    actions.setDisplayMode(dom.modeSelect.value as DisplayModeName);
  });
  dom.modelSelect.addEventListener("change", () => {
    actions.selectModel(Number(dom.modelSelect.value));
  });
  dom.seqSelect.addEventListener("change", () => {
    actions.selectSequence(Number(dom.seqSelect.value));
  });
  dom.audioBtn.addEventListener("click", () => {
    void actions.toggleAudio().then((active) => {
      dom.audioBtn.textContent = active ? "Audio On" : "Audio Off";
      dom.audioBtn.classList.toggle("active", active);
    });
  });
  dom.f3Btn.addEventListener("click", () => {
    actions.pressF3("F3");
  });
  dom.clearBtn.addEventListener("click", () => {
    void actions.clearCache().then((cleared) => {
      dom.statusEl.textContent = cleared ? "OPFS cache cleared" : "OPFS cache empty";
    });
  });
}

async function boot(): Promise<void> {
  const dom = queryShellDom();
  const gpu = detectGpuCapabilities();
  const opfs = new OpfsCache();
  const audio = new DsAudioEngine();
  let session: WasmSession | null = null;
  let currentMode: DisplayModeName = "adaptive";

  const syncLayout = (): void => {
    const spec = applyViewportLayout(dom.stageRoot, dom.canvas, dom.secondary, currentMode);
    session?.resize(spec.primaryWidth, spec.primaryHeight, window.devicePixelRatio || 1);
  };

  const refreshOverlay = (): void => {
    if (!session) {
      return;
    }
    const snap = JSON.parse(session.debug_snapshot_json()) as DebugSnapshot;
    renderF3Overlay(dom.f3El, snap, session.is_f3_visible());
  };

  const actions: ShellActions = {
    async loadRomBytes(bytes: Uint8Array, persist: boolean): Promise<string> {
      if (!session) {
        return JSON.stringify({ error: "wasm-unavailable" });
      }
      const t0 = performance.now();
      const summaryJson = session.load_rom(bytes);
      const elapsedMs = performance.now() - t0;
      const names: string[] = [];
      for (let i = 0; i < session.model_count(); i += 1) {
        const name = session.model_name(i);
        if (name !== undefined) {
          names.push(name);
        }
      }
      populateSelect(dom.modelSelect, names);
      populateSelect(
        dom.seqSelect,
        Array.from({ length: 64 }, (_, idx) => `SSEQ ${idx}`),
      );
      if (persist) {
        await opfs.saveRom(bytes);
      }
      dom.statusEl.textContent = `ROM loaded in ${elapsedMs.toFixed(0)} ms (${names.length} models, GPU: ${gpu.preferred})`;
      refreshOverlay();
      return summaryJson;
    },
    selectModel(index: number): string {
      if (!session) {
        return JSON.stringify({ error: "wasm-unavailable" });
      }
      const result = session.select_model(index);
      refreshOverlay();
      return result;
    },
    selectSequence: (index: number) => session?.select_sequence(index) ?? false,
    setDisplayMode(mode: DisplayModeName): boolean {
      currentMode = mode;
      dom.modeSelect.value = mode;
      syncLayout();
      const ok = session ? session.set_display_mode(mode) : true;
      refreshOverlay();
      return ok;
    },
    pressF3(combo: string): string | null {
      if (!session) {
        return null;
      }
      const copied = session.handle_f3_shortcut(combo) ?? null;
      if (copied !== null && navigator.clipboard) {
        void navigator.clipboard.writeText(copied).catch(() => undefined);
      }
      refreshOverlay();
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
    onPressF3: actions.pressF3,
    gpu,
  });

  syncLayout();
  window.addEventListener("resize", syncLayout);
  bindF3Shortcuts((combo) => actions.pressF3(combo));
  wireDomEvents(dom, actions);
  initPortal();

  const wasm = await loadWasmModule();
  if (!wasm) {
    dom.statusEl.textContent = `Shell ready (WASM bundle not mounted, GPU: ${gpu.preferred})`;
    return;
  }
  const candidate = new wasm.PlayDqmj1Session(48_000, 0);
  const spec = applyViewportLayout(dom.stageRoot, dom.canvas, dom.secondary, currentMode);
  candidate.resize(spec.primaryWidth, spec.primaryHeight, window.devicePixelRatio || 1);
  try {
    await candidate.probe_gpu_for_canvas(dom.canvas);
  } catch {
    dom.statusEl.textContent = `WASM loaded without GPU surface (preferred: ${gpu.preferred})`;
  }
  session = candidate;
  const cachedRom = await opfs.loadRom();
  if (cachedRom) {
    await actions.loadRomBytes(cachedRom, false);
  } else {
    dom.statusEl.textContent = `Ready (GPU: ${gpu.preferred}, isolated: ${String(crossOriginIsolated)})`;
  }
  startRenderLoop(() => session, refreshOverlay);
}

void boot();
