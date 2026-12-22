import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { PAGES } from "./pages.mjs";

export const SITE = {
  origin: "https://play.dqmj1.wiki",
  paths: PAGES.filter((page) => page.endsWith("index.html")).map((page) => `/${page.replace(/\/?index\.html$/, "")}`),
  disallowed: ["/ws"],
};
export const APEX = { origin: "https://dqmj1.wiki", paths: ["/"], disallowed: [] };

export function writeCrawlFiles(out, { origin, paths, disallowed }) {
  const rules = ["User-agent: *", "Allow: /", ...disallowed.map((path) => `Disallow: ${path}`)];
  const urls = paths.map((path) => `  <url><loc>${origin}${path}</loc></url>`);
  writeFileSync(join(out, "robots.txt"), `${rules.join("\n")}\n\nSitemap: ${origin}/sitemap.xml\n`, "utf8");
  writeFileSync(
    join(out, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
    "utf8",
  );
}
