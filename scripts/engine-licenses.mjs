import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { copyCrateLicense } from "./crate-license.mjs";

const ROOT_CRATES = ["-p", "playdqmj1-wasm", "-p", "playdqmj1-worklet"];
const TARGET = "wasm32-unknown-unknown";
const MAX_METADATA_BYTES = 64 * 1024 * 1024;

function linkedCrates(client) {
  const run = (args) => execFileSync("cargo", args, { cwd: client, encoding: "utf8", maxBuffer: MAX_METADATA_BYTES });
  const tree = run(["tree", ...ROOT_CRATES, "--target", TARGET, "-e", "normal,no-proc-macro", "--prefix", "none", "--format", "{p}", "--locked"]);
  const linked = new Set(tree.split("\n").filter(Boolean).map((line) => line.split(" ", 2).join(" ")));
  const metadata = JSON.parse(run(["metadata", "--format-version", "1", "--locked", "--filter-platform", TARGET]));
  const crates = metadata.packages.filter((crate) => linked.has(`${crate.name} v${crate.version}`));
  if (crates.length !== linked.size) throw new Error(`cargo metadata describes ${crates.length} of ${linked.size} linked crates`);
  return crates.sort((a, b) => (`${a.name} ${a.version}` < `${b.name} ${b.version}` ? -1 : 1));
}

function collect(client, out) {
  const sysroot = execFileSync("rustc", ["--print", "sysroot"], { cwd: client, encoding: "utf8" }).trim();
  const notices = join(sysroot, "share/doc/rust");
  const crates = linkedCrates(client);
  rmSync(out, { recursive: true, force: true });
  for (const crate of crates) copyCrateLicense(crate, out, join(notices, "licenses/Apache-2.0.txt"));
  mkdirSync(join(out, "rust-standard-library"));
  copyFileSync(join(notices, "COPYRIGHT-library.html"), join(out, "rust-standard-library/COPYRIGHT-library.html"));
  writeFileSync(join(out, "crates.tsv"), crates.map((crate) => `${crate.name}\t${crate.version}\t${crate.license}\n`).join(""), "utf8");
}

collect(process.argv[2], process.argv[3]);
