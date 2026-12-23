import { expect, GamePage, test } from "./support/fixtures.mjs";
import { PLAIN_OPTIONS } from "./support/launch-options.mjs";

const QUALITY = { x: 700, y: 224 };
const LOST = "The browser lost the graphics device";

async function recordDevices(page, lifetime) {
  await page.addInitScript((longest) => {
    window.devices = [];
    const { requestDevice } = GPUAdapter.prototype;
    const { submit } = GPUQueue.prototype;
    GPUAdapter.prototype.requestDevice = async function (...options) {
      const device = await requestDevice.apply(this, options);
      window.devices.push({ device, asked: performance.now() });
      return device;
    };
    if (longest === "one image") {
      GPUQueue.prototype.submit = function (...commands) {
        submit.apply(this, commands);
        const drawn = window.devices.find(({ device }) => device.queue === this);
        setTimeout(() => drawn?.device.destroy());
      };
    }
  }, lifetime);
}

async function play(game, rom) {
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
}

async function draws(game) {
  const corner = () => game.page.screenshot({ clip: { x: 0, y: 0, width: 600, height: 140 } });
  const dark = await corner();
  await game.page.keyboard.press("F3");
  await expect.poll(async () => (await corner()).equals(dark)).toBe(false);
}

function backend(game) {
  return expect.poll(async () => (await game.snapshot()).gpu_backend, { timeout: 10_000 });
}

async function loseGpu(page) {
  await page.evaluate(() => {
    GPU.prototype.requestAdapter = async () => null;
    const { getContext } = HTMLCanvasElement.prototype;
    const first = document.getElementById("screen");
    HTMLCanvasElement.prototype.getContext = function (kind) {
      return this === first ? getContext.call(this, kind) : null;
    };
    window.devices.at(-1).device.destroy();
  });
}

test("a destroyed device is replaced and the picture goes on", async ({ game, page, rom }) => {
  await recordDevices(page, "steady");
  await play(game, rom);
  await game.advances();
  await page.evaluate(() => window.devices[0].device.destroy());
  await expect.poll(() => page.evaluate(() => window.devices.length), { timeout: 10_000 }).toBe(2);
  await backend(game).toBe("webgpu");
  await game.advances();
  await draws(game);
  await expect(game.panel).toBeHidden();
  expect(await page.evaluate(() => window.devices.length)).toBe(2);
});

test("a device that dies after each image gives way to WebGL after a few spaced attempts", async ({ game, page, rom }) => {
  await recordDevices(page, "one image");
  await play(game, rom);
  await backend(game).toBe("webgl2");
  await game.advances();
  await draws(game);
  await expect(game.panel).toBeHidden();
  const asked = await page.evaluate(() => window.devices.map((device) => device.asked));
  expect(asked.length).toBe(7);
  expect(asked.at(-1) - asked.at(-2)).toBeGreaterThan(700);
});

test("the menu answers the pointer on the canvas that replaces the first one", async ({ game, page, rom }) => {
  await recordDevices(page, "one image");
  await play(game, rom);
  await backend(game).toBe("webgl2");
  await game.advances();
  await page.keyboard.press("Escape");
  await game.advances();
  const quality = () => page.evaluate(() => window.playdqmj1.settings().quality_preset);
  const before = await quality();
  await page.mouse.click(QUALITY.x, QUALITY.y);
  await expect.poll(quality).not.toBe(before);
});

test("a canvas that opens late plays on WebGL when the browser calls no frame meanwhile", async ({ game, page, rom }) => {
  await recordDevices(page, "one image");
  await page.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    const { requestAnimationFrame } = window;
    const waiting = [];
    window.refusals = 0;
    HTMLCanvasElement.prototype.getContext = function (kind, ...options) {
      if (kind !== "webgl2" || !this.isConnected || window.isOpen) return getContext.call(this, kind, ...options);
      window.refusals += 1;
      return null;
    };
    window.requestAnimationFrame = (callback) => {
      if (window.refusals === 0 || window.isOpen) return requestAnimationFrame.call(window, callback);
      return waiting.push(callback);
    };
    window.openCanvas = () => {
      window.isOpen = true;
      for (const callback of waiting) requestAnimationFrame.call(window, callback);
    };
  });
  await play(game, rom);
  await expect.poll(() => page.evaluate(() => window.refusals), { timeout: 20_000 }).toBeGreaterThan(5);
  await page.evaluate(() => window.openCanvas());
  await backend(game).toBe("webgl2");
  await game.advances();
  await draws(game);
});

