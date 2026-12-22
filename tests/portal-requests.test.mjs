import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as nextTick } from "node:timers/promises";
import test from "node:test";

import { getPage, PortalError } from "../build/js/portal/request.js";

test("portal links preserve the game and pages load no game runtime", () => {
  const home = readFileSync("public/index.html", "utf8");
  for (const route of ["leaderboards", "replays", "status"]) {
    const page = readFileSync(`public/${route}/index.html`, "utf8");
    assert.match(home, new RegExp(`href="/${route}" target="_blank" rel="noopener"`));
    assert.match(page, new RegExp(`data-page="${route}"`));
    assert.match(page, /src="\/assets\/portal.js"/);
    assert.doesNotMatch(page, /wasm|\/shell\//i);
  }
});

test("responses must be valid UTF-8 JSON within the decoded size limit", async (t) => {
  const signal = new AbortController().signal;
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  const load = (source = "preload") => getPage("/api/v1/status", (data) => data, signal, source);
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("{}", { headers }));
  for (const [source, mode] of [["preload", "cors"], ["server", "same-origin"]]) {
    assert.deepEqual(await load(source), {});
    const [, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(options.mode, mode);
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.signal.aborted, true);
  }
  for (const response of [
    Object.defineProperty(new Response("{}", { headers }), "redirected", { value: true }),
    new Response("{}"),
    new Response("{", { headers }),
    new Response(new Uint8Array([34, 0xff, 34]), { headers }),
    new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(" ".repeat(32000)));
        controller.enqueue(new TextEncoder().encode(" ".repeat(800) + "{}"));
        controller.close();
      },
    }), { headers }),
  ]) {
    fetch.mock.mockImplementationOnce(async () => response);
    await assert.rejects(load(), PortalError);
  }
});

test("expired cursors, temporary outages and rate limits are actionable", async (t) => {
  const signal = new AbortController().signal;
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 409 }));
  const load = () => getPage("/api/v1/leaderboards", () => null, signal, "server");
  await assert.rejects(load(), { status: 409, message: /first page/ });
  for (const [code, seconds, waitMs] of [
    [429, "4", 4000], [503, "15", 15000], [429, "?", 60000], [429, "-5", 60000],
    [429, "9999999999", 60000], [503, "9".repeat(400), 60000], [429, new Date(Date.now() + 86_400_000).toUTCString(), 60000],
  ]) {
    fetch.mock.mockImplementationOnce(async () => new Response("", {
      status: code, headers: { "Retry-After": seconds },
    }));
    await assert.rejects(load(), { status: code, waitMs });
  }
});

class Element extends EventTarget {
  children = [];
  attributes = {};
  dataset = {};
  textContent = "";
  classList = { add: (name) => { this.className = name; } };
  child() {
    const element = new Element();
    this.append(element);
    return element;
  }
  createTHead() { return this.child(); }
  createTBody() { return this.child(); }
  insertRow() { return this.child(); }
  insertCell() { return this.child(); }
  focus() { this.focused = true; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  click() { this.dispatchEvent(new Event("click")); }
}

function mount(t, page, hidden = false) {
  const elements = { refresh: new Element(), message: new Element(), results: new Element(), pager: new Element() };
  if (page !== "status") {
    Object.assign(elements, { next: new Element(), previous: new Element(), position: new Element() });
  }
  const untested = new Element();
  untested.dataset.league = "untested";
  const document = Object.assign(new EventTarget(), {
    hidden,
    body: { dataset: { page } },
    querySelector: (selector) => elements[selector.slice(1)] ?? null,
    querySelectorAll: () => page === "leaderboards" ? [untested] : [],
    getElementById: (id) => elements[id],
    createElement: () => new Element(),
  });
  const hide = (hidden) => {
    document.hidden = hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  globalThis.document = document;
  globalThis.window = globalThis;
  t.after(() => {
    hide(true);
    delete globalThis.document;
    delete globalThis.window;
  });
  return { ...elements, hide, untested };
}

test("new league selection discards late results and rejects the wrong league", async (t) => {
  const { results, message, untested } = mount(t, "leaderboards");
  const page = { league: "untested", updatedAt: "2026-01-01T00:00:00Z", stale: true, items: [], nextCursor: null };
  const pending = Promise.withResolvers();
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(page));
  fetch.mock.mockImplementationOnce(() => pending.promise);
  await import("../build/js/portal/portal.js?league");
  untested.click();
  await nextTick();
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
  assert.equal(fetch.mock.calls[1].arguments[0], "/api/v1/leaderboards?league=untested");
  assert.match(results.children[0].children[0].textContent, /Outdated/);
  pending.resolve(Response.json({ ...page, league: "vanilla" }));
  await nextTick();
  assert.equal(message.textContent, "");
  fetch.mock.mockImplementationOnce(async () => Response.json({ ...page, league: "vanilla" }));
  untested.click();
  await nextTick();
  assert.match(message.textContent, /league/);
  assert.match(results.children[0].textContent, /last successful request/);
  assert.match(results.children[1].children[0].textContent, /Outdated/);
});

test("results of another league are never kept after a failure", async (t) => {
  const { results, message, untested } = mount(t, "leaderboards");
  const page = { league: "vanilla", updatedAt: "2026-01-01T00:00:00Z", stale: false, items: [], nextCursor: null };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(page));
  await import("../build/js/portal/portal.js?other-league");
  await nextTick();
  assert.equal(results.children.length, 2);
  fetch.mock.mockImplementation(async () => { throw new TypeError("network"); });
  untested.click();
  await nextTick();
  assert.equal(results.children.length, 0);
  assert.match(message.textContent, /could not be reached/);
});

