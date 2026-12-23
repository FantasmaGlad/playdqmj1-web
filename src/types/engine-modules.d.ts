declare module "playdqmj1-wasm" {
  export class AudioMessage {
    free(): void;
    tag(): number;
    take_payload(): Uint8Array;
  }
  export class PlayDqmj1Session {
    constructor(instance_id: number);
    free(): void;
    static max_rom_bytes(): number;
    version(): string;
    load_rom(rom: Uint8Array): string;
    is_rom_ready(): boolean;
    rom_generation(): number;
    set_rom_sha256(generation: number, hex: string): boolean;
    model_count(): number;
    model_name(index: number): string | undefined;
    select_model(index: number): string;
    sequence_count(): number;
    sequence_name(index: number): string | undefined;
    select_sequence(index: number): boolean;
    next_audio_command(): AudioMessage | undefined;
    replay_audio(): void;
    report_audio(words: Uint32Array | number[], latency_seconds?: number | null): boolean;
    clear_audio_report(): void;
    set_setting(setting: string, value: string): boolean;
    settings_json(): string;
    preferences(): string;
    restore_preferences(text: string): void;
    resize(width: number, height: number, dpi_scale: number): void;
    resize_secondary(width: number, height: number): void;
    tick_frame(dt_ms: number): boolean;
    key_down(code: string, repeat: boolean, command: boolean, shift: boolean): string | undefined;
    key_up(code: string): void;
    pointer_move(x: number, y: number): void;
    pointer_leave(): void;
    pointer_target(): string;
    pointer_down(): string | undefined;
    focus_lost(): void;
    is_f3_visible(): boolean;
    is_menu_open(): boolean;
    debug_snapshot_json(): string;
    probe_gpu_for_canvas(canvas: HTMLCanvasElement): Promise<string>;
    has_picture(): boolean;
    wants_canvas(): boolean;
    replace_canvas(canvas: HTMLCanvasElement): void;
    attach_secondary_canvas(canvas: HTMLCanvasElement): boolean;
    detach_secondary_canvas(): void;
  }
  export default function init(options: { module_or_path: Promise<Response> | WebAssembly.Module }): Promise<unknown>;
}

declare module "playdqmj1-worklet" {
  export class WorkletPlayer {
    constructor(sample_rate: number);
    free(): void;
    apply(tag: number, payload: Uint8Array | number[]): boolean;
    render(frames: number): number;
    output_ptr(): number;
    report(): Uint32Array;
  }
  export function initSync(options: { module: WebAssembly.Module }): { readonly memory: WebAssembly.Memory };
}
