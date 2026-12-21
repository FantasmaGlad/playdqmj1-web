import type {
  DebugSnapshot,
  DisplayModeName,
  GpuCapabilities,
  PlayDqmj1Bridge,
  QualityPresetName,
  WasmSession,
} from "./types.js";
import { type FramePacingName, isFramePacing } from "./pacing.js";

export interface BridgeCallbacks {
  getSession: () => WasmSession | null;
  onLoadRom: (bytes: Uint8Array) => Promise<string>;
  onSelectModel: (index: number) => string;
  onSelectSequence: (index: number) => boolean;
  onDisplayMode: (mode: DisplayModeName) => boolean;
  onQuality: (preset: QualityPresetName) => boolean;
  onVsync: (unlocked: boolean) => boolean;
  onFramePacing: (mode: FramePacingName) => void;
  onPressF3: (combo: string) => string | null;
  gpu: GpuCapabilities;
}

export function createBridge(callbacks: BridgeCallbacks): PlayDqmj1Bridge {
  return {
    get version(): string {
      return callbacks.getSession()?.version() ?? "0.1.0+dev";
    },
    isolated: typeof crossOriginIsolated === "boolean" ? crossOriginIsolated : false,
    gpu: callbacks.gpu,
    loadRomBytes: (bytes: Uint8Array) => callbacks.onLoadRom(bytes),
    selectModel: (index: number) => callbacks.onSelectModel(index),
    selectSequence: (index: number) => callbacks.onSelectSequence(index),
    setDisplayMode: (mode: DisplayModeName) => callbacks.onDisplayMode(mode),
    setQuality: (preset: QualityPresetName) => callbacks.onQuality(preset),
    setVsyncUnlocked: (unlocked: boolean) => callbacks.onVsync(unlocked),
    setFramePacing(mode: unknown): boolean {
      if (!isFramePacing(mode)) {
        return false;
      }
      callbacks.onFramePacing(mode);
      return true;
    },
    pressF3: (combo: string) => callbacks.onPressF3(combo),
    getSnapshot(): DebugSnapshot | null {
      const session = callbacks.getSession();
      if (!session) {
        return null;
      }
      return JSON.parse(session.debug_snapshot_json()) as DebugSnapshot;
    },
    listModels(): string[] {
      const session = callbacks.getSession();
      if (!session) {
        return [];
      }
      const count = session.model_count();
      const models: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const name = session.model_name(i);
        if (name !== undefined) {
          models.push(name);
        }
      }
      return models;
    },
  };
}

declare global {
  interface Window {
    playdqmj1?: PlayDqmj1Bridge;
  }
}
