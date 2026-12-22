import {
  checkRomSize,
  describe,
  hex,
  parseRecordName,
  recordName,
  ROM_SLICE_BYTES,
  RomFault,
} from "./rom-protocol.js";

const PREFIX = "dqmj1-rom";
const PART_FILE = `${PREFIX}.part`;
const MIB = 1 << 20;

interface MovableFileHandle extends FileSystemFileHandle {
  move(parent: FileSystemDirectoryHandle, name: string): Promise<void>;
}

interface SyncAccessHandle {
  write(buffer: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}

interface SyncFileHandle {
  createSyncAccessHandle(): Promise<SyncAccessHandle>;
}

interface StoredFile {
  readonly name: string;
  readonly file: File;
}

export interface CachedRom {
  readonly name: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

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

async function remove(root: FileSystemDirectoryHandle, name: string): Promise<void> {
  try {
    await root.removeEntry(name);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
  }
}

async function storedFiles(root: FileSystemDirectoryHandle): Promise<StoredFile[]> {
  const found: StoredFile[] = [];
  for await (const [name, handle] of root.entries()) {
    if (handle.kind === "file" && name.startsWith(PREFIX) && name !== PART_FILE) {
      found.push({ name, file: await (handle as FileSystemFileHandle).getFile() });
    }
  }
  return found.sort((a, b) => b.file.lastModified - a.file.lastModified);
}

async function writePart(root: FileSystemDirectoryHandle, bytes: Uint8Array): Promise<MovableFileHandle> {
  const handle = await root.getFileHandle(PART_FILE, { create: true });
  const access = await (handle as unknown as SyncFileHandle).createSyncAccessHandle();
  try {
    for (let offset = 0; offset < bytes.length; offset += ROM_SLICE_BYTES) {
      const slice = bytes.subarray(offset, offset + ROM_SLICE_BYTES);
      if (access.write(slice, { at: offset }) !== slice.length) throw new RomFault("storage", `short write at ${offset}`);
    }
    access.flush();
  } finally {
    access.close();
  }
  return handle as MovableFileHandle;
}

export class RomCache {
  constructor(private readonly storage: StorageManager) {}

  async open(): Promise<CachedRom | null> {
    const root = await this.storage.getDirectory();
    const [stored] = await storedFiles(root);
    if (!stored) return null;
    const { name, file } = stored;
    const record = parseRecordName(name);
    if (record?.size !== file.size) {
      await remove(root, name);
      const cause = record ? `${file.size} of ${record.size} bytes` : "no size and digest record";
      throw new RomFault("integrity", `the stored copy has ${cause} and was removed`);
    }
    return { name, bytes: await readBlob(file) };
  }

  async verify(name: string): Promise<string> {
    const root = await this.storage.getDirectory();
    const file = await (await root.getFileHandle(name)).getFile();
    const sha256 = await digest(await readBlob(file));
    if (sha256 !== parseRecordName(name)?.sha256) {
      await remove(root, name);
      throw new RomFault("integrity", "the stored copy does not match its SHA-256 digest and was removed");
    }
    return sha256;
  }

  async keep(bytes: Uint8Array, sha256: string): Promise<void> {
    const root = await this.storage.getDirectory();
    const name = recordName({ size: bytes.length, sha256 });
    const present = (await storedFiles(root)).some((stored) => stored.name === name && stored.file.size === bytes.length);
    if (!present) {
      await remove(root, PART_FILE);
      await this.requireSpace(bytes.length);
      await (await writePart(root, bytes)).move(root, name);
    }
    for (const stored of await storedFiles(root)) {
      if (stored.name !== name) await remove(root, stored.name);
    }
  }

  async discard(name: string): Promise<void> {
    await remove(await this.storage.getDirectory(), name);
  }

  private async requireSpace(size: number): Promise<void> {
    const { quota, usage } = await this.storage.estimate();
    if (quota === undefined || usage === undefined || quota - usage >= size) return;
    const free = Math.max(0, Math.floor((quota - usage) / MIB));
    throw new RomFault("storage", `${Math.ceil(size / MIB)} MiB needed, ${free} MiB available in this browser`);
  }
}
