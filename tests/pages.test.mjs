import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { writeCrawlFiles } from "../scripts/crawl.mjs";
import { LOCALES } from "../src/locales/index.ts";
import { ADDRESSES, MISSING_PAGE, renderPages } from "../src/pages/index.ts";
import { dataBlock, escape } from "../src/pages/layout.ts";

const ORIGIN = "https://play.dqmj1.wiki";
const REPOSITORY = "https://github.com/FantasmaGlad/playdqmj1-client";
const ASSETS = {
  "/assets/shell.js": "/assets/shell-A.js", "/assets/portal.js": "/assets/portal-A.js",
  "/assets/shell.css": "/assets/shell-A.css", "/assets/portal.css": "/assets/portal-A.css",
  wasm: "/assets/engine-A.wasm", worklet: "/assets/worklet-A.wasm",
};
const PATHS = ["/", "/leaderboards", "/replays", "/status"];
const EMPTY = ["/leaderboards", "/replays"];
const FILES = new Map(renderPages(ASSETS).map(({ file, html }) => [file, html]));

function pathOf({ lang }, path) {
  return lang === "en" ? path : `/${lang}${path}`;
}

const PAGES = PATHS.flatMap((path) => LOCALES.map((locale) => {
  const address = pathOf(locale, path);
  return { locale, path, address, html: FILES.get(`${address}/index.html`.replace(/^\/+/, "").replace("//", "/")) };
}));

function capture(html, pattern) {
  const found = [...html.matchAll(new RegExp(pattern, "g"))];
  assert.equal(found.length, 1, String(pattern));
  return found[0][1];
}

function property(html, name) {
  return capture(html, new RegExp(`<meta property="${name}" content="([^"]+)">`));
}

function textOf(html) {
  return JSON.parse(capture(html, /<script type="application\/json" id="text">([^<]+)<\/script>/));
}

test("every page exists in every language and nothing else is written", () => {
  assert.equal(PAGES.length, 12);
  assert.ok(PAGES.every(({ html }) => html !== undefined));
  assert.deepEqual([...FILES.keys()].filter((file) => !file.endsWith("index.html")), ["secondary.html", MISSING_PAGE]);
  assert.equal(FILES.size, PAGES.length + 2);
});

test("a page names its language and its address, and links to itself in every other language", () => {
  for (const { locale, path, address, html } of PAGES) {
    assert.ok(html.startsWith(`<!doctype html>\n<html lang="${locale.lang}">\n`), address);
    assert.equal(capture(html, /<link rel="canonical" href="([^"]+)">/), `${ORIGIN}${address}`);
    const alternates = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(([, lang, href]) => [lang, href]);
    const expected = LOCALES.map((other) => [other.lang, `${ORIGIN}${pathOf(other, path)}`]);
    assert.deepEqual(alternates, [...expected, ["x-default", `${ORIGIN}${path}`]]);
    for (const other of LOCALES) {
      const link = `<a href="${pathOf(other, path)}" lang="${other.lang}" hreflang="${other.lang}">${other.name}</a>`;
      assert.equal(html.includes(link), other !== locale, `${address}: ${other.lang}`);
    }
    assert.ok(html.includes(`<b lang="${locale.lang}" aria-current="true">${locale.name}</b>`), address);
  }
});

test("a page has a title and a description of its own, repeated in a shared link", () => {
  const titles = PAGES.map(({ html }) => capture(html, /<title>([^<]+)<\/title>/));
  const descriptions = PAGES.map(({ html }) => capture(html, /<meta name="description" content="([^"]+)">/));
  assert.equal(new Set(titles).size, PAGES.length);
  assert.equal(new Set(descriptions).size, PAGES.length);
  for (const text of titles) assert.ok(text.includes("PlayDQMJ1") && text.length <= 60, text);
  for (const text of descriptions) assert.ok(text.length >= 45 && text.length <= 160, `${text.length} ${text}`);
  for (const [index, { locale, path, address, html }] of PAGES.entries()) {
    assert.equal(property(html, "og:title"), titles[index]);
    assert.equal(property(html, "og:description"), descriptions[index]);
    assert.equal(property(html, "og:url"), `${ORIGIN}${address}`);
    assert.equal(property(html, "og:locale"), locale.territory);
    assert.equal(property(html, "og:site_name"), "PlayDQMJ1");
    assert.equal(html.includes('<meta name="robots" content="noindex">'), EMPTY.includes(path), address);
  }
});

