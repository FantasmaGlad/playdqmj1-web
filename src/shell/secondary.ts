import { formatLeftColumn, formatRightColumn } from "./debug-f3.js";
import { type FramePacingName, isFramePacing } from "./pacing.js";
import type { DebugSnapshot } from "./types.js";

interface MirrorMessage {
  snap: DebugSnapshot;
  pacing: FramePacingName;
}

function initSecondary(): void {
  const statusEl = document.getElementById("secondary-status");
  const mirrorEl = document.getElementById("secondary-mirror");
  if (!statusEl || !mirrorEl || typeof BroadcastChannel === "undefined") {
    return;
  }
  const channel = new BroadcastChannel("dual-screen-sync");
  channel.onmessage = (event: MessageEvent<Partial<MirrorMessage> | null>) => {
    const snap = event.data?.snap;
    const pacing = event.data?.pacing;
    if (!snap || typeof snap.version !== "string" || !isFramePacing(pacing)) {
      return;
    }
    statusEl.textContent = `Connected | ${snap.display_mode} | ${snap.quality_preset} | ${snap.fps_instant === null ? "n/a" : snap.fps_instant.toFixed(1)} FPS`;
    mirrorEl.textContent = `${formatLeftColumn(snap)}\n\n${formatRightColumn(snap, pacing)}`;
  };
}

initSecondary();
