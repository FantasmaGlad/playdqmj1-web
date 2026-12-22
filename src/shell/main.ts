import schema from "playdqmj1-contract";
import init, { PlayDqmj1Session } from "playdqmj1-wasm";
import wasmUrl from "playdqmj1-wasm-binary";
import workletWasmUrl from "playdqmj1-worklet-binary";

import { installBridge } from "./bridge.js";
import { ContractValidator } from "./contract.js";
import { RomClient } from "./rom-client.js";
import { describe } from "./rom-protocol.js";
import { Shell, type ShellDom } from "./shell.js";
import { type StatusDom, StatusView } from "./status-view.js";

function element<T extends HTMLElement>(doc: Document, id: string, kind: new () => T): T {
  const found = doc.getElementById(id);
  if (!(found instanceof kind)) throw new Error(`page element #${id} is missing`);
  return found;
}

function shellDom(doc: Document): ShellDom {
  return {
    canvas: element(doc, "screen", HTMLCanvasElement),
    romInput: element(doc, "rom-input", HTMLInputElement),
  };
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
    const roms = RomClient.ofWorker(ROM_WORKER_URL);
    const [, worklet] = await Promise.all([
      init({ module_or_path: view.fetch(wasmUrl) }),
      view.WebAssembly.compileStreaming(view.fetch(workletWasmUrl)),
    ]);
    const validator = new ContractValidator(schema);
    const session = new PlayDqmj1Session(0);
    const shell = new Shell({ session, dom: shellDom(view.document), status, roms, validator, worklet, workletUrl: AUDIO_WORKLET_URL }, view);
    installBridge(view, shell);
    await shell.start();
  } catch (error) {
    status.fail("engine", `Engine failed to start: ${describe(error)}`);
  }
}

void boot(window);
