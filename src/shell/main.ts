import schema from "playdqmj1-contract";
import init, { PlayDqmj1Session } from "playdqmj1-wasm";
import wasmUrl from "playdqmj1-wasm-binary";
import workletWasmUrl from "playdqmj1-worklet-binary";

import { installBridge } from "./bridge.js";
import { ContractValidator } from "./contract.js";
import { RomClient } from "./rom-client.js";
import { bindRomInputs } from "./rom-inputs.js";
import { RomLoader } from "./rom-loader.js";
import { describe } from "./rom-protocol.js";
import { romStatus } from "./rom-status.js";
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

async function boot(view: Window & typeof globalThis): Promise<void> {
  const status = new StatusView(statusDom(view.document), view);
  try {
    const validator = new ContractValidator(schema);
    const roms = RomClient.ofWorker(ROM_WORKER_URL);
    const loader = new RomLoader(roms, validator, view.navigator.storage, romStatus(status, (message) => view.console.info(message)));
    void loader.restore();
    bindRomInputs(view, element(view.document, "rom-input", HTMLInputElement), (file) => void loader.open(file));
    const [, worklet] = await Promise.all([
      init({ module_or_path: view.fetch(wasmUrl) }),
      view.WebAssembly.compileStreaming(view.fetch(workletWasmUrl)),
    ]);
    const canvas = element(view.document, "screen", HTMLCanvasElement);
    const session = new PlayDqmj1Session(0);
    const shell = new Shell({ session, canvas, status, loader, validator, worklet, workletUrl: AUDIO_WORKLET_URL }, view);
    await shell.start();
    installBridge(view, shell);
  } catch (error) {
    status.fail("engine", `Engine failed to start: ${describe(error)}`);
  }
}

void boot(window);
