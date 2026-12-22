import {
  checkRomSize,
  describe,
  hex,
  isRomRequest,
  requestId,
  ROM_CACHE_FILE,
  ROM_SLICE_BYTES,
  RomFault,
  type RomReply,
  type RomRequest,
} from "./rom-protocol.js";

interface SyncAccessHandle {
  getSize(): number;
  read(buffer: Uint8Array, options: { at: number }): number;
  write(buffer: Uint8Array, options: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
}

interface SyncFileHandle {
  createSyncAccessHandle(): Promise<SyncAccessHandle>;
}

interface WorkerScope {
  addEventListener(type: "message", listener: (event: MessageEvent<RomRequest>) => void): void;
  postMessage(message: RomReply, transfer: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerScope;

function isNotFound(error: unknown): boolean {
  return error instanceof DOMException && error.name === "NotFoundError";
}

async function cacheHandle(create: boolean): Promise<SyncFileHandle | null> {
  const root = await navigator.storage.getDirectory();
  try {
    return (await root.getFileHandle(ROM_CACHE_FILE, { create })) as unknown as SyncFileHandle;
  } catch (error) {
    if (!create && isNotFound(error)) return null;
    throw error;
  }
}

async function readBlob(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  checkRomSize(file.size);
  const out = new Uint8Array(file.size);
  for (let offset = 0; offset < file.size; offset += ROM_SLICE_BYTES) {
    const slice = await file.slice(offset, offset + ROM_SLICE_BYTES).arrayBuffer();
    out.set(new Uint8Array(slice), offset);
  }
  return out;
}

async function persist(bytes: Uint8Array): Promise<void> {
  const handle = await cacheHandle(true);
  if (!handle) throw new RomFault("storage", "OPFS refused to create the ROM cache");
  const access = await handle.createSyncAccessHandle();
  try {
    access.truncate(0);
    for (let offset = 0; offset < bytes.length; offset += ROM_SLICE_BYTES) {
      const slice = bytes.subarray(offset, offset + ROM_SLICE_BYTES);
      if (access.write(slice, { at: offset }) !== slice.length) {
        throw new RomFault("storage", `short OPFS write at ${offset}`);
      }
    }
    access.flush();
  } finally {
    access.close();
  }
}

async function readCache(): Promise<Uint8Array<ArrayBuffer> | null> {
  const handle = await cacheHandle(false);
  if (!handle) return null;
  const access = await handle.createSyncAccessHandle();
  try {
    const size = access.getSize();
    checkRomSize(size);
    const out = new Uint8Array(size);
    for (let offset = 0; offset < size; offset += ROM_SLICE_BYTES) {
      const slice = out.subarray(offset, offset + ROM_SLICE_BYTES);
      if (access.read(slice, { at: offset }) !== slice.length) {
        throw new RomFault("storage", `short OPFS read at ${offset}`);
      }
    }
    return out;
  } finally {
    access.close();
  }
}

async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  try {
    return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  } catch (error) {
    throw new RomFault("digest", describe(error));
  }
}

async function storageError(bytes: Uint8Array): Promise<string | null> {
  try {
    await persist(bytes);
    return null;
  } catch (error) {
    return describe(error);
  }
}

async function clearCache(): Promise<void> {
  const root = await navigator.storage.getDirectory();
  try {
    await root.removeEntry(ROM_CACHE_FILE);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

async function serve(request: RomRequest): Promise<RomReply> {
  const { id } = request;
  if (request.kind === "clear") {
    await clearCache();
    return { id, kind: "cleared" };
  }
  const fromFile = request.kind === "open_file";
  const bytes = fromFile ? await readBlob(request.file) : await readCache();
  if (!bytes) return { id, kind: "empty" };
  const sha256 = await digest(bytes);
  const failure = fromFile ? await storageError(bytes) : null;
  const source = fromFile ? "file" : "cache";
  return { id, kind: "rom", bytes: bytes.buffer, sha256, source, storageError: failure };
}

scope.addEventListener("message", (event: MessageEvent<unknown>) => {
  const request = event.data;
  if (event.origin !== "" || !isRomRequest(request)) {
    const id = event.origin === "" ? requestId(request) : null;
    if (id === null) console.error("ROM worker rejected a message without a request identifier");
    else scope.postMessage({ id, kind: "error", stage: "request", detail: "not a ROM request" }, []);
    return;
  }
  serve(request).then(
    (reply) => scope.postMessage(reply, reply.kind === "rom" ? [reply.bytes] : []),
    (error: unknown) => {
      const stage = error instanceof RomFault ? error.stage : "storage";
      scope.postMessage({ id: request.id, kind: "error", stage, detail: describe(error) }, []);
    },
  );
});
