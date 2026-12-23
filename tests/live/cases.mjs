import config from "../../playwright.config.ts";
import { PLAIN_OPTIONS } from "../browser/support/launch-options.mjs";

const { launchOptions } = config.projects.find(({ name }) => name === "chromium").use;

export const CASES = [
  {
    name: "chromium-webgpu",
    browser: "chromium",
    options: { args: [...launchOptions.args, "--mute-audio"] },
    hasAdapter: true,
    backend: "webgpu",
  },
  {
    name: "chromium-fallback",
    browser: "chromium",
    options: PLAIN_OPTIONS.chromium,
    hasAdapter: true,
    backend: "webgl2",
  },
  {
    name: "chromium-webgl2",
    browser: "chromium",
    options: { args: ["--disable-features=WebGPU", "--mute-audio"] },
    hasAdapter: false,
    backend: "webgl2",
  },
  {
    name: "firefox-webgl2",
    browser: "firefox",
    options: PLAIN_OPTIONS.firefox,
    hasAdapter: false,
    backend: "webgl2",
  },
];
