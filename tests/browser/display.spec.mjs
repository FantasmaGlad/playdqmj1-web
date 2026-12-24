import { expect, recordName, test } from "./support/fixtures.mjs";

const UNTOUCHED_CANVAS_WIDTH = 300;

function boundToEngine(popup) {
  return popup.evaluate((untouched) => {
    const canvas = document.getElementById("bottom-screen");
    return canvas !== null && canvas.width !== untouched && canvas.getContext("2d") === null;
  }, UNTOUCHED_CANVAS_WIDTH);
}

async function openBottomScreen(game) {
  const opened = game.page.waitForEvent("popup");
  expect(await game.setSetting("display_mode", "dual_window")).toBe(true);
  const popup = await opened;
  await expect.poll(() => boundToEngine(popup)).toBe(true);
  return popup;
}

async function openDual(game, rom) {
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  return openBottomScreen(game);
}

function displayMode(game) {
  return game.page.evaluate(() => window.playdqmj1.settings().display_mode);
}

test("the page publishes its interface only once the display is ready", async ({ game, page }) => {
  await game.holdAdapter();
  await game.open();
  await game.asksAdapter();
  expect(await page.evaluate(() => typeof window.playdqmj1)).toBe("undefined");
  await page.evaluate(() => window.giveAdapter());
  await game.ready();
  expect((await game.snapshot()).gpu_backend).toBe("webgpu");
});

test("the diagnostics drawn by the engine reach the page", async ({ game, page, rom }) => {
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  const corner = () => page.screenshot({ clip: { x: 0, y: 0, width: 600, height: 140 } });
  const dark = await corner();
  await page.keyboard.press("F3");
  await expect.poll(async () => (await corner()).equals(dark)).toBe(false);
  expect(await game.snapshot()).toMatchObject({ gpu_backend: "webgpu" });
});

test("the bottom screen and its keyboard come back after the popup reloads", async ({ game, rom }) => {
  const popup = await openDual(game, rom);
  await popup.reload();
  await expect.poll(() => boundToEngine(popup)).toBe(true);
  expect(await displayMode(game)).toBe("dual_window");
  for (const key of ["Escape", "ArrowDown", "ArrowDown", "ArrowRight"]) await popup.keyboard.press(key);
  await expect.poll(async () => (await game.snapshot()).quality_preset).not.toBe("ultra");
});

test("closing the popup returns to the adaptive layout", async ({ game, rom }) => {
  const popup = await openDual(game, rom);
  await popup.close();
  await expect.poll(() => displayMode(game)).toBe("adaptive");
});

const BOTTOM_SCREEN = "**/secondary.html";
const CUTS = {
  "loses the network": async ({ popup, context }) => {
    await context.setOffline(true);
    await Promise.allSettled([popup.reload()]);
    return () => context.setOffline(false);
  },
  "is refused by the server": async ({ popup, context }) => {
    await context.route(BOTTOM_SCREEN, (route) => route.abort("connectionrefused"));
    await Promise.allSettled([popup.reload()]);
    return () => context.unroute(BOTTOM_SCREEN);
  },
  "gets an error page without isolation headers": async ({ popup, context }) => {
    await context.route(BOTTOM_SCREEN, (route) => route.fulfill({ status: 502, contentType: "text/html", body: "bad gateway" }));
    await popup.reload();
    return () => context.unroute(BOTTOM_SCREEN);
  },
  "leaves for another origin": async ({ popup, site }) => {
    await popup.goto(`${site.origin.replace("127.0.0.1", "localhost")}/status`);
    return () => {};
  },
};

for (const [event, cut] of Object.entries(CUTS)) {
  test(`the game keeps running when the bottom screen ${event}`, async ({ game, rom, context, site }) => {
    const popup = await openDual(game, rom);
    const mend = await cut({ popup, context, site });
    await game.advances();
    await expect(game.error).toHaveText("");
    await expect(game.panel).toBeHidden();
    await mend();
    await game.setSetting("display_mode", "adaptive");
    await openBottomScreen(game);
    await game.advances();
  });
}

test("a blocked popup refuses Dual Window and keeps the mode", async ({ game, page }) => {
  await page.addInitScript(() => { window.open = () => null; });
  await game.open();
  await expect(game.status).toContainText("Joker ROM to start");
  expect(await game.setSetting("display_mode", "split_screen")).toBe(true);
  expect(await game.setSetting("display_mode", "dual_window")).toBe(false);
  expect(await displayMode(game)).toBe("split_screen");
  await expect(game.error).toHaveText("Dual Window needs pop-ups to be allowed for this site");
});

