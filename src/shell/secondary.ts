import { formatLeftColumn, formatRightColumn } from "./debug-f3.js";
import type { DebugSnapshot } from "./types.js";

function initSecondary(): void {
  const statusEl = document.getElementById("secondary-status");
  const mirrorEl = document.getElementById("secondary-mirror");
  if (!statusEl || !mirrorEl || typeof BroadcastChannel === "undefined") {
    return;
  }
  const channel = new BroadcastChannel("dual-screen-sync");
  channel.onmessage = (event: MessageEvent<DebugSnapshot>) => {
    const snap = event.data;
    if (!snap || typeof snap.version !== "string") {
      return;
    }
    statusEl.textContent = `Connected | ${snap.display_mode} | ${snap.quality_preset} | ${snap.fps_instant.toFixed(1)} FPS`;
    mirrorEl.textContent = `${formatLeftColumn(snap)}\n\n${formatRightColumn(snap)}`;
  };
}

initSecondary();
