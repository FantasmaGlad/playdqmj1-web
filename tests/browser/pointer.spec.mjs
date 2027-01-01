import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, GamePage, test } from "./support/fixtures.mjs";

const VALUES_X = 700;
const ROWS = { display_mode: 176, picture_format: 200, quality_preset: 224, rom: 344 };
const DUAL_WINDOW = { x: 450, y: 498 };
const WORD = { x: 1250, y: 15 };
const HOVER = [47, 68, 103];
const PHONE = { hasTouch: true, isMobile: true, viewport: { width: 800, height: 600 } };
const SMALL_SCREENS = [
  { viewport: { width: 360, height: 640 }, deviceScaleFactor: 1, word: { x: 332, y: 624 } },
  { viewport: { width: 414, height: 736 }, deviceScaleFactor: 2, word: { x: 386, y: 16 } },
];
const POINTER_CALLS = ["pointer_move", "pointer_leave", "pointer_down"];

async function play(game, rom) {
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
}

async function openMenu(game, rom) {
  await play(game, rom);
  await game.page.keyboard.press("Escape");
  await game.advances();
}

async function lit(page) {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(async ([base64, hover]) => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))]));
    const context = new OffscreenCanvas(picture.width, picture.height).getContext("2d");
    context.drawImage(picture, 0, 0);
    const { data } = context.getImageData(0, 0, picture.width, picture.height);
    const rows = new Set();
    for (let at = 0; at < data.length; at += 4) {
      if (hover.every((channel, index) => Math.abs(data[at + index] - channel) <= 3)) rows.add(Math.floor(at / 4 / picture.width));
    }
    return rows.size === 0 ? null : { top: Math.min(...rows), bottom: Math.max(...rows) };
  }, [png, HOVER]);
}

function settings(page) {
  return page.evaluate(() => window.playdqmj1.settings());
}

function record(page, ...methods) {
  return page.addInitScript((names) => {
    window.recorded = [];
    const instantiate = WebAssembly.instantiateStreaming;
    WebAssembly.instantiateStreaming = async (...sources) => {
      const { instance, module } = await instantiate.apply(WebAssembly, sources);
      const exports = { ...instance.exports };
      for (const name of names) {
        const call = exports[`playdqmj1session_${name}`];
        exports[`playdqmj1session_${name}`] = (session, ...given) => {
          window.recorded.push([name, ...given]);
          return call(session, ...given);
        };
      }
      return { instance: { exports }, module };
    };
  }, methods);
}

function recorded(page) {
  return page.evaluate(() => window.recorded.splice(0));
}

async function touches(page) {
  const devtools = await page.context().newCDPSession(page);
  return (type, ...touchPoints) => devtools.send("Input.dispatchTouchEvent", { type, touchPoints });
}

async function dispatchedTouches(page) {
  await page.addInitScript(() => { Element.prototype.setPointerCapture = () => {}; });
  const down = new Map();
  const send = (types, { x, y, id }) => page.evaluate(([names, clientX, clientY, pointerId]) => {
    const init = { clientX, clientY, pointerId, isPrimary: pointerId === 0, pointerType: "touch", bubbles: true };
    for (const name of names) document.getElementById("screen").dispatchEvent(new PointerEvent(name, init));
  }, [types, x, y, id]);
  return async (type, ...points) => {
    for (const point of points) {
      await send([down.has(point.id) ? "pointermove" : "pointerdown"], point);
      down.set(point.id, point);
    }
    if (type !== "touchEnd" && type !== "touchCancel") return;
    const last = type === "touchEnd" ? "pointerup" : "pointercancel";
    for (const point of down.values()) await send([last, "lostpointercapture", "pointerleave"], point);
    down.clear();
  };
}

function zoomedContext({ playwright, browserName, launchOptions, headless }, percent, profile) {
  const options = { ...launchOptions, headless, viewport: null };
  if (browserName === "firefox") {
    const firefoxUserPrefs = { ...launchOptions.firefoxUserPrefs, "layout.css.devPixelsPerPx": `${percent / 100}` };
    return playwright.firefox.launchPersistentContext(profile, { ...options, firefoxUserPrefs });
  }
  mkdirSync(join(profile, "Default"), { recursive: true });
  const level = Math.log(percent / 100) / Math.log(1.2);
  writeFileSync(join(profile, "Default", "Preferences"), JSON.stringify({ partition: { default_zoom_level: { x: level } } }));
  return playwright.chromium.launchPersistentContext(profile, {
    ...options,
    args: [...launchOptions.args, "--window-size=1280,720"],
    channel: "chromium",
  });
}

