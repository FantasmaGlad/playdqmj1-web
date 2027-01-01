import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (name) => readFileSync(new URL(`../src/styles/${name}.css`, import.meta.url), "utf8");

function luminance(color) {
  const [red, green, blue] = color.slice(1).match(/../g)
    .map((pair) => Number.parseInt(pair, 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one, other) {
  const [high, low] = [luminance(one), luminance(other)].toSorted((left, right) => right - left);
  return (high + 0.05) / (low + 0.05);
}

const COLORED = /^(color|background|fill|stroke|[\w-]+-color)$/;
const DRAWN = /^(border|outline|column-rule|box-shadow|text-shadow|text-decoration)(-(top|right|bottom|left|block|inline)(-(start|end))?)?$/;
const FROM_THEME = /^(var\(--\w+\)|inherit|none|transparent)$/;
const OF_A_LINE = /^(-?[\d.]+(px|em|rem)?|solid|dashed|dotted|double|underline)$/;
const strays = (sheet) =>
  [...sheet.replaceAll(/:root \{[^}]+\}/g, "").matchAll(/\{([^{}]*)\}/g)]
    .flatMap(([, body = ""]) => body.split(";"))
    .map((line) => line.trim())
    .filter((line) => {
      const [, name = "", value = ""] = /^([\w-]+)\s*:\s*([^]+?)(?:\s*!important)?$/.exec(line) ?? [];
      if (COLORED.test(name)) return !FROM_THEME.test(value);
      return DRAWN.test(name) && value.split(/[\s,]+/).some((part) => !FROM_THEME.test(part) && !OF_A_LINE.test(part));
    });

test("the text stands out in both themes, and the pages take their colors from them", () => {
  const themes = [...read("base").matchAll(/:root \{([^}]+)\}/g)].map(([, body]) =>
    Object.fromEntries([...body.matchAll(/--(\w+): (#[0-9a-f]{6});/g)].map(([, name, color]) => [name, color])),
  );
  assert.equal(themes.length, 2);
  for (const { bg, surface, ink, muted, border } of themes) {
    for (const ground of [bg, surface]) assert.ok(contrast(ink, ground) >= 7 && contrast(muted, ground) >= 4.5, ground);
    assert.ok(contrast(border, bg) >= 3);
  }
  assert.deepEqual(new Set(["shell", "portal"].flatMap((name) => read(name).match(/#[0-9a-f]{3,8}\b(?=;)/g) ?? [])), new Set(["#000000"]));
});

test("no rule sets a color of its own, but the black around the picture", () => {
  for (const name of ["base", "portal"]) assert.deepEqual(strays(read(name)), [], name);
  assert.deepEqual(new Set(strays(read("shell"))), new Set(["background: #000000"]));
});

test("a color that is named or computed is seen, wherever it is set", () => {
  for (const line of ["background: white", "color: gray", "color:CanvasText", "fill: color-mix(in srgb, red, blue)", "accent-color: red", "border: 1px solid red", "border-top-color: red", "outline: 2px solid white !important", "background: url(x) var(--ink)", "text-decoration: underline red"]) {
    assert.deepEqual(strays(`@media print { p { margin: 0; ${line} } }`), [line]);
  }
});

test("the links of the footer take the ink of the theme", () => {
  assert.match(read("base"), /\nfooter a \{\n  color: var\(--ink\);\n\}\n/);
});