test("the address of the site alone describes the site and the game it is about", () => {
  const described = PAGES.filter(({ html }) => html.includes("application/ld+json"));
  assert.deepEqual(described.map(({ address }) => address), ["/"]);
  const facts = JSON.parse(capture(described[0].html, /<script type="application\/ld\+json">([^<]+)<\/script>/));
  const [site, application] = facts["@graph"];
  assert.deepEqual([site["@type"], site.name, site.url, site.inLanguage], ["WebSite", "PlayDQMJ1", `${ORIGIN}/`, ["en", "fr", "ja"]]);
  assert.deepEqual([application["@type"], application.about.name, application.about.publisher.name], [
    "WebApplication", "Dragon Quest Monsters Joker", "SQUARE ENIX",
  ]);
  assert.deepEqual(application.author, { "@type": "Person", name: "FantasmaGlad", url: "https://github.com/FantasmaGlad" });
});

test("the site map lists the pages with something to say in every language and leaves the others out", (t) => {
  const out = mkdtempSync(join(tmpdir(), "playdqmj1-crawl-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  writeCrawlFiles(out);
  const urls = [...readFileSync(join(out, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepEqual(urls.toSorted(), PAGES.filter(({ path }) => !EMPTY.includes(path)).map(({ address }) => `${ORIGIN}${address}`).toSorted());
  assert.deepEqual(urls, [...ADDRESSES]);
  const robots = readFileSync(join(out, "robots.txt"), "utf8");
  assert.equal(robots, `User-agent: *\nAllow: /\nDisallow: /ws\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
});

test("the second screen and the page of an absent address stay out of the search engines", () => {
  for (const file of ["secondary.html", MISSING_PAGE]) {
    const html = FILES.get(file);
    assert.ok(html.includes('<meta name="robots" content="noindex">'), file);
    assert.doesNotMatch(html, /canonical|<script/);
  }
  for (const locale of LOCALES) {
    const home = `<p lang="${locale.lang}">${locale.missing} <a href="${pathOf(locale, "/")}">${locale.game}</a></p>`;
    assert.ok(FILES.get(MISSING_PAGE).includes(home), locale.lang);
  }
});

test("a page loads only its own files and runs only its own script", () => {
  for (const [file, html] of FILES) {
    const loaded = [...html.matchAll(/<(?:script|img|iframe|source)\b[^>]*\bsrc="([^"]+)"|<link rel="(?:stylesheet|modulepreload|preload|manifest)" href="([^"]+)"/g)];
    for (const [, src, href] of loaded) assert.match(src ?? href, /^\/(assets\/[\w-]+-A\.(js|css|wasm)|api\/v1\/|manifest\.webmanifest$)/, file);
    assert.doesNotMatch(html, /<style|\sstyle=|\son[a-z]+=|javascript:/i, file);
    for (const [, attributes] of html.matchAll(/<script\b([^>]*)>/gi)) {
      assert.match(attributes, /^ (type="module" src="\/assets\/(shell|portal)-A\.js"|type="application\/(ld\+)?json"( id="text")?)$/, file);
    }
  }
});

test("a page says that the project is unofficial and leads to its home, its source, its reports and its policy", () => {
  for (const { locale, html } of PAGES) {
    const footer = capture(html, /<footer>([^]+)<\/footer>/);
    assert.ok(footer.includes(`<p>${locale.rights}</p>`));
    for (const holder of ["ARMOR PROJECT", "BIRD STUDIO", "SQUARE ENIX", "SUGIYAMA KOBO"]) assert.ok(locale.rights.includes(holder), holder);
    const home = locale.lang === "en" ? "/" : `/${locale.lang}/`;
    const { about, source, copy, decompilation, music, packages, contribute, report, problem } = locale.project;
    const links = [...footer.slice(footer.indexOf("</nav>")).matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([, href, label]) => [href, label]);
    assert.deepEqual(links, [
      [`https://dqmj1.wiki${home}project/`, about],
      [REPOSITORY, source],
      ["https://codeberg.org/FantasmaGlad/playdqmj1-client", copy],
      [`https://reverse.dqmj1.wiki${home}`, decompilation],
      [`https://music.dqmj1.wiki${home}`, music],
      [`https://packages.dqmj1.wiki${home}`, packages],
      [`${REPOSITORY}/blob/main/docs/CONTRIBUTING.md`, contribute],
      [`https://security.dqmj1.wiki${home}`, report],
      [`${REPOSITORY}/issues/new/choose`, problem],
    ]);
  }
});

test("the game opens the portal of its language beside it, and the portal loads no engine", () => {
  for (const locale of LOCALES) {
    const home = PAGES.find((page) => page.locale === locale && page.path === "/").html;
    for (const module of ["engine", "worklet"]) {
      assert.ok(home.includes(`<link rel="preload" href="/assets/${module}-A.wasm" as="fetch" type="application/wasm" crossorigin>`), module);
    }
    assert.deepEqual(textOf(home), locale.shell);
    for (const path of PATHS.slice(1)) {
      assert.ok(home.includes(`<a href="${pathOf(locale, path)}" target="_blank" rel="noopener">`));
      const page = PAGES.find((other) => other.locale === locale && other.path === path).html;
      assert.ok(page.includes(`<body data-page="${path.slice(1)}">`));
      assert.ok(page.includes(`<a href="${pathOf(locale, path)}" aria-current="page">`));
      assert.deepEqual(textOf(page), locale.portal);
      assert.doesNotMatch(page, /wasm|shell/i);
    }
  }
});

test("each page of the portal preloads its first API responses", () => {
  const expected = {
    "/leaderboards": ["/api/v1/leaderboards?league=vanilla"], "/replays": ["/api/v1/replays"], "/status": ["/api/v1/status", "/api/v1/stats"],
  };
  for (const { path, html } of PAGES.filter((page) => page.path !== "/")) {
    const links = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="fetch" crossorigin>/g)].map((match) => match[1]);
    assert.deepEqual(links, expected[path]);
  }
});

test("the contact file names this site among its addresses and the key that signs it", () => {
  const contact = readFileSync("public/.well-known/security.txt", "utf8");
  assert.ok(contact.includes(`Canonical: ${ORIGIN}/.well-known/security.txt\n`));
  assert.ok(contact.includes("Encryption: openpgp4fpr:ee53031a96acf37a4650666ee5e2e368f2a1f706\n"));
  const digest = createHash("sha256").update(contact).digest("hex");
  assert.equal(digest, "1e843ac7acd5c91c0691b1710344e9f6a40156b69ce11607635600b55d1d7909", "a change needs another signature");
});

test("the application installed from a page opens that page in its language", () => {
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  for (const name of ["id", "start_url", "lang", "description"]) assert.equal(name in manifest, false, name);
  assert.equal(manifest.scope, "/");
  for (const { html } of PAGES.filter((page) => page.path === "/")) assert.ok(html.includes('<link rel="manifest" href="/manifest.webmanifest">'));
});

test("a text cannot leave the element or the block that holds it", () => {
  assert.equal(escape(`<a href="x">&</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  const block = dataBlock('id="text"', { title: "</script><script>" });
  assert.equal(block.match(/<\/?script/g).length, 2);
  assert.deepEqual(JSON.parse(block.slice(block.indexOf(">") + 1, block.lastIndexOf("<"))), { title: "</script><script>" });
});

test("the site ships no image but its icon and those of a shared link", () => {
  const shipped = readdirSync("public", { recursive: true });
  assert.deepEqual(shipped.filter((file) => /\.(avif|gif|ico|jpe?g|png|svg|webp)$/i.test(file)).toSorted(), ["favicon.ico", "icon.png", ...LOCALES.map(({ lang }) => `share/${lang}.png`)]);
  assert.equal("icons" in JSON.parse(readFileSync("public/manifest.webmanifest", "utf8")), false);
});

test("the game page says what it needs without scripts, and the second screen holds one canvas", () => {
  for (const { locale, html } of PAGES.filter((page) => page.path === "/")) {
    assert.equal(capture(html, /<main>([^]*)<\/main>/).match(/<canvas id="screen"|<section id="panel"/g).length, 2);
    const panel = capture(html, /<section id="panel"[^>]*>([^]*?)<\/section>/);
    assert.match(panel, new RegExp(`<noscript>[^]*${locale.play.engine_needed}[^]*</noscript>`));
  }
  assert.equal(capture(FILES.get("secondary.html"), /<canvas id="bottom-screen"[^>]* aria-label="([^"]+)">/), "Bottom screen");
  assert.equal(capture(FILES.get("secondary.html"), /<title>([^<]+)<\/title>/), "PlayDQMJ1 bottom screen");
});

test("the game page says what works, what does not and what is planned before it asks for a ROM", () => {
  for (const { locale, html } of PAGES.filter((page) => page.path === "/")) {
    const before = html.slice(html.indexOf('<section id="panel"'), html.indexOf("<button"));
    assert.ok(html.indexOf("<button") < html.indexOf('class="file-btn"'));
    assert.deepEqual([...before.matchAll(/<li>([^<]+)<\/li>/g)].map(([, line]) => line), locale.play.progress, locale.lang);
  }
  const notes = readFileSync(".github/release/notes.md", "utf8");
  assert.ok(notes.startsWith(`${LOCALES[0].play.progress.join("<br>\n")}\n\n`));
});

test("a page without content says that it is empty, why, and what will fill it, in every language", () => {
  const words = {
    en: { empty: /^This page is empty: /, until: /^Empty until /, later: /, not playable yet, will fill this page/ },
    fr: { empty: /^Cette page est vide\u00a0: /, until: /^Page vide tant qu/, later: /, pas encore jouables, rempliront cette page/ },
    ja: { empty: /^このページは空です。/, until: /このページは空です。その後、/, later: /オンライン対戦はまだできません。対戦が始まると、/ },
  };
  for (const { locale, path, html } of PAGES.filter((page) => EMPTY.includes(page.path))) {
    const { empty, until, later } = words[locale.lang];
    const { board, replays } = textOf(html);
    for (const text of [board.empty, replays.empty, replays.unavailable]) assert.match(text, empty, locale.lang);
    const { description, lead } = locale[path.slice(1)];
    assert.match(description, until, locale.lang);
    assert.match(lead, later, locale.lang);
    assert.ok(html.includes(`<p>${escape(lead)}</p>`), locale.lang);
  }
});

test("each README gives the state of the page before its first link to the viewer", () => {
  for (const locale of LOCALES) {
    const text = readFileSync(locale.lang === "en" ? "README.md" : `docs/README.${locale.lang}.md`, "utf8").replaceAll("\u00a0", " ");
    const place = text.indexOf(`  ${locale.play.progress.join("<br>\n  ").replaceAll("\u00a0", " ")}\n</p>`);
    assert.ok(place > 0 && place < text.indexOf('href="https://play.dqmj1.wiki'), locale.lang);
  }
});
