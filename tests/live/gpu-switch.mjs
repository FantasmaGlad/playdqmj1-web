export function installGpuSwitch(page) {
  return page.addInitScript(() => {
    const contexts = new WeakMap();
    const loser = () => {
      const context = contexts.get(document.getElementById("screen"));
      return context instanceof WebGL2RenderingContext ? context.getExtension("WEBGL_lose_context") : null;
    };
    const gpuSwitch = {
      adapters: 0,
      isCut: false,
      cut() {
        this.isCut = true;
        const lost = loser();
        if (lost) lost.loseContext();
        else window.devices.at(-1).device.destroy();
      },
      restore() {
        this.isCut = false;
      },
      blink(darkMs) {
        this.blinked = document.getElementById("screen");
        this.known = window.devices.length;
        const lost = loser();
        if (!lost) return window.devices.at(-1).device.destroy();
        return new Promise((resolve) => {
          this.blinked.addEventListener("webglcontextlost", () => setTimeout(() => lost.restoreContext(), darkMs), { once: true });
          this.blinked.addEventListener("webglcontextrestored", () => {
            this.known = -1;
            resolve();
          }, { once: true });
          lost.loseContext();
        });
      },
      hasReopened() {
        return window.devices.length > this.known;
      },
      keepsScreen() {
        return document.getElementById("screen") === this.blinked;
      },
    };
    window.gpuSwitch = gpuSwitch;
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...options) {
      if (gpuSwitch.isCut && !contexts.has(this)) return null;
      const context = getContext.call(this, kind, ...options);
      if (context) contexts.set(this, context);
      return context;
    };
    if (!window.GPU) return;
    const { requestAdapter } = GPU.prototype;
    GPU.prototype.requestAdapter = async function (...options) {
      const adapter = gpuSwitch.isCut ? null : await requestAdapter.apply(this, options);
      if (adapter) gpuSwitch.adapters += 1;
      return adapter;
    };
  });
}
