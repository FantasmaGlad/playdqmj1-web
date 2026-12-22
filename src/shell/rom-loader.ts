import type { ContractValidator, RomSummary } from "./contract.js";
import type { LoadedRom, RomClient, RomDigest } from "./rom-client.js";
import { describe } from "./rom-protocol.js";

export interface RomEngine {
  load_rom(rom: Uint8Array): string;
  rom_generation(): number;
  set_rom_sha256(generation: number, hex: string): boolean;
}

export interface RomEvents {
  report(message: string): void;
  log(message: string): void;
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
    return this.load(() => this.roms.openCached(), async ({ name }) => {
      if (name !== null) await this.settle(this.roms.verify(name));
    });
  }

  async open(file: Blob): Promise<boolean> {
    this.roms.restart();
    this.events.report("Reading ROM");
    return this.load(() => this.roms.openFile(file), async () => {
      if (await this.settle(this.roms.keep(file))) await this.persist();
    });
  }

  private async load(read: () => Promise<LoadedRom | null>, accepted: (rom: LoadedRom) => Promise<void>): Promise<boolean> {
    const turn = ++this.turn;
    try {
      const rom = await read();
      if (!rom || turn !== this.turn) return false;
      await this.mount(rom);
      void accepted(rom).catch((error: unknown) => this.events.report(describe(error)));
      return true;
    } catch (error) {
      if (turn === this.turn) this.events.report(describe(error));
      return false;
    }
  }

  private async mount(rom: LoadedRom): Promise<void> {
    let json: string;
    try {
      json = this.engine.load_rom(rom.bytes);
    } catch (error) {
      if (rom.name !== null) await this.roms.discard(rom.name).catch((failure: unknown) => this.events.report(describe(failure)));
      throw error;
    }
    this.mounted = rom.bytes;
    const summary = this.validator.parse<RomSummary>("rom_summary", json);
    this.events.report(`Indexing ${summary.game_code} (${summary.files} files)`);
  }

  private async settle(pending: Promise<RomDigest>): Promise<boolean> {
    const generation = this.engine.rom_generation();
    const { sha256, storageError } = await pending;
    if (generation === this.engine.rom_generation() && !this.engine.set_rom_sha256(generation, sha256)) {
      this.events.report("ROM digest rejected by the engine");
    }
    if (storageError !== null) this.events.report(`ROM not kept for the next visit: ${storageError}`);
    return storageError === null;
  }

  private async persist(): Promise<void> {
    if (!(await this.storage.persist())) this.events.log("The browser may evict the stored ROM when space runs out");
  }
}
