import { digest, readBlob } from "./rom-bytes.js";
import { RomCache } from "./rom-cache.js";
import { describe, isRomRequest, requestId, RomFault, type RomReply, type RomRequest } from "./rom-protocol.js";

interface WorkerScope {
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  postMessage(message: RomReply, transfer: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerScope;

type StoreRequest = Exclude<RomRequest, { readonly kind: "open_file" }>;

const COPY_LOCK = "playdqmj1.rom";
const LOCK_WAIT_SECONDS = 30;

function refusedLock(error: unknown): RomFault {
  const late = error instanceof DOMException && error.name === "TimeoutError";
  if (!late) return new RomFault("storage access", describe(error));
  return new RomFault("storage", `another tab has been using the stored ROM for ${LOCK_WAIT_SECONDS} seconds`);
}

class RomService {
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly cache: RomCache,
    private readonly locks: LockManager,
  ) {}

  async serve(request: RomRequest): Promise<RomReply> {
    if (request.kind === "open_file") {
      return { id: request.id, kind: "rom", bytes: (await readBlob(request.file)).buffer, name: null };
    }
    const work = (): Promise<RomReply> => this.store(request);
    const reply = this.last.then(work, work);
    this.last = reply;
    return reply;
  }

  private async oneTabAtATime<T>(work: () => Promise<T>): Promise<Awaited<T>> {
    let granted = false;
    const signal = AbortSignal.timeout(LOCK_WAIT_SECONDS * 1_000);
    try {
      return await this.locks.request(COPY_LOCK, { signal }, () => {
        granted = true;
        return work();
      });
    } catch (error) {
      throw granted ? error : refusedLock(error);
    }
  }

  private async store(request: StoreRequest): Promise<RomReply> {
    const { id } = request;
    switch (request.kind) {
      case "open_cached": {
        const rom = await this.oneTabAtATime(() => this.cache.open());
        return rom ? { id, kind: "rom", bytes: rom.bytes.buffer, name: rom.name } : { id, kind: "empty" };
      }
      case "verify":
        return { id, kind: "digest", sha256: await this.oneTabAtATime(() => this.cache.verify(request.name)), storageError: null };
      case "discard":
        await this.oneTabAtATime(() => this.cache.discard(request.name));
        return { id, kind: "discarded" };
      case "keep":
        return this.keep(id, request.file);
    }
  }

  private async keep(id: number, file: Blob): Promise<RomReply> {
    const bytes = await readBlob(file);
    const sha256 = await digest(bytes);
    const storageError = await this.oneTabAtATime(() => this.cache.keep(bytes, sha256)).then(() => null, describe);
    return { id, kind: "digest", sha256, storageError };
  }
}

function listen(service: RomService): void {
  scope.addEventListener("message", (event: MessageEvent<unknown>) => {
    const request = event.data;
    if (event.origin !== "" || !isRomRequest(request)) {
      const id = event.origin === "" ? requestId(request) : null;
      if (id === null) console.error("ROM worker rejected a message without a request identifier");
      else scope.postMessage({ id, kind: "error", stage: "request", detail: "not a ROM request" }, []);
      return;
    }
    service.serve(request).then(
      (reply) => scope.postMessage(reply, reply.kind === "rom" ? [reply.bytes] : []),
      (error: unknown) => {
        const stage = error instanceof RomFault ? error.stage : "storage";
        scope.postMessage({ id: request.id, kind: "error", stage, detail: describe(error) }, []);
      },
    );
  });
}

listen(new RomService(new RomCache(navigator.storage), navigator.locks));
