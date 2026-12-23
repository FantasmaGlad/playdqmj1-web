import { expect, test } from "./support/fixtures.mjs";

const WORKLET = /audio-worklet.*\.js$/;
const MORTAL_PROCESSOR = `{
  const { registerProcessor } = globalThis;
  globalThis.registerProcessor = (name, Processor) => registerProcessor(name, class extends Processor {
    constructor(options) {
      super(options);
      this.port.addEventListener("message", ({ data }) => { this.dying ||= data === "die"; });
    }
    process(inputs, outputs) {
      if (this.dying) throw new Error("dead processor");
      return super.process(inputs, outputs);
    }
  });
}
`;

const BUSY_PROCESSOR = `{
  const { registerProcessor } = globalThis;
  globalThis.registerProcessor = (name, Processor) => registerProcessor(name, class extends Processor {
    process(inputs, outputs) {
      for (let step = 0; step < 300000; step += 1) this.busy = Math.sqrt(step);
      return super.process(inputs, outputs);
    }
  });
}
`;
const VISITS = 8;

async function play(game, rom) {
  await game.page.addInitScript(() => {
    const { connect } = AudioNode.prototype;
    AudioNode.prototype.connect = function (target, ...ports) {
      if (target instanceof AudioDestinationNode) {
        window.synth = this;
        window.speakers = target.context.createAnalyser();
        connect.call(this, window.speakers);
      }
      return connect.call(this, target, ...ports);
    };
  });
  await game.open();
  await game.choose(rom);
  await expect(game.panel).toBeHidden();
}

function outputLevel(game) {
  return game.page.evaluate(() => {
    if (!window.speakers) return 0;
    const samples = new Float32Array(window.speakers.fftSize);
    window.speakers.getFloatTimeDomainData(samples);
    return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  });
}

async function heard(game) {
  const { audio_sseq_id, audio_active_channels, audio_sample_rate } = await game.snapshot();
  return audio_sseq_id === 0 && audio_active_channels > 0 && audio_sample_rate > 0 && (await outputLevel(game)) > 0;
}

function touch(game) {
  return game.page.mouse.click(300, 300);
}

test("sound starts at the first gesture even when a deployment removed its script", async ({ game, rom, site }) => {
  await play(game, rom);
  await expect.poll(() => site.requests.some((path) => WORKLET.test(path))).toBe(true);
  expect(await heard(game)).toBe(false);
  site.gone.push(WORKLET);
  await touch(game);
  await expect.poll(() => heard(game)).toBe(true);
});

test("the game starts without its audio script and sound comes back at a later gesture", async ({ game, rom, site }) => {
  site.gone.push(WORKLET);
  await play(game, rom);
  await touch(game);
  await expect(game.notice).toContainText("Audio unavailable: audio script answered HTTP 404");
  expect((await game.snapshot()).audio_sample_rate).toBe(null);
  site.gone.length = 0;
  await touch(game);
  await expect.poll(() => heard(game)).toBe(true);
  await expect(game.error).toHaveText("");
});

test("sound comes back with its sequence and quality after its processor dies", async ({ game, rom, site }) => {
  site.prepend(WORKLET, MORTAL_PROCESSOR);
  await play(game, rom);
  await game.setSetting("quality_preset", "classic");
  await touch(game);
  await expect.poll(() => heard(game)).toBe(true);
  const { audio_interpolation } = await game.snapshot();
  await game.page.evaluate(() => window.synth.port.postMessage("die"));
  await expect(game.notice).toContainText("Audio unavailable");
  await expect(game.notice).toContainText("dead processor");
  expect(await game.snapshot()).toMatchObject({ audio_sample_rate: null, audio_active_channels: null });
  await touch(game);
  await expect.poll(() => heard(game)).toBe(true);
  expect((await game.snapshot()).audio_interpolation).toBe(audio_interpolation);
});

test("the page keeps answering each time a busy synthesizer starts", async ({ game, page, rom, site, browserName }) => {
  site.prepend(WORKLET, BUSY_PROCESSOR);
  await play(game, rom);
  await game.kept(rom);
  for (let visit = 0; visit < VISITS; visit += 1) {
    await page.reload();
    await expect(game.panel).toBeHidden();
    await touch(game);
    await expect.poll(() => heard(game)).toBe(true);
  }
  const { audio_latency_ms, unavailable } = await game.snapshot();
  const cause = unavailable.find(({ field }) => field === "audio_latency_ms")?.cause;
  if (browserName === "chromium") expect(audio_latency_ms).toBeGreaterThan(0);
  else expect([audio_latency_ms, cause]).toEqual([null, "no_playback_timestamp"]);
});

test("a held key asks for the missing audio script once", async ({ game, rom, site }) => {
  site.gone.push(WORKLET);
  const preloadFailed = game.page.waitForEvent("console", (message) => message.text().startsWith("Audio preload failed"));
  await play(game, rom);
  expect((await preloadFailed).text()).toBe("Audio preload failed: audio script answered HTTP 404");
  await game.page.evaluate(() => {
    window.notices = 0;
    new MutationObserver(() => { window.notices += 1; }).observe(document.getElementById("notice"), { childList: true });
  });
  for (let repeat = 0; repeat < 60; repeat += 1) await game.page.keyboard.down("KeyZ");
  await expect(game.notice).toContainText("Audio unavailable");
  await game.page.keyboard.up("KeyZ");
  expect(site.requests.filter((path) => WORKLET.test(path))).toHaveLength(2);
  expect(await game.page.evaluate(() => window.notices)).toBe(1);
});
