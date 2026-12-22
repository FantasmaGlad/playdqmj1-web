import type { RomEvents } from "./rom-loader.js";
import type { StatusView } from "./status-view.js";

const HELD_BACK = "The engine stopped while it ran the stored ROM, so that ROM was not opened again. Open another ROM file or try this one again.";

export function romStatus(status: StatusView, log: (message: string) => void): RomEvents {
  return {
    progress: (message) => status.say(message),
    prompt: () => status.say("Open a Dragon Quest Monsters: Joker ROM to start"),
    mounted: ({ game_code, files }, stored) => {
      status.resolve("stored_rom", "held_rom", "storage");
      if (!stored) status.resolve("rom");
      status.say(`Indexing ${game_code} (${files} files)`);
    },
    failed: (message, stored) => status.fail(stored ? "stored_rom" : "rom", message),
    heldBack: () => status.fail("held_rom", HELD_BACK),
    notKept: (message) => status.fail("storage", message),
    log,
  };
}
