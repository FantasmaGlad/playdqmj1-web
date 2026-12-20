export class FrameScheduler {
  private running = false;
  private unlocked = false;
  private rafId: number | null = null;
  private channel: MessageChannel | null = null;
  private lastTs = 0;

  constructor(private readonly onTick: (dtMs: number) => void) {}

  setUnlocked(unlocked: boolean): void {
    if (this.unlocked === unlocked) {
      return;
    }
    this.unlocked = unlocked;
    if (this.running) {
      this.stop();
      this.start();
    }
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastTs = performance.now();
    if (this.unlocked && typeof MessageChannel !== "undefined") {
      const ch = new MessageChannel();
      this.channel = ch;
      ch.port1.onmessage = () => {
        if (!this.running) {
          return;
        }
        this.step(performance.now());
        ch.port2.postMessage(null);
      };
      ch.port2.postMessage(null);
      return;
    }
    const frame = (now: number): void => {
      if (!this.running) {
        return;
      }
      this.step(now);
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
    if (this.channel) {
      this.channel.port1.onmessage = null;
      this.channel = null;
    }
  }

  private step(now: number): void {
    const dt = Math.max(0.05, now - this.lastTs);
    this.lastTs = now;
    this.onTick(dt);
  }
}
