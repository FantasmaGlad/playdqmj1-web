import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { constants, zstdCompressSync } from "node:zlib";

const BLOCK_BYTES = 512;
const NAME_BYTES = 100;
const NAME = /^[!-~]+$/;
const CHECKSUM_OFFSET = 148;
const FILE = { type: "0", mode: 0o644 };
const DIRECTORY = { type: "5", mode: 0o755 };
const ZSTD_LEVEL = 19;

function octal(value, width) {
  const digits = value.toString(8);
  if (digits.length >= width) throw new Error(`${value} does not fit a tar field of ${width} bytes`);
  return `${digits.padStart(width - 1, "0")}\0`;
}

function header(name, { type, mode }, size, date) {
  if (!NAME.test(name)) throw new Error(`${name} holds a character outside printable ASCII`);
  if (name.length > NAME_BYTES) throw new Error(`${name} is longer than ${NAME_BYTES} bytes`);
  const fields = [
    name.padEnd(NAME_BYTES, "\0"),
    octal(mode, 8),
    octal(0, 8),
    octal(0, 8),
    octal(size, 12),
    octal(date, 12),
    " ".repeat(8),
    type,
    "\0".repeat(NAME_BYTES),
    "ustar\0",
    "00",
  ];
  const block = Buffer.alloc(BLOCK_BYTES);
  block.write(fields.join(""), "utf8");
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, CHECKSUM_OFFSET);
  return block;
}

function parents(names) {
  const found = new Set();
  for (const name of names) {
    for (let dir = dirname(name); dir !== "."; dir = dirname(dir)) found.add(dir);
  }
  return [...found];
}

export function tarball(root, names, date) {
  const directories = parents(names).map((name) => ({ name: `${name}/`, kind: DIRECTORY, data: Buffer.alloc(0) }));
  const files = names.map((name) => ({ name, kind: FILE, data: readFileSync(join(root, name)) }));
  const blocks = [];
  for (const { name, kind, data } of [...directories, ...files].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    blocks.push(header(name, kind, data.length, date), data, Buffer.alloc(-data.length & (BLOCK_BYTES - 1)));
  }
  blocks.push(Buffer.alloc(2 * BLOCK_BYTES));
  return zstdCompressSync(Buffer.concat(blocks), {
    params: { [constants.ZSTD_c_compressionLevel]: ZSTD_LEVEL, [constants.ZSTD_c_checksumFlag]: 1 },
  });
}
