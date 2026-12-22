import schema from "playdqmj1-contract";
import init, { PlayDqmj1Session } from "playdqmj1-wasm";
import wasmUrl from "playdqmj1-wasm-binary";
import workletWasmUrl from "playdqmj1-worklet-binary";

import { installBridge } from "./bridge.js";
import { ContractValidator } from "./contract.js";
import { RomClient } from "./rom-client.js";
import { describe } from "./rom-protocol.js";
import { Shell, type ShellDom } from "./shell.js";

function element<T extends HTMLElement>(doc: Document, id: string, kind: new () => T): T {
  const found = doc.getElementById(id);
  if (!(found instanceof kind)) throw new Error(`page element #${id} is missing`);
  return found;
}

function queryDom(doc: Document): ShellDom {
  return {
    canvas: element(doc, "screen", HTMLCanvasElement),
    panel: element(doc, "panel", HTMLElement),
    status: element(doc, "status", HTMLElement),
    notice: element(doc, "notice", HTMLElement),
    romInput: element(doc, "rom-input", HTMLInputElement),
  };
}

async function boot(view: Window & typeof globalThis): Promise<void> {
  const dom = queryDom(view.document);
  dom.status.textContent = "Loading engine";
  try {
    const roms = RomClient.ofWorker(ROM_WORKER_URL);
    const [, worklet] = await Promise.all([
      init({ module_or_path: view.fetch(wasmUrl) }),
      view.WebAssembly.compileStreaming(view.fetch(workletWasmUrl)),
    ]);
    const validator = new ContractValidator(schema);
    const session = new PlayDqmj1Session(0);
    const shell = new Shell({ session, dom, roms, validator, worklet, workletUrl: AUDIO_WORKLET_URL }, view);
    installBridge(view, shell);
    await shell.start();
  } catch (error) {
    dom.status.textContent = `Engine failed to start: ${describe(error)}`;
    view.console.error(error);
  }
}

void boot(window);
