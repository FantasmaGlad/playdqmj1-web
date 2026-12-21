export type DisplayModeName = "adaptive" | "classic_ds" | "split_screen" | "dual_window";
export type QualityPresetName = "ultra" | "high" | "classic";

export interface DebugSnapshot {
  version: string;
  target: string;
  rom_region: string;
  rom_sha256_prefix: string;
  rom_files: number;
  instance_id: number;
  frame_index: number;
  gpu_backend: string;
  gpu_adapter: string;
  fps_instant: number | null;
  fps_min: number | null;
  fps_one_percent_low: number | null;
  cpu_ms: number;
  cpu_scope: string;
  gpu_ms: number | null;
  gpu_timing: string;
  draw_calls: number | null;
  triangles: number | null;
  gpu_textures: number | null;
  gpu_allocated_bytes: number | null;
  model_path: string;
  model_triangles: number;
  model_textures: number;
  width: number | null;
  height: number | null;
  dpi_scale: number | null;
  display_mode: string;
  quality_preset: string;
  vsync_mode: string;
  texture_filter: string;
  audio_sseq_id: number | null;
  audio_sbnk_id: number | null;
  audio_active_channels: number;
  audio_sample_rate: number;
  audio_underruns: number | null;
  audio_interpolation: string;
  audio_pan_law: string;
  audio_modulation: boolean;
  camera_target: [number, number, number] | null;
  wasm_memory_bytes: number | null;
}

export interface WasmSession {
  version(): string;
  load_rom(bytes: Uint8Array): string;
  rom_generation(): number;
  set_rom_sha256(generation: number, hex: string): boolean;
  model_count(): number;
  model_name(index: number): string | undefined;
  select_model(index: number): string;
  sequence_count(): number;
  sequence_name(index: number): string | undefined;
  select_sequence(index: number): boolean;
  render_audio_block(frames: number): Float32Array;
  set_display_mode(mode: string): boolean;
  set_quality(preset: string): boolean;
  set_vsync(unlocked: boolean): boolean;
  resize(width: number, height: number, dpiScale: number): void;
  tick_frame(dtMs: number, cpuMs: number): boolean;
  report_audio_underruns(count: number): void;
  clear_audio_output(): void;
  handle_f3_shortcut(combo: string): string | undefined;
  is_f3_visible(): boolean;
  debug_snapshot_json(): string;
  probe_gpu_for_canvas(canvas: HTMLCanvasElement): Promise<string>;
  attach_secondary_canvas(canvas: HTMLCanvasElement): Promise<boolean>;
}

export interface WasmModuleExports {
  default: (moduleOrPath?: string | URL) => Promise<unknown>;
  PlayDqmj1Session: new (sampleRate: number, instanceId: number) => WasmSession;
}

export interface GpuCapabilities {
  webgpu: boolean;
  webgl2: boolean;
  preferred: "webgpu" | "webgl2" | "none";
}

export interface PlayDqmj1Bridge {
  readonly version: string;
  readonly isolated: boolean;
  readonly gpu: GpuCapabilities;
  loadRomBytes(bytes: Uint8Array): Promise<string>;
  selectModel(index: number): string;
  selectSequence(index: number): boolean;
  setDisplayMode(mode: DisplayModeName): boolean;
  setQuality(preset: QualityPresetName): boolean;
  setVsyncUnlocked(unlocked: boolean): boolean;
  setFramePacing(mode: unknown): boolean;
  pressF3(combo: string): string | null;
  getSnapshot(): DebugSnapshot | null;
  listModels(): string[];
}
