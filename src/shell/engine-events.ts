import type { PlayDqmj1Session } from "playdqmj1-wasm";

import type { UiEvent } from "./contract.js";
import type { Display } from "./display.js";
import { describe } from "./rom-protocol.js";
import type { ContractValidator } from "./schema-check.js";
import type { SettingsStore } from "./settings-store.js";
import type { StatusView } from "./status-view.js";

export interface EngineEventParts {
  readonly session: PlayDqmj1Session;
  readonly status: StatusView;
  readonly validator: ContractValidator;
  readonly settings: SettingsStore;
  chooseRom(): void;
}

export class EngineEvents {
  constructor(
    private readonly parts: EngineEventParts,
    private readonly display: Display,
    private readonly navigator: Navigator,
  ) {}

  answer(json: string | undefined): boolean {
    if (json === undefined) return false;
    this.handle(this.parts.validator.parse<UiEvent>("ui_event", json));
    return true;
  }

  private handle(event: UiEvent): void {
    if (event.event === "open_rom") {
      this.chooseRom();
      return;
    }
    if (event.event === "copy_snapshot") {
      this.navigator.clipboard.writeText(JSON.stringify(event.snapshot)).then(
        () => this.parts.status.say("copied"),
        (error: unknown) => this.parts.status.say("copy_failed", { cause: describe(error) }),
      );
      return;
    }
    if (event.setting === "display_mode") {
      if (!this.display.admits(event.value)) {
        this.parts.session.set_setting("display_mode", this.display.mode);
        return;
      }
      this.display.changed();
    }
    this.parts.settings.follow(this.parts.session.preferences(), event.setting);
  }

  private chooseRom(): void {
    try {
      this.parts.chooseRom();
    } catch (error) {
      this.parts.status.say("chooser_refused", { cause: describe(error) });
    }
  }
}
