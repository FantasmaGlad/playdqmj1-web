import { digest, expect, GamePage, recordName, test } from "./support/fixtures.mjs";
import { syntheticRom } from "./support/synthetic-rom.mjs";

const PROMPT = "Open a Dragon Quest Monsters: Joker ROM to start";
const UNRECORDED = "dqmj1-rom.nds";
const PART = "dqmj1-rom.part";

test("the first visit prompts for a ROM, displays it and keeps it", async ({ game, rom }) => {
  await game.open();
  await expect(game.status).toHaveText(PROMPT);
  await expect(game.error).toBeHidden();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  await expect.poll(async () => (await game.snapshot()).rom_sha256_prefix).toBe(digest(rom).slice(0, 8));
  expect(await game.snapshot()).toMatchObject({ rom_region: "eur", rom_files: 2, rom_indexed_files: 2 });
  await game.kept(rom);
});

test("the stored ROM opens again after a reload and in a second tab", async ({ game, rom, context, site }) => {
  await game.open();
  await game.choose(rom);
  await game.kept(rom);
  const second = await context.newPage();
  await Promise.all([game.page.reload(), second.goto(site.origin)]);
  for (const page of [game.page, second]) {
    await expect(page.locator("#panel")).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.playdqmj1?.snapshot().rom_sha256_prefix)).toBe(digest(rom).slice(0, 8));
  }
});

test("two tabs that keep different ROMs leave the last one", async ({ game, rom, context, site }) => {
  site.prepend(/rom-worker.*\.js$/, `{
    const { move } = FileSystemFileHandle.prototype;
    const released = new Promise((resolve) => { new BroadcastChannel("move").onmessage = resolve; });
    FileSystemFileHandle.prototype.move = async function (...target) {
      await move.apply(this, target);
      await released;
    };
  }`);
  const other = syntheticRom({ fillerBytes: 2 << 20 });
  const second = new GamePage(await context.newPage(), site);
  await Promise.all([game.open(), second.open()]);
  await Promise.all([game.ready(), second.ready()]);
  await game.choose(rom);
  await game.kept(rom);
  await second.choose(other);
  await expect(second.panel).toBeHidden();
  const waiting = () => second.page.evaluate(async () => (await navigator.locks.query()).pending.length);
  await expect.poll(waiting).toBe(1);
  await second.kept(rom);
  await game.page.evaluate(() => new BroadcastChannel("move").postMessage("done"));
  await expect.poll(async () => (await second.page.evaluate(() => navigator.locks.query())).held.length + (await waiting())).toBe(0);
  await game.kept(other);
  await expect(second.error).toHaveText("");
});

test("a copy stored without a record opens in two tabs and gets its record", async ({ game, rom, context, site }) => {
  await game.storeBeforeVisit({ [UNRECORDED]: rom });
  const second = new GamePage(await context.newPage(), site);
  await Promise.all([game.open(), second.open()]);
  for (const tab of [game, second]) {
    await expect(tab.panel).toBeHidden();
    await expect(tab.error).toHaveText("");
  }
  await game.kept(rom);
});

test("a copy without a record that the engine refuses is removed with its cause", async ({ game, rom }) => {
  const refused = Buffer.from(rom);
  refused[0] ^= 0xff;
  await game.storeBeforeVisit({ [UNRECORDED]: refused });
  await game.open();
  await expect(game.error).toContainText("The engine refused the stored ROM, which was removed.");
  await expect(game.error).toContainText("this is not a Nintendo DS ROM");
  await expect(game.status).toHaveText(PROMPT);
  expect(await game.storedFiles()).toEqual([]);
});

test("a refused ROM names its cause and leaves the stored one", async ({ game, rom }) => {
  await game.open();
  await game.choose(rom);
  await game.kept(rom);
  const refused = Buffer.from(rom);
  refused[0] ^= 0xff;
  await game.choose(refused);
  await expect(game.notice).toContainText("The engine refused the selected file.");
  await expect(game.notice).toContainText("this is not a Nintendo DS ROM");
  await game.page.reload();
  await expect(game.panel).toBeHidden();
  expect(await game.storedFiles()).toEqual([[recordName(rom), rom.length]]);
});

test("a partial file left by an interrupted visit is removed at the next one", async ({ game, rom }) => {
  await game.storeBeforeVisit({ [recordName(rom)]: rom, [PART]: rom.subarray(0, 4096) });
  await game.open();
  await expect(game.panel).toBeHidden();
  await game.kept(rom);
});

test("a ROM that does not fit is played, reported and leaves the stored one alone", async ({ game, rom, site }) => {
  site.prepend(/rom-worker.*\.js$/, `{
    const { write } = FileSystemSyncAccessHandle.prototype;
    FileSystemSyncAccessHandle.prototype.write = function (bytes, options) {
      write.call(this, bytes.subarray(0, 4096), options);
      throw new DOMException("no space available", "QuotaExceededError");
    };
  }`);
  await game.storeBeforeVisit({ [recordName(rom)]: rom });
  await game.open();
  await expect(game.panel).toBeHidden();
  await game.choose(syntheticRom({ fillerBytes: 2 << 20 }));
  await expect(game.notice).toContainText("ROM not kept for the next visit.");
  await expect(game.notice).toBeVisible();
  await expect(game.notice).toContainText("QuotaExceededError: no space available");
  await expect(game.panel).toBeHidden();
  await game.kept(rom);
});