const DUAL_KEPT = "display_mode=dual_window\nmaster_volume=35\n";
const AT_REST = "the page is at rest";

async function visitAtRest(game, page, files = {}) {
  await game.storeBeforeVisit(files);
  await page.evaluate((text) => localStorage.setItem("playdqmj1.settings", text), DUAL_KEPT);
  await page.addInitScript(([message, waitsForRom]) => {
    const { open } = window;
    window.open = (...target) => (navigator.userActivation.isActive ? open.apply(window, target) : null);
    const watch = () => {
      const ready = window.playdqmj1 !== undefined && (!waitsForRom || document.getElementById("panel").hidden);
      if (ready && !navigator.userActivation.isActive) console.info(message);
      else requestAnimationFrame(watch);
    };
    if (window.opener === null) requestAnimationFrame(watch);
  }, [AT_REST, Object.keys(files).length > 0]);
  const rest = page.waitForEvent("console", (message) => message.text() === AT_REST);
  await game.open();
  await rest;
}

function storedSettings(page) {
  return page.evaluate(() => localStorage.getItem("playdqmj1.settings"));
}

test("Escape before any other gesture leaves the stored bottom screen to the first one on the game", async ({ game, page, rom }) => {
  await visitAtRest(game, page, { [recordName(rom)]: rom });
  await page.keyboard.press("Escape");
  await game.advances();
  await page.mouse.click(5, 5);
  await game.advances();
  expect(page.context().pages()).toHaveLength(1);
  const opened = page.waitForEvent("popup");
  await page.mouse.click(300, 300);
  const popup = await opened;
  await expect.poll(() => boundToEngine(popup)).toBe(true);
  await expect(game.error).toHaveText("");
  expect(await displayMode(game)).toBe("dual_window");
  expect(await game.setSetting("master_volume", "40")).toBe(true);
  expect(await storedSettings(page)).toMatch(/^display_mode=dual_window$[^]*^master_volume=40$/m);
});

test("the keys that use the menu leave a stored bottom screen closed", async ({ game, page, rom }) => {
  await page.addInitScript(() => {
    window.openings = 0;
    window.open = () => {
      window.openings += 1;
      return null;
    };
  });
  const openings = () => page.evaluate(() => window.openings);
  await visitAtRest(game, page, { [recordName(rom)]: rom });
  await page.keyboard.press("Escape");
  for (let row = 0; row < 7; row += 1) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await game.opensChooser();
  await page.keyboard.press("Escape");
  expect([await openings(), await displayMode(game)]).toEqual([0, "dual_window"]);
  await page.keyboard.press("ArrowDown");
  expect(await openings()).toBe(1);
});

test("the first click on the file choice or on a link does what it says before a stored bottom screen opens", async ({ game, page }) => {
  await visitAtRest(game, page);
  await page.locator(".file-btn").click();
  await game.opensChooser();
  expect(page.context().pages()).toHaveLength(1);
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Leaderboards" }).click();
  expect(new URL((await opened).url()).pathname).toBe("/leaderboards");
  expect(await displayMode(game)).toBe("dual_window");
});

test("a stored bottom screen that the browser blocks is explained at the first gesture", async ({ game, page, rom }) => {
  await game.storeBeforeVisit({ [recordName(rom)]: rom });
  await page.evaluate(() => localStorage.setItem("playdqmj1.settings", "display_mode=dual_window\n"));
  await page.addInitScript(() => { window.open = () => null; });
  await game.open();
  await expect(game.panel).toBeHidden();
  await expect(game.notice).toBeHidden();
  await page.mouse.click(300, 300);
  await expect(game.notice).toHaveText("Dual Window needs pop-ups to be allowed for this site");
  expect(await displayMode(game)).toBe("adaptive");
  await game.setSetting("quality_preset", "classic");
  expect(await storedSettings(page)).toMatch(/^display_mode=dual_window$/m);
});

test("a stored bottom screen opens at the first gesture of a visit", async ({ game, page, rom }) => {
  await game.storeBeforeVisit({ [recordName(rom)]: rom });
  await page.evaluate(() => localStorage.setItem("playdqmj1.settings", "display_mode=dual_window\n"));
  await game.open();
  await expect(game.panel).toBeHidden();
  const opened = page.waitForEvent("popup");
  await page.mouse.click(300, 300);
  const popup = await opened;
  await expect.poll(() => boundToEngine(popup)).toBe(true);
  expect(await displayMode(game)).toBe("dual_window");
  await expect(game.error).toHaveText("");
});

