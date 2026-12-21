import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walkFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

const errors = [];
const tsFiles = walkFiles("src");
const forbiddenCode = [
  { re: /\binnerHTML\b/, msg: "innerHTML is forbidden" },
  { re: /\bouterHTML\b/, msg: "outerHTML is forbidden" },
  { re: /\bdocument\.write\b/, msg: "document.write is forbidden" },
  { re: /\beval\s*\(/, msg: "eval is forbidden" },
  { re: /\bnew\s+Function\b/, msg: "new Function is forbidden" },
  { re: /:\s*any\b/, msg: "explicit any is forbidden" },
];

for (const file of tsFiles) {
  const src = readFileSync(file, "utf8");
  for (const rule of forbiddenCode) {
    if (rule.re.test(src)) {
      errors.push(`${file}: ${rule.msg}`);
    }
  }
}

for (const page of ["index.html", "secondary.html", "leaderboards/index.html", "replays/index.html", "status/index.html"]) {
  const html = readFileSync(join("public", page), "utf8");
  if (/https?:\/\//i.test(html)) {
    errors.push(`public/${page}: external URLs are forbidden`);
  }
  if (/src="\/js\/|href="\/[a-z-]+\.css"/.test(html)) {
    errors.push(`public/${page}: scripts and styles must come from the hashed /assets/ bundle`);
  }
}

const headersText = readFileSync("public/_headers", "utf8");
for (const required of [
  "Cross-Origin-Opener-Policy: same-origin",
  "Cross-Origin-Embedder-Policy: require-corp",
  "Cross-Origin-Resource-Policy: same-origin",
  "Content-Security-Policy:",
  "X-Content-Type-Options: nosniff",
]) {
  if (!headersText.includes(required)) {
    errors.push(`public/_headers: missing ${required}`);
  }
}

if (errors.length > 0) {
  for (const err of errors) {
    console.error(`LINT ERROR: ${err}`);
  }
  process.exit(1);
}

console.log(`lint ok (${tsFiles.length} TypeScript files checked)`);
