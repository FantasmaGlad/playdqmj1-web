import { type SynthCommand, SYNTH_PROCESSOR, type SynthOptions } from "./audio-protocol.js";
import { describe } from "./rom-protocol.js";

export interface AudioMessage {
  tag(): number;
  take_payload(): Uint8Array;
  free(): void;
}

export interface AudioSink {
  next_audio_command(): AudioMessage | undefined;
  report_audio(words: Uint32Array): boolean;
}

export class AudioOutput {
  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;

  constructor(
    private readonly module: WebAssembly.Module,
    private readonly workletUrl: string,
    private readonly sink: AudioSink,
    private readonly report: (message: string) => void,
  ) {}

  resume(): void {
    if (typeof AudioContext === "undefined") return;
    if (this.context) {
      if (this.context.state === "suspended") this.context.resume().catch((error: unknown) => this.fail(error));
      return;
    }
    const context = new AudioContext({ latencyHint: "interactive" });
    this.context = context;
    this.build(context).catch((error: unknown) => this.fail(error));
  }

  pump(): void {
    const port = this.node?.port;
    if (!port) return;
    for (let message = this.sink.next_audio_command(); message; message = this.sink.next_audio_command()) {
      const command: SynthCommand = { tag: message.tag(), payload: message.take_payload() };
      message.free();
      const { buffer } = command.payload;
      port.postMessage(command, buffer instanceof ArrayBuffer ? [buffer] : []);
    }
  }

  private async build(context: AudioContext): Promise<void> {
    await context.audioWorklet.addModule(this.workletUrl);
    const options: SynthOptions = { module: this.module };
    const node = new AudioWorkletNode(context, SYNTH_PROCESSOR, {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: options,
    });
    node.port.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data instanceof Uint32Array && !this.sink.report_audio(event.data)) {
        this.report("Audio report rejected by the engine");
      }
    };
    node.onprocessorerror = () => this.report("Audio processor stopped after an error");
    node.connect(context.destination);
    this.node = node;
    await context.resume();
  }

  private fail(error: unknown): void {
    this.report(`Audio unavailable: ${describe(error)}`);
  }
}
