export const SYNTH_PROCESSOR = "ds-synth";
export const REPORTS_PER_SECOND = 4;
export const FASTEST_OUTPUT_HZ = 192_000;

export interface SynthCommand {
  readonly tag: number;
  readonly payload: Uint8Array;
}

export function isSynthCommand(value: unknown): value is SynthCommand {
  if (typeof value !== "object" || value === null) return false;
  const { tag, payload } = value as Partial<SynthCommand>;
  return typeof tag === "number" && Number.isInteger(tag) && tag >= 0 && tag <= 0xff && payload instanceof Uint8Array;
}

export interface SynthOptions {
  readonly module: WebAssembly.Module;
}
