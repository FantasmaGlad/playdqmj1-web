import type { PlayDqmj1Session } from "playdqmj1-wasm";

import { AudioOutput } from "./audio.js";
import type { BridgeHost } from "./bridge.js";
import type { ContractValidator, DebugSnapshot, RomSummary, SettingId, Settings, UiEvent } from "./contract.js";
import { DualWindow } from "./dual-window.js";
import { FrameLoop } from "./frame-loop.js";
import { bindKeyboard, type KeyTarget } from "./keyboard.js";
import type { RomClient } from "./rom-client.js";
import { RomLoader } from "./rom-loader.js";
import { describe } from "./rom-protocol.js";
import type { StatusView } from "./status-view.js";
import { CanvasSizer } from "./surface.js";

export interface ShellDom {
  readonly canvas: HTMLCanvasElement;
  readonly romInput: HTMLInputElement;
}

export interface ShellParts {
  readonly session: PlayDqmj1Session;
  readonly dom: ShellDom;
  readonly status: StatusView;
  readonly roms: RomClient;
  readonly validator: ContractValidator;
  readonly worklet: WebAssembly.Module;
  readonly workletUrl: string;
}

export class Shell implements KeyTarget, BridgeHost {
  private readonly session: PlayDqmj1Session;
  private readonly dom: ShellDom;
  private readonly status: StatusView;
  private readonly sizer: CanvasSizer;
  private readonly dual: DualWindow;
  private readonly loader: RomLoader;
  private readonly audio: AudioOutput;
  private readonly loop: FrameLoop;
  private lastCpuMs = 0;
  private displayed = false;

  constructor(
    private readonly parts: ShellParts,
    private readonly view: Window & typeof globalThis,
  ) {
    this.session = parts.session;
    this.dom = parts.dom;
    this.status = parts.status;
    this.sizer = new CanvasSizer(this.dom.canvas, view);
    this.dual = new DualWindow(this.session, view, {
      attached: (popup) => bindKeyboard(popup, this),
      closed: () => this.dualClosed(),
      report: (message) => this.status.say(message),
    });
    this.loader = new RomLoader(parts.roms, this.session, parts.validator, view.navigator.storage, {
      progress: (message) => this.status.say(message),
      absent: () => this.askForRom(),
      mounted: (summary) => this.mounted(summary),
      failed: (message, stored) => this.romFailed(message, stored),
      log: (message) => view.console.info(message),
    });
    this.audio = new AudioOutput(parts.worklet, parts.workletUrl, this.session, () => this.loader.bytes, (message) => this.status.say(message));
    this.loop = new FrameLoop(view, (dt) => this.frame(dt), (error) => this.status.fail("engine", `Engine stopped: ${describe(error)}`));
  }

  get version(): string {
    return this.session.version();
  }

  async start(): Promise<void> {
    const size = this.sizer.take();
    if (size) this.session.resize(size.width, size.height, size.dpr);
    try {
      await this.session.probe_gpu_for_canvas(this.dom.canvas);
      this.displayed = true;
    } catch (error) {
      this.status.fail("gpu", `GPU unavailable: ${describe(error)}`);
    }
    bindKeyboard(this.view, this);
    this.bindRomInputs();
    this.loop.start();
    await this.loader.restore();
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
    this.status.play(this.displayed && this.session.is_rom_ready());
  }

  private askForRom(): void {
    this.status.say("Open a Dragon Quest Monsters: Joker ROM to start");
  }

  private romFailed(message: string, stored: boolean): void {
    this.status.fail(stored ? "stored_rom" : "rom", message);
    if (stored || !this.loader.bytes) this.askForRom();
  }

  private mounted({ game_code, files }: RomSummary): void {
    this.status.resolve("rom", "stored_rom");
    this.status.say(`Indexing ${game_code} (${files} files)`);
  }

  private handle(event: UiEvent): void {
    if (event.event === "copy_snapshot") {
      this.view.navigator.clipboard.writeText(JSON.stringify(event.snapshot)).then(
        () => this.status.say("Diagnostics copied"),
        (error: unknown) => this.status.say(`Copy failed: ${describe(error)}`),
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
}
