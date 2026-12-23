export function recordDevices(page, lifetime) {
  return page.addInitScript((longest) => {
    window.devices = [];
    if (!window.GPUAdapter) return;
    const { requestDevice } = GPUAdapter.prototype;
    const { submit } = GPUQueue.prototype;
    GPUAdapter.prototype.requestDevice = async function (...options) {
      const device = await requestDevice.apply(this, options);
      window.devices.push({ device, asked: performance.now() });
      return device;
    };
    if (longest === "one image") {
      GPUQueue.prototype.submit = function (...commands) {
        submit.apply(this, commands);
        const drawn = window.devices.find(({ device }) => device.queue === this);
        setTimeout(() => drawn?.device.destroy());
      };
    }
  }, lifetime);
}
