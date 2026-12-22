import type { MovableFileHandle } from "./opfs.js";
import { digest, readBlob } from "./rom-bytes.js";
import { recordName, UNRECORDED_COPY } from "./rom-protocol.js";

export async function recordCopy(root: FileSystemDirectoryHandle): Promise<string> {
  const handle = (await root.getFileHandle(UNRECORDED_COPY)) as MovableFileHandle;
  const bytes = await readBlob(await handle.getFile());
  const sha256 = await digest(bytes);
  await handle.move(root, recordName({ size: bytes.length, sha256 }));
  return sha256;
}
