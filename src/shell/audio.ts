import type { WasmSession } from "./types.js";

export class DsAudioEngine {
  private ctx: AudioContext | null = null;
  private worklet: AudioWorkletNode | null = null;
  private running = false;

  isRunning(): boolean {
    return this.running;
  }

  async toggle(session: WasmSession | null): Promise<boolean> {
    if (this.running) {
      await this.stop();
      return false;
    }
    if (!session) {
      return false;
    }
    await this.start(session);
    return this.running;
  }

  async start(session: WasmSession): Promise<void> {
    if (this.running || typeof AudioContext === "undefined") {
      return;
    }
    const ctx = new AudioContext({ sampleRate: 48_000 });
    await ctx.audioWorklet.addModule("/audio-worklet.js");
    const node = new AudioWorkletNode(ctx, "ds-audio-processor", {
      outputChannelCount: [2],
    });
    node.port.onmessage = (event: MessageEvent<{ type?: string; frames?: number }>) => {
      if (event.data?.type === "need" && this.running) {
        const frames = Math.min(4096, Math.max(256, event.data.frames ?? 1024));
        const pcm = session.render_audio_block(frames);
        node.port.postMessage(pcm);
      }
    };
    node.connect(ctx.destination);
    await ctx.resume();
    this.ctx = ctx;
    this.worklet = node;
    this.running = true;
    const initial = session.render_audio_block(2048);
    node.port.postMessage(initial);
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.worklet) {
      this.worklet.disconnect();
      this.worklet = null;
    }
    if (this.ctx) {
      await this.ctx.close();
      this.ctx = null;
    }
  }
}
