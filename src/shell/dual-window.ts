import { keepWheel } from "./pointer.js";
import { describe } from "./rom-protocol.js";
import type { ShellText } from "../locales/text.ts";
import type { CausedMessage } from "./status-view.js";
import { CanvasSizer } from "./surface.js";

export interface SecondarySurface {
  attach_secondary_canvas(canvas: HTMLCanvasElement): boolean;
  detach_secondary_canvas(): void;
  resize_secondary(width: number, height: number): void;
}

export interface DualWindowEvents {
  attached(view: Window): void;
  closed(): void;
  failed(message: CausedMessage, cause?: string): void;
}

const POPUP_NAME = "playdqmj1-bottom-screen";
const POPUP_URL = "/secondary.html";
const POPUP_FEATURES = "popup,width=512,height=384";
const CANVAS_ID = "bottom-screen";

function reachablePage(popup: Window): Document | null {
  try {
    return popup.document;
  } catch {
    return null;
  }
}

export class DualWindow {
  private popup: (Window & typeof globalThis) | null = null;
  private page: Document | null = null;
  private sizer: CanvasSizer | null = null;

  constructor(
    private readonly surface: SecondarySurface,
    private readonly opener: Window,
    private readonly events: DualWindowEvents,
    private readonly text: Pick<ShellText, "bottom_window" | "bottom_screen">,
  ) {}

  get isOpen(): boolean {
    return this.popup !== null && !this.popup.closed;
  }

  open(): boolean {
    if (this.isOpen) {
      this.popup?.focus();
      return true;
    }
    const popup = this.opener.open(POPUP_URL, POPUP_NAME, POPUP_FEATURES) as (Window & typeof globalThis) | null;
    if (!popup) {
      this.events.failed("dual_blocked");
      return false;
    }
    this.popup = popup;
    return true;
  }

  close(): void {
    const popup = this.popup;
    if (!popup) return;
    this.release();
    popup.close();
  }

  frame(): void {
    const popup = this.popup;
    if (!popup) return;
    if (popup.closed) {
      this.release();
      this.events.closed();
      return;
    }
    const page = reachablePage(popup);
    if (this.page && this.page !== page) this.detach();
    if (page && !this.page) this.attach(popup, page);
    const size = this.sizer?.take();
    if (size) this.surface.resize_secondary(size.width, size.height);
  }

  private attach(popup: Window & typeof globalThis, page: Document): void {
    if (popup.location.pathname !== POPUP_URL || page.readyState !== "complete") return;
    const canvas = page.getElementById(CANVAS_ID);
    if (!(canvas instanceof popup.HTMLCanvasElement)) {
      this.fail("dual_no_canvas");
      return;
    }
    page.documentElement.lang = this.opener.document.documentElement.lang;
    page.title = this.text.bottom_window;
    canvas.ariaLabel = this.text.bottom_screen;
    keepWheel(canvas);
    const sizer = new CanvasSizer(canvas, popup);
    const size = sizer.take();
    try {
      this.surface.attach_secondary_canvas(canvas);
      if (size) this.surface.resize_secondary(size.width, size.height);
      this.sizer = sizer;
      this.page = page;
      this.events.attached(popup);
    } catch (error) {
      sizer.disconnect();
      this.fail("dual_surface_failed", describe(error));
    }
  }

  private fail(message: CausedMessage, cause?: string): void {
    this.close();
    this.events.closed();
    this.events.failed(message, cause);
  }

  private release(): void {
    this.popup = null;
    this.detach();
  }

  private detach(): void {
    this.sizer?.disconnect();
    this.sizer = null;
    this.page = null;
    this.surface.detach_secondary_canvas();
  }
}
