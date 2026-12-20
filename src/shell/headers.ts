export const REQUIRED_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  "cross-origin-resource-policy": "same-origin",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

export interface HeaderAuditResult {
  ok: boolean;
  missing: string[];
  invalid: string[];
}

export function parseHeadersFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("/") || line.startsWith("#")) {
      continue;
    }
    const colon = line.indexOf(":");
    if (colon <= 0) {
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    result[key] = value;
  }
  return result;
}

export function validateSecurityHeaders(headers: Readonly<Record<string, string>>): HeaderAuditResult {
  const missing: string[] = [];
  const invalid: string[] = [];

  for (const [key, expected] of Object.entries(REQUIRED_SECURITY_HEADERS)) {
    const actual = headers[key];
    if (actual === undefined) {
      missing.push(key);
    } else if (actual !== expected) {
      invalid.push(`${key}: expected "${expected}", got "${actual}"`);
    }
  }

  const csp = headers["content-security-policy"];
  if (csp === undefined) {
    missing.push("content-security-policy");
  } else {
    const requiredDirectives = [
      "default-src 'self'",
      "script-src 'self' 'wasm-unsafe-eval'",
      "object-src 'none'",
      "frame-ancestors 'none'",
    ];
    for (const directive of requiredDirectives) {
      if (!csp.includes(directive)) {
        invalid.push(`content-security-policy missing "${directive}"`);
      }
    }
  }

  return {
    ok: missing.length === 0 && invalid.length === 0,
    missing,
    invalid,
  };
}
