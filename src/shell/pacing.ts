import type { DebugSnapshot } from "./types.js";

export type FramePacingName = "display" | "ds30";

export interface PacingScheduler {
  setCap30Fps(enabled: boolean): void;
}

export interface VsyncSession {
  set_vsync(unlocked: boolean): boolean;
}

export class ShellPacing {
  private pacing: FramePacingName = "display";

  constructor(
    private readonly scheduler: PacingScheduler,
    private readonly session: () => VsyncSession | null,
  ) {}

  current(): FramePacingName {
    return this.pacing;
  }

  setFramePacing(mode: FramePacingName): FramePacingName {
    this.pacing = mode;
    this.scheduler.setCap30Fps(mode === "ds30");
    return mode;
  }

  toggle(): FramePacingName {
    return this.setFramePacing(this.pacing === "ds30" ? "display" : "ds30");
  }

  setVsyncUnlocked(unlocked: boolean): boolean {
    return this.session()?.set_vsync(unlocked) ?? true;
  }
}

export function isFramePacing(value: unknown): value is FramePacingName {
  return value === "display" || value === "ds30";
}

export function pacingButtonLabel(mode: FramePacingName): string {
  return mode === "ds30" ? "Pacing: 30 FPS DS" : "Pacing: Display Hz";
}

export function pacingSyncLabel(snap: DebugSnapshot, mode: FramePacingName): string {
  return `${mode === "ds30" ? "30 FPS DS" : "display Hz"} | ${snap.vsync_mode}`;
}