async function watchMenu(page) {
  await page.addInitScript(() => {
    const instantiate = WebAssembly.instantiateStreaming;
    WebAssembly.instantiateStreaming = async (...sources) => {
      const { instance: { exports }, module } = await instantiate.apply(WebAssembly, sources);
      const create = (...given) => {
        const session = exports.playdqmj1session_new(...given);
        window.menuIsOpen = () => exports.playdqmj1session_is_menu_open(session) !== 0;
        return session;
      };
      return { instance: { exports: { ...exports, playdqmj1session_new: create } }, module };
    };
  });
  return () => page.evaluate(() => window.menuIsOpen());
}

async function keepDual(page) {
  await page.addInitScript(() => {
    localStorage.setItem("playdqmj1.settings", "display_mode=dual_window\n");
    Object.defineProperty(Navigator.prototype, "userActivation", { value: { isActive: true } });
    window.clock = 1_000;
    Object.defineProperty(Event.prototype, "timeStamp", { get: () => window.clock });
    window.openings = 0;
    window.open = () => {
      window.openings += 1;
      return null;
    };
  });
  return () => page.evaluate(() => window.openings);
}

async function dispatchedPen(page) {
  await page.addInitScript(() => { Element.prototype.setPointerCapture = () => {}; });
  return (types, x, y) => page.evaluate(([names, clientX, clientY]) => {
    const init = { clientX, clientY, pointerId: 7, isPrimary: true, pointerType: "pen", bubbles: true };
    for (const name of names) document.getElementById("screen").dispatchEvent(new PointerEvent(name, init));
  }, [types, x, y]);
}

const PEN_TAP = ["pointermove", "pointerdown", "pointermove", "pointerup", "lostpointercapture", "pointerleave"];
const TAPS = {
  mouse: async (page) => (x, y) => page.mouse.click(x, y),
  finger: async (page) => (x, y) => page.touchscreen.tap(x, y),
  pen: async (page) => {
    const send = await dispatchedPen(page);
    return (x, y) => send(PEN_TAP, x, y);
  },
};

for (const percent of [100, 200]) {
  test(`the mouse acts on the pixel under it at ${percent}%`, async ({ playwright, browserName, launchOptions, headless, site, rom }, info) => {
    const context = await zoomedContext({ playwright, browserName, launchOptions, headless }, percent, info.outputPath("profile"));
    try {
      const [page] = context.pages();
      const game = new GamePage(page, site);
      await record(page, "pointer_move");
      await page.addInitScript(() => {
        window.addEventListener("pointermove", ({ clientX, clientY }) => { window.pointed = [clientX, clientY]; }, true);
      });
      await openMenu(game, rom);
      const [width, height, ratio] = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
      expect(ratio).toBe(percent / 100);
      const { width: columns, height: rows, dpi_scale } = await game.snapshot();
      expect([Math.abs(columns - width * ratio) < ratio, Math.abs(rows - height * ratio) < ratio, dpi_scale]).toEqual([true, true, ratio]);
      await page.mouse.move(width * 0.55, height * 0.4);
      const pointed = await page.evaluate(() => window.pointed);
      const pixel = pointed.map((position) => Math.floor(position * ratio));
      await expect.poll(() => page.evaluate(() => window.recorded.at(-1))).toEqual(["pointer_move", ...pixel]);
      const before = await settings(page);
      await page.mouse.down();
      expect(await settings(page)).not.toEqual(before);
    } finally {
      await context.close();
    }
  });
}

test("the line under the mouse is lit, and nothing else", async ({ game, page, rom }) => {
  await openMenu(game, rom);
  for (const row of [ROWS.picture_format, ROWS.rom]) {
    await page.mouse.move(VALUES_X, row);
    await expect.poll(() => lit(page)).toEqual({ top: row - 11, bottom: row + 12 });
  }
});

