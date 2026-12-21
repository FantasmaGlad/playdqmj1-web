import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

import { build } from "esbuild";

const MAX_BROTLI_BYTES = 102_400;
const ENGINE_FILES = {
  "playdqmj1-wasm": "playdqmj1_wasm.js",
  "playdqmj1-worklet": "playdqmj1_worklet.js",
  "playdqmj1-wasm-binary": "playdqmj1_wasm_bg.wasm",
  "playdqmj1-worklet-binary": "playdqmj1_worklet_bg.wasm",
  "playdqmj1-contract": "contract-v0.schema.json",
};
const TYPINGS = {
  "playdqmj1-wasm": "playdqmj1_wasm.d.ts",
  "playdqmj1-worklet": "playdqmj1_worklet.d.ts",
};
const PAGES = ["index.html", "secondary.html", "leaderboards/index.html", "replays/index.html", "status/index.html"];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function engineDir() {
  const dir = process.env.PLAYDQMJ1_WASM_DIR;
  if (!dir) fail("PLAYDQMJ1_WASM_DIR must point to the built client module (scripts/build-wasm.sh)");
  const root = resolve(dir);
  for (const file of [...Object.values(ENGINE_FILES), ...Object.values(TYPINGS)]) {
    if (!existsSync(join(root, file))) fail(`${join(root, file)} is missing`);
  }
  const pinned = JSON.parse(readFileSync("package.json", "utf8")).config?.client_revision;
  const built = existsSync(join(root, "client-revision")) ? readFileSync(join(root, "client-revision"), "utf8").trim() : "";
  if (built !== pinned) fail(`The engine modules come from client ${built || "unknown"}, package.json pins ${pinned}`);
  return root;
}

function typecheckAgainstModule(root) {
  mkdirSync("build", { recursive: true });
  const paths = Object.fromEntries(Object.entries(TYPINGS).map(([name, file]) => [name, [join(root, file)]]));
  const config = {
    extends: "../tsconfig.json",
    compilerOptions: { noEmit: true, paths },
    include: ["../src/**/*.ts"],
    exclude: ["../src/types/engine-modules.d.ts"],
  };
  writeFileSync("build/tsconfig.module.json", `${JSON.stringify(config, null, 2)}\n`);
  execFileSync("./node_modules/.bin/tsc", ["-p", "build/tsconfig.module.json"], { stdio: "inherit" });
}

function options(root) {
  const engine = {
    name: "engine",
    setup(builder) {
      builder.onResolve({ filter: /^playdqmj1-(wasm|worklet|contract)(-binary)?$/ }, (args) => ({
        path: join(root, ENGINE_FILES[args.path]),
      }));
    },
  };
  return {
    bundle: true,
    format: "esm",
    target: "es2023",
    minify: true,
    legalComments: "none",
    charset: "utf8",
    outdir: "dist/assets",
    entryNames: "[name]-[hash]",
    assetNames: "[name]-[hash]",
    publicPath: "/assets",
    loader: { ".wasm": "file" },
    metafile: true,
    logLevel: "warning",
    plugins: [engine],
  };
}

function outputsByEntry(result) {
  const found = {};
  for (const [path, output] of Object.entries(result.metafile.outputs)) {
    const url = `/${path.replace(/^dist\//, "")}`;
    if (output.entryPoint) found[output.entryPoint] = url;
    else if (path.endsWith(".wasm")) found[path.replace(/^.*\/(.*)-[A-Z0-9]+\.wasm$/, "$1.wasm")] = url;
  }
  return found;
}

async function bundle(root) {
  const base = options(root);
  const workers = outputsByEntry(await build({
    ...base,
    entryPoints: { "rom-worker": "src/shell/rom-worker.ts", "audio-worklet": "src/shell/worklet.ts" },
  }));
  const define = {
    ROM_WORKER_URL: JSON.stringify(workers["src/shell/rom-worker.ts"]),
    AUDIO_WORKLET_URL: JSON.stringify(workers["src/shell/worklet.ts"]),
  };
  const scripts = outputsByEntry(await build({
    ...base,
    define,
    entryPoints: { shell: "src/shell/main.ts", portal: "src/portal/portal.ts" },
  }));
  const styles = outputsByEntry(await build({
    ...base,
    entryPoints: { shell: "src/styles/shell.css", portal: "src/styles/portal.css" },
  }));
  return {
    "/assets/shell.js": scripts["src/shell/main.ts"],
    "/assets/portal.js": scripts["src/portal/portal.ts"],
    "/assets/shell.css": styles["src/styles/shell.css"],
    "/assets/portal.css": styles["src/styles/portal.css"],
    wasm: scripts["playdqmj1_wasm_bg.wasm"],
    worklet: scripts["playdqmj1_worklet_bg.wasm"],
  };
}

function rewritePages(assets) {
  for (const page of PAGES) {
    const file = join("dist", page);
    let html = readFileSync(file, "utf8");
    for (const [logical, hashed] of Object.entries(assets)) {
      if (logical.startsWith("/assets/")) html = html.replaceAll(`"${logical}"`, `"${hashed}"`);
    }
    if (page === "index.html") {
      const preload = [assets.wasm, assets.worklet]
        .map((url) => `    <link rel="preload" href="${url}" as="fetch" type="application/wasm" crossorigin />\n`)
        .join("");
      html = html.replace("  </head>", `${preload}  </head>`);
    }
    if (/"\/assets\/(shell|portal)\.(js|css)"/.test(html)) fail(`${file} references an unhashed asset`);
    writeFileSync(file, html, "utf8");
  }
}

function filesUnder(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) filesUnder(full, out);
    else out.push(full);
  }
  return out;
}

function brotliBytes(file) {
  return brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
}

async function auditHeaders() {
  const headers = await import("../build/js/shell/headers.js");
  const audit = headers.validateSecurityHeaders(headers.parseHeadersFile(readFileSync("dist/_headers", "utf8")));
  if (!audit.ok) fail(`Header audit failed: ${JSON.stringify(audit)}`);
}

function resolveBuildVersion() {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  let commit = "dev";
  try {
    commit = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    commit = "dev";
  }
  return `${pkg.version}+${commit}`;
}

const root = engineDir();
rmSync("dist", { recursive: true, force: true });
execFileSync("./node_modules/.bin/tsc", [], { stdio: "inherit" });
typecheckAgainstModule(root);
cpSync("public", "dist", { recursive: true });
const assets = await bundle(root);
rewritePages(assets);
const version = resolveBuildVersion();
writeFileSync("dist/version.json", `${JSON.stringify({ version, client: readFileSync(join(root, "client-revision"), "utf8").trim() })}\n`, "utf8");
await auditHeaders();
const shellBytes = filesUnder("dist").filter((file) => !file.endsWith(".wasm")).reduce((sum, file) => sum + brotliBytes(file), 0);
if (shellBytes > MAX_BROTLI_BYTES) fail(`Static files compress to ${shellBytes} bytes, above ${MAX_BROTLI_BYTES}`);
console.log(`build ok (version=${version}, brotli_bytes_without_wasm=${shellBytes}, headers=verified)`);
