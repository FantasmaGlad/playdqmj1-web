import type { PointerTargetId } from "./contract.js";

const REPEAT_MS = 500;
const REPEAT_DISTANCE = 24;

export interface PointerTarget {
  takesPointer(): boolean;
  pointerMove(x: number, y: number): void;
  pointerLeave(): void;
  pointerTarget(): PointerTargetId;
  pointerDown(): void;
  displayGesture(): void;
}

interface Pixel {
  readonly x: number;
  readonly y: number;
}

interface Press {
  readonly id: number;
  readonly aimed: PointerTargetId;
}

type Moment = Pick<PointerEvent, "clientX" | "clientY" | "timeStamp">;

function pixelUnder(canvas: HTMLCanvasElement, { clientX, clientY }: PointerEvent): Pixel | null {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const x = Math.floor(((clientX - left) * canvas.width) / width);
  const y = Math.floor(((clientY - top) * canvas.height) / height);
  return x >= 0 && x < canvas.width && y >= 0 && y < canvas.height ? { x, y } : null;
}

function isRepeat(last: Moment, next: Moment): boolean {
  return next.timeStamp - last.timeStamp < REPEAT_MS
    && Math.abs(next.clientX - last.clientX) < REPEAT_DISTANCE
    && Math.abs(next.clientY - last.clientY) < REPEAT_DISTANCE;
}

export function keepWheel(canvas: HTMLCanvasElement): void {
  canvas.addEventListener("wheel", (event) => event.preventDefault(), { passive: false });
}

export class PointerInput {
  private readonly listening = new AbortController();
  private at: Pixel | null = null;
  private sent: Pixel | null | undefined;
  private held: Press | null = null;
  private acted: Moment | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    page: Document,
    private readonly target: PointerTarget,
  ) {
    const { signal } = this.listening;
    canvas.addEventListener("pointerdown", (event) => this.down(event), { signal });
    canvas.addEventListener("pointermove", (event) => this.follow(event), { signal });
    canvas.addEventListener("pointerup", (event) => this.up(event), { signal });
    canvas.addEventListener("pointerleave", (event) => {
      if (event.isPrimary) this.forget();
    }, { signal });
    for (const lost of ["pointercancel", "lostpointercapture"] as const) {
      canvas.addEventListener(lost, (event) => this.release(event), { signal });
    }
    page.addEventListener("visibilitychange", () => {
      if (page.hidden) this.forget();
    }, { signal });
    keepWheel(canvas);
  }

  disconnect(): void {
    this.listening.abort();
  }

  frame(): void {
    this.send();
    if (this.held && this.held.aimed !== "game" && !this.isStillOn(this.held)) this.held = null;
  }

  private follow(event: PointerEvent): void {
    if (event.isPrimary) this.at = pixelUnder(this.canvas, event);
  }

  private down(event: PointerEvent): void {
    this.follow(event);
    if (!event.isPrimary || !this.target.takesPointer()) return;
    this.held = null;
    this.send();
    const aimed = this.target.pointerTarget();
    if (aimed === "game") {
      if (!this.acted || !isRepeat(this.acted, event)) this.held = { id: event.pointerId, aimed };
      return;
    }
    if (event.button !== 0) return;
    this.canvas.setPointerCapture(event.pointerId);
    if (event.pointerType === "mouse") this.press(event);
    else this.held = { id: event.pointerId, aimed };
  }

  private up(event: PointerEvent): void {
    this.follow(event);
    const held = this.release(event);
    if (!held || !this.target.takesPointer()) return;
    if (held.aimed === "game") {
      this.target.displayGesture();
      return;
    }
    this.send();
    if (this.isStillOn(held)) this.press(event);
  }

  private release(event: PointerEvent): Press | null {
    const { held } = this;
    if (event.pointerId !== held?.id) return null;
    this.held = null;
    return held;
  }

  private forget(): void {
    this.at = null;
    this.held = null;
  }

  private isStillOn({ aimed }: Press): boolean {
    return this.target.pointerTarget() === aimed;
  }

  private press({ clientX, clientY, timeStamp }: Moment): void {
    if (!this.at) return;
    this.acted = { clientX, clientY, timeStamp };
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
