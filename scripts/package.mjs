import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { tarball } from "./archive.mjs";
import { filesUnder } from "./file-tree.mjs";
import { APEX_OUT, buildSite, HEADERS_OUT, SITE_OUT } from "./site.mjs";
import { uncommittedFiles } from "./uncommitted.mjs";

const STAGE = "build/package";
const CHECKSUMS = "SHA256SUMS";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trimEnd();
}

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function requireReproducibleInputs(pkg) {
  const node = process.versions.node;
  if (node !== pkg.config.node_version) throw new Error(`Node.js ${node} is not the pinned ${pkg.config.node_version}`);
  const files = uncommittedFiles(".");
  if (files.length > 0) throw new Error(`The package must come from a commit, these files do not:\n${files.join("\n")}`);
}

function stageLicenses(engine) {
  if (!existsSync(join(engine, "licenses/crates.tsv"))) throw new Error(`${engine} carries no licenses, run scripts/build-wasm.sh`);
  cpSync(join(engine, "licenses"), join(STAGE, "licenses/engine"), { recursive: true });
  mkdirSync(join(STAGE, "licenses/site"));
  copyFileSync("LICENSE", join(STAGE, "licenses/site/LICENSE"));
}

function stage(pkg, commit, engine) {
  rmSync(STAGE, { recursive: true, force: true });
  mkdirSync(STAGE, { recursive: true });
  cpSync(SITE_OUT, join(STAGE, "site"), { recursive: true });
  cpSync(APEX_OUT, join(STAGE, "apex"), { recursive: true });
  copyFileSync(HEADERS_OUT, join(STAGE, "headers.conf"));
  stageLicenses(engine);
  const origin = { version: pkg.version, commit, client: pkg.config.client_revision, node: pkg.config.node_version };
  writeFileSync(join(STAGE, "version.json"), `${JSON.stringify(origin, null, 2)}\n`, "utf8");
}

function writeChecksums() {
  const names = filesUnder(STAGE).map((file) => relative(STAGE, file));
  const lines = names.map((name) => `${sha256(readFileSync(join(STAGE, name)))}  ${name}\n`);
  writeFileSync(join(STAGE, CHECKSUMS), lines.join(""), "utf8");
  return [CHECKSUMS, ...names];
}

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const engine = process.env.PLAYDQMJ1_WASM_DIR;
requireReproducibleInputs(pkg);
await buildSite(pkg, engine);
stage(pkg, git("rev-parse", "HEAD"), engine);
const names = writeChecksums();
const archive = tarball(STAGE, names, Number(git("log", "-1", "--format=%ct")));
const file = `build/${pkg.name}-${pkg.version}.tar.zst`;
writeFileSync(file, archive);
console.log(`package ok (file=${file}, files=${names.length}, bytes=${archive.length}, sha256=${sha256(archive)})`);
