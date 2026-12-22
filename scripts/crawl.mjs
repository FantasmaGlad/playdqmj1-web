import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { PAGES } from "./pages.mjs";

const ORIGIN = "https://play.dqmj1.wiki";
const PATHS = PAGES.filter((page) => page.endsWith("index.html")).map((page) => `/${page.replace(/\/?index\.html$/, "")}`);

export function writeCrawlFiles(out) {
  const urls = PATHS.map((path) => `  <url><loc>${ORIGIN}${path}</loc></url>`);
  writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\nDisallow: /ws\n\nSitemap: ${ORIGIN}/sitemap.xml\n`, "utf8");
  writeFileSync(
    join(out, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
    "utf8",
  );
}
