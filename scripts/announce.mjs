import { ADDRESSES } from "../src/pages/index.ts";
import { ORIGIN } from "../src/pages/layout.ts";
import { INDEXNOW_PROOF } from "./crawl.mjs";

const ENDPOINT = "https://api.indexnow.org/indexnow";
const TIMEOUT_MS = 30_000;

const [endpoint = ENDPOINT, ...rest] = process.argv.slice(2);
if (rest.length > 0) {
  console.error("usage: node scripts/announce.mjs [endpoint]");
  process.exit(2);
}

try {
  const response = await fetch(endpoint, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(ORIGIN).host, key: INDEXNOW_PROOF, urlList: ADDRESSES }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`IndexNow answered HTTP ${response.status}`);
  console.log(`announced ${ADDRESSES.length} addresses, HTTP ${response.status}`);
} catch (error) {
  console.error(`FAILED ${error.message}`);
  process.exitCode = 1;
}
