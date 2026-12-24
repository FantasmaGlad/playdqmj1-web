import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { ENGINE_FILES } from "../scripts/engine-modules.mjs";

function pascal(name) {
  return name.replace(/(^|_)([a-z])/g, (_match, _separator, letter) => letter.toUpperCase());
}

function typeText(node) {
  if (node.$ref) return pascal(node.$ref.split("/").at(-1));
  if (node.oneOf) return node.oneOf.map(typeText).join(" | ");
  if (node.enum) return node.enum.map((value) => JSON.stringify(value)).join(" | ");
  return [node.type].flat().map((type) => {
    if (type === "integer") return "number";
    if (type === "array") return `readonly (${typeText(node.items)})[]`;
    if (type !== "object") return type;
    const required = new Set(node.required);
    const fields = Object.entries(node.properties).map(([key, child]) => `${key}${required.has(key) ? "" : "?"}: ${typeText(child)};`);
    return `{ ${fields.join(" ")} }`;
  }).join(" | ");
}

const ASSERTIONS = `
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Fits<A, B> = [A] extends [B] ? true : false;
export const checks: [
  Same<DisplayMode, contract.DisplayModeId>,
  Same<QualityPreset, contract.QualityPresetId>,
  Same<RenderResolution, contract.RenderResolutionId>,
  Same<VsyncMode, contract.VsyncModeId>,
  Same<MasterVolume, contract.MasterVolumeId>,
  Same<PointerTarget, contract.PointerTargetId>,
  Same<Settings, contract.Settings>,
  Same<RomSummary, contract.RomSummary>,
  Same<GpuSummary, contract.GpuSummary>,
  Fits<DebugSnapshot, contract.DebugSnapshot>,
  Fits<UiEvent, contract.UiEvent>,
  Same<UiEvent["event"], contract.UiEvent["event"]>,
  Same<Extract<UiEvent, { event: "setting_changed" }>["setting"], contract.SettingId>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true];
`;

function compile(schema) {
  const dir = "build/contract-types";
  mkdirSync(dir, { recursive: true });
  const types = Object.entries(schema.$defs).map(([name, node]) => `export type ${pascal(name)} = ${typeText(node)};`);
  const imports = 'import type * as contract from "../../src/shell/contract.js";\n';
  writeFileSync(join(dir, "check.ts"), `${imports}${types.join("\n")}\n${ASSERTIONS}`);
  const compilerOptions = { noEmit: true, rootDir: "../.." };
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ extends: "../../tsconfig.json", compilerOptions, include: ["check.ts"] }));
  execFileSync("./node_modules/.bin/tsc", ["-p", dir], { encoding: "utf8", stdio: "pipe" });
}

test("the declared contract types match the client schema", (t) => {
  const dir = process.env.PLAYDQMJ1_WASM_DIR;
  const file = dir ? join(dir, ENGINE_FILES["playdqmj1-contract"]) : "";
  if (!file || !existsSync(file)) {
    t.skip("PLAYDQMJ1_WASM_DIR is not set");
    return;
  }
  const schema = JSON.parse(readFileSync(file, "utf8"));
  compile(schema);
  schema.$defs.vsync_mode.enum.push("adaptive_sync");
  assert.throws(() => compile(schema), (error) => /check\.ts/.test(error.stdout));
});
