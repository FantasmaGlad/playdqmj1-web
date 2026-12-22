export interface MovableFileHandle extends FileSystemFileHandle {
  move(parent: FileSystemDirectoryHandle, name: string): Promise<void>;
}

export interface SyncAccessHandle {
  write(buffer: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}

export interface SyncFileHandle {
  createSyncAccessHandle(): Promise<SyncAccessHandle>;
}

type StorageCause = "NotFoundError" | "NoModificationAllowedError";

export function isStorageError(error: unknown, ...causes: StorageCause[]): boolean {
  return error instanceof DOMException && causes.some((cause) => cause === error.name);
}

export async function tolerate<T>(access: Promise<T>, ...causes: StorageCause[]): Promise<T | null> {
  try {
    return await access;
  } catch (error) {
    if (isStorageError(error, ...causes)) return null;
    throw error;
  }
}
