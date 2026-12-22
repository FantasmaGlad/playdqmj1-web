import http from "node:http";
import https from "node:https";
import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from "node:zlib";

const TIMEOUT_MS = 10_000;
const MAX_RECEIVED_BYTES = 4 * 1024 * 1024;
const MAX_DECODED_BYTES = 16 * 1024 * 1024;
const REQUEST_HEADERS = { accept: "*/*", "accept-encoding": "gzip, deflate, br, zstd", "user-agent": "playdqmj1-check-site" };
const DECODERS = { br: brotliDecompressSync, gzip: gunzipSync, zstd: zstdDecompressSync };

function decode(encoding, received) {
  if (encoding === undefined) return received;
  const decoder = DECODERS[encoding];
  if (!decoder) throw new Error(`unknown content encoding ${encoding}`);
  return decoder(received, { maxOutputLength: MAX_DECODED_BYTES });
}

async function read(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > MAX_RECEIVED_BYTES) throw new Error(`the response exceeds ${MAX_RECEIVED_BYTES} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function probe(url) {
  const client = url.protocol === "https:" ? https : http;
  const response = await new Promise((resolve, reject) => {
    client
      .get(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) }, resolve)
      .on("error", reject);
  });
  const received = await read(response);
  const encoding = response.headers["content-encoding"];
  return {
    status: response.statusCode,
    headers: response.headers,
    encoding,
    receivedBytes: received.length,
    body: decode(encoding, received),
  };
}
