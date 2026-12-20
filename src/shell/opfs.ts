const ROM_CACHE_FILE = "dqmj1-rom.nds";

interface StorageDirectoryLike {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry(name: string): Promise<void>;
}

interface FileHandleLike {
  getFile(): Promise<File>;
  createWritable(): Promise<WritableLike>;
}

interface WritableLike {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

interface StorageManagerOpfs {
  getDirectory?: () => Promise<StorageDirectoryLike>;
}

export class OpfsCache {
  private async rootDir(): Promise<StorageDirectoryLike | null> {
    if (typeof navigator === "undefined" || !("storage" in navigator)) {
      return null;
    }
    const mgr = navigator.storage as unknown as StorageManagerOpfs;
    if (typeof mgr.getDirectory !== "function") {
      return null;
    }
    try {
      return await mgr.getDirectory();
    } catch {
      return null;
    }
  }

  async saveRom(bytes: Uint8Array): Promise<boolean> {
    const root = await this.rootDir();
    if (!root) {
      return false;
    }
    try {
      const handle = await root.getFileHandle(ROM_CACHE_FILE, { create: true });
      const writable = await handle.createWritable();
      await writable.write(bytes);
      await writable.close();
      return true;
    } catch {
      return false;
    }
  }

  async loadRom(): Promise<Uint8Array | null> {
    const root = await this.rootDir();
    if (!root) {
      return null;
    }
    try {
      const handle = await root.getFileHandle(ROM_CACHE_FILE);
      const file = await handle.getFile();
      const buffer = await file.arrayBuffer();
      return new Uint8Array(buffer);
    } catch {
      return null;
    }
  }

  async clearRom(): Promise<boolean> {
    const root = await this.rootDir();
    if (!root) {
      return false;
    }
    try {
      await root.removeEntry(ROM_CACHE_FILE);
      return true;
    } catch {
      return false;
    }
  }
}
