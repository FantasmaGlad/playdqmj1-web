export class FrameScheduler {
  private running = false;
  private cap30Fps = false;
  private rafId: number | null = null;
  private lastTs = 0;

  constructor(private readonly onTick: (dtMs: number, nowMs: number) => void) {}

  setCap30Fps(enabled: boolean): void {
    this.cap30Fps = enabled;
  }

  isCap30Fps(): boolean {
    return this.cap30Fps;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastTs = performance.now();
    const frame = (now: number): void => {
      if (!this.running) {
        return;
      }
      const rawDt = now - this.lastTs;
      const minInterval = this.cap30Fps ? 32.5 : 0.2;
      if (rawDt >= minInterval) {
        this.lastTs = now;
        this.onTick(Math.min(rawDt, 250.0), now);
      }
      this.rafId = requestAnimationFrame(frame);
    };
    this.rafId = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
