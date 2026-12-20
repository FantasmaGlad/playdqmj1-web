import {
  validateLeaderboardPayload,
  validateReplaysPayload,
  validateServerStatus,
} from "./validators.js";

function renderMessage(container: HTMLElement, text: string): void {
  container.replaceChildren();
  const p = document.createElement("p");
  p.textContent = text;
  container.append(p);
}

function buildTable(headers: string[], rows: string[][]): HTMLTableElement {
  const table = document.createElement("table");
  table.className = "portal-table";
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const label of headers) {
    const th = document.createElement("th");
    th.textContent = label;
    headRow.append(th);
  }
  thead.append(headRow);
  const tbody = document.createElement("tbody");
  for (const cells of rows) {
    const tr = document.createElement("tr");
    for (const cell of cells) {
      const td = document.createElement("td");
      td.textContent = cell;
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  return table;
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

async function loadLeaderboard(container: HTMLElement, league: "vanilla" | "untested"): Promise<void> {
  renderMessage(container, `Loading ${league} leaderboard...`);
  try {
    const raw = await fetchJson(`/api/v1/leaderboards?league=${league}`);
    const entries = validateLeaderboardPayload(raw);
    if (!entries) {
      renderMessage(container, "Invalid leaderboard response from server.");
      return;
    }
    if (entries.length === 0) {
      renderMessage(container, "No ranked matches recorded yet.");
      return;
    }
    const rows = entries.map((e) => [
      String(e.rank),
      e.player,
      String(e.rating),
      `${e.wins}-${e.losses}`,
      e.league,
    ]);
    container.replaceChildren(buildTable(["Rank", "Player", "Rating", "W-L", "League"], rows));
  } catch {
    renderMessage(container, "Leaderboard service unavailable.");
  }
}

async function loadReplays(container: HTMLElement): Promise<void> {
  renderMessage(container, "Loading replays...");
  try {
    const raw = await fetchJson("/api/v1/replays");
    const items = validateReplaysPayload(raw);
    if (!items) {
      renderMessage(container, "Invalid replay list from server.");
      return;
    }
    if (items.length === 0) {
      renderMessage(container, "No replays available yet.");
      return;
    }
    const rows = items.map((r) => [
      r.id,
      r.league,
      `${r.players[0]} vs ${r.players[1]}`,
      String(r.turns),
      r.downloadUrl,
    ]);
    container.replaceChildren(buildTable(["ID", "League", "Match", "Turns", "Path"], rows));
  } catch {
    renderMessage(container, "Replay service unavailable.");
  }
}

async function loadStatus(container: HTMLElement): Promise<void> {
  renderMessage(container, "Checking server status...");
  try {
    const raw = await fetchJson("/api/v1/status");
    const status = validateServerStatus(raw);
    if (!status) {
      renderMessage(container, "Invalid status response from server.");
      return;
    }
    const rows = [
      ["State", status.status],
      ["Players Online", String(status.playersOnline)],
      ["Active Matches", String(status.activeMatches)],
      ["Server Version", status.version],
    ];
    container.replaceChildren(buildTable(["Metric", "Value"], rows));
  } catch {
    renderMessage(container, "Server status endpoint unavailable.");
  }
}

export function initPortal(): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".tab"));
  const views = new Map<string, HTMLElement>();
  for (const name of ["play", "leaderboards", "replays", "status"]) {
    const el = document.getElementById(`view-${name}`);
    if (el) {
      views.set(name, el);
    }
  }
  const lbBody = document.getElementById("leaderboards-body");
  const replaysBody = document.getElementById("replays-body");
  const statusBody = document.getElementById("status-body");
  let activeLeague: "vanilla" | "untested" = "vanilla";

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      const target = tab.dataset["tab"] ?? "play";
      for (const btn of tabs) {
        btn.classList.toggle("active", btn === tab);
      }
      for (const [key, view] of views) {
        const show = key === target;
        view.hidden = !show;
        view.classList.toggle("active", show);
      }
      if (target === "leaderboards" && lbBody) {
        void loadLeaderboard(lbBody, activeLeague);
      } else if (target === "replays" && replaysBody) {
        void loadReplays(replaysBody);
      } else if (target === "status" && statusBody) {
        void loadStatus(statusBody);
      }
    });
  }

  const leagueButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".league-btn"));
  for (const btn of leagueButtons) {
    btn.addEventListener("click", () => {
      const league = btn.dataset["league"] === "untested" ? "untested" : "vanilla";
      activeLeague = league;
      for (const other of leagueButtons) {
        other.classList.toggle("active", other === btn);
      }
      if (lbBody) {
        void loadLeaderboard(lbBody, activeLeague);
      }
    });
  }
}
