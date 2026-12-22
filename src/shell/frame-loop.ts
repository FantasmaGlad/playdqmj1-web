export class FrameLoop {
  private last: number | null = null;
  private running = false;

  constructor(
    private readonly view: Window & typeof globalThis,
    private readonly frame: (dtMs: number) => void,
    private readonly stopped: (error: unknown) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = this.view.performance.now();
    this.view.document.addEventListener("visibilitychange", () => {
      if (this.view.document.hidden) this.last = null;
    });
    this.view.requestAnimationFrame((now) => this.tick(now));
  }

  private tick(now: number): void {
    const dt = this.last === null ? null : Math.max(0, now - this.last);
    this.last = this.view.document.hidden ? null : now;
    try {
      if (dt !== null) this.frame(dt);
    } catch (error) {
      this.stopped(error);
      return;
    }
    this.view.requestAnimationFrame((next) => this.tick(next));
  }
}
