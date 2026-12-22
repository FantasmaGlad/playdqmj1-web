import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { isSynthCommand } from "../build/js/shell/audio-protocol.js";
import { ContractError, ContractValidator } from "../build/js/shell/contract.js";
import { isEngineKey } from "../build/js/shell/keyboard.js";
import { RomClient, RomError } from "../build/js/shell/rom-client.js";
import { checkRomSize, isRomRequest, MAX_ROM_BYTES, recordName, RomFault } from "../build/js/shell/rom-protocol.js";
import { surfaceSize } from "../build/js/shell/surface.js";
import { decodeUtf8 } from "../build/js/shell/text-shim.js";
import { FakePort } from "./fakes/port.mjs";

const schema = {
  $defs: {
    mode: { type: "string", enum: ["adaptive", "classic_ds"] },
    item: {
      type: "object",
      properties: {
        mode: { $ref: "#/$defs/mode" },
        prefix: { type: "string", pattern: "^([0-9a-f]{8}|pending)?$" },
        count: { type: ["integer", "null"], minimum: 0 },
        ratio: { type: "number" },
        target: { type: ["array", "null"], items: { type: "number" }, minItems: 3, maxItems: 3 },
      },
      required: ["mode", "count"],
      additionalProperties: false,
    },
    event: {
      oneOf: [
        { type: "object", properties: { event: { enum: ["a"] } }, required: ["event"], additionalProperties: false },
        { type: "object", properties: { event: { enum: ["b"] }, item: { $ref: "#/$defs/item" } }, required: ["event", "item"], additionalProperties: false },
      ],
    },
  },
};

test("the validator accepts documents that follow the schema", () => {
  const validator = new ContractValidator(schema);
  const item = { mode: "adaptive", prefix: "9c6295eb", count: null, ratio: 2, target: [0, 1.5, -2] };
  validator.validate("item", item);
  validator.validate("event", { event: "a" });
  validator.validate("event", { event: "b", item });
  assert.deepEqual(validator.parse("item", JSON.stringify(item)), item);
});

test("the validator names the definition and path of each violation", () => {
  const validator = new ContractValidator(schema);
  const base = { mode: "adaptive", count: 1 };
  const invalid = [
    [{ ...base, mode: "dual" }, /item\.mode: value "dual" not in enum/],
    [{ ...base, count: -1 }, /item\.count: below 0/],
    [{ ...base, count: 1.5 }, /item\.count: expected integer\|null, got number/],
    [{ ...base, prefix: "PENDING" }, /item\.prefix: does not match/],
    [{ ...base, target: [1, 2] }, /item\.target: fewer than 3 items/],
    [{ ...base, target: [1, 2, 3, 4] }, /item\.target: more than 3 items/],
    [{ ...base, target: [1, 2, "3"] }, /item\.target\[2\]: expected number/],
    [{ mode: "adaptive" }, /item: missing count/],
    [{ ...base, extra: true }, /item: unexpected extra/],
    [[base], /item: expected object, got array/],
  ];
  for (const [value, message] of invalid) {
    assert.throws(() => validator.validate("item", value), (error) => error instanceof ContractError && message.test(error.message));
  }
  assert.throws(() => validator.validate("event", { event: "c" }), /matches 0 oneOf branches/);
  assert.throws(() => validator.validate("missing", {}), /unknown definition/);
  assert.throws(() => validator.parse("item", "{"), /item: invalid JSON/);
});

