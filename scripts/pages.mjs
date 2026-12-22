import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { renderPages } from "../src/pages/index.ts";

export function writePages(out, assets) {
  for (const { file, html } of renderPages(assets)) {
    const target = join(out, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, html, "utf8");
  }
}
