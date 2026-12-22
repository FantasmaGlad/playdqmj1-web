import { existsSync } from "node:fs";
import { join } from "node:path";

import { checkSite } from "./site-checks.mjs";

const [url, root, ...rest] = process.argv.slice(2);
if (!/^https?:\/\/[^/]+\/?$/.test(url ?? "") || !root || rest.length > 0) {
  console.error("usage: node scripts/check-site.mjs <origin> <directory of the package: site or apex>");
  process.exit(2);
}
if (!existsSync(join(root, "version.json"))) {
  console.error(`${root} holds no version.json, it is not a directory of the package`);
  process.exit(2);
}

try {
  const failures = await checkSite({ origin: url, root, now: Date.now(), report: (line) => console.log(`ok ${line}`) });
  for (const failure of failures) console.error(`FAILED ${failure}`);
  process.exitCode = failures.length > 0 ? 1 : 0;
} catch (error) {
  console.error(`FAILED ${error.message}`);
  process.exitCode = 1;
}
