import { checkRomSize, describe, hex, RomFault } from "./rom-protocol.js";

export async function readBlob(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  checkRomSize(blob.size);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length !== blob.size) throw new RomFault("read", `read ${bytes.length} of ${blob.size} bytes`);
  return bytes;
}

export async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  try {
    return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  } catch (error) {
    throw new RomFault("digest", describe(error));
  }
}