test("a click changes the line under it, is stored, and a click beside the menu closes it", async ({ game, page, rom }) => {
  await openMenu(game, rom);
  await page.mouse.click(VALUES_X, ROWS.quality_preset);
  const { quality_preset } = await settings(page);
  expect(quality_preset).not.toBe("ultra");
  expect(await page.evaluate(() => localStorage.getItem("playdqmj1.settings"))).toContain(`quality_preset=${quality_preset}\n`);
  await page.mouse.click(VALUES_X, ROWS.quality_preset, { button: "right" });
  expect((await settings(page)).quality_preset).toBe(quality_preset);
  await page.mouse.click(5, 5);
  await page.mouse.click(VALUES_X, ROWS.quality_preset);
  expect((await settings(page)).quality_preset).toBe(quality_preset);
});

test("the engine follows the pointer while its menu is closed, and no press for the game reaches it", async ({ game, page, rom }) => {
  await record(page, ...POINTER_CALLS);
  await play(game, rom);
  await game.advances();
  await recorded(page);
  await page.mouse.move(VALUES_X, ROWS.quality_preset);
  await expect.poll(() => recorded(page)).toEqual([["pointer_move", VALUES_X, ROWS.quality_preset]]);
  await page.mouse.click(300, 300);
  await game.advances();
  expect(await recorded(page)).toEqual([["pointer_move", 300, 300]]);
});

test("the menu opens the file chooser and the bottom screen under the mouse", async ({ game, page, rom }) => {
  await openMenu(game, rom);
  await page.mouse.click(VALUES_X, ROWS.rom);
  await game.opensChooser();
  await page.mouse.click(390, ROWS.display_mode);
  await game.advances();
  const popup = page.waitForEvent("popup");
  await page.mouse.click(DUAL_WINDOW.x, DUAL_WINDOW.y);
  await popup;
  expect((await settings(page)).display_mode).toBe("dual_window");
  await expect(game.error).toHaveText("");
});

test("a hidden page forgets the pointer and takes it back once shown", async ({ game, page, rom }) => {
  await openMenu(game, rom);
  await page.mouse.move(VALUES_X, ROWS.quality_preset);
  await expect.poll(() => lit(page)).not.toBeNull();
  const show = (hidden) => page.evaluate((state) => {
    Object.defineProperty(document, "hidden", { value: state, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await show(true);
  await show(false);
  await expect.poll(() => lit(page)).toBeNull();
  await game.advances();
  await page.mouse.click(VALUES_X, ROWS.quality_preset);
  expect((await settings(page)).quality_preset).not.toBe("ultra");
});

test("the wheel over the game neither scrolls nor zooms the page", async ({ game, page, rom }) => {
  await play(game, rom);
  await page.evaluate(() => {
    window.wheels = [];
    window.addEventListener("wheel", (event) => window.wheels.push([event.ctrlKey, event.defaultPrevented]));
  });
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => window.wheels)).toEqual([[false, true]]);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 120);
  await page.keyboard.up("Control");
  await expect.poll(() => page.evaluate(() => window.wheels)).toEqual([[false, true], [true, true]]);
});

for (const backend of ["webgpu", "webgl2"]) {
  test(`a screen that loses all its pixels comes back whole on ${backend}`, async ({ game, page, rom }) => {
    if (backend === "webgl2") {
      await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, "gpu", { value: undefined }); });
    }
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await openMenu(game, rom);
    await page.keyboard.press("F3");
    await page.mouse.move(VALUES_X, ROWS.quality_preset);
    await expect.poll(() => lit(page)).not.toBeNull();
    const zone = await lit(page);
    for (const style of ["display: none", "height: 0", "width: 0"]) {
      await page.evaluate((text) => { document.getElementById("screen").style.cssText = text; }, style);
      await expect.poll(async () => {
        const { width, height } = await game.snapshot();
        return width * height;
      }).toBe(0);
      await game.advances();
      await page.evaluate(() => { document.getElementById("screen").style.cssText = ""; });
      await expect.poll(async () => {
        const { width, height } = await game.snapshot();
        return [width, height];
      }).toEqual([1280, 720]);
      await page.mouse.move(VALUES_X, ROWS.quality_preset + 1);
      await expect.poll(() => lit(page)).toEqual(zone);
    }
    expect((await game.snapshot()).gpu_backend).toBe(backend);
    expect(errors).toEqual([]);
    await expect(game.error).toHaveText("");
  });
}

