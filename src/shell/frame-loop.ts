export class FrameLoop {
  private last: number | null = null;
  private running = false;

  constructor(
    private readonly view: Window,
    private readonly frame: (dtMs: number) => void,
    private readonly stopped: (error: unknown) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.view.requestAnimationFrame((now) => this.tick(now));
  }

  private tick(now: number): void {
    if (!this.running) return;
    const dt = this.last === null ? 0 : now - this.last;
    this.last = now;
    try {
      this.frame(dt);
    } catch (error) {
      this.running = false;
      this.stopped(error);
      return;
    }
    this.view.requestAnimationFrame((next) => this.tick(next));
  }
}
