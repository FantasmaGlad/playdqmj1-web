import { measurePicture, measureSound } from "./measures.mjs";

const LOST = "The browser lost the graphics device, and the game has no picture. Reload the page if the picture does not come back.";
const START_MS = 20_000;
const ROM_MS = 20_000;
const DRAW_MS = 10_000;
const SOUND_MS = 10_000;
const LOSS_MS = 5_000;
const MESSAGE_MS = 6_000;
const RETURN_MS = 15_000;
const IMAGES = 3;
const SOUND_SECONDS = 0.5;
const DARK_MS = 300;
const KEY_MS = 5_000;
const LEAST_LIGHT = 4;
const LEAST_SHARP_PIXELS = 1_000;
const LEAST_LEVEL = 0.02;
const LEAST_CROSSINGS = 0.002;
const MOST_CROSSINGS = 0.3;
const LEAST_F3_TRIANGLES = 1_000;

async function moves(visit) {
  const images = [];
  while (images.length < IMAGES) images.push((await visit.shoot()).toString("base64"));
  return new Set(images).size === IMAGES;
}

async function look(visit) {
  await visit.until(DRAW_MS, () => visit.panel.isHidden(), "the panel hides the picture");
  await visit.until(DRAW_MS, () => moves(visit), "still picture");
  const { light, sharp } = await measurePicture(visit.page, await visit.shoot());
  const measure = `light ${light.toFixed(1)}, ${sharp} sharp pixels`;
  if (light < LEAST_LIGHT || sharp < LEAST_SHARP_PIXELS) throw new Error(`${measure}, expected ${LEAST_LIGHT} and ${LEAST_SHARP_PIXELS} at least`);
  return measure;
}

async function open(visit) {
  const response = await visit.page.goto(visit.origin, { timeout: START_MS });
  if (!response.ok()) throw new Error(`the page answered HTTP ${response.status()}`);
  await visit.until(START_MS, () => visit.page.evaluate(() => window.playdqmj1 !== undefined), "no engine");
  const { version } = await visit.snapshot();
  return `engine ${version}`;
}

async function readRom(visit) {
  await visit.page.locator("#rom-input").setInputFiles(visit.rom);
  const { rom_region, rom_files } = await visit.until(ROM_MS, async () => {
    const snapshot = await visit.snapshot();
    return snapshot.rom_files > 0 && snapshot.rom_indexed_files === snapshot.rom_files && snapshot;
  }, "ROM not read");
  if (rom_region !== "eur") throw new Error(`the ROM reads as ${rom_region}, not eur`);
  return `${rom_region}, ${rom_files} files`;
}

async function draw(visit) {
  const { backend, hasAdapter } = visit.wanted;
  await visit.until(DRAW_MS, async () => (await visit.snapshot()).gpu_backend === backend, `no picture on ${backend}`);
  const adapters = await visit.page.evaluate(() => window.gpuSwitch.adapters);
  if (adapters > 0 !== hasAdapter) throw new Error(`the browser gave ${adapters} WebGPU adapters, the case needs ${hasAdapter ? "one" : "none"}`);
  return `${backend}, ${await look(visit)}`;
}

function isMusic({ level, crossings }) {
  return level >= LEAST_LEVEL && crossings >= LEAST_CROSSINGS && crossings <= MOST_CROSSINGS;
}

async function listen(visit) {
  let last = null;
  const heard = async (since) => {
    last = await measureSound(visit.page);
    const { channels, time, sides } = last;
    return channels > 0 && time > since && sides.length === 2 && sides.every(isMusic) && last;
  };
  const wait = (since) => visit.until(SOUND_MS, () => heard(since), "no music").catch((error) => {
    throw new Error(`${error.message}, last heard ${JSON.stringify(last)}`);
  });
  const { time } = await wait(0);
  const later = await wait(time + SOUND_SECONDS);
  const [left, right] = later.sides.map(({ level, crossings }) => `level ${level.toFixed(2)} and ${crossings.toFixed(3)} crossings`);
  return `${later.channels} channels, ${left} on the left, ${right} on the right, ${(later.time - time).toFixed(1)} s played`;
}

async function startSound(visit) {
  await visit.page.mouse.click(300, 300);
  return listen(visit);
}

async function pressF3(visit) {
  for (const isShown of [true, false]) {
    await visit.page.keyboard.press("F3");
    await visit.until(KEY_MS, async () => (await visit.snapshot()).overlay_triangles >= LEAST_F3_TRIANGLES === isShown, "F3 has no effect");
  }
}

async function choose(visit) {
  await pressF3(visit);
  const before = await visit.quality();
  const wanted = before === "high" ? "classic" : "high";
  const isSet = await visit.page.evaluate((quality) => window.playdqmj1.setSetting("quality_preset", quality), wanted);
  const after = await visit.quality();
  if (!isSet || after !== wanted) throw new Error(`the quality went from ${before} to ${after}, not to ${wanted}`);
  visit.chosen = await visit.settings();
  return `F3 answers, quality from ${before} to ${after}`;
}

async function blink(visit) {
  visit.said.error = null;
  await visit.page.evaluate((darkMs) => window.gpuSwitch.blink(darkMs), DARK_MS);
  const { backend } = visit.wanted;
  await visit.until(RETURN_MS, () => visit.page.evaluate(() => window.gpuSwitch.hasReopened()), "the engine opened no other device");
  await visit.until(RETURN_MS, async () => (await visit.snapshot()).gpu_backend === backend, "no picture");
  const measure = await look(visit);
  if (!await visit.page.evaluate(() => window.gpuSwitch.keepsScreen())) throw new Error("the canvas was replaced although the browser gave the GPU back");
  if (visit.said.error !== null) throw new Error(`the page says "${visit.said.error}"`);
  return `${backend} back on the same canvas, ${measure}`;
}

async function lose(visit) {
  await visit.page.evaluate(() => window.gpuSwitch.cut());
  await visit.until(LOSS_MS, async () => (await visit.snapshot()).gpu_backend === null, "the engine still claims a picture");
  await visit.until(LOSS_MS, async () => (await visit.shoot()).equals(await visit.shoot()), "the picture still moves");
  return "GPU cut, still picture";
}

async function warn(visit) {
  const isTold = async () => (await visit.panel.isVisible()) && (await visit.page.locator("#reload").isVisible());
  await visit.until(MESSAGE_MS, isTold, "no message");
  const message = await visit.error.textContent();
  if (message !== LOST) throw new Error(`the page says "${message}"`);
  return "loss told with a reload button";
}

async function comeBack(visit) {
  await visit.page.evaluate(() => window.gpuSwitch.restore());
  const since = performance.now();
  const { gpu_backend } = await visit.until(RETURN_MS, async () => {
    const snapshot = await visit.snapshot();
    return snapshot.gpu_backend !== null && snapshot;
  }, "no picture");
  const seconds = ((performance.now() - since) / 1000).toFixed(1);
  await visit.until(DRAW_MS, () => visit.panel.isHidden(), "message still shown");
  return `${gpu_backend} ${seconds} s after the GPU, message gone, ${await look(visit)}`;
}

async function keep(visit) {
  await pressF3(visit);
  const settings = await visit.settings();
  if (settings !== visit.chosen) throw new Error(`the settings became ${settings}`);
  return "F3 answers, settings kept";
}

export const STEPS = [
  ["open", open],
  ["rom", readRom],
  ["picture", draw],
  ["sound", startSound],
  ["controls", choose],
  ["blink", blink],
  ["loss", lose],
  ["message", warn],
  ["return", comeBack],
  ["sound", listen],
  ["controls", keep],
];