test("hiding the page cancels its request, and showing it again asks only for what is missing", async (t) => {
  const { hide, results } = mount(t, "replays");
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ available: false, items: [], nextCursor: null }));
  fetch.mock.mockImplementationOnce(() => new Promise(() => {}));
  await import("../build/js/portal/portal.js?cancelled");
  await nextTick();
  const { signal } = fetch.mock.calls[0].arguments[1];
  assert.equal(signal.aborted, false);
  hide(true);
  assert.equal(signal.aborted, true);
  hide(false);
  await nextTick();
  assert.equal(results.children.length, 1);
  hide(true);
  hide(false);
  await nextTick();
  assert.equal(fetch.mock.callCount(), 2);
});

test("status refresh pauses while hidden and honors a server cooldown across visibility changes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const { hide, message, refresh, results } = mount(t, "status");
  let round = 0;
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    if (url === "/api/v1/status") round += 1;
    return round === 1
      ? new Response("", { status: 429, headers: { "Retry-After": "45" } })
      : new Response("", { status: 503 });
  });
  const statusCalls = () => fetch.mock.calls.filter((call) => call.arguments[0] === "/api/v1/status").length;
  await import("../build/js/portal/portal.js?status");
  await nextTick();
  assert.equal(refresh.disabled, true);
  hide(true);
  t.mock.timers.tick(30000);
  hide(false);
  t.mock.timers.tick(14999);
  assert.equal(statusCalls(), 1);
  t.mock.timers.tick(1);
  await nextTick();
  assert.equal(statusCalls(), 2);
  assert.equal(message.textContent, "Service unavailable (HTTP 503). Select Refresh to try again.");
  assert.equal(refresh.disabled, false);
  t.mock.timers.tick(29999);
  assert.equal(statusCalls(), 2);
  t.mock.timers.tick(1);
  await nextTick();
  assert.equal(statusCalls(), 3);
  assert.equal(fetch.mock.callCount(), 6);
  assert.equal(results.children.length, 0);
  hide(true);
  t.mock.timers.tick(90000);
  assert.equal(statusCalls(), 3);
});

test("pagination binds the league and cursor, restores focus and restarts on expiry", async (t) => {
  const { results, message, next, previous, pager, position, refresh } = mount(t, "leaderboards");
  const page = {
    league: "vanilla", updatedAt: "2026-01-01T00:00:00Z", stale: false, nextCursor: "beef",
    items: Array.from({ length: 50 }, (_, i) => ({
      rank: i + 1, player: "Scout", playerId: i.toString(16).padStart(32, "0"), rating: 1000,
      wins: 1, losses: 0, draws: 0, winningTeam: [7, 42],
    })),
  };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(page));
  await import("../build/js/portal/portal.js?pages");
  await nextTick();
  assert.equal(pager.hidden, false);
  assert.equal(previous.disabled, true);
  assert.equal(next.disabled, false);
  fetch.mock.mockImplementationOnce(async () => Response.json({
    ...page, nextCursor: null, items: [{ ...page.items[0], rank: 51 }],
  }));
  next.click();
  await nextTick();
  assert.equal(fetch.mock.calls[1].arguments[0], "/api/v1/leaderboards?league=vanilla&cursor=beef");
  assert.equal(position.textContent, "Page 2");
  assert.equal(next.disabled, true);
  assert.equal(previous.disabled, false);
  assert.equal(results.focused, true);
  previous.click();
  await nextTick();
  assert.equal(position.textContent, "Page 1");
  fetch.mock.mockImplementationOnce(async () => Response.json(page));
  next.click();
  await nextTick();
  assert.equal(position.textContent, "Page 1");
  assert.match(message.textContent, /do not match the requested league or page/);
  fetch.mock.mockImplementationOnce(async () => new Response("", { status: 409 }));
  next.click();
  await nextTick();
  assert.equal(pager.hidden, true);
  assert.equal(refresh.focused, true);
  assert.match(message.textContent, /first page/);
  assert.equal(message.attributes["data-error"], "");
  refresh.click();
  assert.equal("data-error" in message.attributes, false);
  await nextTick();
  assert.equal(fetch.mock.calls.at(-1).arguments[0], "/api/v1/leaderboards?league=vanilla");
  assert.equal(message.textContent, "");
});

