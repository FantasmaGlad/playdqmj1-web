import type { Values } from "../locales/message.ts";
import type { PortalErrors } from "../locales/text.ts";

const MAX_BYTES = 32 * 1024;
const QUOTA_WINDOW_MS = 60_000;
const REQUEST_MODES = { preload: "cors", server: "same-origin" } as const;

export type ResponseSource = keyof typeof REQUEST_MODES;

export class PortalError extends Error {
  constructor(
    readonly reason: keyof PortalErrors,
    readonly values: Values = {},
    readonly status = 0,
    readonly waitMs = 0,
  ) {
    super(reason);
  }
}

function retryDelay(raw: string | null): number {
  if (raw === null) return QUOTA_WINDOW_MS;
  const ms = /^\d+$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw) - Date.now();
  return ms >= 0 ? Math.min(ms, QUOTA_WINDOW_MS) : QUOTA_WINDOW_MS;
}

function httpError(response: Response): PortalError {
  const { status, headers } = response;
  if (status === 409) return new PortalError("expired", {}, status);
  if (status === 429 || (status === 503 && headers.has("Retry-After"))) {
    const delay = retryDelay(headers.get("Retry-After"));
    return new PortalError("busy", { seconds: Math.ceil(delay / 1000) }, status, delay);
  }
  return new PortalError("unavailable", { status }, status);
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.body || response.headers.get("Content-Type")?.split(";")[0]?.trim() !== "application/json") {
    throw new PortalError("not_json");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new PortalError("too_large");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof PortalError) throw error;
    throw new PortalError("unreadable");
  } finally {
    reader.releaseLock();
  }
}

export async function getPage<T>(
  url: string,
  validate: (data: unknown) => T | null,
  signal: AbortSignal,
  source: ResponseSource,
): Promise<T> {
  const controller = new AbortController();
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    mode: REQUEST_MODES[source],
    credentials: "same-origin",
    signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(10_000)]),
  });
  try {
    if (response.redirected) throw new PortalError("redirected");
    if (!response.ok) throw httpError(response);
    const data = validate(await readJson(response));
    if (data === null) throw new PortalError("invalid");
    return data;
  } finally {
    controller.abort();
  }
}
