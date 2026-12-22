import { describe } from "./rom-protocol.js";

const KEY = "playdqmj1.stopped_rom.v0";

export class StoppedCopy {
  constructor(
    private readonly storage: () => Storage,
    private readonly log: (message: string) => void,
  ) {}

  is(name: string): boolean {
    try {
      return this.storage().getItem(KEY) === name;
    } catch (error) {
      this.log(`Last engine stop unknown: ${describe(error)}`);
      return false;
    }
  }

  set(name: string | null): void {
    try {
      if (name === null) this.storage().removeItem(KEY);
      else this.storage().setItem(KEY, name);
    } catch (error) {
      this.log(`Last engine stop not stored: ${describe(error)}`);
    }
  }
}
