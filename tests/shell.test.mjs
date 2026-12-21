import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  validateLeaderboardPayload,
  validateReplaysPayload,
  validateServerStatus,
} from "../dist/js/portal/validators.js";
import { createBridge } from "../dist/js/shell/bridge.js";
import { parseHeadersFile, validateSecurityHeaders } from "../dist/js/shell/headers.js";
import { FrameScheduler } from "../dist/js/shell/loop.js";
import { computeCanvasSpec } from "../dist/js/shell/viewport.js";

test("public _headers satisfies COOP, COEP, CORP, and CSP invariants", () => {
  const raw = readFileSync("public/_headers", "utf8");
  const parsed = parseHeadersFile(raw);
  const audit = validateSecurityHeaders(parsed);
  assert.equal(audit.ok, true);
  assert.deepEqual(audit.missing, []);
  assert.deepEqual(audit.invalid, []);
});

test("security header audit rejects missing or weakened isolation headers", () => {
  const bad = validateSecurityHeaders({
    "cross-origin-opener-policy": "unsafe-none",
    "cross-origin-embedder-policy": "require-corp",
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.missing.includes("content-security-policy"));
  assert.ok(bad.invalid.some((msg) => msg.includes("cross-origin-opener-policy")));
});

test("viewport geometry computes Adaptive, Classic DS, Split Screen, and Dual Window", () => {
  const adaptive = computeCanvasSpec("adaptive", 1920, 1080);
  assert.equal(adaptive.primaryWidth, 1920);
  assert.equal(adaptive.primaryHeight, 1080);
  assert.equal(adaptive.showSecondary, false);

  const classic = computeCanvasSpec("classic_ds", 1920, 1080);
  assert.equal(classic.primaryWidth, 256);
  assert.equal(classic.primaryHeight, 192);
  assert.equal(classic.showSecondary, true);

  const split = computeCanvasSpec("split_screen", 1280, 720);
  assert.equal(split.primaryWidth, 640);
  assert.equal(split.primaryHeight, 720);
  assert.equal(split.showSecondary, true);

  const dual = computeCanvasSpec("dual_window", 1280, 720);
  assert.equal(dual.primaryWidth, 1280);
  assert.equal(dual.showSecondary, false);
});

test("portal validators accept valid API payloads and reject malformed or unsafe URLs", () => {
  const updatedAt = "2026-01-10T12:20:00Z";
  const board = {
    updatedAt, stale: false, nextCursor: null, league: "vanilla",
    items: [{
      rank: 1, player: "Scout", playerId: "1".repeat(32), rating: 1620,
      wins: 12, losses: 3, draws: 0, winningTeam: [3, 7, 2],
    }],
  };
  const lb = validateLeaderboardPayload(board);
  assert.ok(lb);
  assert.equal(lb.items.length, 1);
  assert.equal(lb.items[0]?.player, "Scout");
  assert.equal(validateLeaderboardPayload({ ...board, league: "hacked" }), null);

  const catalog = {
    available: true, nextCursor: null,
    items: [{
      id: "r1",
      league: "untested",
      players: ["Alice", "Bob"],
      turns: 14,
      downloadUrl: "/api/v1/replays/r1.dqmr",
    }],
  };
  const replays = validateReplaysPayload(catalog);
  assert.ok(replays);
  assert.equal(replays.items[0]?.downloadUrl, "/api/v1/replays/r1.dqmr");
  assert.equal(
    validateReplaysPayload({
      ...catalog,
      items: [{ ...catalog.items[0], id: "r2", downloadUrl: "javascript:alert(1)" }],
    }),
    null,
  );

  const status = validateServerStatus({
    updatedAt,
    status: "ok",
    playersOnline: 42,
    activeMatches: 9,
    version: "0.1.0+abc1234",
  });
  assert.ok(status);
  assert.equal(status.playersOnline, 42);
  assert.equal(validateServerStatus({ status: 123 }), null);
});

test("bridge contract handles unloaded session and settings safely", () => {
  const applied = [];
  const bridge = createBridge({
    getSession: () => null,
    onLoadRom: async () => "{}",
    onSelectModel: () => "{}",
    onSelectSequence: () => false,
    onDisplayMode: () => true,
    onQuality: () => true,
    onVsync: () => true,
    onFramePacing: (mode) => applied.push(mode),
    onPressF3: () => null,
    gpu: { webgpu: true, webgl2: true, preferred: "webgpu" },
  });
  assert.equal(bridge.getSnapshot(), null);
  assert.deepEqual(bridge.listModels(), []);
  assert.equal(bridge.setQuality("ultra"), true);
  assert.equal(bridge.setVsyncUnlocked(true), true);
  assert.equal(bridge.setFramePacing("ds30"), true);
  assert.equal(bridge.setFramePacing("60"), false);
  assert.deepEqual(applied, ["ds30"]);
  assert.ok(bridge.version.startsWith("0.1.0+"));
});

test("frame scheduler tracks 30 FPS DS cap without MessageChannel busy spin", () => {
  const loopSrc = readFileSync("src/shell/loop.ts", "utf8");
  assert.equal(loopSrc.includes("MessageChannel"), false);
  const scheduler = new FrameScheduler(() => undefined);
  assert.equal(scheduler.isCap30Fps(), false);
  scheduler.setCap30Fps(true);
  assert.equal(scheduler.isCap30Fps(), true);
});

test("styles enforce hidden attribute precedence over flex overlays", () => {
  const css = readFileSync("public/styles.css", "utf8");
  assert.ok(css.includes("[hidden]"));
  assert.ok(css.includes("display: none !important;"));
});
