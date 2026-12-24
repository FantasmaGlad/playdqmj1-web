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
