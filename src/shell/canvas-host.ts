import type { PlayDqmj1Session } from "playdqmj1-wasm";

import type { GpuSummary } from "./contract.js";
import { DeviceWatch } from "./device-watch.js";
import { PictureWatch } from "./picture-watch.js";
import { PointerInput, type PointerTarget } from "./pointer.js";
import type { ContractValidator } from "./schema-check.js";
import { CanvasSizer } from "./surface.js";

const SPARE_BACKEND: GpuSummary["backend"] = "webgl2";

export interface CanvasEvents {
  pictureLost(): void;
  pictureReturned(): void;
  deviceLost(): void;
  replaced(): void;
}

export class CanvasHost {
  private readonly picture: PictureWatch;
  private readonly device: DeviceWatch;
  private sizer: CanvasSizer;
  private pointer: PointerInput;
  private drawnBy: GpuSummary["backend"] | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private readonly view: Window & typeof globalThis,
    private readonly session: PlayDqmj1Session,
    private readonly target: PointerTarget,
    private readonly events: CanvasEvents,
  ) {
    this.sizer = new CanvasSizer(canvas, view);
    this.pointer = new PointerInput(canvas, view.document, target);
    this.picture = new PictureWatch({
      lost: () => events.pictureLost(),
      stalled: () => this.renewSpare(),
      returned: () => events.pictureReturned(),
    });
    this.device = new DeviceWatch(() => events.deviceLost());
  }

  get backend(): GpuSummary["backend"] | null {
    return this.drawnBy;
  }

  fit(): void {
    const size = this.sizer.take();
    if (size) this.session.resize(size.width, size.height, size.dpr);
  }

  async open(validator: ContractValidator): Promise<void> {
    const summary = await this.session.probe_gpu_for_canvas(this.canvas);
    this.drawnBy = validator.parse<GpuSummary>("gpu_summary", summary).backend;
  }

  prepare(): void {
    if (this.session.wants_canvas()) {
      this.replace();
      this.picture.restart();
    }
    this.fit();
    this.pointer.frame();
  }

  follow(dt: number, isShown: boolean): void {
    if (this.drawnBy === null) return;
    const hasPicture = this.session.has_picture();
    if (!isShown && !hasPicture) this.release();
    if (this.drawnBy === "webgpu") this.device.follow(this.canvas, hasPicture);
    this.picture.follow(dt, hasPicture);
  }

  private renewSpare(): void {
    if (this.drawnBy === SPARE_BACKEND) this.replace();
  }

  private release(): void {
    if (this.drawnBy === "webgpu") this.canvas.getContext("webgpu")?.unconfigure();
  }

  private replace(): void {
    const worn = this.canvas;
    this.release();
    this.view.console.warn(`The graphics device did not come back on ${this.drawnBy}, trying ${SPARE_BACKEND} on another canvas`);
    this.canvas = worn.cloneNode() as HTMLCanvasElement;
    worn.replaceWith(this.canvas);
    this.sizer.disconnect();
    this.pointer.disconnect();
    this.sizer = new CanvasSizer(this.canvas, this.view);
    this.pointer = new PointerInput(this.canvas, this.view.document, this.target);
    this.drawnBy = SPARE_BACKEND;
    this.events.replaced();
    this.session.replace_canvas(this.canvas);
  }
}
