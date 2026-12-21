import "./text-shim.js";

import { initSync, WorkletPlayer } from "playdqmj1-worklet";

import { isSynthCommand, REPORTS_PER_SECOND, SYNTH_PROCESSOR, type SynthOptions } from "./audio-protocol.js";

interface ProcessorBase {
  readonly port: MessagePort;
}

interface WorkletScope {
  readonly sampleRate: number;
  readonly AudioWorkletProcessor: new () => ProcessorBase;
  registerProcessor(name: string, processor: new (options: AudioWorkletNodeOptions) => ProcessorBase): void;
}

const scope = globalThis as unknown as WorkletScope;
const MAX_FRAMES = 1_024;

class SynthProcessor extends scope.AudioWorkletProcessor {
  private readonly player: WorkletPlayer;
  private readonly memory: WebAssembly.Memory;
  private view = new Float32Array(0);
  private framesSinceReport = 0;
  private readonly reportInterval: number;

  constructor(options: AudioWorkletNodeOptions) {
    super();
    const { module } = options.processorOptions as SynthOptions;
    this.memory = initSync({ module }).memory;
    this.player = new WorkletPlayer(scope.sampleRate);
    this.reportInterval = Math.max(1, Math.round(scope.sampleRate / REPORTS_PER_SECOND));
    this.port.onmessage = (event: MessageEvent<unknown>) => {
      if (isSynthCommand(event.data)) this.player.apply(event.data.tag, event.data.payload);
    };
  }

  private output(frames: number): Float32Array {
    const ptr = this.player.output_ptr();
    if (this.view.buffer !== this.memory.buffer || this.view.byteOffset !== ptr) {
      this.view = new Float32Array(this.memory.buffer, ptr, MAX_FRAMES * 2);
    }
    return this.view.subarray(0, frames * 2);
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const left = outputs[0]?.[0];
    const right = outputs[0]?.[1];
    if (!left || !right) return true;
    const frames = this.player.render(left.length);
    const pcm = this.output(frames);
    for (let i = 0; i < frames; i += 1) {
      left[i] = pcm[i * 2] ?? 0;
      right[i] = pcm[i * 2 + 1] ?? 0;
    }
    this.framesSinceReport += frames;
    if (this.framesSinceReport >= this.reportInterval) {
      this.framesSinceReport = 0;
      const report = this.player.report();
      this.port.postMessage(report, [report.buffer]);
    }
    return true;
  }
}

scope.registerProcessor(SYNTH_PROCESSOR, SynthProcessor);
