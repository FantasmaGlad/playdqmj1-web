import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

import { filesUnder } from "./file-tree.mjs";

const COMPRESSIBLE = new Set([".asc", ".css", ".html", ".ico", ".js", ".json", ".svg", ".txt", ".wasm", ".webmanifest", ".xml"]);
const GZIP_SYSTEM_BYTE = 9;
const GZIP_SYSTEM_UNKNOWN = 255;

function brotli(data) {
  return brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY } });
}

function gzip(data) {
  const packed = gzipSync(data, { level: constants.Z_BEST_COMPRESSION });
  packed[GZIP_SYSTEM_BYTE] = GZIP_SYSTEM_UNKNOWN;
  return packed;
}

export function compressTree(dir) {
  for (const file of filesUnder(dir)) {
    if (!COMPRESSIBLE.has(extname(file))) continue;
    const data = readFileSync(file);
    for (const [suffix, packed] of [[".br", brotli(data)], [".gz", gzip(data)]]) {
      if (packed.length < data.length) writeFileSync(`${file}${suffix}`, packed);
    }
  }
}

export function servedBytes(dir) {
  return filesUnder(dir)
    .filter((file) => !/\.(wasm|br|gz)$/.test(file))
    .reduce((sum, file) => sum + statSync(existsSync(`${file}.br`) ? `${file}.br` : file).size, 0);
}
