import assert from "node:assert/strict";
import test from "node:test";

import {
  validateLeaderboardPayload,
  validateReplaysPayload,
  validateServerStatus,
  validateStats,
} from "../build/js/portal/validators.js";

const updatedAt = "2026-01-10T12:20:00Z";
const player = {
  rank: 1, player: "Scout", playerId: "a".repeat(32), rating: 1000,
  wins: 0, losses: 0, draws: 0, winningTeam: null,
};
const board = { league: "vanilla", updatedAt, stale: false, items: [player], nextCursor: null };
const replay = {
  id: "r1", league: "untested", players: ["A", "B"], turns: 12, downloadUrl: "/api/v1/replays/r1.dqmr",
};
const catalog = { available: true, items: [replay], nextCursor: null };
const status = { status: "ok", version: "0.1.0", activeMatches: 2, playersOnline: 4, updatedAt };

test("status rejects negative, nonfinite and fractional counts", () => {
  for (const bad of [-1, Infinity, -Infinity, NaN, 1.1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(validateServerStatus({ ...status, activeMatches: bad }), null);
    assert.equal(validateServerStatus({ ...status, playersOnline: bad }), null);
  }
});

test("rank, rating, nicknames, teams and counters must fit the wire format", () => {
  const invalid = [
    { rank: -1 }, { rank: 501 }, { rating: 99 }, { rating: 4001 }, { rating: 1.1 },
    { player: "é".repeat(9) }, { player: " Scout" }, { player: "Scout\u0000" }, { player: "" },
    { wins: NaN }, { wins: 0x100000000 }, { draws: Infinity }, { losses: -1 }, { playerId: "xyz" },
    { winningTeam: [] }, { winningTeam: [1, 2, 3, 4] }, { winningTeam: [65536] }, { winningTeam: [1.2] },
  ];
  for (const change of invalid) {
    assert.equal(validateLeaderboardPayload({ ...board, items: [{ ...player, ...change }] }), null);
  }
});

test("only the exact replay resource for the advertised ID is accepted", () => {
  for (const downloadUrl of [
    "/api/v1/%2e%2e/file", "/api/v1/openapi.json", "/api/v1/replays/r2.dqmr",
    "/api/v1/replays/r1.dqmr#other", "/api/v1/replays/r1.dqmr?test=1",
  ]) {
    assert.equal(validateReplaysPayload({ ...catalog, items: [{ ...replay, downloadUrl }] }), null);
  }
});

test("pages require a valid cursor, bounded length, league and calendar timestamp", () => {
  assert.deepEqual(validateLeaderboardPayload(board), board);
  const entries = Array.from({ length: 50 }, (_, i) => ({
    ...player, rank: i + 1, playerId: i.toString(16).padStart(32, "0"),
  }));
  const full = { ...board, items: entries, nextCursor: "cafe" };
  assert.deepEqual(validateLeaderboardPayload(full), full);
  assert.equal(validateLeaderboardPayload({ ...full, items: [...entries, player] }), null);
  assert.equal(validateLeaderboardPayload({ ...board, items: [player, player] }), null);
  for (const nextCursor of ["", "a".repeat(129), "bad?query", 1, undefined]) {
    assert.equal(validateLeaderboardPayload({ ...full, nextCursor }), null);
  }
  for (const bad of ["2026-02-29T01:02:03Z", "2026-01-10", "", 0]) {
    assert.equal(validateServerStatus({ ...status, updatedAt: bad }), null);
  }
  assert.equal(validateServerStatus({ ...status, status: "unknown" }), null);
  assert.equal(validateServerStatus({ ...status, version: "a".repeat(65) }), null);
});

test("unavailable catalog carries no download or continuation", () => {
  const unavailable = { available: false, items: [], nextCursor: null };
  assert.deepEqual(validateReplaysPayload(unavailable), unavailable);
  assert.equal(validateReplaysPayload({ ...unavailable, nextCursor: "abab" }), null);
  assert.equal(validateReplaysPayload({ ...catalog, available: false }), null);
  assert.equal(validateReplaysPayload({ ...catalog, items: [{ ...replay, turns: 201 }] }), null);
});

test("league totals reject missing, fractional or unsafe counters", () => {
  const totals = { rankedPlayers: 900, rankedMatches: 20300 };
  const stats = { updatedAt, stale: false, vanilla: totals, untested: totals };
  assert.deepEqual(validateStats(stats), stats);
  for (const rankedMatches of [1.1, -1, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    assert.equal(validateStats({ ...stats, vanilla: { ...totals, rankedMatches } }), null);
  }
  assert.equal(validateStats({ ...stats, untested: null }), null);
});
