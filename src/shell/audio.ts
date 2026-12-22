import { type SynthCommand, SYNTH_PROCESSOR, type SynthOptions } from "./audio-protocol.js";
import { describe, errorDetail } from "./rom-protocol.js";

export interface AudioMessage {
  tag(): number;
  rom_start(): number;
  rom_end(): number;
  take_payload(): Uint8Array;
  free(): void;
}

export interface AudioSink {
  next_audio_command(): AudioMessage | undefined;
  report_audio(words: Uint32Array): boolean;
  clear_audio_report(): void;
}

export interface AudioAssets {
  readonly scriptUrl: string;
  fetchModule(): Promise<WebAssembly.Module>;
}

export interface AudioEvents {
  report(message: string): void;
  log(message: string): void;
}

interface SentCommand {
  readonly tag: number;
  readonly payload: Uint8Array;
  readonly start: number;
  readonly end: number;
}

export class AudioOutput {
  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private module: Promise<WebAssembly.Module> | null = null;
  private archiveRom: Uint8Array | null = null;
  private readonly sent = new Map<number, SentCommand>();

  constructor(
    private readonly assets: AudioAssets,
    private readonly sink: AudioSink,
    private readonly rom: () => Uint8Array | null,
    private readonly events: AudioEvents,
  ) {
    this.load().catch((error: unknown) => events.log(`Audio preload failed: ${describe(error)}`));
  }

  resume(): void {
    if (typeof AudioContext === "undefined") return;
    try {
      const context = this.context ?? this.open();
      if (context.state !== "running") context.resume().catch((error: unknown) => this.fail(context, error));
    } catch (error) {
      this.events.report(`Audio unavailable: ${describe(error)}`);
    }
  }

  pump(): void {
    if (!this.node) return;
    this.forgetReplacedArchive();
    for (let message = this.sink.next_audio_command(); message; message = this.sink.next_audio_command()) {
      const [tag, start, end] = [message.tag(), message.rom_start(), message.rom_end()];
      const command = { tag, start, end, payload: message.take_payload() };
      message.free();
      this.sent.set(tag, command);
      this.post(this.node, command);
    }
  }

  private forgetReplacedArchive(): void {
    const rom = this.rom();
    if (rom === this.archiveRom) return;
    this.archiveRom = rom;
    for (const [tag, command] of this.sent) if (command.end > 0) this.sent.delete(tag);
  }

  private load(): Promise<WebAssembly.Module> {
    this.module ??= this.assets.fetchModule().catch((error: unknown) => {
      this.module = null;
      throw error;
    });
    return this.module;
  }

  private open(): AudioContext {
    const context = new AudioContext({ latencyHint: "interactive" });
    this.context = context;
    context.addEventListener("statechange", () => this.stateChanged(context));
    this.build(context).catch((error: unknown) => this.fail(context, error));
    return context;
  }

  private async build(context: AudioContext): Promise<void> {
    const options: SynthOptions = { module: await this.load() };
    await context.audioWorklet.addModule(this.assets.scriptUrl);
    if (context !== this.context) return;
    const node = new AudioWorkletNode(context, SYNTH_PROCESSOR, {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: options,
    });
    node.port.onmessage = (event: MessageEvent<unknown>) => {
      if (node !== this.node || !(event.data instanceof Uint32Array)) return;
      if (!this.sink.report_audio(event.data)) this.events.report("Audio report rejected by the engine");
    };
    node.onprocessorerror = (event) => this.fail(context, errorDetail(event, "the audio processor stopped"));
    node.connect(context.destination);
    this.forgetReplacedArchive();
    this.node = node;
    for (const command of [...this.sent.values()].sort((a, b) => b.end - a.end)) this.post(node, command);
  }

  private post(node: AudioWorkletNode, { tag, payload, start, end }: SentCommand): void {
    const rom = this.rom();
    if (end > 0 && (!rom || end > rom.length)) {
      this.events.report("Sound archive outside the loaded ROM");
      return;
    }
    const bytes = end > 0 && rom ? rom.slice(start, end) : payload.slice();
    const command: SynthCommand = { tag, payload: bytes };
    node.port.postMessage(command, bytes.buffer instanceof ArrayBuffer ? [bytes.buffer] : []);
  }

  private stateChanged(context: AudioContext): void {
    if (context !== this.context) return;
    if (context.state === "closed") this.fail(context, "the audio context closed");
    else if (context.state !== "running") this.sink.clear_audio_report();
  }

  private fail(context: AudioContext, error: unknown): void {
    if (context !== this.context) return;
    this.context = null;
    this.node = null;
    this.sink.clear_audio_report();
    this.events.report(`Audio unavailable: ${describe(error)}`);
    if (context.state !== "closed") context.close().catch((failure: unknown) => this.events.log(describe(failure)));
  }
}
