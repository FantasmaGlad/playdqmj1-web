import { accessSync, constants } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import { chromium, firefox } from "@playwright/test";

import { CASES } from "./cases.mjs";
import { STEPS } from "./steps.mjs";
import { Visit } from "./visit.mjs";

const BROWSERS = { chromium, firefox };
const BROWSERS_AT_ONCE = 2;
const LONGEST_STEP_MS = 60_000;

function readArguments([address, ...rest], rom) {
  if (!/^https?:\/\/[^/]+\/?$/.test(address ?? "") || rest.length > 0) throw new Error("usage: pnpm run test:live <origin>");
  if (!rom) throw new Error("PLAYDQMJ1_ROM_EUR names no ROM");
  accessSync(rom, constants.R_OK);
  return { origin: address, rom };
}

async function expire(step) {
  await sleep(LONGEST_STEP_MS, undefined, { ref: false });
  throw new Error(`${step} did not answer within ${LONGEST_STEP_MS / 1000} s`);
}

function firstLine({ message }) {
  return message.split("\n")[0];
}

async function play(wanted, { origin, rom }, report) {
  let step = "launch";
  let browser = null;
  try {
    browser = await BROWSERS[wanted.browser].launch(wanted.options);
    const visit = await Visit.start(browser, { origin, rom, wanted });
    for (const [name, run] of STEPS) {
      step = name;
      const measure = await Promise.race([run(visit), expire(name)]);
      visit.refuseExceptions();
      report("ok", name, measure);
    }
    return true;
  } catch (error) {
    report("FAILED", step, firstLine(error));
    return false;
  } finally {
    await browser?.close();
  }
}

async function playAll(options) {
  if (CASES.length === 0) throw new Error("no case to play");
  const waiting = [...CASES];
  let passed = 0;
  const worker = async () => {
    for (let wanted = waiting.shift(); wanted; wanted = waiting.shift()) {
      const lines = [];
      const report = (verdict, step, measure) => lines.push([verdict.padEnd(6), wanted.name.padEnd(17), step.padEnd(8), measure].join("  "));
      if (await play(wanted, options, report)) passed += 1;
      console.log(lines.join("\n"));
    }
  };
  await Promise.all(Array.from({ length: BROWSERS_AT_ONCE }, worker));
  console.log(`${passed} of ${CASES.length} cases passed`);
  return passed === CASES.length;
}

try {
  const options = readArguments(process.argv.slice(2), process.env.PLAYDQMJ1_ROM_EUR);
  process.exitCode = (await playAll(options)) ? 0 : 1;
} catch (error) {
  console.error(`FAILED ${firstLine(error)}`);
  process.exitCode = 2;
}
