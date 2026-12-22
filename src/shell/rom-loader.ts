import type { ContractValidator, RomSummary } from "./contract.js";
import { type LoadedRom, type RomClient, type RomDigest, RomError } from "./rom-client.js";
import { describe, recordName } from "./rom-protocol.js";
import type { CausedMessage } from "./status-view.js";
import type { StoppedCopy } from "./stopped-copy.js";

export interface RomEngine {
  load_rom(rom: Uint8Array): string;
  rom_generation(): number;
  set_rom_sha256(generation: number, hex: string): boolean;
}

export interface RomEvents {
  reading(): void;
  prompt(): void;
  mounted(summary: RomSummary, stored: boolean): void;
  failed(message: CausedMessage, cause: string, stored: boolean): void;
  heldBack(): void;
  notKept(cause: string): void;
  log(message: string): void;
}

interface RomSource {
  readonly stored: boolean;
  readonly unreadable: CausedMessage;
  readonly refused: CausedMessage;
  read(): Promise<LoadedRom | null>;
  accepted(engine: RomEngine, rom: LoadedRom): void;
}

type Outcome = "mounted" | "failed" | "superseded";

export class RomLoader {
  private turn = 0;
  private mounted: Uint8Array | null = null;
  private copy: string | null = null;
  private lost = false;
  private readonly engine: Promise<RomEngine | null>;
  private resolveEngine: (engine: RomEngine | null) => void = () => {};

  constructor(
    private readonly roms: RomClient,
    private readonly validator: ContractValidator,
    private readonly storage: Pick<StorageManager, "persist">,
    private readonly stoppedCopy: StoppedCopy,
    private readonly events: RomEvents,
  ) {
    this.engine = new Promise((resolve) => { this.resolveEngine = resolve; });
  }

  attach(engine: RomEngine): void {
    this.resolveEngine(engine);
  }

  engineLost(): void {
    this.lost = true;
    if (this.copy !== null) this.stoppedCopy.set(this.copy);
    this.resolveEngine(null);
  }

  get bytes(): Uint8Array | null {
    return this.mounted;
  }

  async restore(): Promise<boolean> {
    const outcome = await this.load({
      stored: true,
      unreadable: "stored_unreadable",
      refused: "stored_refused",
      read: () => this.roms.openCached(),
      accepted: (engine, { name, bytes }) => {
        if (name !== null) void this.check(engine, name, bytes);
      },
    });
    return outcome === "mounted";
  }

  async retry(): Promise<boolean> {
    this.stoppedCopy.set(null);
    return this.restore();
  }

  async open(file: Blob): Promise<boolean> {
    if (this.lost) {
      this.events.failed("not_running", "", false);
      return false;
    }
    this.roms.restart();
    this.events.reading();
    const outcome = await this.load({
      stored: false,
      unreadable: "file_unreadable",
      refused: "file_refused",
      read: () => this.roms.openFile(file),
      accepted: (engine, { bytes }) => void this.keep(engine, file, bytes),
    });
    if (outcome === "failed" && !this.mounted && !this.lost) await this.restore();
    return outcome === "mounted";
  }

  private async load(source: RomSource): Promise<Outcome> {
    const turn = ++this.turn;
    const fail = (message: CausedMessage, error: unknown): Outcome => {
      if (turn !== this.turn) return "superseded";
      this.fail(message, describe(error), source.stored);
      return "failed";
    };
    let rom: LoadedRom | null;
    try {
      rom = await source.read();
    } catch (error) {
      const denied = error instanceof RomError && error.stage === "storage access";
      return fail(denied ? "no_storage" : source.unreadable, error);
    }
    const engine = await this.engine;
    if (turn !== this.turn) return "superseded";
    if (!engine || this.lost) {
      if (!source.stored) this.events.failed("not_running", "", false);
      return "failed";
    }
    if (!rom) {
      this.events.prompt();
      return "failed";
    }
    if (rom.name !== null && this.stoppedCopy.is(rom.name)) {
      this.events.heldBack();
      this.events.prompt();
      return "failed";
    }
    try {
      this.mount(engine, rom);
    } catch (error) {
      if (typeof error !== "string") {
        this.copy = rom.name;
        this.engineLost();
        return fail("engine_failed", error);
      }
      const removed = rom.name === null || await this.discard(rom.name);
      return fail(removed ? source.refused : "stored_not_removed", error);
    }
    source.accepted(engine, rom);
    return "mounted";
  }

  private async discard(name: string): Promise<boolean> {
    try {
      await this.roms.discard(name);
      return true;
    } catch (failure) {
      this.events.log(describe(failure));
      return false;
    }
  }

  private fail(message: CausedMessage, cause: string, stored: boolean): void {
    this.events.failed(message, cause, stored);
    if (stored && !this.lost) this.events.prompt();
  }

  private mount(engine: RomEngine, { bytes, name }: LoadedRom): void {
    const json = engine.load_rom(bytes);
    this.mounted = bytes;
    this.copy = name;
    try {
      this.events.mounted(this.validator.parse<RomSummary>("rom_summary", json), name !== null);
    } catch (error) {
      this.events.log(`ROM summary rejected: ${describe(error)}`);
    }
  }

  private async check(engine: RomEngine, name: string, bytes: Uint8Array): Promise<void> {
    const generation = engine.rom_generation();
    try {
      const digest = await this.roms.verify(name);
      this.recorded(bytes, digest);
      this.show(engine, generation, digest);
    } catch (error) {
      const damaged = error instanceof RomError && error.stage === "integrity" && bytes === this.mounted;
      if (damaged) this.fail("stored_damaged", describe(error), true);
      else this.events.log(describe(error));
    }
  }

  private async keep(engine: RomEngine, file: Blob, bytes: Uint8Array): Promise<void> {
    const generation = engine.rom_generation();
    try {
      const digest = await this.roms.keep(file);
      this.show(engine, generation, digest);
      if (digest.storageError !== null) throw new RomError("storage", digest.storageError);
      this.recorded(bytes, digest);
    } catch (error) {
      this.events.notKept(describe(error));
      return;
    }
    const persisted = await this.storage.persist().catch(() => false);
    if (!persisted) this.events.log("The browser may evict the stored ROM when space runs out");
  }

  private recorded(bytes: Uint8Array, { sha256 }: RomDigest): void {
    if (bytes === this.mounted) this.copy = recordName({ size: bytes.length, sha256 });
    this.stoppedCopy.set(this.lost ? this.copy : null);
  }

  private show(engine: RomEngine, generation: number, { sha256 }: RomDigest): void {
    try {
      if (generation !== engine.rom_generation()) return;
      if (!engine.set_rom_sha256(generation, sha256)) this.events.log("ROM digest rejected by the engine");
    } catch (error) {
      this.events.log(`ROM digest not shown: ${describe(error)}`);
    }
  }
}
