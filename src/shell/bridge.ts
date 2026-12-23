import type { DebugSnapshot, SettingId, Settings } from "./contract.js";

export const API_VERSION = 1;

export interface BridgeHost {
  readonly version: string;
  loadRom(file: Blob): Promise<boolean>;
  keyDown(code: string, repeat?: boolean, command?: boolean, shift?: boolean): boolean;
  keyUp(code: string): void;
  settings(): Settings;
  setSetting(setting: SettingId, value: string): boolean;
  snapshot(): DebugSnapshot;
}

export interface PlayDqmj1Api extends BridgeHost {
  readonly api_version: typeof API_VERSION;
  readonly isolated: boolean;
}

declare global {
  interface Window {
    playdqmj1?: PlayDqmj1Api;
  }
}

export function installBridge(view: Window, host: BridgeHost): PlayDqmj1Api {
  const api: PlayDqmj1Api = Object.freeze({
    api_version: API_VERSION,
    version: host.version,
    isolated: view.crossOriginIsolated,
    loadRom: (file: Blob) => host.loadRom(file),
    keyDown: (code: string, repeat = false, command = false, shift = false) => host.keyDown(code, repeat, command, shift),
    keyUp: (code: string) => host.keyUp(code),
    settings: () => host.settings(),
    setSetting: (setting: SettingId, value: string) => host.setSetting(setting, value),
    snapshot: () => host.snapshot(),
  });
  view.playdqmj1 = api;
  return api;
}
