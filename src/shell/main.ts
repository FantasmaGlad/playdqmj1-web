import schema from "playdqmj1-contract";
import init, { PlayDqmj1Session } from "playdqmj1-wasm";
import wasmUrl from "playdqmj1-wasm-binary";
import workletWasmUrl from "playdqmj1-worklet-binary";

import { pageText } from "../locales/message.ts";
import type { ShellText } from "../locales/text.ts";
import type { AudioAssets } from "./audio.js";
import { installBridge } from "./bridge.js";
import { RomClient } from "./rom-client.js";
import { bindRomInputs } from "./rom-inputs.js";
import { RomLoader } from "./rom-loader.js";
import { describe } from "./rom-protocol.js";
import { romStatus } from "./rom-status.js";
import { ContractValidator } from "./schema-check.js";
import { SettingsStore } from "./settings-store.js";
import { Shell, type ShellParts } from "./shell.js";
import { type StatusDom, StatusView } from "./status-view.js";
import { StoppedCopy } from "./stopped-copy.js";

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
    retry: element(doc, "retry", HTMLButtonElement),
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

function openRoms(
  view: Window & typeof globalThis,
  status: StatusView,
  validator: ContractValidator,
): Pick<ShellParts, "loader" | "chooseRom"> {
  const events = romStatus(status, (message) => view.console.info(message));
  const stoppedCopy = new StoppedCopy(() => view.localStorage, (message) => view.console.warn(message));
  const loader = new RomLoader(RomClient.ofWorker(ROM_WORKER_URL), validator, view.navigator.storage, stoppedCopy, events);
  void loader.restore();
  const input = element(view.document, "rom-input", HTMLInputElement);
  element(view.document, "retry", HTMLButtonElement).addEventListener("click", () => {
    status.resolve("held_rom");
    void loader.retry().then((mounted) => { if (!mounted) input.focus(); });
  });
  const chooseRom = bindRomInputs(view, input, (file) => void loader.open(file));
  return { loader, chooseRom };
}

async function startEngine(
  view: Window & typeof globalThis,
  parts: Pick<ShellParts, "status" | "validator" | "loader" | "chooseRom" | "text">,
): Promise<void> {
  await init({ module_or_path: view.fetch(wasmUrl) });
  const canvas = element(view.document, "screen", HTMLCanvasElement);
  const session = new PlayDqmj1Session(0);
  const settings = new SettingsStore(() => view.localStorage, (message) => view.console.warn(message));
  const shell = new Shell({ ...parts, session, settings, audio: audioAssets(view) }, canvas, view);
  await shell.start();
  installBridge(view, shell);
}

async function boot(view: Window & typeof globalThis): Promise<void> {
  const text = pageText<ShellText>(view.document);
  const status = new StatusView(statusDom(view.document), text, view);
  status.say("loading_engine");
  try {
    const validator = new ContractValidator(schema);
    const roms = openRoms(view, status, validator);
    await startEngine(view, { status, validator, text, ...roms }).catch((error: unknown) => {
      roms.loader.engineLost();
      throw error;
    });
  } catch (error) {
    status.fail("engine", "engine_start_failed", { cause: describe(error) });
  }
}

void boot(window);
