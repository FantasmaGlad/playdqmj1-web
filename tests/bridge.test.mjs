import assert from "node:assert/strict";
import test from "node:test";

import { API_VERSION, installBridge } from "../build/js/shell/bridge.js";
import { ENGINE_FILES } from "../scripts/engine-modules.mjs";

function bridge() {
  const calls = [];
  const record = (name, answer) => (...given) => {
    calls.push([name, ...given]);
    return answer;
  };
  const host = {
    version: "0.1.0",
    loadRom: record("loadRom", true),
    keyDown: record("keyDown", true),
    keyUp: record("keyUp"),
    settings: record("settings", {}),
    setSetting: record("setSetting", true),
    snapshot: record("snapshot", {}),
  };
  const view = { crossOriginIsolated: true };
  return { api: installBridge(view, host), calls, view };
}

test("the interface of the page has the version of the contract that its documents follow", () => {
  const { api, view } = bridge();
  assert.equal(ENGINE_FILES["playdqmj1-contract"], `contract-v${API_VERSION}.schema.json`);
  assert.deepEqual([api.api_version, api.version, api.isolated], [API_VERSION, "0.1.0", true]);
  assert.equal(view.playdqmj1, api);
  assert.equal(Object.isFrozen(api), true);
});

test("the interface of the page passes on everything that it is given", () => {
  const { api, calls } = bridge();
  api.keyDown("KeyO", true, true, true);
  api.keyDown("KeyO");
  api.keyUp("KeyO");
  api.setSetting("master_volume", "50");
  assert.deepEqual(calls, [
    ["keyDown", "KeyO", true, true, true],
    ["keyDown", "KeyO", false, false, false],
    ["keyUp", "KeyO"],
    ["setSetting", "master_volume", "50"],
  ]);
});
