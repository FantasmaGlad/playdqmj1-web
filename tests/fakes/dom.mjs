export class FakeElement extends EventTarget {
  hidden = false;
  textContent = "";
  files = [];

  getBoundingClientRect() {
    return { width: 10, height: 10 };
  }

  click() {
    this.dispatchEvent(new Event("click"));
  }
}

export class FakeResizeObserver {
  observe() {}
  disconnect() {}
}

export function statusDom() {
  const hidden = () => Object.assign(new FakeElement(), { hidden: true });
  return { panel: new FakeElement(), status: new FakeElement(), error: hidden(), reload: hidden(), notice: hidden() };
}

export class FakeWindow extends EventTarget {
  ResizeObserver = FakeResizeObserver;
  devicePixelRatio = 1;
  document = Object.assign(new EventTarget(), { hidden: false });
  performance = globalThis.performance;
  console = { info() {}, error() {}, warn() {} };
  navigator = { storage: { persist: async () => true } };
  popup = null;
  reloads = 0;
  location = { reload: () => { this.reloads += 1; } };
  frames = [];
  timers = [];

  requestAnimationFrame(callback) {
    this.frames.push(callback);
  }

  setTimeout(callback) {
    return this.timers.push(callback);
  }

  clearTimeout(id) {
    this.timers[id - 1] = null;
  }

  open() {
    return this.popup;
  }

  frame(now) {
    for (const callback of this.frames.splice(0)) callback(now);
  }

  elapse() {
    for (const callback of this.timers.splice(0)) callback?.();
  }
}

class FakeCanvas extends FakeElement {
  width = 0;
  height = 0;
}

export class FakePopup extends EventTarget {
  HTMLCanvasElement = FakeCanvas;
  ResizeObserver = FakeResizeObserver;
  devicePixelRatio = 1;
  closed = false;
  location = { pathname: "/secondary.html" };

  constructor() {
    super();
    this.reload();
  }

  reload() {
    const canvas = new FakeCanvas();
    this.document = { readyState: "complete", getElementById: () => canvas, canvas };
  }

  focus() {}

  close() {
    this.closed = true;
  }
}
