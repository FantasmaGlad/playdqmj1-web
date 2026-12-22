import type { ContractValidator, RomSummary } from "./contract.js";
import type { LoadedRom, RomClient } from "./rom-client.js";
import { describe } from "./rom-protocol.js";

export interface RomEngine {
  load_rom(rom: Uint8Array): string;
  rom_generation(): number;
  set_rom_sha256(generation: number, hex: string): boolean;
}

export class RomLoader {
  private turn = 0;
  private mounted: Uint8Array | null = null;

  constructor(
    private readonly roms: RomClient,
    private readonly engine: RomEngine,
    private readonly validator: ContractValidator,
    private readonly report: (message: string) => void,
  ) {}

  get bytes(): Uint8Array | null {
    return this.mounted;
  }

  async restore(): Promise<boolean> {
    return this.load(() => this.roms.openCached());
  }

  async open(file: Blob): Promise<boolean> {
    this.roms.restart();
    this.report("Reading ROM");
    return this.load(() => this.roms.openFile(file));
  }

  private async load(read: () => Promise<LoadedRom | null>): Promise<boolean> {
    const turn = ++this.turn;
    try {
      const rom = await read();
      if (turn !== this.turn) return false;
      if (rom) this.mount(rom);
      return rom !== null;
    } catch (error) {
      if (turn === this.turn) this.report(describe(error));
      return false;
    }
  }

  private mount(rom: LoadedRom): void {
    const summary = this.validator.parse<RomSummary>("rom_summary", this.engine.load_rom(rom.bytes));
    this.mounted = rom.bytes;
    if (!this.engine.set_rom_sha256(this.engine.rom_generation(), rom.sha256)) {
      this.report("ROM digest rejected by the engine");
    }
    this.report(`Indexing ${summary.game_code} (${summary.files} files)`);
    if (rom.storageError) this.report(`ROM not kept for the next visit: ${rom.storageError}`);
  }
}
