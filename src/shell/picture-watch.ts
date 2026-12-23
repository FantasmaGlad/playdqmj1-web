const LONGEST_GAP_MS = 3_000;
const STEADY_MS = 1_000;
const LONGEST_STEP_MS = 1_000;

export interface PictureEvents {
  lost(): void;
  stalled(): void;
  returned(): void;
}

export class PictureWatch {
  private missingMs = 0;
  private stallMs = LONGEST_GAP_MS;
  private steadyMs = 0;
  private isTold = false;

  constructor(private readonly events: PictureEvents) {}

  follow(dtMs: number, hasPicture: boolean): void {
    const step = Math.min(dtMs, LONGEST_STEP_MS);
    if (hasPicture) this.show(step);
    else this.miss(step);
  }

  private show(step: number): void {
    this.steadyMs += step;
    if (this.steadyMs < STEADY_MS) return;
    this.missingMs = 0;
    this.stallMs = LONGEST_GAP_MS;
    if (!this.isTold) return;
    this.isTold = false;
    this.events.returned();
  }

  private miss(step: number): void {
    this.steadyMs = 0;
    this.missingMs += step;
    if (this.missingMs < this.stallMs) return;
    this.stallMs *= 2;
    if (!this.isTold) this.events.lost();
    this.isTold = true;
    this.events.stalled();
  }
}