test("a page that the browser stops drawing never accuses the graphics device", async ({ game, page, rom }) => {
  await recordDevices(page, "steady");
  await page.addInitScript(() => {
    const { requestAnimationFrame } = window;
    const waiting = [];
    window.requestAnimationFrame = (callback) => (window.isPaused ? waiting.push(callback) : requestAnimationFrame.call(window, callback));
    window.resume = () => {
      window.isPaused = false;
      for (const callback of waiting) requestAnimationFrame.call(window, callback);
    };
    window.told = [];
    addEventListener("DOMContentLoaded", () => {
      const error = document.getElementById("error");
      new MutationObserver(() => window.told.push(error.textContent)).observe(error, { childList: true });
    });
  });
  await play(game, rom);
  const before = (await game.snapshot()).frame_index;
  await page.evaluate(() => { window.isPaused = true; });
  await expect.poll(async () => (await game.snapshot()).frame_index, { timeout: 10_000 }).toBeGreaterThan(before + 45);
  await page.evaluate(() => window.resume());
  await draws(game);
  expect(await page.evaluate(() => [window.told, window.devices.length])).toEqual([[], 1]);
});

test("a WebGL context that the browser does not restore is replaced at each loss", async ({ game, page, rom }) => {
  await page.addInitScript(() => { GPU.prototype.requestAdapter = async () => null; });
  await play(game, rom);
  for (let loss = 0; loss < 2; loss += 1) {
    await backend(game).toBe("webgl2");
    await page.evaluate(() => {
      window.first = document.getElementById("screen");
      window.first.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext();
    });
    await expect.poll(() => page.evaluate(() => document.getElementById("screen") !== window.first)).toBe(true);
    await backend(game).toBe("webgl2");
    await game.advances();
    await draws(game);
    await expect(game.panel).toBeHidden();
  }
});

test("a replaced canvas is freed", async ({ game, page, rom }) => {
  await page.addInitScript(() => { GPU.prototype.requestAdapter = async () => null; });
  await play(game, rom);
  await backend(game).toBe("webgl2");
  await page.evaluate(() => { window.canvases = [new WeakRef(document.getElementById("screen"))]; });
  for (let loss = 1; loss <= 3; loss += 1) {
    await page.evaluate(() => document.getElementById("screen").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
    await expect.poll(() => page.evaluate(() => {
      const canvas = document.getElementById("screen");
      if (canvas === window.canvases.at(-1).deref()) return 0;
      return window.canvases.push(new WeakRef(canvas));
    })).toBe(loss + 1);
    await backend(game).toBe("webgl2");
    await expect(game.panel).toBeHidden();
    await game.advances();
  }
  await expect.poll(async () => {
    await page.requestGC();
    return page.evaluate(() => window.canvases.filter((canvas) => canvas.deref()).length);
  }).toBe(1);
});

for (const [path, message, reload] of [
  ["/", LOST, "Reload"],
  ["/fr/", "Le navigateur a perdu le processeur graphique", "Recharger"],
  ["/ja/", "ブラウザが GPU を使えなくなり", "再読み込み"],
]) {
  test(`a picture that never returns is told on ${path} with a reload`, async ({ game, page, rom, site }) => {
    await recordDevices(page, "steady");
    await page.goto(site.origin + path);
    await game.choose(rom);
    await expect(game.panel).toBeHidden();
    await game.advances();
    await loseGpu(page);
    await expect(game.panel).toBeVisible({ timeout: 6_000 });
    await expect(game.error).toContainText(message);
    await page.getByRole("button", { name: reload }).click();
    await expect(game.panel).toBeHidden();
    await backend(game).toBe("webgpu");
  });
}

test("a browser without a WebGPU that shows images plays on WebGL", async ({ playwright, browserName, headless, site, rom }) => {
  const browser = await playwright[browserName].launch({ headless, ...PLAIN_OPTIONS[browserName] });
  try {
    const game = new GamePage(await browser.newPage(), site);
    await play(game, rom);
    await backend(game).toBe("webgl2");
    await draws(game);
    await expect(game.panel).toBeHidden();
  } finally {
    await browser.close();
  }
});
