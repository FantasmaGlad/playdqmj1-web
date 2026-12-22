import type { PlayDqmj1Session } from "playdqmj1-wasm";

import type { ShellText } from "../locales/text.ts";
import { type AudioAssets, AudioOutput } from "./audio.js";
import type { BridgeHost } from "./bridge.js";
import {
  type ContractValidator,
  type DebugSnapshot,
  type DisplayModeId,
  type GpuSummary,
  SETTING_IDS,
  type SettingId,
  type Settings,
  type UiEvent,
} from "./contract.js";
import { DualWindow } from "./dual-window.js";
import { FrameLoop } from "./frame-loop.js";
import { bindKeyboard, type KeyTarget } from "./keyboard.js";
import type { RomLoader } from "./rom-loader.js";
import { describe } from "./rom-protocol.js";
import type { SettingsStore } from "./settings-store.js";
import type { StatusView } from "./status-view.js";
import { CanvasSizer } from "./surface.js";

const DUAL: DisplayModeId = "dual_window";
const DUAL_BACKEND = "BrowserWebGpu";

export interface ShellParts {
  readonly session: PlayDqmj1Session;
  readonly canvas: HTMLCanvasElement;
  readonly status: StatusView;
  readonly loader: RomLoader;
  readonly validator: ContractValidator;
  readonly audio: AudioAssets;
  readonly settings: SettingsStore;
  readonly text: ShellText;
}

export class Shell implements KeyTarget, BridgeHost {
  private readonly session: PlayDqmj1Session;
  private readonly status: StatusView;
  private readonly sizer: CanvasSizer;
  private readonly dual: DualWindow;
  private readonly audio: AudioOutput;
  private readonly loop: FrameLoop;
  private lastCpuMs = 0;
  private backend: string | null = null;
  private displayMode: DisplayModeId;

  constructor(
    private readonly parts: ShellParts,
    private readonly view: Window & typeof globalThis,
  ) {
    this.session = parts.session;
    this.status = parts.status;
    this.sizer = new CanvasSizer(parts.canvas, view);
    this.dual = new DualWindow(this.session, view, {
      attached: (popup) => bindKeyboard(popup, this),
      closed: () => void this.setSetting("display_mode", "adaptive"),
      failed: (message, cause = "") => this.status.fail("display", message, { cause }),
    }, parts.text);
    this.audio = new AudioOutput(parts.audio, this.session, () => parts.loader.bytes, {
      failed: (message, cause) => this.status.fail("audio", message, { cause }),
      working: () => this.status.resolve("audio"),
      log: (message) => view.console.warn(message),
    });
    this.displayMode = this.settings().display_mode;
    this.loop = new FrameLoop(view, (dt) => this.frame(dt), (error) => this.stopped(error));
  }

  get version(): string {
    return this.session.version();
  }

  async start(): Promise<void> {
    const stored = this.parts.settings.read();
    this.restore(stored, SETTING_IDS.filter((id) => id !== "display_mode"));
    const size = this.sizer.take();
    if (size) this.session.resize(size.width, size.height, size.dpr);
    try {
      const summary = await this.session.probe_gpu_for_canvas(this.parts.canvas);
      this.backend = this.parts.validator.parse<GpuSummary>("gpu_summary", summary).backend;
    } catch (error) {
      this.status.fail("gpu", "gpu_unavailable", { cause: describe(error) });
    }
    this.restore(stored, ["display_mode"]);
    bindKeyboard(this.view, this);
    this.loop.start();
    this.parts.loader.attach(this.session);
  }

  loadRom(file: Blob): Promise<boolean> {
    return this.parts.loader.open(file);
  }

  keyDown(code: string): void {
    const json = this.session.key_down(code);
    if (json !== undefined) this.handle(this.parts.validator.parse<UiEvent>("ui_event", json));
  }

  keyUp(code: string): void {
    this.session.key_up(code);
  }

  capturesKeys(): boolean {
    return this.session.is_menu_open();
  }

  gesture(): void {
    this.audio.resume();
  }

  settings(): Settings {
    return this.parts.validator.parse<Settings>("settings", this.session.settings_json());
  }

  setSetting(setting: SettingId, value: string): boolean {
    const applied = this.applySetting(setting, value);
    if (applied) this.parts.settings.write(this.settings());
    return applied;
  }

  private applySetting(setting: SettingId, value: string): boolean {
    if (setting === "display_mode" && value === DUAL && !this.openDual()) return false;
    const applied =
      setting === "display_mode" ? this.session.set_display_mode(value)
      : setting === "quality_preset" ? this.session.set_quality(value)
      : this.session.set_vsync(value);
    if (applied && setting === "display_mode") this.displayChanged();
    return applied;
  }

  snapshot(): DebugSnapshot {
    return this.parts.validator.parse<DebugSnapshot>("debug_snapshot", this.session.debug_snapshot_json());
  }

  private frame(dt: number): void {
    const start = performance.now();
    const size = this.sizer.take();
    if (size) this.session.resize(size.width, size.height, size.dpr);
    this.dual.frame();
    this.audio.pump();
    this.session.tick_frame(dt, this.lastCpuMs);
    this.lastCpuMs = performance.now() - start;
    this.status.play(this.session.is_rom_ready());
  }

  private stopped(error: unknown): void {
    this.parts.loader.engineLost();
    this.status.fail("engine", "engine_stopped", { cause: describe(error) });
  }

  private handle(event: UiEvent): void {
    if (event.event === "copy_snapshot") {
      this.view.navigator.clipboard.writeText(JSON.stringify(event.snapshot)).then(
        () => this.status.say("copied"),
        (error: unknown) => this.status.say("copy_failed", { cause: describe(error) }),
      );
      return;
    }
    if (event.setting === "display_mode") {
      if (event.value !== DUAL || this.openDual()) this.displayChanged();
      else this.session.set_display_mode(this.displayMode);
    }
    this.parts.settings.write(this.settings());
  }

  private restore(stored: Partial<Settings>, ids: readonly SettingId[]): void {
    for (const id of ids) {
      const value = stored[id];
      if (value !== undefined && !this.applySetting(id, value)) this.view.console.warn(`Stored ${id} ${value} was refused`);
    }
  }

  private openDual(): boolean {
    if (this.backend === DUAL_BACKEND) return this.dual.open();
    if (this.backend === null) this.status.fail("display", "dual_needs_gpu");
    else this.status.fail("display", "dual_needs_webgpu", { backend: this.backend });
    return false;
  }

  private displayChanged(): void {
    this.status.resolve("display");
    this.displayMode = this.settings().display_mode;
    if (this.displayMode !== DUAL) this.dual.close();
  }
}