test("a rate limit on the next page disables the pager until it ends", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const { next, previous } = mount(t, "leaderboards");
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(rankedPage(1, "beef")));
  await import("../build/js/portal/portal.js?limited");
  await nextTick();
  fetch.mock.mockImplementationOnce(async () => new Response("", { status: 429, headers: { "Retry-After": "10" } }));
  next.click();
  await nextTick();
  assert.deepEqual([next.disabled, previous.disabled], [true, true]);
  t.mock.timers.tick(10_000);
  assert.deepEqual([next.disabled, previous.disabled], [false, true]);
});

test("manual pages require an explicit refresh after a rate limit", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const { message, refresh, results } = mount(t, "replays");
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
    available: false, items: [], nextCursor: null,
  }));
  fetch.mock.mockImplementationOnce(async () => new Response("", {
    status: 429, headers: { "Retry-After": "10" },
  }));
  await import("../build/js/portal/portal.js?replays");
  await nextTick();
  assert.equal(refresh.disabled, true);
  assert.match(message.textContent, /10 seconds/);
  t.mock.timers.tick(12000);
  assert.equal(refresh.disabled, false);
  assert.equal(fetch.mock.callCount(), 1);
  refresh.click();
  await nextTick();
  assert.equal(fetch.mock.callCount(), 2);
  assert.match(results.children[0].textContent, /unavailable/);
});

test("status panel loads both summaries and preserves stale notices", async (t) => {
  const { message, results } = mount(t, "status");
  const updatedAt = "2026-01-01T00:00:00Z";
  const totals = { rankedPlayers: 501, rankedMatches: 900 };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
    updatedAt, stale: true, vanilla: totals, untested: totals,
  }));
  fetch.mock.mockImplementationOnce(async () => Response.json({
    status: "degraded", playersOnline: 4, activeMatches: 1, version: "0.1.0", updatedAt,
  }));
  await import("../build/js/portal/portal.js?totals");
  await nextTick();
  assert.deepEqual(fetch.mock.calls.map((call) => call.arguments[0]), ["/api/v1/status", "/api/v1/stats"]);
  assert.equal(message.textContent, "");
  assert.equal(results.children[1].children[0].children[1].textContent, "Degraded");
  assert.match(results.children[3].children[0].textContent, /Outdated/);
});

test("a refresh keeps the rendered results until new data differs", async (t) => {
  const { message, refresh, results } = mount(t, "replays");
  const catalog = { available: false, items: [], nextCursor: null };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(catalog));
  await import("../build/js/portal/portal.js?steady");
  await nextTick();
  const shown = results.children[0];
  const pending = Promise.withResolvers();
  fetch.mock.mockImplementationOnce(() => pending.promise);
  refresh.click();
  assert.equal(results.children[0], shown);
  assert.equal(results.attributes["aria-busy"], "true");
  assert.equal(message.textContent, "");
  pending.resolve(Response.json(catalog));
  await nextTick();
  assert.equal(results.children[0], shown);
  assert.equal(results.attributes["aria-busy"], "false");
  fetch.mock.mockImplementationOnce(async () => { throw new TypeError("network"); });
  refresh.click();
  await nextTick();
  const [notice] = results.children;
  assert.match(notice.textContent, /last successful request/);
  assert.equal(results.children[1], shown);
  fetch.mock.mockImplementationOnce(async () => { throw new TypeError("network"); });
  refresh.click();
  await nextTick();
  assert.equal(results.children[0], notice);
  refresh.click();
  await nextTick();
  assert.deepEqual(results.children, [shown]);
});

