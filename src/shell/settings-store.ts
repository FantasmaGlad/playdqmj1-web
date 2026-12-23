import type { SettingId } from "./contract.js";
import { describe } from "./rom-protocol.js";

export const SETTINGS_KEY = "playdqmj1.settings";

const MAX_PREFERENCES_BYTES = 4 << 10;

function settingsOf(preferences: string): Map<string, string> {
  const lines = preferences.split("\n").filter((line) => line.includes("="));
  return new Map(lines.map((line) => [line.slice(0, line.indexOf("=")), line]));
}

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

  write(chosen: SettingId, preferences: string): void {
    try {
      const storage = this.storage();
      const stored = storage.getItem(SETTINGS_KEY) ?? "";
      const kept = settingsOf(stored.length <= MAX_PREFERENCES_BYTES ? stored : "");
      kept.delete(chosen);
      const lines = Array.from(settingsOf(preferences), ([id, line]) => `${kept.get(id) ?? line}\n`);
      storage.setItem(SETTINGS_KEY, lines.join(""));
    } catch (error) {
      this.log(`Settings not stored: ${describe(error)}`);
    }
  }
}
