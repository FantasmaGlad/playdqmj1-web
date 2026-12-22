import { readFileSync } from "node:fs";

import { buildSite } from "./site.mjs";

await buildSite(JSON.parse(readFileSync("package.json", "utf8")), process.env.PLAYDQMJ1_WASM_DIR);
