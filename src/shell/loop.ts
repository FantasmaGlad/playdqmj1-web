export class FrameScheduler {
  private running = false;
  private lowLatency = false;
  private rafId: number | null = null;
  private lastTs = 0;

  constructor(private readonly onTick: (dtMs: number, nowMs: number) => void) {}

  setLowLatency(enabled: boolean): void {
    this.lowLatency = enabled;
  }

  isLowLatency(): boolean {
    return this.lowLatency;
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
      this.lastTs = now;
      if (rawDt > 0.2) {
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
