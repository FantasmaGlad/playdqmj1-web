import { fill } from "../locales/message.ts";
import type { PortalText } from "../locales/text.ts";
import type { Leaderboard, ReplayCatalog, ServerStatus, Stats } from "./validators.js";

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function table(label: string, headings: readonly string[], rows: (string | number | HTMLElement)[][]): HTMLElement {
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

function freshness(text: PortalText, updatedAt: string, stale: boolean, label = text.updated): HTMLElement {
  const line = node("p");
  if (stale) line.append(node("strong", `${text.outdated} `));
  const time = node("time", updatedAt.replace("T", " ").replace("Z", " UTC"));
  time.dateTime = updatedAt;
  line.append(`${label} `, time);
  return line;
}

export function boardResults(text: PortalText, board: Leaderboard): HTMLElement[] {
  const { items, updatedAt, stale } = board;
  const stamp = freshness(text, updatedAt, stale);
  if (!items.length) return [stamp, node("p", text.board.empty)];
  const values = items.map((row) => {
    const player = node("div");
    player.append(node("bdi", row.player), node("small", row.playerId));
    const roster = row.winningTeam?.map((species) => `#${species}`).join("   ") ?? text.board.no_lineup;
    return [row.rank, player, row.rating, row.wins, row.losses, row.draws, roster];
  });
  const label = fill(text.board.label, { league: text.leagues[board.league] });
  const scores = table(label, text.board.headings, values);
  scores.classList.add("players");
  return [stamp, scores];
}

export function replayResults(text: PortalText, catalog: ReplayCatalog): HTMLElement[] {
  const { label, headings, unavailable, empty, versus, download, download_label } = text.replays;
  if (!catalog.available) return [node("p", unavailable)];
  if (!catalog.items.length) return [node("p", empty)];
  const values = catalog.items.map((item) => {
    const link = node("a", download);
    link.href = item.downloadUrl;
    link.download = `${item.id}.dqmr`;
    link.setAttribute("aria-label", fill(download_label, { id: item.id }));
    const names = node("div");
    names.append(node("bdi", item.players[0]), ` ${versus} `, node("bdi", item.players[1]));
    return [item.id, text.leagues[item.league], names, item.turns, link];
  });
  return [table(label, headings, values)];
}

export function statusResults(text: PortalText, status: ServerStatus): HTMLElement[] {
  const names = text.status;
  const list = node("dl");
  const metrics = [
    [names.service, names[status.status]],
    [names.players, status.playersOnline],
    [names.matches, status.activeMatches],
    [names.version, status.version],
  ] as const;
  for (const [key, value] of metrics) {
    const item = node("div");
    item.append(node("dt", key), node("dd", String(value)));
    list.append(item);
  }
  return [freshness(text, status.updatedAt, false, text.changed), list];
}

export function statsResults(text: PortalText, stats: Stats): HTMLElement[] {
  const { vanilla, untested } = stats;
  const { label, headings } = text.totals;
  const totals = table(label, headings, [
    [text.leagues.vanilla, vanilla.rankedPlayers, vanilla.rankedMatches],
    [text.leagues.untested, untested.rankedPlayers, untested.rankedMatches],
  ]);
  return [node("h2", label), freshness(text, stats.updatedAt, stats.stale), totals];
}
