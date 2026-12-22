import { describe, type RomReply, type RomRequest, type RomStage } from "./rom-protocol.js";

export interface LoadedRom {
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly source: "file" | "cache";
  readonly storageError: string | null;
}

export class RomError extends Error {
  constructor(
    readonly stage: RomStage | "worker",
    detail: string,
  ) {
    super(`ROM ${stage} failed: ${detail}`);
  }
}

interface Pending {
  resolve: (reply: RomReply) => void;
  reject: (error: RomError) => void;
}

type RequestBody = { kind: "open_file"; file: Blob } | { kind: "open_cached" } | { kind: "clear" };

export interface RomPort {
  postMessage(message: RomRequest): void;
  addEventListener(type: "message", listener: (event: MessageEvent<RomReply>) => void): void;
  addEventListener(type: "error" | "messageerror", listener: (event: Event) => void): void;
  terminate(): void;
}

function errorDetail(event: Event): string {
  const message: unknown = Reflect.get(event, "message");
  return typeof message === "string" && message ? message : "worker error";
}

export class RomClient {
  private readonly pending = new Map<number, Pending>();
  private port: RomPort | null = null;
  private failure: RomError | null = null;
  private nextId = 1;

  constructor(private readonly spawn: () => RomPort) {
    this.connect();
  }

  static ofWorker(url: string): RomClient {
    return new RomClient(() => new Worker(url, { type: "module", name: "rom" }));
  }

  restart(): void {
    if (this.failure) this.connect();
  }

  async openFile(file: Blob): Promise<LoadedRom> {
    return this.expectRom(await this.request({ kind: "open_file", file }));
  }

  async openCached(): Promise<LoadedRom | null> {
    const reply = await this.request({ kind: "open_cached" });
    return reply.kind === "empty" ? null : this.expectRom(reply);
  }

  async clear(): Promise<void> {
    const reply = await this.request({ kind: "clear" });
    if (reply.kind !== "cleared") throw new RomError("worker", `unexpected reply ${reply.kind}`);
  }

  private expectRom(reply: RomReply): LoadedRom {
    if (reply.kind !== "rom") throw new RomError("worker", `unexpected reply ${reply.kind}`);
    return {
      bytes: new Uint8Array(reply.bytes),
      sha256: reply.sha256,
      source: reply.source,
      storageError: reply.storageError,
    };
  }

  private async request(body: RequestBody): Promise<RomReply> {
    if (this.failure) throw this.failure;
    const id = this.nextId++;
    const reply = await new Promise<RomReply>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.port?.postMessage({ id, ...body });
      } catch (error) {
        this.pending.delete(id);
        reject(new RomError("worker", describe(error)));
      }
    });
    if (reply.kind === "error") throw new RomError(reply.stage, reply.detail);
    return reply;
  }

  private settle(reply: RomReply): void {
    const entry = this.pending.get(reply.id);
    if (!entry) return;
    this.pending.delete(reply.id);
    entry.resolve(reply);
  }

  private connect(): void {
    this.failure = null;
    try {
      const port = this.spawn();
      this.port = port;
      port.addEventListener("message", (event: MessageEvent<RomReply>) => this.settle(event.data));
      port.addEventListener("error", (event) => this.fail(port, errorDetail(event)));
      port.addEventListener("messageerror", () => this.fail(port, "unreadable worker message"));
    } catch (error) {
      this.fail(null, describe(error));
    }
  }

  private fail(port: RomPort | null, detail: string): void {
    if (port !== null && port !== this.port) return;
    port?.terminate();
    this.port = null;
    this.failure = new RomError("worker", detail);
    for (const entry of this.pending.values()) entry.reject(this.failure);
    this.pending.clear();
  }
}
