import type { PlayDqmj1Session } from "playdqmj1-wasm";

import { AudioOutput } from "./audio.js";
import type { BridgeHost } from "./bridge.js";
import type { ContractValidator, DebugSnapshot, SettingId, Settings, UiEvent } from "./contract.js";
import { DualWindow } from "./dual-window.js";
import { FrameLoop } from "./frame-loop.js";
import { bindKeyboard, type KeyTarget } from "./keyboard.js";
import type { RomClient } from "./rom-client.js";
import { RomLoader } from "./rom-loader.js";
import { describe } from "./rom-protocol.js";
import { CanvasSizer } from "./surface.js";

const NOTICE_MS = 6_000;

export interface ShellDom {
  readonly canvas: HTMLCanvasElement;
  readonly panel: HTMLElement;
  readonly status: HTMLElement;
  readonly notice: HTMLElement;
  readonly romInput: HTMLInputElement;
}

export interface ShellParts {
  readonly session: PlayDqmj1Session;
  readonly dom: ShellDom;
  readonly roms: RomClient;
  readonly validator: ContractValidator;
  readonly worklet: WebAssembly.Module;
  readonly workletUrl: string;
}

export class Shell implements KeyTarget, BridgeHost {
  private readonly session: PlayDqmj1Session;
  private readonly dom: ShellDom;
  private readonly sizer: CanvasSizer;
  private readonly dual: DualWindow;
  private readonly loader: RomLoader;
  private readonly audio: AudioOutput;
  private readonly loop: FrameLoop;
  private lastCpuMs = 0;
  private romReady = false;
  private noticeTimer = 0;

  constructor(
    private readonly parts: ShellParts,
    private readonly view: Window & typeof globalThis,
  ) {
    this.session = parts.session;
    this.dom = parts.dom;
    this.sizer = new CanvasSizer(this.dom.canvas, view);
    this.dual = new DualWindow(this.session, view, {
      attached: (popup) => bindKeyboard(popup, this),
      closed: () => this.dualClosed(),
      report: (message) => this.report(message),
    });
    this.loader = new RomLoader(parts.roms, this.session, parts.validator, view.navigator.storage, {
      report: (message) => this.report(message),
      log: (message) => view.console.info(message),
    });
    this.audio = new AudioOutput(parts.worklet, parts.workletUrl, this.session, () => this.loader.bytes, (message) => this.report(message));
    this.loop = new FrameLoop(view, (dt) => this.frame(dt), (error) => this.report(`Engine stopped: ${describe(error)}`));
  }

  get version(): string {
    return this.session.version();
  }

  async start(): Promise<void> {
    const size = this.sizer.take();
    if (size) this.session.resize(size.width, size.height, size.dpr);
    try {
      await this.session.probe_gpu_for_canvas(this.dom.canvas);
    } catch (error) {
      this.report(`GPU unavailable: ${describe(error)}`);
    }
    bindKeyboard(this.view, this);
    this.bindRomInputs();
    this.loop.start();
    if (!(await this.loader.restore())) this.report("Open a Dragon Quest Monsters: Joker ROM to start");
  }

  loadRom(file: Blob): Promise<boolean> {
    return this.loader.open(file);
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
    const applied =
      setting === "display_mode" ? this.session.set_display_mode(value)
      : setting === "quality_preset" ? this.session.set_quality(value)
      : this.session.set_vsync(value);
    if (applied && setting === "display_mode") this.displayChanged(value);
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
    const ready = this.session.is_rom_ready();
    if (ready !== this.romReady) {
      this.romReady = ready;
      this.dom.panel.hidden = ready;
    }
  }

  private handle(event: UiEvent): void {
    if (event.event === "copy_snapshot") {
      this.view.navigator.clipboard.writeText(JSON.stringify(event.snapshot)).then(
        () => this.report("Diagnostics copied"),
        (error: unknown) => this.report(`Copy failed: ${describe(error)}`),
      );
    } else if (event.setting === "display_mode") {
      this.displayChanged(event.value);
    }
  }

  private displayChanged(value: string): void {
    if (value !== "dual_window") {
      if (this.dual.isOpen) this.dual.close();
    } else if (!this.dual.open()) {
      this.session.set_display_mode("adaptive");
    }
  }

  private dualClosed(): void {
    if (this.settings().display_mode === "dual_window") this.session.set_display_mode("adaptive");
  }

  private bindRomInputs(): void {
    this.dom.romInput.addEventListener("change", () => {
      const file = this.dom.romInput.files?.[0];
      if (file) void this.loadRom(file);
    });
    this.view.addEventListener("dragover", (event) => event.preventDefault());
    this.view.addEventListener("drop", (event) => {
      event.preventDefault();
      const file = event.dataTransfer?.files[0];
      if (file) void this.loadRom(file);
    });
  }

  private report(message: string): void {
    this.view.console.info(message);
    if (!this.dom.panel.hidden) {
      this.dom.status.textContent = message;
      return;
    }
    this.dom.notice.textContent = message;
    this.dom.notice.hidden = false;
    this.view.clearTimeout(this.noticeTimer);
    this.noticeTimer = this.view.setTimeout(() => {
      this.dom.notice.hidden = true;
    }, NOTICE_MS);
  }
}
