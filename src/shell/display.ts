import type { PlayDqmj1Session } from "playdqmj1-wasm";

import type { DisplayModeId, GpuSummary, Settings } from "./contract.js";
import type { DualWindow } from "./dual-window.js";
import type { SettingsStore } from "./settings-store.js";
import type { StatusView } from "./status-view.js";

export const SINGLE: DisplayModeId = "adaptive";
const DUAL: DisplayModeId = "dual_window";
const DUAL_BACKEND: GpuSummary["backend"] = "webgpu";

export interface DisplayParts {
  readonly session: PlayDqmj1Session;
  readonly status: StatusView;
  readonly store: SettingsStore;
  readonly dual: DualWindow;
  settings(): Settings;
  backend(): GpuSummary["backend"] | null;
}

export class Display {
  private shown: DisplayModeId;

  constructor(private readonly parts: DisplayParts) {
    this.shown = parts.settings().display_mode;
  }

  get mode(): DisplayModeId {
    return this.shown;
  }

  admits(mode: string): boolean {
    return mode !== DUAL || this.open();
  }

  changed(): void {
    this.parts.status.resolve("display");
    this.shown = this.parts.settings().display_mode;
    if (this.shown !== DUAL) this.parts.dual.close();
  }

  gesture(navigator: Navigator): void {
    if (this.shown !== DUAL || this.parts.dual.isOpen) return;
    if (!navigator.userActivation.isActive) return;
    if (!this.open()) this.showSingle();
  }

  frame(): void {
    this.parts.dual.frame();
  }

  follow(): void {
    if (this.shown !== DUAL || this.parts.settings().display_mode === DUAL) return;
    this.changed();
    this.parts.status.fail("display", "dual_lost");
  }

  leaveDual(): void {
    if (this.shown !== DUAL) return;
    this.showSingle();
    this.parts.dual.close();
    this.refuse();
  }

  private open(): boolean {
    if (this.parts.backend() === DUAL_BACKEND) return this.parts.dual.open();
    this.refuse();
    return false;
  }

  private refuse(): void {
    const backend = this.parts.backend();
    if (backend === null) this.parts.status.fail("display", "dual_needs_gpu");
    else this.parts.status.fail("display", "dual_needs_webgpu", { backend });
  }

  private showSingle(): void {
    this.parts.session.set_setting("display_mode", SINGLE);
    this.parts.store.adopt(this.parts.session.preferences());
    this.shown = SINGLE;
  }
}
