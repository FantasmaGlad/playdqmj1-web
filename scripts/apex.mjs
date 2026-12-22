import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { bundleStyle } from "./bundle.mjs";
import { APEX, writeCrawlFiles } from "./crawl.mjs";
import { dearmorPublicKey, webKeyDirectoryHash } from "./openpgp.mjs";

const SECURITY_CONTACT = ".well-known/security.txt";
const KEY_DIRECTORY = ".well-known/openpgpkey";

export function copySecurityContact(out) {
  mkdirSync(join(out, ".well-known"), { recursive: true });
  copyFileSync(join("apex", SECURITY_CONTACT), join(out, SECURITY_CONTACT));
}

function writeKeyDirectory(out) {
  const key = dearmorPublicKey(readFileSync("apex/security.asc", "utf8"));
  mkdirSync(join(out, KEY_DIRECTORY, "hu"), { recursive: true });
  writeFileSync(join(out, KEY_DIRECTORY, "policy"), "");
  writeFileSync(join(out, KEY_DIRECTORY, "hu", webKeyDirectoryHash("security")), key);
}

export async function buildApex(out) {
  rmSync(out, { recursive: true, force: true });
  cpSync("apex", out, { recursive: true, filter: (file) => !file.endsWith(".css") });
  const page = readFileSync("apex/index.html", "utf8");
  const styled = page.replace('"/assets/apex.css"', `"${await bundleStyle("apex/apex.css", out)}"`);
  if (styled === page) throw new Error("apex/index.html does not load /assets/apex.css");
  writeFileSync(join(out, "index.html"), styled, "utf8");
  writeKeyDirectory(out);
  writeCrawlFiles(out, APEX);
}
