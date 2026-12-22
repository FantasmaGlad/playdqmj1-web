import type { RomEvents } from "./rom-loader.js";
import type { StatusView } from "./status-view.js";

export function romStatus(status: StatusView, log: (message: string) => void): RomEvents {
  return {
    reading: () => status.say("reading"),
    prompt: () => status.say("prompt"),
    mounted: ({ game_code, files }, stored) => {
      status.resolve("stored_rom", "held_rom", "storage");
      if (!stored) status.resolve("rom");
      status.say("indexing", { game: game_code, files });
    },
    failed: (message, cause, stored) => status.fail(stored ? "stored_rom" : "rom", message, { cause }),
    heldBack: () => status.fail("held_rom", "held_back"),
    notKept: (cause) => status.fail("storage", "not_kept", { cause }),
    log,
  };
}
