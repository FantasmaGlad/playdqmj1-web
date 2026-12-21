export interface RomSession {
  load_rom(bytes: Uint8Array): string;
  rom_generation(): number;
  set_rom_sha256(generation: number, hex: string): boolean;
}

export type RomLoadResult = { ok: true; summary: string } | { ok: false; error: string };
export type RomReadResult = { ok: true; bytes: Uint8Array } | { ok: false; error: string };
export type Digest = (bytes: Uint8Array) => Promise<ArrayBuffer>;

export function errorText(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : "unknown error";
}

export function loadRomIntoSession(session: RomSession, bytes: Uint8Array): RomLoadResult {
  try {
    return { ok: true, summary: session.load_rom(bytes) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

export async function readRomFile(file: Pick<Blob, "arrayBuffer">): Promise<RomReadResult> {
  try {
    return { ok: true, bytes: new Uint8Array(await file.arrayBuffer()) };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

export async function loadRomFile(
  file: Pick<Blob, "arrayBuffer">,
  load: (bytes: Uint8Array) => Promise<string>,
  report: (message: string) => void,
): Promise<string> {
  const read = await readRomFile(file);
  if (read.ok) {
    return load(read.bytes);
  }
  report(`ROM read failed: ${read.error}`);
  return JSON.stringify({ error: "rom-read-failed", detail: read.error });
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function arrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new Uint8Array(bytes);
}

export const sha256Digest: Digest = (bytes) => crypto.subtle.digest("SHA-256", arrayBufferView(bytes));

export async function attachRomDigest(
  session: RomSession,
  bytes: Uint8Array,
  digest: Digest = sha256Digest,
): Promise<boolean> {
  try {
    const generation = session.rom_generation();
    const hash = await digest(bytes);
    return session.set_rom_sha256(generation, toHex(new Uint8Array(hash)));
  } catch {
    return false;
  }
}
