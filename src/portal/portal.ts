import { fill, pageText } from "../locales/message.ts";
import type { PortalText } from "../locales/text.ts";
import { boardResults, replayResults, statsResults, statusResults } from "./render.js";
import { getPage, PortalError, type ResponseSource } from "./request.js";
import { Section, type SectionView } from "./section.js";
import {
  type League,
  validateLeaderboardPayload,
  validateReplaysPayload,
  validateServerStatus,
  validateStats,
} from "./validators.js";

const POLL_MS = 30_000;
const PAGE_ENTRIES = 50;
const EXPIRED = 409;

interface Target {
  readonly league: League;
  readonly cursors: readonly string[];
}

interface LoadedView extends SectionView {
  readonly next?: string | null;
}

class Portal {
  private readonly page = document.body.dataset["page"];
  private readonly results = document.getElementById("results")!;
  private readonly message = document.getElementById("message")!;
  private readonly refresh = document.querySelector<HTMLButtonElement>("#refresh")!;
  private readonly leagues = document.querySelectorAll<HTMLButtonElement>("[data-league]");
  private readonly next = document.querySelector<HTMLButtonElement>("#next");
  private readonly previous = document.querySelector<HTMLButtonElement>("#previous");
  private readonly sections: readonly Section[];
  private target: Target = { league: "vanilla", cursors: [] };
  private shown: Target = this.target;
  private continuation: string | null = null;
  private active: AbortController | undefined;
  private timer: number | undefined;
  private source: ResponseSource = "preload";
  private retryAt = 0;
  private pending = true;

  constructor(private readonly text: PortalText) {
    const parts = this.page === "status" ? 2 : 1;
    this.sections = Array.from({ length: parts }, () => new Section(text.update_failed));
  }

  start(): void {
    this.refresh.addEventListener("click", () => this.restart(this.target.league));
    this.leagues.forEach((button) => button.addEventListener("click", () => {
      this.restart(button.dataset["league"] === "untested" ? "untested" : "vanilla");
    }));
    this.next?.addEventListener("click", () => {
      if (this.continuation) this.turnTo([...this.shown.cursors, this.continuation]);
    });
    this.previous?.addEventListener("click", () => this.turnTo(this.shown.cursors.slice(0, -1)));
    document.addEventListener("visibilitychange", () => this.visibilityChanged());
    this.visibilityChanged();
    this.source = "server";
  }

