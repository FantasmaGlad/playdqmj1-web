import { createHash } from "node:crypto";

import { expect, test } from "./support/fixtures.mjs";

const PROMPT = "Open a Dragon Quest Monsters: Joker ROM to start";

function digest(rom) {
  return createHash("sha256").update(rom).digest("hex");
}

function record(rom) {
  return [`dqmj1-rom-${rom.length}-${digest(rom)}.nds`, rom.length];
}

test("the first visit prompts for a ROM, displays it and keeps it", async ({ game, rom }) => {
  await game.open();
  await expect(game.status).toHaveText(PROMPT);
  await expect(game.error).toBeHidden();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  await expect.poll(async () => (await game.snapshot()).rom_sha256_prefix).toBe(digest(rom).slice(0, 8));
  expect(await game.snapshot()).toMatchObject({ rom_region: "eur", rom_files: 2, rom_indexed_files: 2 });
  await expect.poll(() => game.storedFiles()).toEqual([record(rom)]);
});

test("the stored ROM opens again after a reload and in a second tab", async ({ game, rom, context, site }) => {
  await game.open();
  await game.choose(rom);
  await expect.poll(() => game.storedFiles()).toEqual([record(rom)]);
  const second = await context.newPage();
  await Promise.all([game.page.reload(), second.goto(site.origin)]);
  for (const page of [game.page, second]) {
    await expect(page.locator("#panel")).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.playdqmj1?.snapshot().rom_sha256_prefix)).toBe(digest(rom).slice(0, 8));
  }
});

test("a refused ROM names its cause and leaves the stored one", async ({ game, rom }) => {
  await game.open();
  await game.choose(rom);
  await expect.poll(() => game.storedFiles()).toEqual([record(rom)]);
  const refused = Buffer.from(rom);
  refused[0] ^= 0xff;
  await game.choose(refused);
  await expect(game.notice).toContainText("The engine refused the selected file.");
  await expect(game.notice).toContainText("rom rejected");
  await game.page.reload();
  await expect(game.panel).toBeHidden();
  expect(await game.storedFiles()).toEqual([record(rom)]);
});

test("a truncated copy is removed with its cause", async ({ game, rom }) => {
  await game.open();
  await game.ready();
  await game.page.evaluate(async ([name, size]) => {
    const root = await navigator.storage.getDirectory();
    const file = await (await root.getFileHandle(name, { create: true })).createWritable();
    await file.write(new Uint8Array(size));
    await file.close();
  }, [record(rom)[0], 4096]);
  await game.page.reload();
  await expect(game.error).toContainText("The stored ROM could not be read.");
  await expect(game.error).toContainText(`4096 of ${rom.length} bytes`);
  await expect(game.status).toHaveText(PROMPT);
  expect(await game.storedFiles()).toEqual([]);
});

test("a stored copy that differs from its digest is removed and reported", async ({ game, rom }) => {
  await game.open();
  await game.choose(rom);
  await expect.poll(() => game.storedFiles()).toEqual([record(rom)]);
  await game.page.evaluate(async ([name, position]) => {
    const root = await navigator.storage.getDirectory();
    const file = await (await root.getFileHandle(name)).createWritable({ keepExistingData: true });
    await file.write({ type: "write", position, data: new Uint8Array([0xee]) });
    await file.close();
  }, [record(rom)[0], rom.length - 1]);
  await game.page.reload();
  await expect(game.error).toContainText("does not match its SHA-256 digest");
  await expect(game.panel).toBeVisible();
  expect(await game.storedFiles()).toEqual([]);
});

test("a ROM chosen while the engine loads is opened", async ({ game, rom, site }) => {
  const release = site.hold(/playdqmj1_wasm_bg.*\.wasm$/);
  await game.open();
  await game.choose(rom);
  await expect(game.status).toHaveText("Reading ROM");
  release();
  await expect(game.panel).toBeHidden();
});

test("the page works again after its ROM worker fails", async ({ game, rom, site }) => {
  site.gone.push(/rom-worker/);
  await game.open();
  await expect(game.error).toContainText("ROM worker failed");
  await expect(game.status).toHaveText(PROMPT);
  site.gone.length = 0;
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  await expect(game.error).toHaveText("");
});
