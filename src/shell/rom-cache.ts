import { isStorageError, type MovableFileHandle, type SyncAccessHandle, type SyncFileHandle, tolerate } from "./opfs.js";
import { digest, readBlob } from "./rom-bytes.js";
import { describe, isCopyName, parseRecordName, recordName, ROM_SLICE_BYTES, RomFault, UNRECORDED_COPY } from "./rom-protocol.js";
import { recordCopy } from "./unrecorded-copy.js";

const PART_FILE = "dqmj1-rom.part";
const MIB = 1 << 20;

interface StoredFile {
  readonly name: string;
  readonly file: File;
}

export interface CachedRom {
  readonly name: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

async function remove(root: FileSystemDirectoryHandle, name: string): Promise<void> {
  await tolerate(root.removeEntry(name), "NotFoundError");
}

async function removeUnlessInUse(root: FileSystemDirectoryHandle, name: string): Promise<void> {
  await tolerate(root.removeEntry(name), "NotFoundError", "NoModificationAllowedError");
}

async function storedFiles(root: FileSystemDirectoryHandle): Promise<StoredFile[]> {
  const found: StoredFile[] = [];
  for await (const [name, handle] of root.entries()) {
    if (handle.kind !== "file" || !isCopyName(name)) continue;
    const file = await tolerate((handle as FileSystemFileHandle).getFile(), "NotFoundError");
    if (file) found.push({ name, file });
  }
  return found.sort((a, b) => b.file.lastModified - a.file.lastModified);
}

function defect({ name, file }: StoredFile): string | null {
  const record = parseRecordName(name);
  if (record) return file.size === record.size ? null : `${file.size} of ${record.size} bytes`;
  return file.size > 0 ? null : "no content";
}

async function verifiedDigest({ name, file }: StoredFile): Promise<string | null> {
  const record = parseRecordName(name);
  if (file.size !== record?.size) return null;
  const sha256 = await digest(await readBlob(file));
  return sha256 === record.sha256 ? sha256 : null;
}

async function newestCopy(root: FileSystemDirectoryHandle): Promise<CachedRom | null> {
  const [stored] = await storedFiles(root);
  if (!stored) return null;
  const cause = defect(stored);
  if (cause !== null) {
    await remove(root, stored.name);
    throw new RomFault("integrity", `the stored copy has ${cause} and was removed`);
  }
  return { name: stored.name, bytes: await readBlob(stored.file) };
}

function writeSlices(access: SyncAccessHandle, bytes: Uint8Array): void {
  try {
    for (let offset = 0; offset < bytes.length; offset += ROM_SLICE_BYTES) {
      const slice = bytes.subarray(offset, offset + ROM_SLICE_BYTES);
      if (access.write(slice, { at: offset }) !== slice.length) throw new RomFault("storage", `short write at ${offset}`);
    }
    access.flush();
  } finally {
    access.close();
  }
}

async function writeCopy(root: FileSystemDirectoryHandle, name: string, bytes: Uint8Array): Promise<void> {
  const part = await root.getFileHandle(PART_FILE, { create: true });
  const access = await (part as unknown as SyncFileHandle).createSyncAccessHandle();
  try {
    writeSlices(access, bytes);
    await (part as MovableFileHandle).move(root, name);
  } catch (error) {
    await removeUnlessInUse(root, PART_FILE);
    throw error;
  }
}

export class RomCache {
  constructor(private readonly storage: StorageManager) {}

  async open(): Promise<CachedRom | null> {
    const root = await this.directory();
    await removeUnlessInUse(root, PART_FILE);
    try {
      return await newestCopy(root);
    } catch (error) {
      if (!isStorageError(error, "NotFoundError")) throw error;
      return newestCopy(root);
    }
  }

  async verify(name: string): Promise<string> {
    const root = await this.directory();
    if (name === UNRECORDED_COPY) return recordCopy(root);
    const file = await (await root.getFileHandle(name)).getFile();
    const sha256 = await verifiedDigest({ name, file });
    if (sha256 === null) {
      await remove(root, name);
      throw new RomFault("integrity", "the stored copy does not match its SHA-256 digest and was removed");
    }
    return sha256;
  }

  async keep(bytes: Uint8Array, sha256: string): Promise<void> {
    const root = await this.directory();
    const name = recordName({ size: bytes.length, sha256 });
    const present = (await storedFiles(root)).find((stored) => stored.name === name);
    if (!present || (await verifiedDigest(present)) === null) {
      await remove(root, PART_FILE);
      await this.requireSpace(bytes.length);
      await writeCopy(root, name, bytes);
    }
    for (const stored of await storedFiles(root)) {
      if (stored.name !== name) await removeUnlessInUse(root, stored.name);
    }
  }

  async discard(name: string): Promise<void> {
    await remove(await this.directory(), name);
  }

  private async directory(): Promise<FileSystemDirectoryHandle> {
    try {
      return await this.storage.getDirectory();
    } catch (error) {
      throw new RomFault("storage access", describe(error));
    }
  }

  private async requireSpace(size: number): Promise<void> {
    const { quota, usage } = await this.storage.estimate();
    if (quota === undefined || usage === undefined || quota - usage >= size) return;
    const free = Math.max(0, Math.floor((quota - usage) / MIB));
    throw new RomFault("storage", `${Math.ceil(size / MIB)} MiB needed, ${free} MiB available in this browser`);
  }
}
