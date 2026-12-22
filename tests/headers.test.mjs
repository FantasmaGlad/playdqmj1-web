import assert from "node:assert/strict";
import test from "node:test";

import { headerDifferences, renderNginxHeaders, transportDifferences } from "../scripts/security-headers.mjs";

const POLICY =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self'; " +
  "connect-src 'self' wss://play.dqmj1.wiki; worker-src 'self'; object-src 'none'; base-uri 'self'; " +
  "frame-ancestors 'none'; form-action 'self'";
const EXPECTED = {
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  "cross-origin-resource-policy": "same-origin",
  "content-security-policy": POLICY,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

function withPolicy(from, to) {
  assert.ok(POLICY.includes(from));
  return { ...EXPECTED, "content-security-policy": POLICY.replace(from, to) };
}

test("the nginx snippet carries exactly the expected headers", () => {
  const lines = renderNginxHeaders().trimEnd().split("\n");
  const parsed = Object.fromEntries(lines.map((line) => {
    const match = /^add_header ([A-Za-z-]+) "([^"$\\]+)" always;$/.exec(line);
    assert.ok(match, line);
    return [match[1].toLowerCase(), match[2]];
  }));
  assert.deepEqual(parsed, EXPECTED);
  assert.equal(lines.length, Object.keys(EXPECTED).length);
  assert.deepEqual(headerDifferences(parsed), []);
});

test("weakened content security policies are refused", () => {
  const refused = [
    ["script-src 'self'", "script-src 'self' 'unsafe-inline'"],
    ["style-src 'self'", "style-src 'self' 'unsafe-inline'"],
    ["script-src 'self' 'wasm-unsafe-eval'", "script-src 'self' 'wasm-unsafe-eval' https://evil.example"],
    ["connect-src 'self' wss://play.dqmj1.wiki", "connect-src *"],
    ["wss://play.dqmj1.wiki", "wss:"],
    ["wss://play.dqmj1.wiki", "wss://play.dqmj1.wiki.evil.example"],
    ["img-src 'self'", "img-src 'self' data: blob:"],
    ["object-src 'none'; ", ""],
    ["default-src 'self'", "default-src 'self'; script-src-elem *"],
    ["default-src 'self'", "script-src *; default-src 'self'"],
  ];
  for (const [from, to] of refused) assert.notDeepEqual(headerDifferences(withPolicy(from, to)), [], to || from);
});

test("a missing or approximate header is refused", () => {
  for (const name of Object.keys(EXPECTED)) {
    const { [name]: _, ...missing } = EXPECTED;
    assert.equal(headerDifferences(missing).length, 1, name);
    assert.notDeepEqual(headerDifferences({ ...EXPECTED, [name]: `${EXPECTED[name]}, ${EXPECTED[name]}` }), [], name);
  }
  assert.deepEqual(headerDifferences({ ...EXPECTED, "cross-origin-opener-policy": "same-origin-allow-popups" }), [
    'Cross-Origin-Opener-Policy is "same-origin-allow-popups", expected "same-origin"',
  ]);
  assert.equal(headerDifferences({ ...EXPECTED, "referrer-policy": "strict-origin-when-cross-origin" }).length, 1);
});

test("the transport policy lasts one year and covers subdomains", () => {
  const policy = (value) => transportDifferences({ "strict-transport-security": value });
  assert.deepEqual(policy("max-age=31536000; includeSubDomains"), []);
  assert.deepEqual(policy("max-age=63072000; includeSubDomains; preload"), []);
  assert.deepEqual(transportDifferences({}), ["Strict-Transport-Security is missing"]);
  for (const weak of ["max-age=31536000", "max-age=0; includeSubDomains", "includeSubDomains", "max-age=31535999; includeSubDomains"]) {
    assert.equal(policy(weak).length, 1, weak);
  }
});