test("a reloaded game takes back its bottom screen at the first gesture", async ({ game, page, rom }) => {
  const popup = await openDual(game, rom);
  await game.kept(rom);
  await popup.evaluate(() => { document.title = "left"; });
  await page.reload();
  await expect(game.panel).toBeHidden();
  await page.mouse.click(300, 300);
  await expect(async () => {
    expect(await popup.title()).not.toBe("left");
    expect(await boundToEngine(popup)).toBe(true);
  }).toPass();
  await expect(game.error).toHaveText("");
});

test("the engine opens the file chooser of the page from its shortcut and from its menu", async ({ game, page, rom }) => {
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  await page.keyboard.press("Control+KeyO");
  await game.opensChooser();
  await page.keyboard.press("Escape");
  for (let row = 0; row < 7; row += 1) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await game.opensChooser(2);
});

test("Dual Window is refused on a WebGL display and the engine keeps running", async ({ game, page, rom }) => {
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, "gpu", { value: undefined }); });
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  expect((await game.snapshot()).gpu_backend).toBe("webgl2");
  expect(await game.setSetting("display_mode", "dual_window")).toBe(false);
  await expect(game.notice).toHaveText("Dual Window needs WebGPU, the display uses webgl2");
  await game.advances();
});

test("settings survive a reload and an unknown value is ignored", async ({ game, page }) => {
  await game.open();
  await game.ready();
  await game.setSetting("quality_preset", "classic");
  await game.setSetting("display_mode", "split_screen");
  await page.reload();
  await game.ready();
  expect(await game.snapshot()).toMatchObject({ quality_preset: "classic", display_mode: "split_screen" });
  await page.evaluate(() => localStorage.setItem("playdqmj1.settings", "quality_preset=cinema\nvsync_mode=unlocked\n"));
  await page.reload();
  await game.ready();
  expect(await game.snapshot()).toMatchObject({ quality_preset: "ultra", vsync_mode: "unlocked", display_mode: "adaptive" });
});

test("a resolution that the graphics processor cannot hold is taken back, in the storage too", async ({ game, page, rom }) => {
  await page.addInitScript(() => {
    const { createTexture, popErrorScope } = GPUDevice.prototype;
    let refused = false;
    GPUDevice.prototype.createTexture = function (request) {
      refused ||= (request.size.width ?? request.size[0]) > document.getElementById("screen").width;
      return createTexture.call(this, request);
    };
    GPUDevice.prototype.popErrorScope = async function () {
      const error = await popErrorScope.call(this);
      if (!refused) return error;
      refused = false;
      window.refusals = (window.refusals ?? 0) + 1;
      return new GPUOutOfMemoryError("full");
    };
  });
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  await game.setSetting("render_resolution", "75");
  await expect.poll(async () => {
    const { drawn_width, width } = await game.snapshot();
    return drawn_width / width;
  }).toBe(0.75);
  await game.advances();
  await game.setSetting("render_resolution", "200");
  await expect.poll(async () => (await game.snapshot()).render_resolution).toBe("75");
  expect(await page.evaluate(() => window.refusals)).toBeGreaterThan(0);
  await expect.poll(() => storedSettings(page)).toMatch(/^render_resolution=75$/m);
});

test("a browser that offers WebGPU without an adapter plays on WebGL", async ({ game, page, rom }) => {
  await page.addInitScript(() => { GPU.prototype.requestAdapter = async () => null; });
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
  expect((await game.snapshot()).gpu_backend).toBe("webgl2");
  await game.advances();
});

test("a missing GPU stays explained with a stored ROM and offers a reload", async ({ game, page, rom }) => {
  await game.open();
  await game.choose(rom);
  await game.kept(rom);
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "gpu", { value: undefined });
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.playdqmj1?.snapshot().rom_indexed_files)).toBe(2);
  await expect(game.panel).toBeVisible();
  await expect(game.error).toContainText("GPU unavailable");
  await expect(game.reload).toBeVisible();
});

test("without JavaScript the page explains what it needs", async ({ browser, site }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto(site.origin);
  const message = page.locator("#panel noscript");
  await expect(message).toBeVisible();
  expect(await message.innerText()).toBe("Enable JavaScript and WebAssembly to run the viewer.");
  await expect(page.locator("#status")).toBeEmpty();
  await page.close();
});

test("the file choice shows its keyboard focus", async ({ game, page }) => {
  await game.open();
  const outline = () => page.locator(".file-btn").evaluate((label) => getComputedStyle(label).outlineStyle);
  expect(await outline()).toBe("none");
  await page.locator("#rom-input").focus();
  expect(await outline()).toBe("solid");
});
