import schema from "playdqmj1-contract";
import init, { PlayDqmj1Session } from "playdqmj1-wasm";
import wasmUrl from "playdqmj1-wasm-binary";
import workletWasmUrl from "playdqmj1-worklet-binary";

import type { AudioAssets } from "./audio.js";
import { installBridge } from "./bridge.js";
import { ContractValidator } from "./contract.js";
import { RomClient } from "./rom-client.js";
import { bindRomInputs } from "./rom-inputs.js";
import { RomLoader } from "./rom-loader.js";
import { describe } from "./rom-protocol.js";
import { romStatus } from "./rom-status.js";
import { SettingsStore } from "./settings-store.js";
import { Shell } from "./shell.js";
import { type StatusDom, StatusView } from "./status-view.js";

function element<T extends HTMLElement>(doc: Document, id: string, kind: new () => T): T {
  const found = doc.getElementById(id);
  if (!(found instanceof kind)) throw new Error(`page element #${id} is missing`);
  return found;
}

function statusDom(doc: Document): StatusDom {
  return {
    panel: element(doc, "panel", HTMLElement),
    status: element(doc, "status", HTMLElement),
    error: element(doc, "error", HTMLElement),
    reload: element(doc, "reload", HTMLButtonElement),
    notice: element(doc, "notice", HTMLElement),
  };
}

function audioAssets(view: Window & typeof globalThis): AudioAssets {
  const cacheScript = async (): Promise<void> => {
    const response = await view.fetch(AUDIO_WORKLET_URL);
    if (!response.ok) throw new Error(`audio script answered HTTP ${response.status}`);
    await response.arrayBuffer();
  };
  const compile = (): Promise<WebAssembly.Module> => view.WebAssembly.compileStreaming(view.fetch(workletWasmUrl));
  return {
    scriptUrl: AUDIO_WORKLET_URL,
    fetchModule: async () => (await Promise.all([compile(), cacheScript()]))[0],
  };
}

async function boot(view: Window & typeof globalThis): Promise<void> {
  const status = new StatusView(statusDom(view.document), view);
  status.say("Loading engine");
  try {
    const validator = new ContractValidator(schema);
    const roms = RomClient.ofWorker(ROM_WORKER_URL);
    const loader = new RomLoader(roms, validator, view.navigator.storage, romStatus(status, (message) => view.console.info(message)));
    void loader.restore();
    bindRomInputs(view, element(view.document, "rom-input", HTMLInputElement), (file) => void loader.open(file));
    await init({ module_or_path: view.fetch(wasmUrl) });
    const canvas = element(view.document, "screen", HTMLCanvasElement);
    const session = new PlayDqmj1Session(0);
    const settings = new SettingsStore(() => view.localStorage, validator, (message) => view.console.warn(message));
    const shell = new Shell({ session, canvas, status, loader, validator, settings, audio: audioAssets(view) }, view);
    await shell.start();
    installBridge(view, shell);
  } catch (error) {
    status.fail("engine", `Engine failed to start: ${describe(error)}`);
  }
}

void boot(window);
