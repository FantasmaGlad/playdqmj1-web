import { readFileSync } from "node:fs";

import { filesUnder } from "./file-tree.mjs";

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

if (errors.length > 0) {
  for (const err of errors) {
    console.error(`LINT ERROR: ${err}`);
  }
  process.exit(1);
}

console.log(`lint ok (${tsFiles.length} TypeScript files checked)`);
