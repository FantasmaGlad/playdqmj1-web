const REVALIDATED = "public, max-age=0, must-revalidate";
const RULES = [
  [/^\/assets\//, "public, max-age=31536000, immutable"],
  [/^\/(\.well-known\/|(robots\.txt|sitemap\.xml|security\.asc)$)/, "public, max-age=3600"],
];

export const NOT_CACHED = "no-store";

export function cacheControl(path) {
  return RULES.find(([pattern]) => pattern.test(path))?.[1] ?? REVALIDATED;
}