function rankedPage(first, nextCursor) {
  const items = Array.from({ length: 50 }, (_, i) => ({
    rank: first + i, player: "Scout", playerId: (first + i).toString(16).padStart(32, "0"), rating: 1000,
    wins: 1, losses: 0, draws: 0, winningTeam: [7, 42],
  }));
  return { league: "vanilla", updatedAt: "2026-01-01T00:00:00Z", stale: false, nextCursor, items };
}

test("two close clicks on Next open one page and a failure keeps the page and its pager", async (t) => {
  const { results, message, next, position, pager } = mount(t, "leaderboards");
  const pages = { "": rankedPage(1, "beef"), beef: rankedPage(51, "cafe"), cafe: rankedPage(101, null) };
  const answer = async (url) => Response.json(pages[new URL(url, "http://localhost").searchParams.get("cursor") ?? ""]);
  const fetch = t.mock.method(globalThis, "fetch", answer);
  await import("../build/js/portal/portal.js?double");
  await nextTick();
  next.click();
  assert.equal(next.disabled, true);
  next.click();
  await nextTick();
  assert.equal(message.textContent, "");
  assert.equal(position.textContent, "Page 2");
  const shown = results.children[1];
  fetch.mock.mockImplementationOnce(async () => { throw new TypeError("network"); });
  next.click();
  await nextTick();
  assert.equal(position.textContent, "Page 2");
  assert.equal(pager.hidden, false);
  assert.equal(next.disabled, false);
  assert.equal(results.children[2], shown);
  next.click();
  await nextTick();
  assert.equal(position.textContent, "Page 3");
  assert.equal(results.children.length, 2);
  assert.equal(message.textContent, "");
});

test("status and totals fail and recover independently", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const { message, results } = mount(t, "status");
  const updatedAt = "2026-01-01T00:00:00Z";
  const totals = { rankedPlayers: 1, rankedMatches: 1 };
  let players = 1;
  let down = "";
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith(down)) throw new TypeError("network");
    return Response.json(url.endsWith("status")
      ? { status: "ok", playersOnline: players, activeMatches: 0, version: "0.1.0", updatedAt }
      : { updatedAt, stale: false, vanilla: totals, untested: totals });
  });
  down = "stats";
  await import("../build/js/portal/portal.js?independent");
  await nextTick();
  assert.equal(results.children.length, 2);
  assert.match(message.textContent, /could not be reached/);
  const online = () => results.children.find((node) => node.children.length === 4).children[1].children[1].textContent;
  const poll = async () => { t.mock.timers.tick(30000); await nextTick(); };
  down = "none";
  await poll();
  assert.equal(results.children.length, 5);
  assert.equal(message.textContent, "");
  down = "stats";
  players = 9;
  await poll();
  assert.equal(results.children.length, 6);
  assert.equal(online(), "9");
  assert.match(results.children[2].textContent, /last successful request/);
  down = "status";
  await poll();
  assert.equal(results.children.length, 6);
  assert.equal(online(), "9");
  assert.match(results.children[0].textContent, /last successful request/);
});

function requestModes(fetch) {
  return fetch.mock.calls.map((call) => call.arguments[1].mode);
}

test("only the first request of a visible page uses its preloaded response", async (t) => {
  const { refresh } = mount(t, "replays");
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ available: false, items: [], nextCursor: null }));
  await import("../build/js/portal/portal.js?visible");
  await nextTick();
  refresh.click();
  await nextTick();
  assert.deepEqual(requestModes(fetch), ["cors", "same-origin"]);
});

test("a page opened in the background asks the server when it is displayed", async (t) => {
  const { hide } = mount(t, "replays", true);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ available: false, items: [], nextCursor: null }));
  await import("../build/js/portal/portal.js?background");
  await nextTick();
  assert.deepEqual(requestModes(fetch), []);
  hide(false);
  await nextTick();
  assert.deepEqual(requestModes(fetch), ["same-origin"]);
});

test("each page preloads its first API responses", () => {
  const expected = {
    leaderboards: ["/api/v1/leaderboards?league=vanilla"], replays: ["/api/v1/replays"], status: ["/api/v1/status", "/api/v1/stats"],
  };
  for (const [route, urls] of Object.entries(expected)) {
    const html = readFileSync(`public/${route}/index.html`, "utf8");
    const links = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="fetch" crossorigin \/>/g)].map((match) => match[1]);
    assert.deepEqual(links, urls);
  }
});
