import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { zstdDecompressSync } from "node:zlib";

import { tarball } from "../scripts/archive.mjs";
import { copyCrateLicense } from "../scripts/crate-license.mjs";

const DATE = 1_700_000_000;

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "playdqmj1-package-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeTree(root) {
  mkdirSync(join(root, "site/assets"), { recursive: true });
  writeFileSync(join(root, "site/index.html"), "page");
  writeFileSync(join(root, "site/assets/module.wasm"), Buffer.alloc(1_000, 7));
  writeFileSync(join(root, "site/policy"), "", { mode: 0o600 });
}

test("the archive depends only on names, contents and the commit date", (t) => {
  const [first, second] = [scratch(t), scratch(t)];
  writeTree(first);
  writeTree(second);
  const names = ["site/index.html", "site/assets/module.wasm", "site/policy"];
  const archive = tarball(first, names, DATE);
  assert.deepEqual(tarball(second, names.toReversed(), DATE), archive);
  assert.notDeepEqual(tarball(second, names, DATE + 1), archive);
});

test("tar extracts the archive with root ownership and fixed modes", (t) => {
  const root = scratch(t);
  writeTree(root);
  const file = join(root, "package.tar");
  writeFileSync(file, zstdDecompressSync(tarball(root, ["site/index.html", "site/assets/module.wasm", "site/policy"], DATE)));
  const env = { ...process.env, LC_ALL: "C", TZ: "UTC" };
  const listing = execFileSync("tar", ["--numeric-owner", "--full-time", "-tvf", file], { encoding: "utf8", env });
  assert.deepEqual(listing.trim().split("\n").map((line) => line.replace(/\s+/g, " ")), [
    "drwxr-xr-x 0/0 0 2023-11-14 22:13:20 site/",
    "drwxr-xr-x 0/0 0 2023-11-14 22:13:20 site/assets/",
    "-rw-r--r-- 0/0 1000 2023-11-14 22:13:20 site/assets/module.wasm",
    "-rw-r--r-- 0/0 4 2023-11-14 22:13:20 site/index.html",
    "-rw-r--r-- 0/0 0 2023-11-14 22:13:20 site/policy",
  ]);
  const extracted = execFileSync("tar", ["-xOf", file, "site/assets/module.wasm"]);
  assert.deepEqual(extracted, readFileSync(join(root, "site/assets/module.wasm")));
});

test("a name that does not fit the tar header is refused", (t) => {
  const root = scratch(t);
  const name = "n".repeat(101);
  writeFileSync(join(root, name), "");
  assert.throws(() => tarball(root, [name], DATE), /longer than 100 bytes/);
});

test("every linked crate comes with a license text", (t) => {
  const root = scratch(t);
  const apache = join(root, "Apache-2.0.txt");
  writeFileSync(apache, "apache");
  writeFileSync(join(root, "LICENSE"), "workspace");
  mkdirSync(join(root, "crates/gfx"), { recursive: true });
  const crate = { name: "gfx", version: "1.0.0", manifest_path: join(root, "crates/gfx/Cargo.toml") };
  const copied = (file) => readFileSync(join(root, "out/gfx-1.0.0", file), "utf8");

  copyCrateLicense({ ...crate, source: null, license: "MIT" }, join(root, "out"), apache);
  assert.equal(copied("LICENSE"), "workspace");

  const published = { ...crate, source: "registry+https://github.com/rust-lang/crates.io-index" };
  copyCrateLicense({ ...published, license: "MIT OR Apache-2.0" }, join(root, "out"), apache);
  assert.equal(copied("LICENSE-APACHE"), "apache");
  assert.throws(() => copyCrateLicense({ ...published, license: "MIT" }, join(root, "out"), apache), /ships no license text/);
});
