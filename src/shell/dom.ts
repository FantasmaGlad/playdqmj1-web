import { DsAudioEngine } from "./audio.js";
import { type FramePacingName, pacingButtonLabel } from "./pacing.js";
import type { DisplayModeName, QualityPresetName } from "./types.js";

export interface ShellDom {
  statusEl: HTMLSpanElement;
  stageRoot: HTMLDivElement;
  canvas: HTMLCanvasElement;
  secondary: HTMLCanvasElement;
  f3El: HTMLElement;
  romInput: HTMLInputElement;
  qualitySelect: HTMLSelectElement;
  modeSelect: HTMLSelectElement;
  modelSelect: HTMLSelectElement;
  seqSelect: HTMLSelectElement;
  vsyncBtn: HTMLButtonElement;
  audioBtn: HTMLButtonElement;
  f3Btn: HTMLButtonElement;
  clearBtn: HTMLButtonElement;
}

export interface ShellActions {
  loadRomBytes: (bytes: Uint8Array, persist: boolean) => Promise<string>;
  selectModel: (index: number) => string;
  selectSequence: (index: number) => boolean;
  setDisplayMode: (mode: DisplayModeName) => boolean;
  setQuality: (preset: QualityPresetName) => boolean;
  loadRomFile: (file: Blob) => Promise<string>;
  togglePacing: () => FramePacingName;
  pressF3: (combo: string) => string | null;
  toggleAudio: () => boolean;
  clearCache: () => Promise<boolean>;
}

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing DOM element: ${id}`);
  }
  return el as T;
}

export function queryShellDom(): ShellDom {
  return {
    statusEl: requireEl<HTMLSpanElement>("shell-status"),
    stageRoot: requireEl<HTMLDivElement>("stage-root"),
    canvas: requireEl<HTMLCanvasElement>("gpu-canvas"),
    secondary: requireEl<HTMLCanvasElement>("gpu-canvas-secondary"),
    f3El: requireEl<HTMLElement>("f3-overlay"),
    romInput: requireEl<HTMLInputElement>("rom-input"),
    qualitySelect: requireEl<HTMLSelectElement>("quality-preset"),
    modeSelect: requireEl<HTMLSelectElement>("display-mode"),
    modelSelect: requireEl<HTMLSelectElement>("model-select"),
    seqSelect: requireEl<HTMLSelectElement>("seq-select"),
    vsyncBtn: requireEl<HTMLButtonElement>("vsync-toggle"),
    audioBtn: requireEl<HTMLButtonElement>("audio-toggle"),
    f3Btn: requireEl<HTMLButtonElement>("f3-toggle"),
    clearBtn: requireEl<HTMLButtonElement>("opfs-clear"),
  };
}

export function populateSelect(select: HTMLSelectElement, items: string[]): void {
  select.replaceChildren();
  for (let i = 0; i < items.length; i += 1) {
    const option = document.createElement("option");
    option.value = String(i);
    option.textContent = items[i] ?? "";
    select.append(option);
  }
  select.disabled = items.length === 0;
}

export function renderPacingButton(button: HTMLButtonElement, pacing: FramePacingName): void {
  const cap30 = pacing === "ds30";
  button.textContent = pacingButtonLabel(pacing);
  button.classList.toggle("active", cap30);
  button.setAttribute("aria-pressed", String(cap30));
}

export function wireDomEvents(dom: ShellDom, actions: ShellActions): void {
  dom.romInput.addEventListener("change", () => {
    const file = dom.romInput.files?.[0];
    if (file) {
      void actions.loadRomFile(file);
    }
  });
  dom.qualitySelect.addEventListener("change", () => {
    actions.setQuality(dom.qualitySelect.value as QualityPresetName);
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
  dom.vsyncBtn.addEventListener("click", () => {
    renderPacingButton(dom.vsyncBtn, actions.togglePacing());
  });
  dom.audioBtn.addEventListener("click", () => {
    renderAudioButton(dom.audioBtn, actions.toggleAudio());
  });
  dom.f3Btn.addEventListener("click", () => {
    actions.pressF3("F3");
    const visible = !dom.f3El.hidden;
    dom.f3Btn.classList.toggle("active", visible);
    dom.f3Btn.setAttribute("aria-pressed", String(visible));
  });
  dom.clearBtn.addEventListener("click", () => {
    void actions.clearCache().then((cleared) => {
      dom.statusEl.textContent = cleared ? "Cache cleared" : "Cache empty";
    });
  });
}

export function renderAudioButton(button: HTMLButtonElement, active: boolean): void {
  button.textContent = active ? "Audio: On" : "Audio: Off";
  button.classList.toggle("active", active);
  button.setAttribute("aria-pressed", String(active));
}

export function createAudioEngine(dom: ShellDom): DsAudioEngine {
  return new DsAudioEngine(
    (active) => renderAudioButton(dom.audioBtn, active),
    (message) => {
      dom.statusEl.textContent = message;
    },
  );
}
