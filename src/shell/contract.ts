export type DisplayModeId = "adaptive" | "classic_ds" | "split_screen" | "dual_window";
export type QualityPresetId = "ultra" | "high" | "classic";
export type RenderResolutionId = "auto" | "50" | "67" | "75" | "100" | "150" | "200";
export type VsyncModeId = "auto" | "unlocked";
type VolumePercent = 0 | 5 | 10 | 15 | 20 | 25 | 30 | 35 | 40 | 45 | 50 | 55 | 60 | 65 | 70 | 75 | 80 | 85 | 90 | 95 | 100;
export type MasterVolumeId = `${VolumePercent}`;

export interface Settings {
  display_mode: DisplayModeId;
  picture_format: string;
  quality_preset: QualityPresetId;
  render_resolution: RenderResolutionId;
  vsync_mode: VsyncModeId;
  frame_limit: string;
  master_volume: MasterVolumeId;
}

export type SettingId = keyof Settings;

export type PointerTargetId = "game" | "menu_word" | "menu";

export interface RomSummary {
  region: "eur" | "usa" | "jpn";
  game_code: string;
  files: number;
  sequences: number;
}

export interface GpuSummary {
  backend: "webgpu" | "webgl2" | "vulkan" | "metal" | "dx12" | "gles" | "noop";
  adapter: string;
}

export type DebugSnapshot = Readonly<Record<string, unknown>> & {
  readonly version: string;
  readonly display_mode: DisplayModeId;
  readonly rom_files: number | null;
  readonly rom_indexed_files: number | null;
  readonly fps_mean: number | null;
  readonly render_percent: number | null;
  readonly auto_target_ms: number | null;
  readonly stable_fps: number | null;
};

export type UiEvent =
  | { event: "open_rom" }
  | { event: "setting_changed"; setting: SettingId; value: string }
  | { event: "copy_snapshot"; snapshot: DebugSnapshot };
