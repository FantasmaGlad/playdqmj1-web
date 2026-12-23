import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_LOCALE, LOCALES } from "../src/locales/index.ts";
import { fill, pageText } from "../src/locales/message.ts";

const NAMES = /PlayDQMJ1|WebGL 2|F3|3D|2 (つ目の)?ウィンドウ|2 つ目/g;

function leaves(value, path = "") {
  if (typeof value === "string") return [[path, value]];
  return Object.entries(value).flatMap(([key, item]) => leaves(item, `${path}/${key}`));
}

const wording = ({ lang, territory, name, ...locale }) => leaves(locale);

test("a language says everything that the default one says", () => {
  const expected = wording(DEFAULT_LOCALE).map(([path]) => path);
  for (const locale of LOCALES) {
    assert.deepEqual(wording(locale).map(([path]) => path), expected, locale.lang);
    for (const [path, text] of wording(locale)) assert.ok(text.trim() === text && text !== "", `${locale.lang} ${path}`);
  }
});

test("each sentence keeps the values and the figures of the default language", () => {
  const facts = (text) => [text.match(/\{\w+\}/g)?.toSorted() ?? [], text.replace(NAMES, "").match(/\d+/g) ?? []];
  const expected = wording(DEFAULT_LOCALE);
  for (const locale of LOCALES) {
    for (const [index, [path, text]] of wording(locale).entries()) {
      assert.deepEqual(facts(text), facts(expected[index][1]), `${locale.lang} ${path}`);
    }
  }
});

test("two messages of a language never read the same", () => {
  for (const { lang, shell, portal } of LOCALES) {
    for (const texts of [shell, portal.errors, portal.leagues]) {
      const sentences = Object.values(texts);
      assert.equal(new Set(sentences).size, sentences.length, lang);
    }
  }
});

test("a translation leaves only names in the default language", () => {
  const kept = {
    fr: ["/play/heading", "/portal/leagues/vanilla", "/portal/position", "/portal/replays/headings/0", "/portal/status/service", "/portal/status/version", "/share/lines/1", "/share/title"],
    ja: ["/play/heading", "/portal/replays/headings/0", "/share/title"],
  };
  const english = new Map(wording(DEFAULT_LOCALE));
  for (const locale of LOCALES.filter((other) => other !== DEFAULT_LOCALE)) {
    const same = wording(locale).filter(([path, text]) => english.get(path) === text).map(([path]) => path);
    assert.deepEqual(same.toSorted(), kept[locale.lang], locale.lang);
  }
});

test("French never leaves a punctuation mark alone on the next line", () => {
  for (const [path, text] of wording(LOCALES.find(({ lang }) => lang === "fr"))) assert.doesNotMatch(text, / [:;!?]/, path);
});

test("a language has a standard tag, a territory and its own name", () => {
  for (const { lang, territory, name } of LOCALES) {
    assert.deepEqual(Intl.getCanonicalLocales(territory.replace("_", "-")), [territory.replace("_", "-")]);
    assert.ok(territory.startsWith(`${lang}_`));
    assert.equal(new Intl.DisplayNames(lang, { type: "language" }).of(lang)?.toLowerCase(), name.toLowerCase());
  }
});

test("a sentence takes its values and shows the ones that are missing", () => {
  assert.equal(fill("Indexing {game} ({files} files)", { game: "AJRP", files: 3845 }), "Indexing AJRP (3845 files)");
  assert.equal(fill("Engine stopped: {cause}"), "Engine stopped: {cause}");
  assert.equal(fill("{cause}", { cause: "{files}", files: 1 }), "{files}");
});

test("a page without its text is refused", () => {
  const page = (block) => ({ getElementById: (id) => (id === "text" ? block : null) });
  assert.deepEqual(pageText(page({ textContent: '{"reading":"Reading ROM"}' })), { reading: "Reading ROM" });
  for (const block of [null, { textContent: "" }]) assert.throws(() => pageText(page(block)), /holds no text/);
});
