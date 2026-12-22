import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { tarball } from "./archive.mjs";
import { filesUnder } from "./file-tree.mjs";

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
  if (node !== pkg.config.node_version) {
    throw new Error(`Node.js ${node} compresses differently from the pinned ${pkg.config.node_version}`);
  }
  const changes = git("status", "--porcelain", "--untracked-files=all");
  if (changes) throw new Error(`The package must come from a commit, uncommitted changes found:\n${changes}`);
  const { client } = JSON.parse(readFileSync("dist/version.json", "utf8"));
  if (client !== pkg.config.client_revision) throw new Error(`dist was built with client ${client}`);
}

function stageLicenses(engine) {
  if (!existsSync(join(engine, "licenses/crates.tsv"))) throw new Error(`${engine} carries no licenses, run scripts/build-wasm.sh`);
  cpSync(join(engine, "licenses"), join(STAGE, "licenses/engine"), { recursive: true });
  mkdirSync(join(STAGE, "licenses/site"));
  copyFileSync("LICENSE", join(STAGE, "licenses/site/LICENSE"));
}

function stage(pkg, commit) {
  rmSync(STAGE, { recursive: true, force: true });
  mkdirSync(STAGE, { recursive: true });
  cpSync("dist", join(STAGE, "site"), { recursive: true });
  cpSync("build/apex", join(STAGE, "apex"), { recursive: true });
  copyFileSync("build/headers.conf", join(STAGE, "headers.conf"));
  stageLicenses(process.env.PLAYDQMJ1_WASM_DIR);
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
requireReproducibleInputs(pkg);
stage(pkg, git("rev-parse", "HEAD"));
const names = writeChecksums();
const archive = tarball(STAGE, names, Number(git("log", "-1", "--format=%ct")));
const file = `build/${pkg.name}-${pkg.version}.tar.zst`;
writeFileSync(file, archive);
console.log(`package ok (file=${file}, files=${names.length}, bytes=${archive.length}, sha256=${sha256(archive)})`);
