import { execFileSync } from "node:child_process";
import { cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

import { bundle } from "./bundle.mjs";
import { stageModules, typecheckAgainstModules } from "./engine-modules.mjs";

const MAX_BROTLI_BYTES = 102_400;
const PAGES = ["index.html", "secondary.html", "leaderboards/index.html", "replays/index.html", "status/index.html"];

function fail(message) {
  console.error(message);
  process.exit(1);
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
    commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).slice(0, 7);
  } catch {
    commit = "dev";
  }
  return `${pkg.version}+${commit}`;
}

const client = JSON.parse(readFileSync("package.json", "utf8")).config.client_revision;
const modules = stageModules(process.env.PLAYDQMJ1_WASM_DIR, client);
rmSync("dist", { recursive: true, force: true });
execFileSync("./node_modules/.bin/tsc", [], { stdio: "inherit" });
typecheckAgainstModules();
cpSync("public", "dist", { recursive: true });
const assets = await bundle(modules, "dist");
rewritePages(assets);
const version = resolveBuildVersion();
writeFileSync("dist/version.json", `${JSON.stringify({ version, client })}\n`, "utf8");
await auditHeaders();
const shellBytes = filesUnder("dist").filter((file) => !file.endsWith(".wasm")).reduce((sum, file) => sum + brotliBytes(file), 0);
if (shellBytes > MAX_BROTLI_BYTES) fail(`Static files compress to ${shellBytes} bytes, above ${MAX_BROTLI_BYTES}`);
console.log(`build ok (version=${version}, brotli_bytes_without_wasm=${shellBytes}, headers=verified)`);
