import { RomClient } from "../../build/js/shell/rom-client.js";
import { RomLoader } from "../../build/js/shell/rom-loader.js";
import { romStatus } from "../../build/js/shell/rom-status.js";
import { Shell } from "../../build/js/shell/shell.js";
import { StatusView } from "../../build/js/shell/status-view.js";
import { FakeElement, FakeWindow, statusDom } from "./dom.mjs";
import { FakePort } from "./port.mjs";
import { FakeSession } from "./session.mjs";

export const empty = ({ id }) => ({ id, kind: "empty" });
export const cached = ({ id, kind }) => (kind === "open_cached"
  ? { id, kind: "rom", bytes: new Uint8Array([1]).buffer, name: "copy" }
  : { id, kind: "digest", sha256: "ab", storageError: null });

export function mountShell(answer) {
  const view = new FakeWindow();
  const session = new FakeSession();
  const dom = statusDom();
  const status = new StatusView(dom, view);
  const validator = { parse: (_definition, json) => JSON.parse(json) };
  const loader = new RomLoader(new RomClient(() => new FakePort(answer)), validator, view.navigator.storage, romStatus(status, () => {}));
  const shell = new Shell({ session, canvas: new FakeElement(), status, loader, validator, audio: { scriptUrl: "/audio.js", fetchModule: async () => ({}) } }, view);
  const start = async () => {
    const restored = loader.restore();
    await shell.start();
    await restored;
  };
  return { view, session, dom, shell, start };
}
