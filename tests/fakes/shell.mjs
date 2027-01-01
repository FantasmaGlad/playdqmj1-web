import { ContractValidator } from "../../build/js/shell/schema-check.js";
import { RomClient } from "../../build/js/shell/rom-client.js";
import { RomLoader } from "../../build/js/shell/rom-loader.js";
import { recordName } from "../../build/js/shell/rom-protocol.js";
import { romStatus } from "../../build/js/shell/rom-status.js";
import { SETTINGS_KEY, SettingsStore } from "../../build/js/shell/settings-store.js";
import { Shell } from "../../build/js/shell/shell.js";
import { StatusView } from "../../build/js/shell/status-view.js";
import { StoppedCopy } from "../../build/js/shell/stopped-copy.js";
import { FakeElement, FakeWindow, statusDom } from "./dom.mjs";
import { FakePort } from "./port.mjs";
import { FakeSession } from "./session.mjs";
import { shell as text } from "./text.mjs";

const string = { type: "string" };
const settings = {
  display_mode: { type: "string", enum: ["adaptive", "classic_ds", "split_screen", "dual_window"] },
  quality_preset: { type: "string", enum: ["classic", "high", "ultra"] },
  vsync_mode: { type: "string", enum: ["auto", "unlocked"] },
  master_volume: { type: "string", enum: ["0", "50", "100"] },
};
const schema = {
  $defs: {
    ...settings,
    settings: { type: "object", properties: settings, required: Object.keys(settings), additionalProperties: false },
    rom_summary: { type: "object" },
    pointer_target: { type: "string", enum: ["game", "menu_word", "menu"] },
    gpu_summary: { type: "object", properties: { backend: string, adapter: string } },
    ui_event: { type: "object", properties: { event: string, setting: string, value: string } },
  },
};

export class FakeStorage {
  items = new Map();

  constructor(settings = null) {
    if (settings !== null) this.setItem(SETTINGS_KEY, settings);
  }

  getItem(key) {
    return this.items.get(key) ?? null;
  }

  setItem(key, value) {
    this.items.set(key, value);
  }

  removeItem(key) {
    this.items.delete(key);
  }

  get settings() {
    return this.getItem(SETTINGS_KEY);
  }

  set settings(text) {
    this.setItem(SETTINGS_KEY, text);
  }
}

const sha256 = "ab".repeat(32);
const copy = { bytes: new Uint8Array([1]), name: recordName({ size: 1, sha256 }) };

export const empty = ({ id }) => ({ id, kind: "empty" });
export const cached = ({ id, kind }) => (kind === "open_cached"
  ? { id, kind: "rom", bytes: copy.bytes.slice().buffer, name: copy.name }
  : { id, kind: "digest", sha256, storageError: null });

export function mountShell(answer, stored = null, storage = new FakeStorage(stored)) {
  const view = new FakeWindow();
  const session = new FakeSession();
  const dom = statusDom();
  const status = new StatusView(dom, text, view);
  const log = [];
  const validator = new ContractValidator(schema);
  const settings = new SettingsStore(() => storage, (message) => log.push(message));
  const chooser = { opened: 0, refusal: null };
  const chooseRom = () => {
    if (chooser.refusal) throw chooser.refusal;
    chooser.opened += 1;
  };
  const stoppedCopy = new StoppedCopy(() => storage, (message) => log.push(message));
  const loader = new RomLoader(new RomClient(() => new FakePort(answer)), validator, view.navigator.storage, stoppedCopy, romStatus(status, () => {}));
  const canvas = new FakeElement();
  const shell = new Shell({ session, status, loader, chooseRom, validator, settings, text, audio: { scriptUrl: "/audio.js", fetchModule: async () => ({}) } }, canvas, view);
  const start = async () => {
    const restored = loader.restore();
    await shell.start();
    await restored;
  };
  return { view, canvas, session, dom, shell, loader, chooser, start, storage, log };
}
