import { boardResults, replayResults, statsResults, statusResults } from "./render.js";
import { getPage, PortalError } from "./request.js";
import {
  type League,
  validateLeaderboardPayload,
  validateReplaysPayload,
  validateServerStatus,
  validateStats,
} from "./validators.js";

const POLL_MS = 30_000;

class Portal {
  private readonly page = document.body.dataset["page"];
  private readonly results = document.getElementById("results")!;
  private readonly message = document.getElementById("message")!;
  private readonly refresh = document.querySelector<HTMLButtonElement>("#refresh")!;
  private readonly leagues = document.querySelectorAll<HTMLButtonElement>("[data-league]");
  private readonly next = document.querySelector<HTMLButtonElement>("#next");
  private readonly previous = document.querySelector<HTMLButtonElement>("#previous");
  private league: League = "vanilla";
  private cursors: string[] = [];
  private continuation: string | null = null;
  private active: AbortController | undefined;
  private timer: number | undefined;
  private retryAt = 0;
  private pending = true;

  start(): void {
    this.refresh.addEventListener("click", () => this.restart(this.league));
    this.leagues.forEach((button) => button.addEventListener("click", () => {
      this.restart(button.dataset["league"] === "untested" ? "untested" : "vanilla");
    }));
    this.next?.addEventListener("click", () => {
      if (this.continuation) {
        this.cursors.push(this.continuation);
        void this.load(true);
      }
    });
    this.previous?.addEventListener("click", () => {
      this.cursors.pop();
      void this.load(true);
    });
    document.addEventListener("visibilitychange", () => this.visibilityChanged());
    this.visibilityChanged();
  }

  private restart(league: League): void {
    this.league = league;
    this.leagues.forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset["league"] === league));
    });
    this.cursors = [];
    void this.load(false);
  }

  private visibilityChanged(): void {
    if (document.hidden) {
      window.clearTimeout(this.timer);
      this.active?.abort();
    } else if (this.retryAt) {
      this.scheduleRetry();
    } else if (this.pending || this.page === "status") {
      void this.load(false);
    }
  }

  private showPager(next: string | null): void {
    this.continuation = next;
    if (!this.previous || !this.next) return;
    const index = this.cursors.length;
    document.getElementById("pager")!.hidden = !index && !next;
    this.previous.disabled = !index;
    this.next.disabled = !next;
    document.getElementById("position")!.textContent = `Page ${index + 1}`;
  }

  private async fetchResults(signal: AbortSignal): Promise<void> {
    const cursor = this.cursors.at(-1);
    if (this.page === "status") {
      const status = await getPage("/api/v1/status", validateServerStatus, signal);
      signal.throwIfAborted();
      this.results.replaceChildren(...statusResults(status));
      const stats = await getPage("/api/v1/stats", validateStats, signal);
      signal.throwIfAborted();
      this.results.append(...statsResults(stats));
    } else if (this.page === "leaderboards") {
      const query = new URLSearchParams({ league: this.league });
      if (cursor) query.set("cursor", cursor);
      const board = await getPage(`/api/v1/leaderboards?${query}`, validateLeaderboardPayload, signal);
      signal.throwIfAborted();
      if (board.league !== this.league || (board.items[0]?.rank ?? 1) !== this.cursors.length * 50 + 1) {
        throw new PortalError("The results do not match the requested league or page.");
      }
      this.results.replaceChildren(...boardResults(board));
      this.showPager(board.nextCursor);
    } else if (this.page === "replays") {
      const query = cursor ? `?cursor=${cursor}` : "";
      const catalog = await getPage(`/api/v1/replays${query}`, validateReplaysPayload, signal);
      signal.throwIfAborted();
      this.results.replaceChildren(...replayResults(catalog));
      this.showPager(catalog.nextCursor);
    }
  }

  private scheduleRetry(): void {
    const remaining = this.retryAt - Date.now();
    this.refresh.disabled = remaining > 0;
    this.leagues.forEach((button) => { button.disabled = remaining > 0; });
    if (remaining > 0) {
      this.timer = window.setTimeout(() => this.scheduleRetry(), Math.min(remaining, POLL_MS));
      return;
    }
    this.retryAt = 0;
    if (this.page === "status") void this.load(false);
    else this.message.textContent = "You can refresh the results now.";
  }

  private async load(focus: boolean): Promise<void> {
    window.clearTimeout(this.timer);
    if (document.hidden) return;
    if (Date.now() < this.retryAt) {
      this.scheduleRetry();
      return;
    }
    this.active?.abort();
    this.active = new AbortController();
    const { signal } = this.active;
    this.pending = true;
    this.message.removeAttribute("data-error");
    this.message.textContent = "Loading results…";
    this.results.setAttribute("aria-busy", "true");
    if (this.page !== "status") {
      this.results.replaceChildren();
      document.getElementById("pager")!.hidden = true;
    }
    try {
      await this.fetchResults(signal);
      if (signal.aborted) return;
      this.message.textContent = "";
      if (focus) this.results.focus();
    } catch (error) {
      if (signal.aborted) return;
      this.message.setAttribute("data-error", "");
      this.message.textContent = error instanceof PortalError ? error.message
        : "The server could not be reached. Select Refresh to try again.";
      if (error instanceof PortalError && error.waitMs) this.retryAt = Date.now() + error.waitMs;
      if (focus) this.refresh.focus();
    } finally {
      if (!signal.aborted) this.complete();
    }
  }

  private complete(): void {
    this.active = undefined;
    this.pending = false;
    this.results.setAttribute("aria-busy", "false");
    if (this.retryAt) this.scheduleRetry();
    else if (this.page === "status") this.timer = window.setTimeout(() => void this.load(false), POLL_MS);
  }
}

new Portal().start();
