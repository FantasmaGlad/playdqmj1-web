import { FASTEST_OUTPUT_HZ, type SynthCommand, SYNTH_PROCESSOR, type SynthOptions } from "./audio-protocol.js";
import { describe, errorDetail } from "./rom-protocol.js";
import type { CausedMessage } from "./status-view.js";

export interface AudioMessage {
  tag(): number;
  take_payload(): Uint8Array;
  free(): void;
}

export interface AudioSink {
  next_audio_command(): AudioMessage | undefined;
  replay_audio(): void;
  report_audio(words: Uint32Array, latencySeconds?: number): boolean;
  clear_audio_report(): void;
}

export interface AudioAssets {
  readonly scriptUrl: string;
  fetchModule(): Promise<WebAssembly.Module>;
}

export interface AudioEvents {
  failed(message: CausedMessage, cause: string): void;
  working(): void;
  log(message: string): void;
}

const SECOND_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 60_000;

function openContext(): AudioContext {
  const context = new AudioContext({ latencyHint: "interactive" });
  if (context.sampleRate <= FASTEST_OUTPUT_HZ) return context;
  void context.close();
  return new AudioContext({ latencyHint: "interactive", sampleRate: FASTEST_OUTPUT_HZ });
}

interface BrandedNavigator {
  readonly userAgentData?: { readonly brands: readonly { readonly brand: string }[] };
}

export function answersLatency(navigator: Navigator): boolean {
  const { userAgentData } = navigator as BrandedNavigator;
  return userAgentData?.brands.some(({ brand }) => brand === "Chromium") ?? false;
}

export class AudioOutput {
  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private module: Promise<WebAssembly.Module> | null = null;
  private openedAt = 0;
  private retryAt = 0;
  private retryDelay = 0;
  private readonly announced = new Set<string>();

  constructor(
    private readonly assets: AudioAssets,
    private readonly sink: AudioSink,
    private readonly events: AudioEvents,
    private readonly readsLatency: boolean,
  ) {
    if (!readsLatency) events.log("Audio latency not measured: outside Chromium, reading it can freeze the page");
    this.load().catch((error: unknown) => events.log(`Audio preload failed: ${describe(error)}`));
  }

  resume(): void {
    if (performance.now() < this.retryAt) return;
    try {
      const context = this.context ?? this.open();
      if (context.state !== "running") context.resume().catch((error: unknown) => this.fail(context, error));
    } catch (error) {
      this.unavailable(error);
    }
  }

  pump(): void {
    for (let message = this.sink.next_audio_command(); message; message = this.sink.next_audio_command()) {
      if (this.node) this.send(this.node, message);
      message.free();
    }
  }

  private send(node: AudioWorkletNode, message: AudioMessage): void {
    const command: SynthCommand = { tag: message.tag(), payload: message.take_payload() };
    const { buffer } = command.payload;
    node.port.postMessage(command, buffer instanceof ArrayBuffer ? [buffer] : []);
  }

  private load(): Promise<WebAssembly.Module> {
    this.module ??= this.assets.fetchModule().catch((error: unknown) => {
      this.module = null;
      throw error;
    });
    return this.module;
  }

  private open(): AudioContext {
    this.openedAt = performance.now();
    const context = openContext();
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
      if (this.sink.report_audio(event.data, this.latencyOf(context))) this.events.working();
      else this.announce("audio_report_rejected");
    };
    node.onprocessorerror = (event) => this.fail(context, errorDetail(event, "the audio processor stopped"));
    node.connect(context.destination);
    this.sink.replay_audio();
    this.node = node;
  }

  private latencyOf(context: AudioContext): number | undefined {
    if (!this.readsLatency) return undefined;
    const { baseLatency, outputLatency } = context;
    return Number.isFinite(outputLatency) ? baseLatency + outputLatency : undefined;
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
    this.unavailable(error);
    if (context.state !== "closed") context.close().catch((failure: unknown) => this.events.log(describe(failure)));
  }

  private unavailable(error: unknown): void {
    const now = performance.now();
    if (now - this.openedAt >= LONGEST_RETRY_MS) {
      this.retryDelay = 0;
      this.announced.clear();
    }
    this.retryAt = now + this.retryDelay;
    this.retryDelay = Math.min(Math.max(this.retryDelay * 2, SECOND_RETRY_MS), LONGEST_RETRY_MS);
    this.announce("audio_unavailable", describe(error));
  }

  private announce(message: CausedMessage, cause = ""): void {
    const line = cause === "" ? message : `${message}: ${cause}`;
    if (this.announced.has(line)) {
      this.events.log(line);
      return;
    }
    this.announced.add(line);
    this.events.failed(message, cause);
  }
}
