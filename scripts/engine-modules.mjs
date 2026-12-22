import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const STAGED = "build/engine";
const REVISION = "client-revision";

export const ENGINE_FILES = {
  "playdqmj1-wasm": "playdqmj1_wasm.js",
  "playdqmj1-worklet": "playdqmj1_worklet.js",
  "playdqmj1-wasm-binary": "playdqmj1_wasm_bg.wasm",
  "playdqmj1-worklet-binary": "playdqmj1_worklet_bg.wasm",
  "playdqmj1-contract": "contract-v1.schema.json",
};
export const ENGINE_TYPINGS = {
  "playdqmj1-wasm": "playdqmj1_wasm.d.ts",
  "playdqmj1-worklet": "playdqmj1_worklet.d.ts",
};

export function stageModules(source, pinned) {
  if (!source) throw new Error("PLAYDQMJ1_WASM_DIR must point to the built client module (scripts/build-wasm.sh)");
  const root = resolve(source);
  const files = [...Object.values(ENGINE_FILES), ...Object.values(ENGINE_TYPINGS)];
  for (const file of files) {
    if (!existsSync(join(root, file))) throw new Error(`${join(root, file)} is missing`);
  }
  const revision = existsSync(join(root, REVISION)) ? readFileSync(join(root, REVISION), "utf8").trim() : "";
  if (revision !== pinned) {
    throw new Error(`The engine modules come from client ${revision || "unknown"}, package.json pins ${pinned}`);
  }
  mkdirSync(STAGED, { recursive: true });
  for (const file of files) copyFileSync(join(root, file), join(STAGED, file));
  return STAGED;
}

export function typecheckAgainstModules() {
  const paths = Object.fromEntries(Object.entries(ENGINE_TYPINGS).map(([name, file]) => [name, [`./engine/${file}`]]));
  const config = {
    extends: "../tsconfig.json",
    compilerOptions: { noEmit: true, paths },
    include: ["../src/**/*.ts"],
    exclude: ["../src/types/engine-modules.d.ts"],
  };
  writeFileSync("build/tsconfig.module.json", `${JSON.stringify(config, null, 2)}\n`);
  execFileSync("./node_modules/.bin/tsc", ["-p", "build/tsconfig.module.json"], { stdio: "inherit" });
}
