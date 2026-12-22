import { createHash } from "node:crypto";

const ZBASE32 = "ybndrfg8ejkmcpqxot1uwisza345h769";
const CRC24_START = 0xb704ce;
const CRC24_POLYNOMIAL = 0x1864cfb;

function crc24(data) {
  let crc = CRC24_START;
  for (const byte of data) {
    crc ^= byte << 16;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 0x800000 ? (crc << 1) ^ CRC24_POLYNOMIAL : crc << 1;
  }
  return crc & 0xffffff;
}

export function dearmorPublicKey(text) {
  const block = /^-----BEGIN PGP PUBLIC KEY BLOCK-----\n(?:[^\n]+\n)*\n([A-Za-z0-9+/=\n]+)\n=([A-Za-z0-9+/]{4})\n-----END PGP PUBLIC KEY BLOCK-----\n$/.exec(text);
  if (!block) throw new Error("The OpenPGP public key is not a single armored block");
  const key = Buffer.from(block[1], "base64");
  if (crc24(key) !== Buffer.from(block[2], "base64").readUIntBE(0, 3)) throw new Error("The OpenPGP public key fails its checksum");
  return key;
}

export function webKeyDirectoryHash(localPart) {
  const digest = createHash("sha1").update(localPart.toLowerCase()).digest();
  const bits = [...digest].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  return bits.match(/.{5}/g).map((group) => ZBASE32[Number.parseInt(group, 2)]).join("");
}