test("a bottom screen that loses its pixels stops neither window", async ({ game, page, rom }) => {
  await record(page, "resize_secondary");
  await play(game, rom);
  const opened = page.waitForEvent("popup");
  await game.setSetting("display_mode", "dual_window");
  const popup = await opened;
  const size = () => page.evaluate(() => window.recorded.at(-1)?.slice(1));
  const show = (display) => popup.evaluate((value) => { document.getElementById("bottom-screen").style.display = value; }, display);
  await expect.poll(size).toBeDefined();
  const whole = await size();
  expect(whole[0] * whole[1]).toBeGreaterThan(0);
  await show("none");
  await expect.poll(size).toEqual([0, 0]);
  await game.advances();
  await show("");
  await expect.poll(size).toEqual(whole);
  await game.advances();
  await expect(game.error).toHaveText("");
  expect((await settings(page)).display_mode).toBe("dual_window");
});

test.describe("with a mouse, a finger and a pen", () => {
  test.use({ hasTouch: true });

  for (const [tool, taps] of Object.entries(TAPS)) {
    test(`a ${tool} used while the graphics processor opens never reaches the engine`, async ({ game, page, rom }) => {
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await game.holdAdapter();
      const tap = await taps(page);
      await game.open();
      await game.asksAdapter();
      await tap(VALUES_X, ROWS.quality_preset);
      await page.evaluate(() => window.giveAdapter());
      await game.ready();
      await game.choose(rom);
      await expect(game.panel).toBeHidden();
      await game.advances();
      expect(errors).toEqual([]);
      await expect(game.error).toHaveText("");
    });
  }
});

for (const { word, ...screen } of SMALL_SCREENS) {
  test(`the panel leaves the word of the menu free at ${screen.viewport.width} by ${screen.viewport.height}, in every language`, async ({ browser, site }) => {
    const context = await browser.newContext(screen);
    await context.addInitScript(() => { delete ResizeObserverEntry.prototype.devicePixelContentBoxSize; });
    const page = await context.newPage();
    const game = new GamePage(page, site);
    const isOpen = await watchMenu(page);
    const pixels = [screen.viewport.width, screen.viewport.height].map((length) => length * screen.deviceScaleFactor);
    for (const path of ["/", "/fr/", "/ja/"]) {
      await page.goto(site.origin + path);
      await game.ready();
      await expect(game.panel).toBeVisible();
      await game.advances();
      const { width, height } = await game.snapshot();
      expect([width, height], path).toEqual(pixels);
      await page.mouse.move(word.x, word.y);
      await game.advances();
      expect(await isOpen(), path).toBe(false);
      await page.mouse.click(word.x, word.y);
      expect(await isOpen(), path).toBe(true);
    }
    expect(await game.panel.evaluate((panel) => panel.scrollHeight > panel.clientHeight)).toBe(true);
    await context.close();
  });
}

