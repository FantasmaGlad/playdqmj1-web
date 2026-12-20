export interface LeaderboardEntry {
  rank: number;
  player: string;
  rating: number;
  wins: number;
  losses: number;
  league: "vanilla" | "untested";
}

export interface ReplayItem {
  id: string;
  league: "vanilla" | "untested";
  players: [string, string];
  turns: number;
  downloadUrl: string;
}

export interface ServerStatus {
  status: string;
  playersOnline: number;
  activeMatches: number;
  version: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeRelativeUrl(url: string): boolean {
  return url.startsWith("/api/v1/") && !url.includes("..");
}

function parseLeague(value: unknown): "vanilla" | "untested" | null {
  if (value === "vanilla" || value === "untested") {
    return value;
  }
  return null;
}

export function validateLeaderboardPayload(data: unknown): LeaderboardEntry[] | null {
  if (!Array.isArray(data) || data.length > 500) {
    return null;
  }
  const out: LeaderboardEntry[] = [];
  for (const item of data) {
    if (!isRecord(item)) {
      return null;
    }
    const league = parseLeague(item["league"]);
    if (
      typeof item["rank"] !== "number" ||
      typeof item["player"] !== "string" ||
      typeof item["rating"] !== "number" ||
      typeof item["wins"] !== "number" ||
      typeof item["losses"] !== "number" ||
      league === null
    ) {
      return null;
    }
    out.push({
      rank: Math.trunc(item["rank"]),
      player: item["player"].slice(0, 64),
      rating: Math.trunc(item["rating"]),
      wins: Math.trunc(item["wins"]),
      losses: Math.trunc(item["losses"]),
      league,
    });
  }
  return out;
}

export function validateReplaysPayload(data: unknown): ReplayItem[] | null {
  if (!Array.isArray(data) || data.length > 200) {
    return null;
  }
  const out: ReplayItem[] = [];
  for (const item of data) {
    if (!isRecord(item)) {
      return null;
    }
    const league = parseLeague(item["league"]);
    const players = item["players"];
    if (
      typeof item["id"] !== "string" ||
      league === null ||
      !Array.isArray(players) ||
      players.length !== 2 ||
      typeof players[0] !== "string" ||
      typeof players[1] !== "string" ||
      typeof item["turns"] !== "number" ||
      typeof item["downloadUrl"] !== "string" ||
      !isSafeRelativeUrl(item["downloadUrl"])
    ) {
      return null;
    }
    out.push({
      id: item["id"].slice(0, 64),
      league,
      players: [players[0].slice(0, 64), players[1].slice(0, 64)],
      turns: Math.trunc(item["turns"]),
      downloadUrl: item["downloadUrl"],
    });
  }
  return out;
}

export function validateServerStatus(data: unknown): ServerStatus | null {
  if (!isRecord(data)) {
    return null;
  }
  if (
    typeof data["status"] !== "string" ||
    typeof data["playersOnline"] !== "number" ||
    typeof data["activeMatches"] !== "number" ||
    typeof data["version"] !== "string"
  ) {
    return null;
  }
  return {
    status: data["status"].slice(0, 32),
    playersOnline: Math.max(0, Math.trunc(data["playersOnline"])),
    activeMatches: Math.max(0, Math.trunc(data["activeMatches"])),
    version: data["version"].slice(0, 32),
  };
}
