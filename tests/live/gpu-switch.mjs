export function installGpuSwitch(page) {
  return page.addInitScript(() => {
    const contexts = new WeakMap();
    let device = null;
    const gpuSwitch = {
      adapters: 0,
      isCut: false,
      cut() {
        this.isCut = true;
        const context = contexts.get(document.getElementById("screen"));
        if (context instanceof WebGL2RenderingContext) context.getExtension("WEBGL_lose_context").loseContext();
        else device.destroy();
      },
      restore() {
        this.isCut = false;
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
    const { requestDevice } = GPUAdapter.prototype;
    GPU.prototype.requestAdapter = async function (...options) {
      const adapter = gpuSwitch.isCut ? null : await requestAdapter.apply(this, options);
      if (adapter) gpuSwitch.adapters += 1;
      return adapter;
    };
    GPUAdapter.prototype.requestDevice = async function (...options) {
      device = await requestDevice.apply(this, options);
      return device;
    };
  });
}
