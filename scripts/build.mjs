import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX_STATIC_BYTES = 102_400;

function totalBytes(dir) {
  let sum = 0;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === "wasm") {
        continue;
      }
      sum += totalBytes(full);
    } else {
      sum += st.size;
    }
  }
  return sum;
}

function resolveBuildVersion() {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  let commit = "dev";
  try {
    commit = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { encoding: "utf8" }).trim();
  } catch {}
  return `${pkg.version}+${commit}`;
}

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
execFileSync("./node_modules/.bin/tsc", [], { stdio: "inherit" });
cpSync("public", "dist", { recursive: true });

const version = resolveBuildVersion();
writeFileSync("dist/version.json", `${JSON.stringify({ version })}\n`, "utf8");

const headersMod = await import("../dist/js/shell/headers.js");
const rawHeaders = readFileSync("dist/_headers", "utf8");
const parsed = headersMod.parseHeadersFile(rawHeaders);
const audit = headersMod.validateSecurityHeaders(parsed);
if (!audit.ok) {
  console.error("Header audit failed:", audit);
  process.exit(1);
}

const bytes = totalBytes("dist");
if (bytes > MAX_STATIC_BYTES) {
  console.error(`Static bundle ${bytes} bytes exceeds ${MAX_STATIC_BYTES} bytes`);
  process.exit(1);
}

console.log(`build ok (version=${version}, static_bytes=${bytes}, headers=verified)`);
