import { createHash } from "node:crypto";

import { expect, test as base } from "@playwright/test";

import { startSite } from "./site.mjs";
import { syntheticRom } from "./synthetic-rom.mjs";

export { expect };

export function digest(rom) {
  return createHash("sha256").update(rom).digest("hex");
}

export function recordName(rom) {
  return `dqmj1-rom-${rom.length}-${digest(rom)}.nds`;
}

export class GamePage {
  constructor(page, site) {
    this.page = page;
    this.site = site;
    this.panel = page.locator("#panel");
    this.status = page.locator("#status");
    this.error = page.locator("#error");
    this.notice = page.locator("#notice");
    this.reload = page.getByRole("button", { name: "Reload" });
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

  async advances() {
    const frame = async () => (await this.snapshot()).frame_index;
    const before = await frame();
    await expect.poll(frame).toBeGreaterThan(before);
  }

  setSetting(id, value) {
    return this.page.evaluate(([setting, choice]) => window.playdqmj1.setSetting(setting, choice), [id, value]);
  }

  async storeBeforeVisit(files) {
    await this.page.goto(`${this.site.origin}/secondary.html`);
    for (const [name, bytes] of Object.entries(files)) {
      await this.page.evaluate(async ([target, base64]) => {
        const root = await navigator.storage.getDirectory();
        const file = await (await root.getFileHandle(target, { create: true })).createWritable();
        await file.write(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
        await file.close();
      }, [name, bytes.toString("base64")]);
    }
  }

  storedFiles() {
    return this.page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const files = [];
      for await (const [name, handle] of root.entries()) {
        try {
          files.push([name, (await handle.getFile()).size]);
        } catch (error) {
          if (error.name !== "NotFoundError") throw error;
        }
      }
      return files.sort();
    });
  }

  async kept(rom) {
    await expect.poll(() => this.storedFiles()).toEqual([[recordName(rom), rom.length]]);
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
