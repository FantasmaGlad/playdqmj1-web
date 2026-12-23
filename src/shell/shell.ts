import type { PlayDqmj1Session } from "playdqmj1-wasm";

import type { ShellText } from "../locales/text.ts";
import { answersLatency, type AudioAssets, AudioOutput } from "./audio.js";
import type { BridgeHost } from "./bridge.js";
import {
  type ContractValidator,
  type DebugSnapshot,
  type DisplayModeId,
  type GpuSummary,
  type PointerTargetId,
  type SettingId,
  type Settings,
  type UiEvent,
} from "./contract.js";
import { DualWindow } from "./dual-window.js";
import { FrameLoop } from "./frame-loop.js";
import { bindKeyboard, type KeyTarget } from "./keyboard.js";
import { PictureWatch } from "./picture-watch.js";
import { PointerInput, type PointerTarget } from "./pointer.js";
import type { RomLoader } from "./rom-loader.js";
import { describe } from "./rom-protocol.js";
import type { SettingsStore } from "./settings-store.js";
import type { StatusView } from "./status-view.js";
import { CanvasSizer } from "./surface.js";

const DUAL: DisplayModeId = "dual_window";
const SINGLE: DisplayModeId = "adaptive";
const DUAL_BACKEND: GpuSummary["backend"] = "webgpu";
const SPARE_BACKEND: GpuSummary["backend"] = "webgl2";

type EngineState = "starting" | "running" | "stopped";

export interface ShellParts {
  readonly session: PlayDqmj1Session;
  readonly canvas: HTMLCanvasElement;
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
  private readonly picture: PictureWatch;
  private canvas: HTMLCanvasElement;
  private sizer: CanvasSizer;
  private pointer: PointerInput;
  private readonly dual: DualWindow;
  private readonly audio: AudioOutput;
  private readonly loop: FrameLoop;
  private backend: GpuSummary["backend"] | null = null;
  private displayMode: DisplayModeId;
  private engine: EngineState = "starting";

  constructor(
    private readonly parts: ShellParts,
    private readonly view: Window & typeof globalThis,
  ) {
    this.session = parts.session;
    this.status = parts.status;
    this.canvas = parts.canvas;
    this.sizer = new CanvasSizer(this.canvas, view);
    this.pointer = new PointerInput(this.canvas, view.document, this);
    this.picture = new PictureWatch({
      lost: () => this.status.fail("picture", "picture_lost"),
      stalled: () => this.renewSpareCanvas(),
      returned: () => this.status.resolve("picture"),
    });
    this.dual = new DualWindow(this.session, view, {
      attached: (popup) => bindKeyboard(popup, this),
      closed: () => void this.setSetting("display_mode", SINGLE),
      failed: (message, cause = "") => this.status.fail("display", message, { cause }),
    }, parts.text);
    this.audio = new AudioOutput(parts.audio, this.session, {
      failed: (message, cause) => this.status.fail("audio", message, { cause }),
      working: () => this.status.resolve("audio"),
      log: (message) => view.console.warn(message),
    }, answersLatency(view.navigator));
    this.session.restore_preferences(parts.settings.read());
    parts.settings.adopt(this.session.preferences());
    this.displayMode = this.settings().display_mode;
    this.loop = new FrameLoop(view, (dt, isShown) => this.frame(dt, isShown), (error) => this.stopped(error));
  }

  get version(): string {
    return this.session.version();
  }

