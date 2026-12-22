import { describe } from "./rom-protocol.js";

export const SETTINGS_KEY = "playdqmj1.settings";

export class SettingsStore {
  constructor(
    private readonly storage: () => Storage,
    private readonly log: (message: string) => void,
  ) {}

  read(): string {
    try {
      return this.storage().getItem(SETTINGS_KEY) ?? "";
    } catch (error) {
      this.log(`Stored settings ignored: ${describe(error)}`);
      return "";
    }
  }

  write(preferences: string): void {
    try {
      this.storage().setItem(SETTINGS_KEY, preferences);
    } catch (error) {
      this.log(`Settings not stored: ${describe(error)}`);
    }
  }
}
