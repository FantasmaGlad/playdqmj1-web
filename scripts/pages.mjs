import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const PAGES = ["index.html", "secondary.html", "leaderboards/index.html", "replays/index.html", "status/index.html"];

function preloads(assets) {
  return [assets.wasm, assets.worklet]
    .map((url) => `    <link rel="preload" href="${url}" as="fetch" type="application/wasm" crossorigin />\n`)
    .join("");
}

export function rewritePages(out, assets) {
  for (const page of PAGES) {
    const file = join(out, page);
    let html = readFileSync(file, "utf8");
    for (const [logical, hashed] of Object.entries(assets)) {
      if (logical.startsWith("/assets/")) html = html.replaceAll(`"${logical}"`, `"${hashed}"`);
    }
    if (page === "index.html") html = html.replace("  </head>", `${preloads(assets)}  </head>`);
    if (/"\/assets\/(shell|portal)\.(js|css)"/.test(html)) throw new Error(`${file} references an unhashed asset`);
    writeFileSync(file, html, "utf8");
  }
}
