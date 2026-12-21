export type DisplayModeName = "adaptive" | "classic_ds" | "split_screen" | "dual_window";
export type QualityPresetName = "ultra" | "high" | "classic";

export interface DebugSnapshot {
  version: string;
  target: string;
  rom_region: string;
  rom_sha256_prefix: string;
  instance_id: number;
  logic_tick: number;
  rng_seed: number;
  rng_calls: number;
  gpu_backend: string;
  gpu_adapter: string;
  fps_instant: number;
  fps_min: number;
  fps_one_percent_low: number;
  cpu_ms: number;
  gpu_ms: number;
  draw_calls: number;
  triangles: number;
  active_textures: number;
  vram_kb: number;
  width: number;
  height: number;
  dpi_scale: number;
  display_mode: string;
  quality_preset: string;
  vsync_mode: string;
  audio_sseq_id: number | null;
  audio_sbnk_id: number | null;
  audio_active_channels: number;
  audio_sample_rate: number;
  audio_underruns: number;
  map_name: string;
  world_pos: [number, number, number];
  battle_turn: number;
  heap_mib: number;
  opfs_cached_assets: number;
  net_rtt_ms: number | null;
  league: string;
  replay_active: boolean;
  control_bridge: string;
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
  tick_frame(dtMs: number, cpuMs: number, gpuMs: number): boolean;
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
