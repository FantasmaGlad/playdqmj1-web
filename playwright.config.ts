import { defineConfig } from "@playwright/test";

const CI = process.env["CI"] !== undefined;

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
      use: { browserName: "chromium", launchOptions: { args: ["--enable-unsafe-webgpu", "--use-webgpu-adapter=swiftshader", "--enable-unsafe-swiftshader"] } },
    },
    {
      name: "firefox",
      use: {
        browserName: "firefox",
        headless: !CI,
        launchOptions: {
          firefoxUserPrefs: { "dom.webgpu.enabled": true, "gfx.webgpu.ignore-blocklist": true, "webgl.force-enabled": true },
        },
      },
    },
  ],
});
