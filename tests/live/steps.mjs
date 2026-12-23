const START_MS = 20_000;
const ROM_MS = 20_000;
const DRAW_MS = 10_000;
const SOUND_MS = 10_000;
const LOSS_MS = 5_000;
const MESSAGE_MS = 6_000;
const RETURN_MS = 15_000;
const IMAGES = 3;
const SOUND_SECONDS = 0.5;

async function moves(visit) {
  const images = [];
  while (images.length < IMAGES) images.push((await visit.shoot()).toString("base64"));
  return new Set(images).size === IMAGES;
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
  await visit.until(DRAW_MS, () => visit.panel.isHidden(), "the panel hides the picture");
  await visit.until(DRAW_MS, () => moves(visit), "still picture");
  return `${backend}, ${IMAGES} different images`;
}

async function listen(visit) {
  await visit.page.mouse.click(300, 300);
  const heard = async (since) => {
    const sound = await visit.sound();
    return sound.level > 0 && sound.channels > 0 && sound.time > since && sound;
  };
  const { time } = await visit.until(SOUND_MS, () => heard(0), "no sound");
  const later = await visit.until(SOUND_MS, () => heard(time + SOUND_SECONDS), "sound stopped");
  return `${later.channels} channels, level ${later.level.toFixed(2)}, ${(later.time - time).toFixed(1)} s played`;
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
  return `"${await visit.error.textContent()}"`;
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
  await visit.until(DRAW_MS, () => moves(visit), "still picture");
  return `${gpu_backend} ${seconds} s after the GPU, message gone`;
}

export const STEPS = [
  ["open", open],
  ["rom", readRom],
  ["picture", draw],
  ["sound", listen],
  ["loss", lose],
  ["message", warn],
  ["return", comeBack],
];
