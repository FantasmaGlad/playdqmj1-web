export interface SurfaceSize {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export interface BoxSize {
  readonly inlineSize: number;
  readonly blockSize: number;
}

export function surfaceSize(devicePixels: BoxSize | undefined, css: BoxSize | undefined, dpr: number): SurfaceSize | null {
  if (devicePixels) {
    return { width: Math.round(devicePixels.inlineSize), height: Math.round(devicePixels.blockSize), dpr };
  }
  if (!css) return null;
  return { width: Math.round(css.inlineSize * dpr), height: Math.round(css.blockSize * dpr), dpr };
}

function hasPixels({ width, height }: SurfaceSize): boolean {
  return width > 0 && height > 0;
}

export class CanvasSizer {
  private pending: SurfaceSize | null;
  private readonly observer: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly view: Window & typeof globalThis,
  ) {
    const rect = canvas.getBoundingClientRect();
    this.pending = surfaceSize(undefined, { inlineSize: rect.width, blockSize: rect.height }, view.devicePixelRatio || 1);
    this.observer = new view.ResizeObserver((entries) => this.observe(entries));
    try {
      this.observer.observe(canvas, { box: "device-pixel-content-box" });
    } catch {
      this.observer.observe(canvas, { box: "content-box" });
    }
  }

  take(): SurfaceSize | null {
    const size = this.pending;
    this.pending = null;
    if (size && hasPixels(size) && (this.canvas.width !== size.width || this.canvas.height !== size.height)) {
      this.canvas.width = size.width;
      this.canvas.height = size.height;
    }
    return size;
  }

  disconnect(): void {
    this.observer.disconnect();
  }

  private observe(entries: ResizeObserverEntry[]): void {
    const entry = entries.at(-1);
    if (!entry) return;
    const size = surfaceSize(entry.devicePixelContentBoxSize?.[0], entry.contentBoxSize[0], this.view.devicePixelRatio || 1);
    if (size) this.pending = size;
  }
}
