import { test as base } from "@playwright/test";

import { startSite } from "./site.mjs";
import { syntheticRom } from "./synthetic-rom.mjs";

export { expect } from "@playwright/test";

export class GamePage {
  constructor(page, site) {
    this.page = page;
    this.site = site;
    this.panel = page.locator("#panel");
    this.status = page.locator("#status");
    this.error = page.locator("#error");
    this.notice = page.locator("#notice");
  }

  async open() {
    await this.page.goto(this.site.origin);
  }

  async ready() {
    await this.page.waitForFunction(() => window.playdqmj1 !== undefined);
  }

  async choose(rom, name = "synthetic.nds") {
    await this.page.setInputFiles("#rom-input", { name, mimeType: "application/octet-stream", buffer: rom });
  }

  snapshot() {
    return this.page.evaluate(() => window.playdqmj1.snapshot());
  }

  setSetting(id, value) {
    return this.page.evaluate(([setting, choice]) => window.playdqmj1.setSetting(setting, choice), [id, value]);
  }

  storedFiles() {
    return this.page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const files = [];
      for await (const [name, handle] of root.entries()) files.push([name, (await handle.getFile()).size]);
      return files.sort();
    });
  }
}

export const test = base.extend({
  siteServer: [async ({}, use) => {
    const site = await startSite("dist");
    await use(site);
    await site.close();
  }, { scope: "worker" }],
  site: async ({ siteServer }, use) => {
    siteServer.reset();
    await use(siteServer);
  },
  game: async ({ page, site }, use) => {
    await use(new GamePage(page, site));
  },
  rom: async ({}, use) => {
    await use(syntheticRom({ fillerBytes: 1 << 20 }));
  },
});