test("a browser without file storage explains it and still plays a ROM", async ({ game, rom, site }) => {
  site.prepend(/rom-worker.*\.js$/, `navigator.storage.getDirectory = async () => {
    throw new DOMException("Security error when calling GetDirectory", "SecurityError");
  };`);
  await game.open();
  await expect(game.error).toContainText("This browser does not let the page keep files");
  await expect(game.error).not.toContainText("The stored ROM");
  await expect(game.status).toHaveText(PROMPT);
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  await expect(game.notice).toContainText("ROM not kept for the next visit.");
});

test("a truncated copy is removed with its cause", async ({ game, rom }) => {
  await game.storeBeforeVisit({ [recordName(rom)]: rom.subarray(0, 4096) });
  await game.open();
  await expect(game.error).toContainText("The stored ROM could not be read.");
  await expect(game.error).toContainText(`4096 of ${rom.length} bytes`);
  await expect(game.status).toHaveText(PROMPT);
  expect(await game.storedFiles()).toEqual([]);
});

test("a stored copy that differs from its digest is removed and reported", async ({ game, rom }) => {
  const altered = Buffer.from(rom);
  altered[altered.length - 1] ^= 0xff;
  await game.storeBeforeVisit({ [recordName(rom)]: altered });
  await game.open();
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

test("the stored ROM opens when a file chosen while the engine loads is refused", async ({ game, rom, site }) => {
  await game.storeBeforeVisit({ [recordName(rom)]: rom });
  const release = site.hold(/playdqmj1_wasm_bg.*\.wasm$/);
  await game.open();
  const refused = Buffer.from(rom);
  refused[0] ^= 0xff;
  await game.choose(refused);
  await expect(game.status).toHaveText("Reading ROM");
  release();
  await expect(game.panel).toBeHidden();
  await expect(game.notice).toBeVisible();
  await expect(game.notice).toContainText("The engine refused the selected file.");
  expect(await game.snapshot()).toMatchObject({ rom_region: "eur", rom_files: 2 });
  await game.kept(rom);
});

async function stopWith(game, rom) {
  await game.breakEngine();
  await game.open();
  await game.choose(rom);
  await expect(game.error).toHaveText("Engine stopped: RuntimeError: unreachable");
  await game.kept(rom);
  await game.reload.click();
}

async function heldBack(game) {
  await expect(game.error).toContainText("The engine stopped while it ran the stored ROM, so that ROM was not opened again.");
  await expect(game.status).toHaveText(PROMPT);
  await expect(game.retry).toBeVisible();
  await game.advances();
  expect((await game.snapshot()).rom_files).toBe(null);
}

test("a stored ROM that stopped the engine opens again only when the player asks", async ({ game, rom }) => {
  await stopWith(game, rom);
  await heldBack(game);
  await game.page.reload();
  await heldBack(game);
  await game.kept(rom);
  await game.retry.click();
  await expect(game.error).toHaveText("Engine stopped: RuntimeError: unreachable");
  await game.reload.click();
  await heldBack(game);
  await game.repairEngine();
  await game.retry.click();
  await expect(game.panel).toBeHidden();
  await game.page.reload();
  await expect(game.panel).toBeHidden();
  await expect(game.error).toHaveText("");
});

test("another ROM opens and replaces the one that stopped the engine", async ({ game, rom }) => {
  await stopWith(game, rom);
  await heldBack(game);
  await game.repairEngine();
  const other = syntheticRom({ fillerBytes: 2 << 20 });
  await game.choose(other);
  await expect(game.panel).toBeHidden();
  await game.kept(other);
  await game.page.reload();
  await expect(game.panel).toBeHidden();
  await expect(game.error).toHaveText("");
});

test("trying again a stored ROM that another tab removed asks for a file", async ({ game, rom }) => {
  await stopWith(game, rom);
  await heldBack(game);
  await game.page.evaluate(async (name) => (await navigator.storage.getDirectory()).removeEntry(name), recordName(rom));
  await game.retry.click();
  await expect(game.retry).toBeHidden();
  await expect(game.error).toHaveText("");
  await expect(game.status).toHaveText(PROMPT);
  await expect(game.page.locator("#rom-input")).toBeFocused();
});

test("a ROM chosen when the engine cannot start is answered", async ({ game, rom, site }) => {
  site.gone.push(/playdqmj1_wasm_bg.*\.wasm$/);
  await game.open();
  await expect(game.error).toContainText("Engine failed to start");
  await game.choose(rom);
  await expect(game.error).toContainText("The ROM was not opened because the engine is not running.");
  await expect(game.status).toHaveText("");
  await expect(game.reload).toBeVisible();
});

test("a ROM chosen while an engine that cannot start loads is answered", async ({ game, rom, site }) => {
  site.gone.push(/playdqmj1_wasm_bg.*\.wasm$/);
  const release = site.hold(/playdqmj1_wasm_bg.*\.wasm$/);
  await game.open();
  await game.choose(rom);
  await expect(game.status).toHaveText("Reading ROM");
  release();
  await expect(game.error).toContainText("Engine failed to start");
  await expect(game.error).toContainText("The ROM was not opened because the engine is not running.");
  await expect(game.status).toHaveText("");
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
