import { setTimeout as sleep } from "node:timers/promises";

import { outputLevel, tapSpeakers } from "../browser/support/speakers.mjs";
import { installGpuSwitch } from "./gpu-switch.mjs";

const POLL_MS = 200;

export class Visit {
  constructor(page, { origin, rom, wanted }) {
    this.page = page;
    this.origin = origin;
    this.rom = rom;
    this.wanted = wanted;
    this.panel = page.locator("#panel");
    this.error = page.locator("#error");
    this.said = { warning: null, error: null };
    page.on("pageerror", ({ message }) => { this.said.error = message; });
    page.on("console", (line) => {
      if (line.type() in this.said && !line.text().startsWith("[")) this.said[line.type()] = line.text();
    });
  }

  static async start(browser, options) {
    const page = await browser.newPage();
    await tapSpeakers(page);
    await installGpuSwitch(page);
    return new Visit(page, options);
  }

  snapshot() {
    return this.page.evaluate(() => window.playdqmj1.snapshot());
  }

  async sound() {
    const { audio_active_channels: channels } = await this.snapshot();
    const time = await this.page.evaluate(() => window.speakers?.context.currentTime ?? 0);
    return { channels, time, level: await outputLevel(this.page) };
  }

  shoot() {
    return this.page.locator("#screen").screenshot();
  }

  async until(limitMs, measure, missing) {
    const end = performance.now() + limitMs;
    for (;;) {
      const found = await measure();
      if (found) return found;
      if (performance.now() >= end) throw new Error(`${missing} after ${limitMs / 1000} s, ${await this.state()}`);
      await sleep(POLL_MS);
    }
  }

  async state() {
    const backend = await this.page.evaluate(() => {
      if (!window.playdqmj1) return "engine not started";
      const { gpu_backend: name, unavailable } = window.playdqmj1.snapshot();
      return `gpu_backend ${name ?? unavailable.find(({ field }) => field === "gpu_backend")?.cause}`;
    });
    const said = this.said.error ?? this.said.warning;
    return said === null ? backend : `${backend}, the console says "${said}"`;
  }
}
