const CONTENT_SECURITY_POLICY = {
  "default-src": "'self'",
  "script-src": "'self' 'wasm-unsafe-eval'",
  "style-src": "'self'",
  "img-src": "'self'",
  "connect-src": "'self' wss://play.dqmj1.wiki",
  "worker-src": "'self'",
  "object-src": "'none'",
  "base-uri": "'self'",
  "frame-ancestors": "'none'",
  "form-action": "'self'",
};

const POLICY_HEADER = "Content-Security-Policy";
const TRANSPORT_HEADER = "Strict-Transport-Security";
const MIN_TRANSPORT_SECONDS = 31_536_000;

export const SECURITY_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  [POLICY_HEADER]: Object.entries(CONTENT_SECURITY_POLICY).map((directive) => directive.join(" ")).join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

export function renderNginxHeaders() {
  return Object.entries(SECURITY_HEADERS).map(([name, value]) => `add_header ${name} "${value}" always;\n`).join("");
}

function policyDifferences(received) {
  const seen = new Map();
  const found = [];
  for (const directive of received.split(";").map((part) => part.trim())) {
    const name = directive.split(" ", 1)[0];
    if (seen.has(name)) found.push(`${POLICY_HEADER}: ${name || "an empty directive"} appears twice`);
    seen.set(name, directive.slice(name.length + 1));
  }
  for (const [name, expected] of Object.entries(CONTENT_SECURITY_POLICY)) {
    if (!seen.has(name)) found.push(`${POLICY_HEADER}: ${name} is missing`);
    else if (seen.get(name) !== expected) found.push(`${POLICY_HEADER}: ${name} is "${seen.get(name)}", expected "${expected}"`);
  }
  for (const name of seen.keys()) {
    if (!Object.hasOwn(CONTENT_SECURITY_POLICY, name)) found.push(`${POLICY_HEADER}: "${name}" is not expected`);
  }
  return found;
}

export function transportDifferences(headers) {
  const received = headers[TRANSPORT_HEADER.toLowerCase()];
  if (received === undefined) return [`${TRANSPORT_HEADER} is missing`];
  const seconds = Number(/(?:^|;)\s*max-age=(\d+)/.exec(received)?.[1] ?? 0);
  if (seconds >= MIN_TRANSPORT_SECONDS && /;\s*includeSubDomains\b/.test(received)) return [];
  return [`${TRANSPORT_HEADER} is "${received}", expected one year at least with includeSubDomains`];
}

export function headerDifferences(received) {
  const found = [];
  for (const [name, expected] of Object.entries(SECURITY_HEADERS)) {
    const actual = received[name.toLowerCase()];
    if (actual === undefined) found.push(`${name} is missing`);
    else if (name === POLICY_HEADER) found.push(...policyDifferences(actual));
    else if (actual !== expected) found.push(`${name} is "${actual}", expected "${expected}"`);
  }
  return found;
}
