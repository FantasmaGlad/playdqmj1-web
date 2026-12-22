import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ENDPOINT = "https://api.indexnow.org/indexnow";
const TIMEOUT_MS = 30_000;

const [root, endpoint = ENDPOINT, ...rest] = process.argv.slice(2);
if (!root || rest.length > 0) {
  console.error("usage: node scripts/announce.mjs <site directory of the package> [endpoint]");
  process.exit(2);
}

function searchKey() {
  const names = readdirSync(root).filter((name) => /^[0-9a-f]{32}\.txt$/.test(name));
  const [name] = names;
  if (names.length !== 1 || `${readFileSync(join(root, name), "utf8")}.txt` !== name) {
    throw new Error(`${root} must hold one IndexNow key file, named after its content`);
  }
  return name.slice(0, -4);
}

try {
  const urlList = [...readFileSync(join(root, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
  if (urlList.length === 0) throw new Error(`${root}/sitemap.xml lists no address`);
  const body = JSON.stringify({ host: new URL(urlList[0]).host, key: searchKey(), urlList });
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  const response = await fetch(endpoint, { method: "POST", headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`IndexNow answered HTTP ${response.status}`);
  console.log(`announced ${urlList.length} addresses, HTTP ${response.status}`);
} catch (error) {
  console.error(`FAILED ${error.message}`);
  process.exitCode = 1;
}
