import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

import { bundle } from "./bundle.mjs";
import { stageModules, typecheckAgainstModules } from "./engine-modules.mjs";
import { filesUnder, replaceTree } from "./file-tree.mjs";
import { rewritePages } from "./pages.mjs";

const MAX_BROTLI_BYTES = 102_400;
const STAGE = "build/site";

function brotliBytes(file) {
  return brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
}

function checkBudget(out) {
  const bytes = filesUnder(out).filter((file) => !file.endsWith(".wasm")).reduce((sum, file) => sum + brotliBytes(file), 0);
  if (bytes > MAX_BROTLI_BYTES) throw new Error(`Static files compress to ${bytes} bytes, above ${MAX_BROTLI_BYTES}`);
  return bytes;
}

async function auditHeaders(out) {
  const headers = await import("../build/js/shell/headers.js");
  const audit = headers.validateSecurityHeaders(headers.parseHeadersFile(readFileSync(join(out, "_headers"), "utf8")));
  if (!audit.ok) throw new Error(`Header audit failed: ${JSON.stringify(audit)}`);
}

function resolveBuildVersion(pkg) {
  let commit = "dev";
  try {
    commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).slice(0, 7);
  } catch {
    commit = "dev";
  }
  return `${pkg.version}+${commit}`;
}

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const client = pkg.config.client_revision;
const version = resolveBuildVersion(pkg);
const modules = stageModules(process.env.PLAYDQMJ1_WASM_DIR, client);
execFileSync(process.execPath, ["scripts/compile.mjs"], { stdio: "inherit" });
typecheckAgainstModules();
rmSync(STAGE, { recursive: true, force: true });
cpSync("public", STAGE, { recursive: true });
rewritePages(STAGE, await bundle(modules, STAGE));
writeFileSync(join(STAGE, "version.json"), `${JSON.stringify({ version, client })}\n`, "utf8");
await auditHeaders(STAGE);
const bytes = checkBudget(STAGE);
replaceTree(STAGE, "dist");
console.log(`build ok (version=${version}, brotli_bytes_without_wasm=${bytes}, headers=verified)`);
