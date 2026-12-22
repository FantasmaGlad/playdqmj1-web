import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildApex, copySecurityContact } from "./apex.mjs";
import { bundle } from "./bundle.mjs";
import { compressTree, servedBytes } from "./compress.mjs";
import { SITE, writeCrawlFiles } from "./crawl.mjs";
import { stageModules, typecheckAgainstModules } from "./engine-modules.mjs";
import { replaceTree } from "./file-tree.mjs";
import { rewritePages } from "./pages.mjs";
import { renderNginxHeaders } from "./security-headers.mjs";

const MAX_BROTLI_BYTES = 102_400;
const STAGE = "build/site";
const APEX_OUT = "build/apex";

function checkBudget(out) {
  const bytes = servedBytes(out);
  if (bytes > MAX_BROTLI_BYTES) throw new Error(`Static files compress to ${bytes} bytes, above ${MAX_BROTLI_BYTES}`);
  return bytes;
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
typecheckAgainstModules();
rmSync(STAGE, { recursive: true, force: true });
cpSync("public", STAGE, { recursive: true });
rewritePages(STAGE, await bundle(modules, STAGE));
copySecurityContact(STAGE);
writeCrawlFiles(STAGE, SITE);
await buildApex(APEX_OUT);
for (const out of [STAGE, APEX_OUT]) {
  writeFileSync(join(out, "version.json"), `${JSON.stringify({ version, client })}\n`, "utf8");
  compressTree(out);
}
const bytes = checkBudget(STAGE);
writeFileSync("build/headers.conf", renderNginxHeaders(), "utf8");
replaceTree(STAGE, "dist");
console.log(`build ok (version=${version}, brotli_bytes_without_wasm=${bytes})`);