  private restart(league: League): void {
    this.leagues.forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset["league"] === league));
    });
    void this.load({ league, cursors: [] }, false);
  }

  private turnTo(cursors: readonly string[]): void {
    void this.load({ league: this.shown.league, cursors }, true);
  }

  private visibilityChanged(): void {
    if (document.hidden) {
      window.clearTimeout(this.timer);
      this.active?.abort();
    } else if (this.retryAt) {
      this.scheduleRetry();
    } else if (this.pending || this.page === "status") {
      void this.load(this.target, false);
    }
  }

  private updatePager(busy: boolean): void {
    if (!this.previous || !this.next) return;
    const index = this.shown.cursors.length;
    document.getElementById("pager")!.hidden = !index && !this.continuation;
    this.previous.disabled = busy || !index;
    this.next.disabled = busy || !this.continuation;
    document.getElementById("position")!.textContent = fill(this.text.position, { page: index + 1 });
  }

  private requests(target: Target, signal: AbortSignal): Promise<LoadedView>[] {
    if (this.page === "status") {
      return [
        getPage("/api/v1/status", validateServerStatus, signal, this.source).then((data) => ({ data, nodes: () => statusResults(this.text, data) })),
        getPage("/api/v1/stats", validateStats, signal, this.source).then((data) => ({ data, nodes: () => statsResults(this.text, data) })),
      ];
    }
    return [this.page === "leaderboards" ? this.board(target, signal) : this.replays(target, signal)];
  }

  private async board({ league, cursors }: Target, signal: AbortSignal): Promise<LoadedView> {
    const query = new URLSearchParams({ league });
    const cursor = cursors.at(-1);
    if (cursor) query.set("cursor", cursor);
    const data = await getPage(`/api/v1/leaderboards?${query}`, validateLeaderboardPayload, signal, this.source);
    if (data.league !== league || (data.items[0]?.rank ?? 1) !== cursors.length * PAGE_ENTRIES + 1) {
      throw new PortalError("mismatched");
    }
    return { data, nodes: () => boardResults(this.text, data), next: data.nextCursor };
  }

  private async replays({ cursors }: Target, signal: AbortSignal): Promise<LoadedView> {
    const cursor = cursors.at(-1);
    const url = `/api/v1/replays${cursor ? `?cursor=${cursor}` : ""}`;
    const data = await getPage(url, validateReplaysPayload, signal, this.source);
    return { data, nodes: () => replayResults(this.text, data), next: data.nextCursor };
  }

  private scheduleRetry(): void {
    const remaining = this.retryAt - Date.now();
    this.refresh.disabled = remaining > 0;
    this.leagues.forEach((button) => { button.disabled = remaining > 0; });
    this.updatePager(remaining > 0);
    if (remaining > 0) {
      this.timer = window.setTimeout(() => this.scheduleRetry(), Math.min(remaining, POLL_MS));
      return;
    }
    this.retryAt = 0;
    if (this.page === "status") void this.load(this.target, false);
    else this.message.textContent = this.text.ready;
  }

  private async load(target: Target, focus: boolean): Promise<void> {
    window.clearTimeout(this.timer);
    this.target = target;
    if (document.hidden) return;
    if (Date.now() < this.retryAt) {
      this.scheduleRetry();
      return;
    }
    this.active?.abort();
    this.active = new AbortController();
    const { signal } = this.active;
    this.pending = true;
    this.updatePager(true);
    this.message.removeAttribute("data-error");
    if (this.sections.every((section) => section.isEmpty)) this.message.textContent = this.text.loading;
    this.results.setAttribute("aria-busy", "true");
    const outcomes = await Promise.allSettled(this.requests(target, signal));
    if (signal.aborted) return;
    this.show(target, outcomes);
    const errors = outcomes.flatMap((outcome) => (outcome.status === "rejected" ? [outcome.reason as unknown] : []));
    this.explain(errors);
    if (focus) (errors.length ? this.refresh : this.results).focus();
    this.complete();
  }

  private show(target: Target, outcomes: PromiseSettledResult<LoadedView>[]): void {
    const sameLeague = target.league === this.shown.league;
    const changes = outcomes.map((outcome, index) => {
      const section = this.sections[index]!;
      if (outcome.status === "fulfilled") return section.accept(outcome.value);
      return sameLeague ? section.markOutdated() : section.clear();
    });
    if (changes.includes(true)) this.results.replaceChildren(...this.sections.flatMap((section) => section.elements()));
    const [first] = outcomes;
    if (first?.status === "fulfilled") {
      this.shown = target;
      this.continuation = first.value.next ?? null;
    } else if (!sameLeague || (first?.reason instanceof PortalError && first.reason.status === EXPIRED)) {
      this.shown = { league: target.league, cursors: [] };
      this.continuation = null;
    }
  }

  private explain(errors: unknown[]): void {
    const messages = errors.map((error) => (error instanceof PortalError
      ? fill(this.text.errors[error.reason], error.values)
      : this.text.errors.unreachable));
    this.message.textContent = [...new Set(messages)].join(" ");
    if (errors.length) this.message.setAttribute("data-error", "");
    const waitMs = Math.max(0, ...errors.map((error) => (error instanceof PortalError ? error.waitMs : 0)));
    if (waitMs) this.retryAt = Date.now() + waitMs;
  }

  private complete(): void {
    this.active = undefined;
    this.pending = false;
    this.updatePager(false);
    this.results.setAttribute("aria-busy", "false");
    if (this.retryAt) this.scheduleRetry();
    else if (this.page === "status") this.timer = window.setTimeout(() => void this.load(this.target, false), POLL_MS);
  }
}

new Portal(pageText<PortalText>(document)).start();
