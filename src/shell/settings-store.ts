import { type ContractValidator, SETTING_IDS, type SettingId, type Settings } from "./contract.js";
import { describe } from "./rom-protocol.js";

export const SETTINGS_KEY = "playdqmj1.settings.v0";

export class SettingsStore {
  constructor(
    private readonly storage: () => Storage,
    private readonly validator: ContractValidator,
    private readonly log: (message: string) => void,
  ) {}

  read(): Partial<Settings> {
    try {
      const json = this.storage().getItem(SETTINGS_KEY);
      return json === null ? {} : this.accepted(JSON.parse(json));
    } catch (error) {
      this.log(`Stored settings ignored: ${describe(error)}`);
      return {};
    }
  }

  write(settings: Settings): void {
    try {
      this.storage().setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      this.log(`Settings not stored: ${describe(error)}`);
    }
  }

  private accepted(document: unknown): Partial<Settings> {
    if (typeof document !== "object" || document === null) throw new Error("not an object");
    const kept: [string, unknown][] = [];
    for (const [id, value] of Object.entries(document)) {
      try {
        if (!SETTING_IDS.includes(id as SettingId)) throw new Error(`unknown setting ${id}`);
        this.validator.validate(id, value);
        kept.push([id, value]);
      } catch (error) {
        this.log(`Stored setting ignored: ${describe(error)}`);
      }
    }
    return Object.fromEntries(kept);
  }
}
