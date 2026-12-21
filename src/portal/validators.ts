export type League = "vanilla" | "untested";

interface Snapshot {
  updatedAt: string;
  stale: boolean;
}

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  player: string;
  playerId: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  winningTeam: number[] | null;
}

export interface Leaderboard extends Snapshot, Page<LeaderboardEntry> {
  league: League;
}

export interface ReplayItem {
  id: string;
  league: League;
  players: [string, string];
  turns: number;
  downloadUrl: string;
}

export interface ReplayCatalog extends Page<ReplayItem> {
  available: boolean;
}

export interface ServerStatus {
  status: "ok" | "degraded";
  playersOnline: number;
  activeMatches: number;
  version: string;
  updatedAt: string;
}

type Totals = { rankedPlayers: number; rankedMatches: number };
export type Stats = Snapshot & Record<League, Totals>;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

function timestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value.slice(0, -1) + ".000Z";
}

function nickname(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 16 &&
    value.trim() === value && !/[\p{Cc}\p{Cs}]/u.test(value) && new TextEncoder().encode(value).length <= 16;
}

function cursor(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && /^[a-f0-9]{1,128}$/.test(value));
}

function league(value: unknown): value is League {
  return value === "vanilla" || value === "untested";
}

function entry(row: unknown): row is LeaderboardEntry {
  if (!record(row)) return false;
  const team = row["winningTeam"];
  return integer(row["rank"], 1, 500) && nickname(row["player"]) &&
    typeof row["playerId"] === "string" && /^[a-f0-9]{32}$/.test(row["playerId"]) &&
    integer(row["rating"], 100, 4000) && integer(row["wins"], 0, 0xffffffff) &&
    integer(row["losses"], 0, 0xffffffff) && integer(row["draws"], 0, 0xffffffff) &&
    (team === null || (Array.isArray(team) && team.length > 0 && team.length <= 3 &&
      team.every((id) => integer(id, 0, 0xffff))));
}

export function validateLeaderboardPayload(data: unknown): Leaderboard | null {
  if (!record(data)) return null;
  const { league: name, stale, updatedAt, items, nextCursor } = data;
  if (!league(name) || typeof stale !== "boolean" || !timestamp(updatedAt) ||
      !cursor(nextCursor) || !Array.isArray(items) || items.length > 50 || !items.every(entry)) {
    return null;
  }
  if (new Set(items.map((item) => item.playerId)).size !== items.length ||
      items.some((item, index) => item.rank !== items[0]!.rank + index)) return null;
  if (nextCursor !== null && (items.length !== 50 || items.at(-1)!.rank >= 500)) return null;
  return { league: name, stale, updatedAt, items, nextCursor };
}

function replay(row: unknown): row is ReplayItem {
  if (!record(row)) return false;
  const { id, players, turns, downloadUrl } = row;
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) && league(row["league"]) &&
    Array.isArray(players) && players.length === 2 && players.every(nickname) &&
    integer(turns, 0, 200) && downloadUrl === `/api/v1/replays/${id}.dqmr`;
}

export function validateReplaysPayload(data: unknown): ReplayCatalog | null {
  if (!record(data)) return null;
  const { available, items, nextCursor } = data;
  if (typeof available !== "boolean" || !cursor(nextCursor) || !Array.isArray(items) ||
      items.length > 50 || !items.every(replay)) return null;
  if (!available && (items.length !== 0 || nextCursor !== null)) return null;
  return { available, items, nextCursor };
}

export function validateServerStatus(data: unknown): ServerStatus | null {
  if (!record(data)) return null;
  const { status, playersOnline, activeMatches, version, updatedAt } = data;
  if ((status !== "ok" && status !== "degraded") || !integer(playersOnline) ||
      !integer(activeMatches) || typeof version !== "string" || !/^[\w.+-]{1,64}$/.test(version) ||
      !timestamp(updatedAt)) return null;
  return { status, playersOnline, activeMatches, version, updatedAt };
}

function totals(value: unknown): value is Totals {
  return record(value) && integer(value["rankedPlayers"]) && integer(value["rankedMatches"]);
}

export function validateStats(data: unknown): Stats | null {
  if (!record(data)) return null;
  const { stale, updatedAt, vanilla, untested } = data;
  if (!timestamp(updatedAt) || typeof stale !== "boolean" || !totals(vanilla) || !totals(untested)) return null;
  return { updatedAt, stale, vanilla, untested };
}
