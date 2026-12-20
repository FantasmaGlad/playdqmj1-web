import type { DisplayModeName, GpuCapabilities } from "./types.js";

export interface CanvasSizeSpec {
  primaryWidth: number;
  primaryHeight: number;
  showSecondary: boolean;
  stageClass: string;
}

export function detectGpuCapabilities(): GpuCapabilities {
  const hasWebGpu = typeof navigator !== "undefined" && "gpu" in navigator;
  let hasWebGl2 = false;
  if (typeof document !== "undefined") {
    try {
      const probe = document.createElement("canvas");
      hasWebGl2 = probe.getContext("webgl2") !== null;
    } catch {
      hasWebGl2 = false;
    }
  } else if (typeof WebGL2RenderingContext !== "undefined") {
    hasWebGl2 = true;
  }
  const preferred = hasWebGpu ? "webgpu" : hasWebGl2 ? "webgl2" : "none";
  return {
    webgpu: hasWebGpu,
    webgl2: hasWebGl2,
    preferred,
  };
}

export function computeCanvasSpec(
  mode: DisplayModeName,
  containerWidth: number,
  containerHeight: number,
): CanvasSizeSpec {
  const safeW = Math.max(1, Math.floor(containerWidth));
  const safeH = Math.max(1, Math.floor(containerHeight));
  switch (mode) {
    case "classic_ds":
      return {
        primaryWidth: 256,
        primaryHeight: 192,
        showSecondary: true,
        stageClass: "stage mode-classic",
      };
    case "split_screen":
      return {
        primaryWidth: Math.max(1, Math.floor(safeW / 2)),
        primaryHeight: safeH,
        showSecondary: true,
        stageClass: "stage mode-split",
      };
    case "adaptive":
    case "dual_window":
      return {
        primaryWidth: safeW,
        primaryHeight: safeH,
        showSecondary: false,
        stageClass: "stage mode-adaptive",
      };
  }
}

export function applyViewportLayout(
  stage: HTMLElement,
  primary: HTMLCanvasElement,
  secondary: HTMLCanvasElement,
  mode: DisplayModeName,
): CanvasSizeSpec {
  const rect = stage.getBoundingClientRect();
  const spec = computeCanvasSpec(mode, rect.width || 1280, rect.height || 720);
  stage.className = spec.stageClass;
  primary.width = spec.primaryWidth;
  primary.height = spec.primaryHeight;
  secondary.hidden = !spec.showSecondary;
  if (spec.showSecondary) {
    secondary.width = spec.primaryWidth;
    secondary.height = spec.primaryHeight;
  }
  return spec;
}