  async start(): Promise<void> {
    const size = this.sizer.take();
    if (size) this.session.resize(size.width, size.height, size.dpr);
    try {
      const summary = await this.session.probe_gpu_for_canvas(this.canvas);
      this.backend = this.parts.validator.parse<GpuSummary>("gpu_summary", summary).backend;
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
    return this.answer(this.session.key_down(code, repeat, command, shift));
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
    this.answer(this.session.pointer_down());
  }

  gesture(): void {
    this.audio.resume();
  }

  displayGesture(): void {
    if (this.engine !== "running" || this.displayMode !== DUAL || this.dual.isOpen) return;
    if (!this.view.navigator.userActivation.isActive) return;
    if (!this.openDual()) this.showSingle();
  }

  settings(): Settings {
    return this.parts.validator.parse<Settings>("settings", this.session.settings_json());
  }

  setSetting(setting: SettingId, value: string): boolean {
    const applied = this.applySetting(setting, value);
    if (applied) this.parts.settings.follow(this.session.preferences(), setting);
    return applied;
  }

  private applySetting(setting: SettingId, value: string): boolean {
    if (setting === "display_mode" && value === DUAL && !this.openDual()) return false;
    const applied = this.session.set_setting(setting, value);
    if (applied && setting === "display_mode") this.displayChanged();
    return applied;
  }

  snapshot(): DebugSnapshot {
    return this.parts.validator.parse<DebugSnapshot>("debug_snapshot", this.session.debug_snapshot_json());
  }

  private frame(dt: number, isShown: boolean): void {
    if (this.session.wants_canvas()) this.replaceCanvas();
    const size = this.sizer.take();
    if (size) this.session.resize(size.width, size.height, size.dpr);
    this.pointer.frame();
    this.dual.frame();
    this.audio.pump();
    this.session.tick_frame(dt);
    if (this.backend !== null) this.followPicture(dt, isShown);
    if (this.parts.settings.follow(this.session.preferences())) this.followDisplay();
    this.status.play(this.session.is_rom_ready());
  }

  private followPicture(dt: number, isShown: boolean): void {
    const hasPicture = this.session.has_picture();
    if (!isShown && !hasPicture) this.releaseCanvas();
    this.picture.follow(dt, hasPicture);
  }

  private renewSpareCanvas(): void {
    if (this.backend === SPARE_BACKEND) this.replaceCanvas();
  }

  private releaseCanvas(): void {
    if (this.backend === "webgpu") this.canvas.getContext("webgpu")?.unconfigure();
  }

  private replaceCanvas(): void {
    const worn = this.canvas;
    this.releaseCanvas();
    this.view.console.warn(`The graphics device did not come back on ${this.backend}, trying ${SPARE_BACKEND} on another canvas`);
    this.canvas = worn.cloneNode() as HTMLCanvasElement;
    worn.replaceWith(this.canvas);
    this.sizer.disconnect();
    this.sizer = new CanvasSizer(this.canvas, this.view);
    this.pointer = new PointerInput(this.canvas, this.view.document, this);
    this.backend = SPARE_BACKEND;
    if (this.displayMode === DUAL) this.leaveDual();
    this.session.replace_canvas(this.canvas);
  }

  private leaveDual(): void {
    this.showSingle();
    this.dual.close();
    this.refuseDual();
  }

  private followDisplay(): void {
    if (this.displayMode !== DUAL || this.settings().display_mode === DUAL) return;
    this.displayChanged();
    this.status.fail("display", "dual_lost");
  }

  private stopped(error: unknown): void {
    this.engine = "stopped";
    this.parts.loader.engineLost();
    this.status.fail("engine", "engine_stopped", { cause: describe(error) });
  }

  private answer(json: string | undefined): boolean {
    if (json === undefined) return false;
    this.handle(this.parts.validator.parse<UiEvent>("ui_event", json));
    return true;
  }

  private handle(event: UiEvent): void {
    if (event.event === "open_rom") {
      this.chooseRom();
      return;
    }
    if (event.event === "copy_snapshot") {
      this.view.navigator.clipboard.writeText(JSON.stringify(event.snapshot)).then(
        () => this.status.say("copied"),
        (error: unknown) => this.status.say("copy_failed", { cause: describe(error) }),
      );
      return;
    }
    if (event.setting === "display_mode") {
      if (event.value === DUAL && !this.openDual()) {
        this.session.set_setting("display_mode", this.displayMode);
        return;
      }
      this.displayChanged();
    }
    this.parts.settings.follow(this.session.preferences(), event.setting);
  }

  private chooseRom(): void {
    try {
      this.parts.chooseRom();
    } catch (error) {
      this.status.say("chooser_refused", { cause: describe(error) });
    }
  }

  private openDual(): boolean {
    if (this.backend === DUAL_BACKEND) return this.dual.open();
    this.refuseDual();
    return false;
  }

  private refuseDual(): void {
    if (this.backend === null) this.status.fail("display", "dual_needs_gpu");
    else this.status.fail("display", "dual_needs_webgpu", { backend: this.backend });
  }

  private showSingle(): void {
    this.session.set_setting("display_mode", SINGLE);
    this.parts.settings.adopt(this.session.preferences());
    this.displayMode = SINGLE;
  }

  private displayChanged(): void {
    this.status.resolve("display");
    this.displayMode = this.settings().display_mode;
    if (this.displayMode !== DUAL) this.dual.close();
  }
}
