import type { MovableFileHandle } from "./opfs.js";
import { digest, readBlob } from "./rom-bytes.js";
import { recordName, type RomRecord, UNRECORDED_COPY } from "./rom-protocol.js";

export async function recordCopy(root: FileSystemDirectoryHandle): Promise<RomRecord> {
  const handle = (await root.getFileHandle(UNRECORDED_COPY)) as MovableFileHandle;
  const bytes = await readBlob(await handle.getFile());
  const record = { size: bytes.length, sha256: await digest(bytes) };
  await handle.move(root, recordName(record));
  return record;
}
