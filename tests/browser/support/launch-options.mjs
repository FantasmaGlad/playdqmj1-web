export const PLAIN_OPTIONS = {
  chromium: { args: ["--enable-unsafe-webgpu", "--mute-audio"] },
  firefox: { firefoxUserPrefs: { "dom.webgpu.enabled": false, "webgl.force-enabled": true, "media.volume_scale": "0.0" } },
};
