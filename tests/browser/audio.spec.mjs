import { expect, test } from "./support/fixtures.mjs";

const WORKLET = /audio-worklet.*\.js$/;

async function play(game, rom) {
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
}

async function heard(game) {
  const { audio_sseq_id, audio_active_channels, audio_sample_rate } = await game.snapshot();
  return audio_sseq_id === 0 && audio_active_channels > 0 && audio_sample_rate > 0;
}

test("sound starts at the first gesture even when a deployment removed its script", async ({ game, rom, site }) => {
  await play(game, rom);
  await expect.poll(() => site.requests.some((path) => WORKLET.test(path))).toBe(true);
  expect(await heard(game)).toBe(false);
  site.gone.push(WORKLET);
  await game.page.mouse.click(300, 300);
  await expect.poll(() => heard(game)).toBe(true);
});

test("the game starts without its audio script and sound comes back at a later gesture", async ({ game, rom, site }) => {
  site.gone.push(WORKLET);
  await play(game, rom);
  await game.page.mouse.click(300, 300);
  await expect(game.notice).toContainText("Audio unavailable");
  expect((await game.snapshot()).audio_sample_rate).toBe(null);
  site.gone.length = 0;
  await game.page.mouse.click(300, 300);
  await expect.poll(() => heard(game)).toBe(true);
});
