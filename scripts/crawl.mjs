import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { ADDRESSES } from "../src/pages/index.ts";
import { ORIGIN } from "../src/pages/layout.ts";

export const INDEXNOW_PROOF = "c8356111a91275402afab729cc32e01a";

export function writeCrawlFiles(out) {
  const urls = ADDRESSES.map((address) => `  <url><loc>${address}</loc></url>`);
  writeFileSync(join(out, `${INDEXNOW_PROOF}.txt`), INDEXNOW_PROOF, "utf8");
  writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\nDisallow: /ws\n\nSitemap: ${ORIGIN}/sitemap.xml\n`, "utf8");
  writeFileSync(
    join(out, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
    "utf8",
  );
}
