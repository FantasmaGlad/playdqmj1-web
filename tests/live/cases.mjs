import config from "../../playwright.config.ts";
import { PLAIN_OPTIONS } from "../browser/support/launch-options.mjs";

const { launchOptions } = config.projects.find(({ name }) => name === "chromium").use;
const SOFTWARE_WEBGPU = { args: [...launchOptions.args, "--mute-audio"] };

export const CASES = [
  {
    name: "chromium-webgpu",
    browser: "chromium",
    options: SOFTWARE_WEBGPU,
    deviceLifetime: "steady",
    hasAdapter: true,
    backend: "webgpu",
  },
  {
    name: "chromium-fallback",
    browser: "chromium",
    options: SOFTWARE_WEBGPU,
    deviceLifetime: "one image",
    hasAdapter: true,
    backend: "webgl2",
  },
  {
    name: "chromium-webgl2",
    browser: "chromium",
    options: { args: ["--disable-features=WebGPU", "--mute-audio"] },
    deviceLifetime: "steady",
    hasAdapter: false,
    backend: "webgl2",
  },
  {
    name: "firefox-webgl2",
    browser: "firefox",
    options: PLAIN_OPTIONS.firefox,
    deviceLifetime: "steady",
    hasAdapter: false,
    backend: "webgl2",
  },
];
