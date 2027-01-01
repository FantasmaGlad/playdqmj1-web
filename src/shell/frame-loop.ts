const SILENT_MS = 1_000;
const WATCH_MS = 100;

export class FrameLoop {
  private last: number | null = null;
  private heard = 0;
  private watch = 0;
  private running = false;

  constructor(
    private readonly view: Window & typeof globalThis,
    private readonly frame: (dtMs: number, isShown: boolean) => void,
    private readonly stopped: (error: unknown) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.heard = this.view.performance.now();
    this.last = this.view.document.hidden ? null : this.heard;
    this.view.document.addEventListener("visibilitychange", () => {
      if (this.view.document.hidden) this.last = null;
      this.heard = this.view.performance.now();
    });
    this.watch = this.view.setInterval(() => this.wake(this.view.performance.now()), WATCH_MS);
    this.view.requestAnimationFrame((now) => this.tick(now));
  }

  hurry(): void {
    this.heard = Math.min(this.heard, this.view.performance.now() - SILENT_MS + WATCH_MS);
  }

  private tick(now: number): void {
    if (!this.running) return;
    this.heard = this.view.performance.now();
    this.step(now, true);
    if (this.running) this.view.requestAnimationFrame((next) => this.tick(next));
  }

  private wake(now: number): void {
    if (now - this.heard >= SILENT_MS) this.step(now, false);
  }

  private step(now: number, isShown: boolean): void {
    const dt = this.last === null ? null : Math.max(0, now - this.last);
    this.last = this.view.document.hidden ? null : Math.max(now, this.last ?? now);
    try {
      if (dt !== null) this.frame(dt, isShown);
    } catch (error) {
      this.running = false;
      this.view.clearInterval(this.watch);
      this.stopped(error);
    }
  }
}
