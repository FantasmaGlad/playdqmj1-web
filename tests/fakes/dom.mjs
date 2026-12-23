export class FakeElement extends EventTarget {
  hidden = false;
  textContent = "";
  files = [];
  isConfigured = true;
  contextKind = null;
  next = null;

  getBoundingClientRect() {
    return { left: 0, top: 0, width: 10, height: 10 };
  }

  setPointerCapture() {}

  getContext(kind) {
    this.contextKind ??= kind;
    if (this.contextKind !== kind) return null;
    return kind === "webgpu" ? { unconfigure: () => { this.isConfigured = false; } } : {};
  }

  cloneNode() {
    return Object.assign(new FakeElement(), { id: this.id });
  }

  replaceWith(next) {
    this.next = next;
  }

  press(timeStamp = 0) {
    const mouse = { isPrimary: true, pointerId: 1, pointerType: "mouse", button: 0, clientX: 4, clientY: 5 };
    for (const type of ["pointerdown", "pointerup"]) {
      const event = Object.assign(new Event(type), mouse);
      Object.defineProperty(event, "timeStamp", { value: timeStamp });
      this.dispatchEvent(event);
    }
  }

  click() {
    this.dispatchEvent(new Event("click"));
  }
}

export class FakeResizeObserver {
  static active = new Set();

  constructor(callback) {
    this.callback = callback;
  }

  static report(canvas, width, height) {
    const box = [{ inlineSize: width, blockSize: height }];
    const watching = [...FakeResizeObserver.active].filter((observer) => observer.canvas === canvas);
    for (const { callback } of watching) callback([{ devicePixelContentBoxSize: box, contentBoxSize: box }]);
  }

  observe(canvas) {
    this.canvas = canvas;
    FakeResizeObserver.active.add(this);
  }

  disconnect() {
    FakeResizeObserver.active.delete(this);
  }
}

export function statusDom() {
  const hidden = () => Object.assign(new FakeElement(), { hidden: true });
  return { panel: new FakeElement(), status: new FakeElement(), error: hidden(), reload: hidden(), retry: hidden(), notice: hidden() };
}

export class FakeWindow extends EventTarget {
  ResizeObserver = FakeResizeObserver;
  devicePixelRatio = 1;
  document = Object.assign(new EventTarget(), { hidden: false, documentElement: { lang: "fr" } });
  performance = globalThis.performance;
  console = { info() {}, error() {}, warn() {} };
  navigator = { storage: { persist: async () => true }, userActivation: { isActive: true } };
  popup = null;
  opened = 0;
  reloads = 0;
  location = { reload: () => { this.reloads += 1; } };
  frames = [];
  timers = [];
  watches = new Set();

  requestAnimationFrame(callback) {
    this.frames.push(callback);
  }

  setTimeout(callback) {
    return this.timers.push(callback);
  }

  clearTimeout(id) {
    this.timers[id - 1] = null;
  }

  setInterval(callback) {
    this.watches.add(callback);
    return callback;
  }

  clearInterval(callback) {
    this.watches.delete(callback);
  }

  silence(now) {
    this.performance = { now: () => now };
    for (const callback of this.watches) callback();
  }

  open() {
    this.opened += 1;
    return this.popup?.window ?? null;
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

class FakePopupPage extends EventTarget {
  HTMLCanvasElement = FakeCanvas;
  ResizeObserver = FakeResizeObserver;
  devicePixelRatio = 1;
  location = { pathname: "/secondary.html" };
  canvas = new FakeCanvas();
  document = { readyState: "complete", title: "", documentElement: { lang: "en" }, getElementById: () => this.canvas };
}

const CROSS_ORIGIN_PROPERTIES = new Set(["closed", "close", "focus"]);

export class FakePopup {
  closed = false;
  focused = false;
  foreign = false;
  page = new FakePopupPage();
  window = new Proxy(this, { get: (popup, property) => popup.read(property) });

  read(property) {
    if (CROSS_ORIGIN_PROPERTIES.has(property)) return this[property];
    if (this.foreign) {
      throw new DOMException(`Blocked a frame from accessing "${String(property)}" of a cross-origin frame.`, "SecurityError");
    }
    const value = this.page[property];
    return property in EventTarget.prototype ? value.bind(this.page) : value;
  }

  reload() {
    this.page = new FakePopupPage();
  }

  press(code) {
    this.page.dispatchEvent(Object.assign(new Event("keydown"), { code }));
  }

  focus() {
    this.focused = true;
  }

  close() {
    this.closed = true;
  }
}
