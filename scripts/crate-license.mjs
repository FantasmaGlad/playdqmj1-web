import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

const LICENSE_FILE = /^(licen[sc]e|copying|copyright|notice|unlicense)/i;

function licenseFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function licenseDir(crate) {
  let dir = dirname(crate.manifest_path);
  if (crate.source?.startsWith("registry+")) return dir;
  while (licenseFiles(dir).length === 0 && !existsSync(join(dir, "Cargo.lock")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}

export function copyCrateLicense(crate, out, apacheText) {
  const target = join(out, `${crate.name}-${crate.version}`);
  const source = licenseDir(crate);
  const files = licenseFiles(source);
  mkdirSync(target, { recursive: true });
  for (const file of files) copyFileSync(join(source, file), join(target, file));
  if (files.length > 0) return;
  if (!crate.license?.split(/\s+OR\s+|\//).includes("Apache-2.0")) {
    throw new Error(`${crate.name} ${crate.version} ships no license text and is not offered under Apache-2.0`);
  }
  copyFileSync(apacheText, join(target, "LICENSE-APACHE"));
}
