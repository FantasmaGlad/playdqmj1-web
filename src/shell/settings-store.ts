import type { SettingId } from "./contract.js";
import { describe } from "./rom-protocol.js";

export const SETTINGS_KEY = "playdqmj1.settings";

const MAX_PREFERENCES_BYTES = 4 << 10;

function settingsOf(preferences: string): Map<string, string> {
  const lines = preferences.split("\n").filter((line) => line.includes("="));
  return new Map(lines.map((line) => [line.slice(0, line.indexOf("=")), line]));
}

export class SettingsStore {
  private known = "";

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

  adopt(preferences: string): void {
    this.known = preferences;
  }

  follow(preferences: string, chosen?: SettingId): boolean {
    if (preferences === this.known && chosen === undefined) return false;
    const known = settingsOf(this.known);
    this.known = preferences;
    try {
      const storage = this.storage();
      const text = storage.getItem(SETTINGS_KEY) ?? "";
      const stored = settingsOf(text.length <= MAX_PREFERENCES_BYTES ? text : "");
      const lines = Array.from(settingsOf(preferences), ([id, line]) => {
        const changed = id === chosen || known.get(id) !== line;
        return `${changed ? line : (stored.get(id) ?? line)}\n`;
      });
      storage.setItem(SETTINGS_KEY, lines.join(""));
    } catch (error) {
      this.log(`Settings not stored: ${describe(error)}`);
    }
    return true;
  }
}
