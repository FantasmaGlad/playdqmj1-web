import { ContractValidator } from "../../build/js/shell/contract.js";
import { RomClient } from "../../build/js/shell/rom-client.js";
import { RomLoader } from "../../build/js/shell/rom-loader.js";
import { romStatus } from "../../build/js/shell/rom-status.js";
import { SETTINGS_KEY, SettingsStore } from "../../build/js/shell/settings-store.js";
import { Shell } from "../../build/js/shell/shell.js";
import { StatusView } from "../../build/js/shell/status-view.js";
import { FakeElement, FakeWindow, statusDom } from "./dom.mjs";
import { FakePort } from "./port.mjs";
import { FakeSession } from "./session.mjs";

const text = { type: "string" };
const settings = {
  display_mode: { type: "string", enum: ["adaptive", "classic_ds", "split_screen", "dual_window"] },
  quality_preset: { type: "string", enum: ["classic", "high", "ultra"] },
  vsync_mode: { type: "string", enum: ["auto", "unlocked"] },
};
const schema = {
  $defs: {
    ...settings,
    settings: { type: "object", properties: settings, required: Object.keys(settings), additionalProperties: false },
    rom_summary: { type: "object" },
    gpu_summary: { type: "object", properties: { backend: text, adapter: text } },
    ui_event: { type: "object", properties: { event: text, setting: text, value: text } },
  },
};

export class FakeStorage {
  constructor(document) {
    this.value = document === null ? null : typeof document === "string" ? document : JSON.stringify(document);
  }

  getItem(key) {
    return key === SETTINGS_KEY ? this.value : null;
  }

  setItem(key, value) {
    if (key === SETTINGS_KEY) this.value = value;
  }

  get document() {
    return this.value === null ? null : JSON.parse(this.value);
  }
}

export const empty = ({ id }) => ({ id, kind: "empty" });
export const cached = ({ id, kind }) => (kind === "open_cached"
  ? { id, kind: "rom", bytes: new Uint8Array([1]).buffer, name: "copy" }
  : { id, kind: "digest", sha256: "ab", storageError: null });

export function mountShell(answer, stored = null) {
  const view = new FakeWindow();
  const session = new FakeSession();
  const dom = statusDom();
  const status = new StatusView(dom, view);
  const log = [];
  const validator = new ContractValidator(schema);
  const storage = new FakeStorage(stored);
  const settings = new SettingsStore(() => storage, validator, (message) => log.push(message));
  const loader = new RomLoader(new RomClient(() => new FakePort(answer)), validator, view.navigator.storage, romStatus(status, () => {}));
  const shell = new Shell({ session, canvas: new FakeElement(), status, loader, validator, settings, audio: { scriptUrl: "/audio.js", fetchModule: async () => ({}) } }, view);
  const start = async () => {
    const restored = loader.restore();
    await shell.start();
    await restored;
  };
  return { view, session, dom, shell, start, storage, log };
}
