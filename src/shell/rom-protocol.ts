export const ROM_SLICE_BYTES = 8 << 20;
export const MAX_ROM_BYTES = 512 << 20;
export const ROM_CACHE_FILE = "dqmj1-rom.nds";

export type RomStage = "request" | "read" | "digest" | "storage";

export type RomRequest =
  | { readonly id: number; readonly kind: "open_file"; readonly file: Blob }
  | { readonly id: number; readonly kind: "open_cached" }
  | { readonly id: number; readonly kind: "clear" };

export type RomReply =
  | {
      readonly id: number;
      readonly kind: "rom";
      readonly bytes: ArrayBuffer;
      readonly sha256: string;
      readonly source: "file" | "cache";
      readonly storageError: string | null;
    }
  | { readonly id: number; readonly kind: "empty" }
  | { readonly id: number; readonly kind: "cleared" }
  | { readonly id: number; readonly kind: "error"; readonly stage: RomStage; readonly detail: string };

export function requestId(value: unknown): number | null {
  if (typeof value !== "object" || value === null) return null;
  const { id } = value as { id?: unknown };
  return typeof id === "number" && Number.isSafeInteger(id) && id >= 1 ? id : null;
}

export function isRomRequest(value: unknown): value is RomRequest {
  if (requestId(value) === null) return false;
  const { kind, file } = value as { kind?: unknown; file?: unknown };
  if (kind === "open_file") return file instanceof Blob;
  return kind === "open_cached" || kind === "clear";
}

export class RomFault extends Error {
  constructor(
    readonly stage: RomStage,
    detail: string,
  ) {
    super(detail);
  }
}

export function checkRomSize(size: number): void {
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_ROM_BYTES) {
    throw new RomFault("read", `ROM size ${size} is outside 1..${MAX_ROM_BYTES} bytes`);
  }
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}
