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
  absent(): void;
  mounted(summary: RomSummary): void;
  failed(message: string, stored: boolean): void;
  log(message: string): void;
}

interface RomSource {
  readonly stored: boolean;
  readonly unreadable: string;
  readonly refused: string;
  read(): Promise<LoadedRom | null>;
  accepted(rom: LoadedRom): void;
}

export class RomLoader {
  private turn = 0;
  private mounted: Uint8Array | null = null;

  constructor(
    private readonly roms: RomClient,
    private readonly engine: RomEngine,
    private readonly validator: ContractValidator,
    private readonly storage: Pick<StorageManager, "persist">,
    private readonly events: RomEvents,
  ) {}

  get bytes(): Uint8Array | null {
    return this.mounted;
  }

  async restore(): Promise<boolean> {
    return this.load({
      stored: true,
      unreadable: "The stored ROM could not be read. Open the ROM file again.",
      refused: "The engine refused the stored ROM, which was removed. Open another ROM file.",
      read: () => this.roms.openCached(),
      accepted: ({ name }) => {
        if (name !== null) void this.check(name);
      },
    });
  }

  async open(file: Blob): Promise<boolean> {
    this.roms.restart();
    this.events.progress("Reading ROM");
    return this.load({
      stored: false,
      unreadable: "The selected file could not be read.",
      refused: "The engine refused the selected file.",
      read: () => this.roms.openFile(file),
      accepted: () => void this.keep(file),
    });
  }

  private async load(source: RomSource): Promise<boolean> {
    const turn = ++this.turn;
    const fail = (summary: string, error: unknown): false => {
      if (turn === this.turn) this.events.failed(`${summary} ${describe(error)}`, source.stored);
      return false;
    };
    let rom: LoadedRom | null;
    try {
      rom = await source.read();
    } catch (error) {
      return fail(source.unreadable, error);
    }
    if (turn !== this.turn) return false;
    if (!rom) {
      this.events.absent();
      return false;
    }
    try {
      this.mount(rom.bytes);
    } catch (error) {
      if (rom.name !== null) await this.roms.discard(rom.name).catch((failure: unknown) => this.events.log(describe(failure)));
      return fail(source.refused, error);
    }
    source.accepted(rom);
    return true;
  }

  private mount(bytes: Uint8Array): void {
    const json = this.engine.load_rom(bytes);
    this.mounted = bytes;
    this.events.mounted(this.validator.parse<RomSummary>("rom_summary", json));
  }

  private async check(name: string): Promise<void> {
    const generation = this.engine.rom_generation();
    try {
      this.show(generation, await this.roms.verify(name));
    } catch (error) {
      const damaged = error instanceof RomError && error.stage === "integrity" && generation === this.engine.rom_generation();
      if (damaged) this.events.failed(`The stored ROM is damaged. Open the ROM file again. ${describe(error)}`, true);
      else this.events.log(describe(error));
    }
  }

  private async keep(file: Blob): Promise<void> {
    const generation = this.engine.rom_generation();
    try {
      const digest = await this.roms.keep(file);
      this.show(generation, digest);
      if (digest.storageError !== null) throw new RomError("storage", digest.storageError);
    } catch (error) {
      this.events.progress(`ROM not kept for the next visit. ${describe(error)}`);
      return;
    }
    const persisted = await this.storage.persist().catch(() => false);
    if (!persisted) this.events.log("The browser may evict the stored ROM when space runs out");
  }

  private show(generation: number, { sha256 }: RomDigest): void {
    if (generation !== this.engine.rom_generation()) return;
    if (!this.engine.set_rom_sha256(generation, sha256)) this.events.log("ROM digest rejected by the engine");
  }
}
