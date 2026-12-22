import { parseArgs } from "node:util";

import { checkSite, SiteChecker } from "./site-checks.mjs";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { version: { type: "string" }, apex: { type: "boolean", default: false } },
});
if (positionals.length !== 1 || !/^https?:\/\//.test(positionals[0])) {
  console.error("usage: node scripts/check-site.mjs <url> [--version <version>] [--apex]");
  process.exit(2);
}

const checker = new SiteChecker(new URL(positionals[0]).origin, (line) => console.log(`ok ${line}`));
try {
  await checkSite(checker, { ...values, now: Date.now() });
} catch (error) {
  console.error(`FAILED ${error.message}`);
  process.exit(1);
}
