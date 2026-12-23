import type { EN } from "../locales/en.ts";
import { fill, type Given, type Holding } from "../locales/message.ts";
import type { ShellText } from "../locales/text.ts";

const NOTICE_MS = 6_000;

type EnglishText = typeof EN.shell;

export type ShellMessage = keyof ShellText;
export type CausedMessage = Holding<EnglishText, "cause">;
export type ErrorSource = "engine" | "gpu" | "picture" | "stored_rom" | "held_rom" | "rom" | "storage" | "audio" | "display";

const RELOAD_NEEDED: readonly ErrorSource[] = ["engine", "gpu", "picture"];
const BLOCKING: readonly ErrorSource[] = [...RELOAD_NEEDED, "stored_rom"];
const BESIDE_PROGRESS: readonly ErrorSource[] = ["picture", "storage", "audio", "display"];

export interface StatusDom {
  readonly panel: HTMLElement;
  readonly status: HTMLElement;
  readonly error: HTMLElement;
  readonly reload: HTMLButtonElement;
  readonly retry: HTMLButtonElement;
  readonly notice: HTMLElement;
}

export class StatusView {
  private readonly errors = new Map<ErrorSource, string>();
  private playing = false;
  private noticeTimer = 0;

  constructor(
    private readonly dom: StatusDom,
    private readonly text: ShellText,
    private readonly view: Window & typeof globalThis,
  ) {
    dom.reload.addEventListener("click", () => view.location.reload());
  }

  say<Name extends ShellMessage>(name: Name, ...[values]: Given<EnglishText, Name>): void {
    const message = fill(this.text[name], values);
    this.view.console.info(`${name}: ${message}`);
    if (this.dom.panel.hidden) this.notify(message);
    else this.dom.status.textContent = message;
  }

  fail<Name extends ShellMessage>(source: ErrorSource, name: Name, ...[values]: Given<EnglishText, Name>): void {
    const message = fill(this.text[name], values).trim();
    this.view.console.error(`${name}: ${message}`);
    this.errors.set(source, message);
    if (!BESIDE_PROGRESS.includes(source)) this.dom.status.textContent = "";
    this.render();
    if (this.dom.panel.hidden) this.notify(message);
  }

  resolve(...sources: ErrorSource[]): void {
    if (!this.has(sources)) return;
    for (const source of sources) this.errors.delete(source);
    this.render();
  }

  play(playing: boolean): void {
    if (playing === this.playing) return;
    this.playing = playing;
    this.render();
  }

  private has(sources: readonly ErrorSource[]): boolean {
    return sources.some((source) => this.errors.has(source));
  }

  private render(): void {
    const errors = [...this.errors.values()].join("\n");
    const shown = !this.dom.panel.hidden;
    this.dom.error.textContent = errors;
    this.dom.error.hidden = !errors;
    this.dom.reload.hidden = !this.has(RELOAD_NEEDED);
    this.dom.retry.hidden = !this.errors.has("held_rom");
    this.dom.panel.hidden = this.playing && !this.has(BLOCKING);
    if (shown && this.dom.panel.hidden && errors) this.notify(errors);
  }

  private notify(message: string): void {
    this.dom.notice.textContent = message;
    this.dom.notice.hidden = false;
    this.view.clearTimeout(this.noticeTimer);
    this.noticeTimer = this.view.setTimeout(() => {
      this.dom.notice.hidden = true;
    }, NOTICE_MS);
  }
}
