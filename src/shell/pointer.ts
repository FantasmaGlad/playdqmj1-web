export interface PointerTarget {
  takesPointer(): boolean;
  pointerMove(x: number, y: number): void;
  pointerLeave(): void;
  pointerDown(): void;
}

interface Pixel {
  readonly x: number;
  readonly y: number;
}

function pixelUnder(canvas: HTMLCanvasElement, { clientX, clientY }: PointerEvent): Pixel | null {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const x = Math.floor(((clientX - left) * canvas.width) / width);
  const y = Math.floor(((clientY - top) * canvas.height) / height);
  return x >= 0 && x < canvas.width && y >= 0 && y < canvas.height ? { x, y } : null;
}

export function keepWheel(canvas: HTMLCanvasElement): void {
  canvas.addEventListener("wheel", (event) => event.preventDefault(), { passive: false });
}

export class PointerInput {
  private at: Pixel | null = null;
  private sent: Pixel | null | undefined;
  private held: number | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    page: Document,
    private readonly target: PointerTarget,
  ) {
    canvas.addEventListener("pointerdown", (event) => this.down(event));
    canvas.addEventListener("pointermove", (event) => this.follow(event));
    canvas.addEventListener("pointerup", (event) => this.up(event));
    canvas.addEventListener("pointerleave", (event) => {
      if (event.isPrimary) this.at = null;
    });
    for (const lost of ["pointercancel", "lostpointercapture"] as const) {
      canvas.addEventListener(lost, (event) => this.release(event));
    }
    page.addEventListener("visibilitychange", () => {
      if (page.hidden) this.forget();
    });
    keepWheel(canvas);
  }

  frame(): void {
    if (this.target.takesPointer()) {
      this.send();
      return;
    }
    this.sent = undefined;
    this.held = null;
  }

  private follow(event: PointerEvent): void {
    if (event.isPrimary) this.at = pixelUnder(this.canvas, event);
  }

  private down(event: PointerEvent): void {
    this.follow(event);
    if (!event.isPrimary || event.button !== 0 || !this.target.takesPointer()) return;
    this.canvas.setPointerCapture(event.pointerId);
    if (event.pointerType === "mouse") this.press();
    else this.held = event.pointerId;
  }

  private up(event: PointerEvent): void {
    this.follow(event);
    if (this.release(event) && this.target.takesPointer()) this.press();
  }

  private release(event: PointerEvent): boolean {
    if (event.pointerId !== this.held) return false;
    this.held = null;
    return true;
  }

  private forget(): void {
    this.at = null;
    this.held = null;
  }

  private press(): void {
    if (!this.at) return;
    this.send();
    this.target.pointerDown();
  }

  private send(): void {
    const { at, sent } = this;
    if (at === sent || (at && sent && at.x === sent.x && at.y === sent.y)) return;
    this.sent = at;
    if (at) this.target.pointerMove(at.x, at.y);
    else this.target.pointerLeave();
  }
}