test.describe("with a mouse, a finger and a pen, on the word of the menu", () => {
  test.use({ hasTouch: true });

  for (const [tool, taps] of Object.entries(TAPS)) {
    test(`a ${tool} opens the menu from its word, once the word is there`, async ({ game, page, rom }) => {
      const isOpen = await watchMenu(page);
      const tap = await taps(page);
      await play(game, rom);
      await game.advances();
      if (tool === "mouse") await page.mouse.move(WORD.x, WORD.y);
      else await tap(WORD.x, WORD.y);
      await game.advances();
      expect(await isOpen()).toBe(false);
      await tap(WORD.x, WORD.y);
      expect(await isOpen()).toBe(true);
      await game.advances();
      await tap(VALUES_X, ROWS.quality_preset);
      expect((await settings(page)).quality_preset).not.toBe("ultra");
    });

    test(`a ${tool} on the word or in the menu, or that closes it twice, leaves a stored bottom screen closed`, async ({ game, page, rom }) => {
      const isOpen = await watchMenu(page);
      const openings = await keepDual(page);
      const tap = await taps(page);
      await play(game, rom);
      await page.keyboard.press("Escape");
      await game.advances();
      await tap(VALUES_X, ROWS.quality_preset);
      await tap(5, 5);
      expect(await isOpen()).toBe(false);
      await tap(5, 5);
      expect(await openings()).toBe(0);
      if (tool === "mouse") await page.mouse.move(WORD.x, WORD.y);
      else await page.evaluate(([x, y]) => {
        const moved = { clientX: x, clientY: y, isPrimary: true, bubbles: true };
        document.getElementById("screen").dispatchEvent(new PointerEvent("pointermove", moved));
      }, [WORD.x, WORD.y]);
      await game.advances();
      await tap(WORD.x, WORD.y);
      expect([await isOpen(), await openings()]).toEqual([true, 0]);
      await page.keyboard.press("Escape");
      await page.evaluate(() => { window.clock += 500; });
      await tap(5, 5);
      expect([await isOpen(), await openings()]).toEqual([false, 1]);
    });
  }

  for (const pointerType of ["mouse", "touch", "pen"]) {
    test(`a ${pointerType} pressed for the game does not open the menu when the word comes under it`, async ({ game, page, rom }) => {
      const isOpen = await watchMenu(page);
      await record(page, "pointer_down");
      await page.addInitScript(() => { Element.prototype.setPointerCapture = () => {}; });
      const send = (...types) => page.evaluate(([names, x, y, kind]) => {
        const init = { clientX: x, clientY: y, pointerId: 7, isPrimary: true, pointerType: kind, bubbles: true };
        for (const name of names) document.getElementById("screen").dispatchEvent(new PointerEvent(name, init));
      }, [types, WORD.x, WORD.y, pointerType]);
      await play(game, rom);
      await game.advances();
      await send("pointerdown");
      await game.advances();
      await send("pointerup");
      expect([await isOpen(), await recorded(page)]).toEqual([false, []]);
      await send("pointerdown", "pointerup");
      expect(await isOpen()).toBe(true);
    });
  }
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("a tap changes the line under it once and leaves nothing lit", async ({ game, page, rom }) => {
    await record(page, ...POINTER_CALLS);
    await openMenu(game, rom);
    await recorded(page);
    await page.touchscreen.tap(VALUES_X, ROWS.quality_preset);
    const { quality_preset } = await settings(page);
    expect(quality_preset).not.toBe("ultra");
    await expect.poll(() => lit(page)).toBeNull();
    expect((await settings(page)).quality_preset).toBe(quality_preset);
    expect((await recorded(page)).filter(([name]) => name === "pointer_down")).toHaveLength(1);
  });

  test("a tap opens the file chooser and the bottom screen", async ({ game, page, rom }) => {
    await openMenu(game, rom);
    await page.touchscreen.tap(VALUES_X, ROWS.rom);
    await game.opensChooser();
    await page.touchscreen.tap(390, ROWS.display_mode);
    await game.advances();
    const popup = page.waitForEvent("popup");
    await page.touchscreen.tap(DUAL_WINDOW.x, DUAL_WINDOW.y);
    await popup;
    await expect(game.error).toHaveText("");
  });

  test("a cancelled touch, a slide off the page and a second finger change nothing", async ({ game, page, rom, browserName }) => {
    const touch = await (browserName === "chromium" ? touches(page) : dispatchedTouches(page));
    await openMenu(game, rom);
    const before = await settings(page);
    const quality = { x: VALUES_X, y: ROWS.quality_preset, id: 0 };
    const format = { x: VALUES_X, y: ROWS.picture_format, id: 1 };
    await touch("touchStart", quality);
    await expect.poll(() => lit(page)).not.toBeNull();
    await touch("touchCancel");
    await expect.poll(() => lit(page)).toBeNull();
    await touch("touchStart", quality);
    await touch("touchMove", { ...quality, x: -20 });
    await touch("touchEnd");
    expect(await settings(page)).toEqual(before);
    await touch("touchStart", quality);
    await touch("touchStart", quality, format);
    await touch("touchEnd");
    const after = await settings(page);
    expect(after.quality_preset).not.toBe(before.quality_preset);
    expect(after).toEqual({ ...before, quality_preset: after.quality_preset });
  });

  test("the fingers never scroll nor zoom the page from its screens", async ({ browser, browserName, site, rom }) => {
    const context = await browser.newContext(browserName === "chromium" ? PHONE : {});
    const page = await context.newPage();
    const action = (id) => page.evaluate((name) => getComputedStyle(document.getElementById(name)).touchAction, id);
    await page.goto(`${site.origin}/secondary.html`);
    expect(await action("bottom-screen")).toBe("none");
    await play(new GamePage(page, site), rom);
    expect(await action("screen")).toBe("none");
    if (browserName === "chromium") {
      const devtools = await context.newCDPSession(page);
      await devtools.send("Input.synthesizePinchGesture", { x: 400, y: 300, scaleFactor: 2, gestureSourceType: "touch" });
    }
    expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
    await context.close();
  });
});
