import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "playdqmj1-modules-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("a module that carries a path of the build host is refused", (t) => {
  const file = join(scratch(t), "module.wasm");
  const check = () => spawnSync("scripts/check-local-paths.sh", ["/tmp/tmp.abc/client:/opt/rust", file], { encoding: "utf8" });
  const paths = ["/home/user/.cargo/registry", "/root/.rustup", "/Users/user/src", "C:\\Users\\user", "/tmp/tmp.abc/client/src", "/opt/rust/lib"];
  for (const path of paths) {
    writeFileSync(file, Buffer.concat([Buffer.from([0, 0x61, 0x73, 0x6d, 0]), Buffer.from(path), Buffer.from([0])]));
    const result = check();
    assert.equal(result.status, 1, path);
    assert.match(result.stderr, /contains a path of the build host/);
  }
  writeFileSync(file, "\0asm\0/cargo/registry/src/index.crates.io/wgpu/src/lib.rs\0/client/crates/gfx\0");
  assert.equal(check().status, 0);
  assert.equal(spawnSync("scripts/check-local-paths.sh", [file]).status, 2);
});

test("a client checkout with uncommitted changes is refused", (t) => {
  const client = scratch(t);
  execFileSync("git", ["init", "--quiet", client]);
  mkdirSync(join(client, "crates"));
  writeFileSync(join(client, "crates", "lib.rs"), "fn changed() {}\n");
  const result = spawnSync("scripts/build-wasm.sh", [client, join(client, "out")], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /has uncommitted changes/);
});
