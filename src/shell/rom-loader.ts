import type { ContractValidator, RomSummary } from "./contract.js";
import { type LoadedRom, type RomClient, type RomDigest, RomError } from "./rom-client.js";
import { describe } from "./rom-protocol.js";

export interface RomEngine {
  load_rom(rom: Uint8Array): string;
  rom_generation(): number;
  set_rom_sha256(generation: number, hex: string): boolean;
}

export interface RomEvents {
  progress(message: string): void;
  prompt(): void;
  mounted(summary: RomSummary, stored: boolean): void;
  failed(message: string, stored: boolean): void;
  notKept(message: string): void;
  log(message: string): void;
}

interface RomSource {
  readonly stored: boolean;
  readonly unreadable: string;
  readonly refused: string;
  read(): Promise<LoadedRom | null>;
  accepted(engine: RomEngine, rom: LoadedRom): void;
}

type Outcome = "mounted" | "failed" | "superseded";

const NO_STORAGE = "This browser does not let the page keep files, so the ROM has to be opened at each visit.";
const NOT_RUNNING = "The ROM was not opened because the engine is not running. Reload the page, then open it again.";

export class RomLoader {
  private turn = 0;
  private mounted: Uint8Array | null = null;
  private lost = false;
  private readonly engine: Promise<RomEngine | null>;
  private resolveEngine: (engine: RomEngine | null) => void = () => {};

  constructor(
    private readonly roms: RomClient,
    private readonly validator: ContractValidator,
    private readonly storage: Pick<StorageManager, "persist">,
    private readonly events: RomEvents,
  ) {
    this.engine = new Promise((resolve) => { this.resolveEngine = resolve; });
  }

  attach(engine: RomEngine): void {
    this.resolveEngine(engine);
  }

  engineLost(): void {
    this.lost = true;
    this.resolveEngine(null);
  }

  get bytes(): Uint8Array | null {
    return this.mounted;
  }

  async restore(): Promise<boolean> {
    const outcome = await this.load({
      stored: true,
      unreadable: "The stored ROM could not be read. Open the ROM file again.",
      refused: "The engine refused the stored ROM, which was removed. Open another ROM file.",
      read: () => this.roms.openCached(),
      accepted: (engine, { name }) => {
        if (name !== null) void this.check(engine, name);
      },
    });
    return outcome === "mounted";
  }

  async open(file: Blob): Promise<boolean> {
    if (this.lost) {
      this.events.failed(NOT_RUNNING, false);
      return false;
    }
    this.roms.restart();
    this.events.progress("Reading ROM");
    const outcome = await this.load({
      stored: false,
      unreadable: "The selected file could not be read.",
      refused: "The engine refused the selected file.",
      read: () => this.roms.openFile(file),
      accepted: (engine) => void this.keep(engine, file),
    });
    if (outcome === "failed" && !this.mounted && !this.lost) await this.restore();
    return outcome === "mounted";
  }

  private async load(source: RomSource): Promise<Outcome> {
    const turn = ++this.turn;
    const fail = (summary: string, error: unknown): Outcome => {
      if (turn !== this.turn) return "superseded";
      this.fail(`${summary} ${describe(error)}`, source.stored);
      return "failed";
    };
    let rom: LoadedRom | null;
    try {
      rom = await source.read();
    } catch (error) {
      const denied = error instanceof RomError && error.stage === "storage access";
      return fail(denied ? NO_STORAGE : source.unreadable, error);
    }
    const engine = await this.engine;
    if (turn !== this.turn) return "superseded";
    if (!engine || this.lost) {
      if (!source.stored) this.events.failed(NOT_RUNNING, false);
      return "failed";
    }
    if (!rom) {
      this.events.prompt();
      return "failed";
    }
    try {
      this.mount(engine, rom.bytes, source.stored);
    } catch (error) {
      if (typeof error !== "string") return fail("The engine failed while opening the ROM.", error);
      if (rom.name !== null) await this.roms.discard(rom.name).catch((failure: unknown) => this.events.log(describe(failure)));
      return fail(source.refused, error);
    }
    source.accepted(engine, rom);
    return "mounted";
  }

  private fail(message: string, stored: boolean): void {
    this.events.failed(message, stored);
    if (stored) this.events.prompt();
  }

  private mount(engine: RomEngine, bytes: Uint8Array, stored: boolean): void {
    const json = engine.load_rom(bytes);
    this.mounted = bytes;
    try {
      this.events.mounted(this.validator.parse<RomSummary>("rom_summary", json), stored);
    } catch (error) {
      this.events.log(`ROM summary rejected: ${describe(error)}`);
    }
  }

  private async check(engine: RomEngine, name: string): Promise<void> {
    const generation = engine.rom_generation();
    try {
      this.show(engine, generation, await this.roms.verify(name));
    } catch (error) {
      const damaged = error instanceof RomError && error.stage === "integrity" && generation === engine.rom_generation();
      if (damaged) this.fail(`The stored ROM is damaged. Open the ROM file again. ${describe(error)}`, true);
      else this.events.log(describe(error));
    }
  }

  private async keep(engine: RomEngine, file: Blob): Promise<void> {
    const generation = engine.rom_generation();
    try {
      const digest = await this.roms.keep(file);
      this.show(engine, generation, digest);
      if (digest.storageError !== null) throw new RomError("storage", digest.storageError);
    } catch (error) {
      this.events.notKept(`ROM not kept for the next visit. ${describe(error)}`);
      return;
    }
    const persisted = await this.storage.persist().catch(() => false);
    if (!persisted) this.events.log("The browser may evict the stored ROM when space runs out");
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
