import type { Leaderboard, ReplayCatalog, ServerStatus, Stats } from "./validators.js";

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function table(label: string, headings: string[], rows: (string | number | HTMLElement)[][]): HTMLElement {
  const region = node("div");
  region.className = "scroll";
  region.tabIndex = 0;
  region.setAttribute("role", "region");
  region.setAttribute("aria-label", label);
  const grid = node("table");
  grid.setAttribute("aria-label", label);
  const header = grid.createTHead().insertRow();
  for (const title of headings) {
    const cell = node("th", title);
    cell.scope = "col";
    header.append(cell);
  }
  const body = grid.createTBody();
  for (const [first, ...rest] of rows) {
    const row = body.insertRow();
    const name = node("th", String(first));
    name.scope = "row";
    row.append(name);
    for (const cell of rest) row.insertCell().append(typeof cell === "number" ? String(cell) : cell);
  }
  region.append(grid);
  return region;
}

function freshness(updatedAt: string, stale: boolean): HTMLElement {
  const line = node("p");
  if (stale) line.append(node("strong", "Outdated results. "));
  const time = node("time", updatedAt.replace("T", " ").replace("Z", " UTC"));
  time.dateTime = updatedAt;
  line.append("Last updated ", time);
  return line;
}

export function boardResults(board: Leaderboard): HTMLElement[] {
  const { items, updatedAt, stale } = board;
  const stamp = freshness(updatedAt, stale);
  if (!items.length) return [stamp, node("p", "No ranked matches recorded in this league.")];
  const values = items.map((row) => {
    const player = node("div");
    player.append(node("bdi", row.player), node("small", row.playerId));
    const roster = row.winningTeam?.map((species) => `#${species}`).join("   ") ?? "No lineup";
    return [row.rank, player, row.rating, row.wins, row.losses, row.draws, roster];
  });
  const scores = table(
    `${board.league} leaderboard`,
    ["Rank", "Player and league ID", "Rating", "Wins", "Losses", "Draws", "Last winning lineup"],
    values,
  );
  scores.classList.add("players");
  return [stamp, scores];
}

export function replayResults(catalog: ReplayCatalog): HTMLElement[] {
  if (!catalog.available) return [node("p", "Replay recording is unavailable. There are no files to download.")];
  if (!catalog.items.length) return [node("p", "No public replays are available.")];
  const values = catalog.items.map((item) => {
    const link = node("a", "Download");
    link.href = item.downloadUrl;
    link.download = `${item.id}.dqmr`;
    link.setAttribute("aria-label", `Download replay ${item.id}`);
    const names = node("div");
    names.append(node("bdi", item.players[0]), " vs ", node("bdi", item.players[1]));
    return [item.id, item.league, names, item.turns, link];
  });
  return [table("Public replays", ["ID", "League", "Players", "Turns", "File"], values)];
}

export function statusResults(status: ServerStatus): HTMLElement[] {
  const list = node("dl");
  const metrics = {
    "Service": status.status === "ok" ? "Operational" : "Degraded",
    "Players online": status.playersOnline,
    "Active matches": status.activeMatches,
    "Version": status.version,
  };
  for (const [key, value] of Object.entries(metrics)) {
    const item = node("div");
    item.append(node("dt", key), node("dd", String(value)));
    list.append(item);
  }
  return [freshness(status.updatedAt, false), list];
}

export function statsResults(stats: Stats): HTMLElement[] {
  const { vanilla, untested } = stats;
  const totals = table("League totals", ["League", "Ranked players", "Ranked matches"], [
    ["Vanilla", vanilla.rankedPlayers, vanilla.rankedMatches],
    ["Untested", untested.rankedPlayers, untested.rankedMatches],
  ]);
  return [node("h2", "League totals"), freshness(stats.updatedAt, stats.stale), totals];
}
