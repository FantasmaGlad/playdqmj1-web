import { readFileSync } from "node:fs";
import { join } from "node:path";

import { filesUnder } from "./file-tree.mjs";
import { PAGES } from "./pages.mjs";

const errors = [];
const tsFiles = filesUnder("src");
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

for (const file of [...PAGES.map((page) => join("public", page)), "apex/index.html"]) {
  const html = readFileSync(file, "utf8");
  if (/https?:\/\/(?!(?:play\.)?dqmj1\.wiki\/)/i.test(html)) {
    errors.push(`${file}: external URLs are forbidden`);
  }
  if (/src="\/js\/|href="\/[a-z-]+\.css"/.test(html)) {
    errors.push(`${file}: scripts and styles must come from the hashed /assets/ bundle`);
  }
}

if (errors.length > 0) {
  for (const err of errors) {
    console.error(`LINT ERROR: ${err}`);
  }
  process.exit(1);
}

console.log(`lint ok (${tsFiles.length} TypeScript files checked)`);
