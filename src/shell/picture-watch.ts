const LONGEST_GAP_MS = 3_000;
const LONGEST_WAIT_MS = 30_000;
const STEADY_MS = 1_000;
const LONGEST_STEP_MS = 1_000;

export interface PictureEvents {
  lost(): void;
  stalled(): void;
  returned(): void;
}

export class PictureWatch {
  private missingMs = 0;
  private waitedMs = 0;
  private waitMs = LONGEST_GAP_MS;
  private steadyMs = 0;
  private isTold = false;

  constructor(private readonly events: PictureEvents) {}

  follow(dtMs: number, hasPicture: boolean): void {
    const step = Math.min(dtMs, LONGEST_STEP_MS);
    if (hasPicture) this.show(step);
    else this.miss(step);
  }

  restart(): void {
    this.waitedMs = 0;
    this.waitMs = LONGEST_GAP_MS;
  }

  private show(step: number): void {
    this.steadyMs += step;
    if (this.steadyMs < STEADY_MS) return;
    this.missingMs = 0;
    this.restart();
    if (!this.isTold) return;
    this.isTold = false;
    this.events.returned();
  }

  private miss(step: number): void {
    this.steadyMs = 0;
    this.missingMs += step;
    this.waitedMs += step;
    if (!this.isTold && this.missingMs >= LONGEST_GAP_MS) {
      this.isTold = true;
      this.events.lost();
    }
    if (this.waitedMs < this.waitMs) return;
    this.waitedMs = 0;
    this.waitMs = Math.min(this.waitMs * 2, LONGEST_WAIT_MS);
    this.events.stalled();
  }
}
