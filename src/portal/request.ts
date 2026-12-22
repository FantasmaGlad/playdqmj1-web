const MAX_BYTES = 32 * 1024;
const QUOTA_WINDOW_MS = 60_000;
const REQUEST_MODES = { preload: "cors", server: "same-origin" } as const;

export type ResponseSource = keyof typeof REQUEST_MODES;

export class PortalError extends Error {
  constructor(message: string, readonly status = 0, readonly waitMs = 0) {
    super(message);
  }
}

function retryDelay(raw: string | null): number {
  if (raw === null) return QUOTA_WINDOW_MS;
  const ms = /^\d+$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw) - Date.now();
  return ms >= 0 ? Math.min(ms, QUOTA_WINDOW_MS) : QUOTA_WINDOW_MS;
}

function httpError(response: Response): PortalError {
  const { status, headers } = response;
  if (status === 409) {
    return new PortalError("These results have expired. Select Refresh to return to the first page.", status);
  }
  if (status === 429 || (status === 503 && headers.has("Retry-After"))) {
    const delay = retryDelay(headers.get("Retry-After"));
    return new PortalError(`Service busy. Try again in ${Math.ceil(delay / 1000)} seconds.`, status, delay);
  }
  return new PortalError(`Service unavailable (HTTP ${status}). Select Refresh to try again.`, status);
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.body || response.headers.get("Content-Type")?.split(";")[0]?.trim() !== "application/json") {
    throw new PortalError("Expected a JSON response from the server.");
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
      if (size > MAX_BYTES) throw new PortalError("The server response exceeds the page size limit.");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof PortalError) throw error;
    throw new PortalError("Could not read the server response. Select Refresh to try again.");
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
    if (response.redirected) throw new PortalError("The server redirected the request. Results cannot be displayed.");
    if (!response.ok) throw httpError(response);
    const data = validate(await readJson(response));
    if (data === null) throw new PortalError("Invalid server response. Results cannot be displayed.");
    return data;
  } finally {
    controller.abort();
  }
}
