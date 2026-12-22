import { join, relative, resolve } from "node:path";

import { build } from "esbuild";

import { ENGINE_FILES } from "./engine-modules.mjs";

function enginePlugin(modules) {
  return {
    name: "engine",
    setup(builder) {
      builder.onResolve({ filter: /^playdqmj1-(wasm|worklet|contract)(-binary)?$/ }, (args) => ({
        path: resolve(modules, ENGINE_FILES[args.path]),
      }));
    },
  };
}

function options(out) {
  return {
    bundle: true,
    format: "esm",
    target: "es2023",
    minify: true,
    legalComments: "none",
    charset: "utf8",
    outdir: join(out, "assets"),
    entryNames: "[name]-[hash]",
    assetNames: "[name]-[hash]",
    publicPath: "/assets",
    loader: { ".wasm": "file" },
    metafile: true,
    logLevel: "warning",
  };
}

function outputsByEntry(result, out) {
  const packaged = Object.keys(result.metafile.inputs).find((input) => input.includes("node_modules/"));
  if (packaged) throw new Error(`${packaged} is bundled without its license in the package`);
  const found = {};
  for (const [path, output] of Object.entries(result.metafile.outputs)) {
    const url = `/${relative(out, path)}`;
    if (output.entryPoint) found[output.entryPoint] = url;
    else if (path.endsWith(".wasm")) found[path.replace(/^.*\/(.*)-[A-Z0-9]+\.wasm$/, "$1.wasm")] = url;
  }
  return found;
}

export async function bundle(modules, out) {
  const base = { ...options(out), plugins: [enginePlugin(modules)] };
  const run = async (settings) => outputsByEntry(await build({ ...base, ...settings }), out);
  const workers = await run({
    entryPoints: { "rom-worker": "src/shell/rom-worker.ts", "audio-worklet": "src/shell/worklet.ts" },
  });
  const define = {
    ROM_WORKER_URL: JSON.stringify(workers["src/shell/rom-worker.ts"]),
    AUDIO_WORKLET_URL: JSON.stringify(workers["src/shell/worklet.ts"]),
  };
  const scripts = await run({ define, entryPoints: { shell: "src/shell/main.ts", portal: "src/portal/portal.ts" } });
  const styles = await run({ entryPoints: { shell: "src/styles/shell.css", portal: "src/styles/portal.css" } });
  return {
    "/assets/shell.js": scripts["src/shell/main.ts"],
    "/assets/portal.js": scripts["src/portal/portal.ts"],
    "/assets/shell.css": styles["src/styles/shell.css"],
    "/assets/portal.css": styles["src/styles/portal.css"],
    wasm: scripts["playdqmj1_wasm_bg.wasm"],
    worklet: scripts["playdqmj1_worklet_bg.wasm"],
  };
}

export async function bundleStyle(entry, out) {
  return outputsByEntry(await build({ ...options(out), entryPoints: [entry] }), out)[entry];
}
