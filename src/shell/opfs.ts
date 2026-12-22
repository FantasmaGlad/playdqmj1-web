export interface MovableFileHandle extends FileSystemFileHandle {
  move(parent: FileSystemDirectoryHandle, name: string): Promise<void>;
}

interface SyncAccessHandle {
  write(buffer: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}

export interface SyncFileHandle {
  createSyncAccessHandle(): Promise<SyncAccessHandle>;
}

export function isStorageError(error: unknown, cause: "NotFoundError"): boolean {
  return error instanceof DOMException && error.name === cause;
}

export async function tolerate<T>(access: Promise<T>, cause: "NotFoundError"): Promise<T | null> {
  try {
    return await access;
  } catch (error) {
    if (isStorageError(error, cause)) return null;
    throw error;
  }
}
