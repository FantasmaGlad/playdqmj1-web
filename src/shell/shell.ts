import type { PlayDqmj1Session } from "playdqmj1-wasm";

import type { ShellText } from "../locales/text.ts";
import { answersLatency, type AudioAssets, AudioOutput } from "./audio.js";
import type { BridgeHost } from "./bridge.js";
import { CanvasHost } from "./canvas-host.js";
import type { DebugSnapshot, PointerTargetId, SettingId, Settings } from "./contract.js";
import { Display, SINGLE } from "./display.js";
import { DualWindow } from "./dual-window.js";
import { EngineEvents } from "./engine-events.js";
import { FrameLoop } from "./frame-loop.js";
import { bindKeyboard, type KeyTarget } from "./keyboard.js";
import type { PointerTarget } from "./pointer.js";
import type { RomLoader } from "./rom-loader.js";
import { describe } from "./rom-protocol.js";
import type { ContractValidator } from "./schema-check.js";
import type { SettingsStore } from "./settings-store.js";
import type { StatusView } from "./status-view.js";

type EngineState = "starting" | "running" | "stopped";

export interface ShellParts {
  readonly session: PlayDqmj1Session;
  readonly status: StatusView;
  readonly loader: RomLoader;
  readonly validator: ContractValidator;
  readonly audio: AudioAssets;
  readonly settings: SettingsStore;
  readonly text: ShellText;
  chooseRom(): void;
}

export class Shell implements KeyTarget, PointerTarget, BridgeHost {
  private readonly session: PlayDqmj1Session;
  private readonly status: StatusView;
  private readonly host: CanvasHost;
  private readonly display: Display;
  private readonly events: EngineEvents;
  private readonly audio: AudioOutput;
  private readonly loop: FrameLoop;
  private engine: EngineState = "starting";

  constructor(
    private readonly parts: ShellParts,
    canvas: HTMLCanvasElement,
    private readonly view: Window & typeof globalThis,
  ) {
    this.session = parts.session;
    this.status = parts.status;
    this.host = new CanvasHost(canvas, view, this.session, this, {
      pictureLost: () => this.status.fail("picture", "picture_lost"),
      pictureReturned: () => this.status.resolve("picture"),
      deviceLost: () => this.loop.hurry(),
      replaced: () => this.display.leaveDual(),
    });
    const dual = this.openableDual();
    this.audio = new AudioOutput(parts.audio, this.session, {
      failed: (message, cause) => this.status.fail("audio", message, { cause }),
      working: () => this.status.resolve("audio"),
      log: (message) => view.console.warn(message),
    }, answersLatency(view.navigator));
    this.session.restore_preferences(parts.settings.read());
    parts.settings.adopt(this.session.preferences());
    this.display = new Display({
      session: this.session,
      status: this.status,
      store: parts.settings,
      dual,
      settings: () => this.settings(),
      backend: () => this.host.backend,
    });
    this.events = new EngineEvents(parts, this.display, view.navigator);
    this.loop = new FrameLoop(view, (dt, isShown) => this.frame(dt, isShown), (error) => this.stopped(error));
  }

  get version(): string {
    return this.session.version();
  }

  async start(): Promise<void> {
    this.host.fit();
    try {
      await this.host.open(this.parts.validator);
    } catch (error) {
      this.status.fail("gpu", "gpu_unavailable", { cause: describe(error) });
    }
    bindKeyboard(this.view, this);
    this.engine = "running";
    this.loop.start();
    this.parts.loader.attach(this.session);
  }

  loadRom(file: Blob): Promise<boolean> {
    return this.parts.loader.open(file);
  }

  keyDown(code: string, repeat: boolean, command: boolean, shift: boolean): boolean {
    return this.events.answer(this.session.key_down(code, repeat, command, shift));
  }

  keyUp(code: string): void {
    this.session.key_up(code);
  }

  focusLost(): void {
    this.session.focus_lost();
  }

  capturesKeys(): boolean {
    return this.session.is_menu_open();
  }

  takesPointer(): boolean {
    return this.engine === "running";
  }

  pointerMove(x: number, y: number): void {
    this.session.pointer_move(x, y);
  }

  pointerLeave(): void {
    this.session.pointer_leave();
  }

  pointerTarget(): PointerTargetId {
    const target = this.session.pointer_target();
    this.parts.validator.validate("pointer_target", target);
    return target as PointerTargetId;
  }

  pointerDown(): void {
    this.events.answer(this.session.pointer_down());
  }

  gesture(): void {
    this.audio.resume();
  }

  displayGesture(): void {
    if (this.engine === "running") this.display.gesture(this.view.navigator);
  }

  settings(): Settings {
    return this.parts.validator.parse<Settings>("settings", this.session.settings_json());
  }

  setSetting(setting: SettingId, value: string): boolean {
    const applied = this.applySetting(setting, value);
    if (applied) this.parts.settings.follow(this.session.preferences(), setting);
    return applied;
  }

  snapshot(): DebugSnapshot {
    return this.parts.validator.parse<DebugSnapshot>("debug_snapshot", this.session.debug_snapshot_json());
  }

  private openableDual(): DualWindow {
    return new DualWindow(this.session, this.view, {
      attached: (popup) => bindKeyboard(popup, this),
      closed: () => void this.setSetting("display_mode", SINGLE),
      failed: (message, cause = "") => this.status.fail("display", message, { cause }),
    }, this.parts.text);
  }

  private applySetting(setting: SettingId, value: string): boolean {
    if (setting === "display_mode" && !this.display.admits(value)) return false;
    const applied = this.session.set_setting(setting, value);
    if (applied && setting === "display_mode") this.display.changed();
    return applied;
  }

  private frame(dt: number, isShown: boolean): void {
    this.host.prepare();
    this.display.frame();
    this.audio.pump();
    this.session.tick_frame(dt);
    this.host.follow(dt, isShown);
    if (this.parts.settings.follow(this.session.preferences())) this.display.follow();
    this.status.play(this.session.is_rom_ready());
  }

  private stopped(error: unknown): void {
    this.engine = "stopped";
    this.parts.loader.engineLost();
    this.status.fail("engine", "engine_stopped", { cause: describe(error) });
  }
}