test("the validator refuses schemas it cannot enforce", () => {
  const refused = [
    [{ type: "integer", maximum: 3 }, /unsupported schema keyword maximum/],
    [{ type: "object", properties: { size: { type: "array", items: { type: "string", format: "uri" } } } }, /a\.size\[\]: unsupported schema keyword format/],
    [{ $ref: "#/$defs/b", type: "string" }, /unsupported schema keywords \$ref\+type/],
    [{ type: "object", additionalProperties: { type: "string" } }, /unsupported schema for additionalProperties/],
    [{ $ref: "#/$defs/missing" }, /unresolved/],
    [{ $ref: "#/$defs/c" }, /unsupported reference chain/],
    [{ $ref: "#/$defs/constructor" }, /unresolved/],
    [{ oneOf: [{ type: "null" }, { type: "string", format: "uri" }] }, /a\|1: unsupported schema keyword format/],
    [false, /^a: unsupported schema false$/],
    [{ type: "object", properties: { size: false } }, /^a\.size: unsupported schema false$/],
    [{ type: "array", items: false }, /^a\[\]: unsupported schema false$/],
    [{ type: "array", items: [{ type: "string" }] }, /^a\[\]: unsupported schema \[/],
    [{ oneOf: [null, { type: "string" }] }, /^a\|0: unsupported schema null$/],
  ];
  const others = { b: { type: "string" }, c: { $ref: "#/$defs/b" } };
  for (const [a, message] of refused) {
    assert.throws(() => new ContractValidator({ $defs: { a, ...others } }), (error) => error instanceof ContractError && message.test(error.message));
  }
});

test("inherited property names do not escape additionalProperties", () => {
  const validator = new ContractValidator({ $defs: { closed: { type: "object", properties: {}, additionalProperties: false } } });
  for (const key of ["constructor", "toString", "extra"]) {
    assert.throws(() => validator.validate("closed", { [key]: 1 }), (error) => error.message === `closed: unexpected ${key}`);
  }
  assert.throws(() => validator.validate("constructor", {}), /unknown definition/);
});

test("the client contract schema validates engine documents when the module is available", (t) => {
  const dir = process.env.PLAYDQMJ1_WASM_DIR;
  const file = dir ? join(dir, "contract-v0.schema.json") : "";
  if (!file || !existsSync(file)) {
    t.skip("PLAYDQMJ1_WASM_DIR is not set");
    return;
  }
  const validator = new ContractValidator(JSON.parse(readFileSync(file, "utf8")));
  validator.validate("settings", { display_mode: "dual_window", quality_preset: "classic", vsync_mode: "unlocked" });
  validator.validate("ui_event", { event: "setting_changed", setting: "display_mode", value: "dual_window" });
  validator.validate("rom_summary", { region: "eur", game_code: "AJRP", files: 3845, sequences: 120 });
  assert.throws(() => validator.validate("settings", { display_mode: "dual_window", quality_preset: "classic" }), /missing vsync_mode/);
});

test("the worklet text decoder follows UTF-8 and replaces malformed sequences", () => {
  const encoder = new TextEncoder();
  for (const text of ["panic at src/lib.rs", "Éé", "日本", "\u{1F3AE}"]) {
    assert.equal(decodeUtf8(encoder.encode(text)), text);
  }
  assert.equal(decodeUtf8(new Uint8Array([0xc0, 0x80])), "\uFFFD\uFFFD");
  assert.equal(decodeUtf8(new Uint8Array([0xed, 0xa0, 0x80])), "\uFFFD\uFFFD\uFFFD");
  assert.equal(decodeUtf8(new Uint8Array([0xe6, 0x97])), "\uFFFD\uFFFD");
  assert.equal(decodeUtf8(new Uint8Array([0xf4, 0x90, 0x80, 0x80])), "\uFFFD\uFFFD\uFFFD\uFFFD");
});

test("surfaces use device pixels when the browser reports them", () => {
  assert.deepEqual(surfaceSize({ inlineSize: 1261, blockSize: 804 }, { inlineSize: 1008.8, blockSize: 643.2 }, 1.25), { width: 1261, height: 804, dpr: 1.25 });
  assert.deepEqual(surfaceSize(undefined, { inlineSize: 1008.8, blockSize: 643.2 }, 1.25), { width: 1261, height: 804, dpr: 1.25 });
  assert.deepEqual(surfaceSize(undefined, { inlineSize: 0, blockSize: 0 }, 2), { width: 1, height: 1, dpr: 2 });
  assert.equal(surfaceSize(undefined, undefined, 1), null);
});

test("only engine keys are forwarded", () => {
  for (const code of ["Escape", "F3", "Enter", "ArrowUp", "ArrowRight", "KeyC", "KeyP"]) assert.equal(isEngineKey(code), true);
  for (const code of ["F5", "Tab", "Digit1", "Space", "ShiftLeft", "KeyCC", "arrowup"]) assert.equal(isEngineKey(code), false);
});

test("audio messages carry a byte tag and a byte payload", () => {
  assert.equal(isSynthCommand({ tag: 1, payload: new Uint8Array(4) }), true);
  for (const value of [null, {}, { tag: 256, payload: new Uint8Array() }, { tag: 1.5, payload: new Uint8Array() }, { tag: 1, payload: [1] }]) {
    assert.equal(isSynthCommand(value), false);
  }
});

test("ROM sizes are bounded", () => {
  checkRomSize(134_217_728);
  for (const size of [0, -1, 1.5, MAX_ROM_BYTES + 1, Number.NaN]) {
    assert.throws(() => checkRomSize(size), (error) => error instanceof RomFault && error.stage === "read");
  }
});

test("the ROM worker accepts only well-formed requests", () => {
  assert.equal(isRomRequest({ id: 1, kind: "open_file", file: new Blob([]) }), true);
  assert.equal(isRomRequest({ id: 2, kind: "open_cached" }), true);
  assert.equal(isRomRequest({ id: 3, kind: "keep", file: new Blob([]) }), true);
  const name = recordName({ size: 4, sha256: "ab".repeat(32) });
  for (const kind of ["verify", "discard"]) {
    assert.equal(isRomRequest({ id: 4, kind, name }), true);
    assert.equal(isRomRequest({ id: 4, kind, name: "dqmj1-rom.nds" }), true);
    for (const bad of [undefined, "../dqmj1-rom", "dqmj1-rom.part", `${name}.bak`, name.replace("-4-", "-1234567890-")]) assert.equal(isRomRequest({ id: 4, kind, name: bad }), false);
  }
  for (const value of [null, 7, {}, { id: 0, kind: "open_cached" }, { id: 1.5, kind: "open_cached" }, { id: 1, kind: "keep" },
    { id: 1, kind: "open_file" }, { id: 1, kind: "open_file", file: "rom.nds" }, { id: 1, kind: "delete" }]) {
    assert.equal(isRomRequest(value), false);
  }
});

test("the ROM client maps worker replies and propagates failures with their stage", async () => {
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const port = new FakePort(({ id, kind }) => {
    if (kind === "open_cached") return { id, kind: "empty" };
    if (kind === "discard") return { id, kind: "error", stage: "storage", detail: "NotAllowedError: denied" };
    if (kind === "keep") return { id, kind: "digest", sha256: "ab", storageError: "QuotaExceededError: full" };
    return { id, kind: "rom", bytes, name: null };
  });
  const client = new RomClient(() => port);
  assert.equal(await client.openCached(), null);
  const rom = await client.openFile(new Blob([new Uint8Array(3)]));
  assert.deepEqual([...rom.bytes], [1, 2, 3]);
  assert.equal((await client.keep(new Blob([]))).storageError, "QuotaExceededError: full");
  await assert.rejects(client.discard("copy"), (error) => error instanceof RomError && error.stage === "storage" && /denied/.test(error.message));
  await assert.rejects(client.verify("copy"), /unexpected reply rom/);
  assert.deepEqual(port.sent.map((m) => m.id), [1, 2, 3, 4, 5]);
});

test("a crashed ROM worker rejects every pending request", async () => {
  const port = new FakePort(() => null);
  const client = new RomClient(() => port);
  const pending = [client.openCached(), client.discard("copy")];
  port.crash("SyntaxError: bad module");
  for (const request of pending) {
    await assert.rejects(request, (error) => error instanceof RomError && error.stage === "worker" && /bad module/.test(error.message));
  }
});

test("pages load hashed bundles only and the game page names the project", () => {
  const home = readFileSync("public/index.html", "utf8");
  assert.match(home, /<title>PlayDQMJ1<\/title>/);
  assert.match(home, /src="\/assets\/shell\.js"/);
  assert.match(readFileSync("public/secondary.html", "utf8"), /id="bottom-screen"/);
  assert.doesNotMatch(home, /<select|f3-overlay|gpu-canvas-secondary/);
  assert.match(home, /<section id="panel"[\s\S]*<noscript>[\s\S]*<\/section>/);
});

test("every page has its own description and canonical address", () => {
  const pages = { "/": "index.html", "/secondary.html": "secondary.html" };
  for (const route of ["leaderboards", "replays", "status"]) pages[`/${route}`] = `${route}/index.html`;
  const descriptions = Object.entries(pages).map(([address, file]) => {
    const html = readFileSync(`public/${file}`, "utf8");
    assert.equal(/<link rel="canonical" href="([^"]+)" \/>/.exec(html)?.[1], address);
    return /<meta name="description" content="([^"]{30,160})" \/>/.exec(html)?.[1];
  });
  assert.equal(new Set(descriptions).size, descriptions.length);
  assert.equal(descriptions.includes(undefined), false);
});
