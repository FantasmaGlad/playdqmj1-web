import { errorText } from "./rom.js";
import type { WasmSession } from "./types.js";

const PRIME_BLOCKS = 4;
const PRIME_FRAMES = 2048;

interface WorkletRequest {
  type?: string;
  frames?: number;
  underruns?: number;
}

export class DsAudioEngine {
  private ctx: AudioContext | null = null;
  private graph: Promise<AudioWorkletNode> | null = null;
  private worklet: AudioWorkletNode | null = null;
  private session: WasmSession | null = null;
  private running = false;

  constructor(
    private readonly onState: (active: boolean) => void,
    private readonly onError: (message: string) => void,
  ) {}

  isRunning(): boolean {
    return this.running;
  }

  toggle(session: WasmSession | null): boolean {
    if (this.running) {
      this.stop();
      return false;
    }
    return this.start(session);
  }

  start(session: WasmSession | null): boolean {
    if (!session || typeof AudioContext === "undefined") {
      return false;
    }
    this.session = session;
    if (this.running) {
      return true;
    }
    this.running = true;
    this.onState(true);
    void this.activate();
    return true;
  }

  stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    this.onState(false);
    this.session?.clear_audio_output();
    this.worklet?.port.postMessage({ type: "clear" });
    const ctx = this.ctx;
    if (ctx && ctx.state === "running") {
      ctx.suspend().catch((err: unknown) => this.onError(`Audio suspend failed: ${errorText(err)}`));
    }
  }

  flush(session: WasmSession | null): void {
    if (!this.running || !this.worklet || !session) {
      return;
    }
    this.session = session;
    this.worklet.port.postMessage({ type: "clear" });
    this.prime(this.worklet, session);
  }

  private async activate(): Promise<void> {
    try {
      const node = await this.ensureGraph();
      if (!this.running || !this.ctx) {
        return;
      }
      node.port.postMessage({ type: "clear" });
      if (this.session) {
        this.prime(node, this.session);
      }
      await this.ctx.resume();
    } catch (err) {
      this.graph = null;
      this.worklet = null;
      if (this.running) {
        this.running = false;
        this.onState(false);
      }
      this.onError(`Audio unavailable: ${errorText(err)}`);
    }
  }

  private ensureGraph(): Promise<AudioWorkletNode> {
    this.graph ??= this.buildGraph();
    return this.graph;
  }

  private async buildGraph(): Promise<AudioWorkletNode> {
    const ctx = new AudioContext({ sampleRate: 48_000 });
    this.ctx = ctx;
    try {
      await ctx.audioWorklet.addModule("/audio-worklet.js");
    } catch (err) {
      this.ctx = null;
      await ctx.close();
      throw err;
    }
    const node = new AudioWorkletNode(ctx, "ds-audio-processor", {
      outputChannelCount: [2],
    });
    node.port.onmessage = (event: MessageEvent<WorkletRequest>) => this.serve(node, event.data);
    node.connect(ctx.destination);
    this.worklet = node;
    return node;
  }

  private serve(node: AudioWorkletNode, request: WorkletRequest | undefined): void {
    if (request?.type !== "need" || !this.running || !this.session) {
      return;
    }
    const underruns = request.underruns;
    if (typeof underruns === "number" && Number.isSafeInteger(underruns) && underruns >= 0) {
      this.session.report_audio_underruns(underruns);
    }
    const frames = Math.min(4096, Math.max(256, request.frames ?? PRIME_FRAMES));
    node.port.postMessage(this.session.render_audio_block(frames));
  }

  private prime(node: AudioWorkletNode, session: WasmSession): void {
    for (let i = 0; i < PRIME_BLOCKS; i += 1) {
      node.port.postMessage(session.render_audio_block(PRIME_FRAMES));
    }
  }
}
