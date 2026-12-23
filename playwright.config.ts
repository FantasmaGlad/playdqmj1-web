import { defineConfig } from "@playwright/test";

const CI = process.env["CI"] !== undefined;
const SOFTWARE_GPU = [
  "--enable-unsafe-webgpu",
  "--enable-unsafe-swiftshader",
  "--enable-features=Vulkan",
  "--use-webgpu-adapter=swiftshader",
  "--use-vulkan=swiftshader",
  "--use-angle=swiftshader",
];

export default defineConfig({
  testDir: "tests/browser",
  outputDir: "build/browser-results",
  timeout: 30_000,
  forbidOnly: CI,
  retries: 0,
  reporter: "list",
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium", launchOptions: { args: SOFTWARE_GPU } },
    },
    {
      name: "firefox",
      use: {
        browserName: "firefox",
        headless: !CI,
        launchOptions: {
          firefoxUserPrefs: {
            "dom.webgpu.enabled": true,
            "gfx.webgpu.ignore-blocklist": true,
            "webgl.force-enabled": true,
            "media.volume_scale": "0.0",
          },
        },
      },
    },
  ],
});
