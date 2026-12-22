export const ROM_SLICE_BYTES = 8 << 20;
export const MAX_ROM_BYTES = 512 << 20;

export type RomStage = "request" | "read" | "digest" | "storage access" | "storage" | "integrity";

export type RomRequest =
  | { readonly id: number; readonly kind: "open_file"; readonly file: Blob }
  | { readonly id: number; readonly kind: "open_cached" }
  | { readonly id: number; readonly kind: "keep"; readonly file: Blob }
  | { readonly id: number; readonly kind: "verify" | "discard"; readonly name: string };

export type RomReply =
  | { readonly id: number; readonly kind: "rom"; readonly bytes: ArrayBuffer; readonly name: string | null }
  | { readonly id: number; readonly kind: "digest"; readonly sha256: string; readonly storageError: string | null }
  | { readonly id: number; readonly kind: "empty" | "discarded" }
  | { readonly id: number; readonly kind: "error"; readonly stage: RomStage; readonly detail: string };

export const UNRECORDED_COPY = "dqmj1-rom.nds";
const RECORD_NAME = /^dqmj1-rom-(\d{1,9})-([0-9a-f]{64})\.nds$/;

export interface RomRecord {
  readonly size: number;
  readonly sha256: string;
}

export function recordName({ size, sha256 }: RomRecord): string {
  return `dqmj1-rom-${size}-${sha256}.nds`;
}

export function parseRecordName(name: string): RomRecord | null {
  const [, size, sha256] = RECORD_NAME.exec(name) ?? [];
  return size === undefined || sha256 === undefined ? null : { size: Number(size), sha256 };
}

export function isCopyName(name: unknown): name is string {
  return typeof name === "string" && (name === UNRECORDED_COPY || parseRecordName(name) !== null);
}

export function requestId(value: unknown): number | null {
  if (typeof value !== "object" || value === null) return null;
  const { id } = value as { id?: unknown };
  return typeof id === "number" && Number.isSafeInteger(id) && id >= 1 ? id : null;
}

export function isRomRequest(value: unknown): value is RomRequest {
  if (requestId(value) === null) return false;
  const { kind, file, name } = value as { kind?: unknown; file?: unknown; name?: unknown };
  if (kind === "open_file" || kind === "keep") return file instanceof Blob;
  if (kind === "verify" || kind === "discard") return isCopyName(name);
  return kind === "open_cached";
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
  if (error instanceof Error) return error.name === "Error" ? error.message : `${error.name}: ${error.message}`;
  return String(error);
}

export function errorDetail(event: Event, fallback: string): string {
  const message: unknown = Reflect.get(event, "message");
  return typeof message === "string" && message ? message : fallback;
}
