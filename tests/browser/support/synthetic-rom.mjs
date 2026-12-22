const HEADER_BYTES = 0x200;
const GAME_CODE = "AJRP";
const NO_ARCHIVE = 0xffff;

function crc16(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
  }
  return crc;
}

function u16(...values) {
  const out = Buffer.alloc(values.length * 2);
  values.forEach((value, index) => out.writeUInt16LE(value, index * 2));
  return out;
}

function u32(...values) {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => out.writeUInt32LE(value, index * 4));
  return out;
}

function nitroFile(magic, body) {
  const block = Buffer.concat([Buffer.from("DATA"), u32(8 + body.length), body]);
  const head = [Buffer.from(magic), u16(0xfeff, 0x0100), u32(16 + block.length), u16(16, 1)];
  return Buffer.concat([...head, block]);
}

function sequence() {
  const notes = Array.from({ length: 40 }, (_, index) => [48 + (index % 24), 100, 24, 0x80, 24]).flat();
  return nitroFile("SSEQ", Buffer.concat([u32(28), Buffer.from([0x81, 0, ...notes, 0xff])]));
}

function bank() {
  const patchOffset = 16 + 44 + 4;
  const entry = Buffer.from([2, patchOffset & 0xff, patchOffset >> 8, 0]);
  const patch = Buffer.concat([u16(3, 0), Buffer.from([60, 127, 127, 127, 127, 64])]);
  return nitroFile("SBNK", Buffer.concat([Buffer.alloc(32), u32(1), entry, patch]));
}

function soundInfo() {
  const lists = 40;
  const sequences = Buffer.concat([u32(1, lists + 8), u16(0, 0, 0), Buffer.from([127, 64, 64, 0])]);
  const bankList = lists + sequences.length;
  const banks = Buffer.concat([u32(1, bankList + 8), u16(1, 0, NO_ARCHIVE, NO_ARCHIVE, NO_ARCHIVE, NO_ARCHIVE)]);
  const size = bankList + banks.length;
  const pointers = u32(lists, 0, bankList, 0, 0, 0, 0, 0);
  return Buffer.concat([Buffer.from("INFO"), u32(size), pointers, sequences, banks]);
}

function soundArchive() {
  const info = soundInfo();
  const files = [sequence(), bank()];
  const infoAt = 0x40;
  const fatAt = infoAt + info.length;
  const fatSize = 12 + files.length * 16;
  let at = fatAt + fatSize;
  const entries = files.map((file) => {
    const entry = u32(at, file.length, 0, 0);
    at += file.length;
    return entry;
  });
  const fat = Buffer.concat([Buffer.from("FAT "), u32(fatSize, files.length), ...entries]);
  const blocks = u32(0, 0, infoAt, info.length, fatAt, fatSize, 0, 0);
  const header = Buffer.concat([Buffer.from("SDAT"), u16(0xfeff, 0x0100), u32(at), u16(0x40, 3), blocks, Buffer.alloc(16)]);
  return Buffer.concat([header, info, fat, ...files]);
}

function nameTable(names) {
  const listing = names.map((name) => Buffer.concat([Buffer.from([name.length]), Buffer.from(name)]));
  return Buffer.concat([u32(8), u16(0, 1), ...listing, Buffer.from([0])]);
}

function header(tables) {
  const out = Buffer.alloc(HEADER_BYTES);
  out.write("SYNTHETIC", 0);
  out.write(GAME_CODE, 0x0c);
  out.write("GD", 0x10);
  u32(tables.nameAt, tables.nameSize, tables.allocationAt, tables.allocationSize).copy(out, 0x40);
  u32(tables.total, HEADER_BYTES).copy(out, 0x80);
  u16(crc16(out.subarray(0xc0, 0x15c))).copy(out, 0x15c);
  u16(crc16(out.subarray(0, 0x15e))).copy(out, 0x15e);
  return out;
}

export function syntheticRom({ fillerBytes }) {
  const files = [
    ["sound_data.sdat", soundArchive()],
    ["filler.bin", Buffer.alloc(fillerBytes, 1)],
  ];
  const names = nameTable(files.map(([name]) => name));
  const allocationAt = HEADER_BYTES + names.length;
  const allocationSize = files.length * 8;
  let at = allocationAt + allocationSize;
  const allocation = files.map(([, data]) => {
    const range = u32(at, at + data.length);
    at += data.length;
    return range;
  });
  const tables = { nameAt: HEADER_BYTES, nameSize: names.length, allocationAt, allocationSize, total: at };
  return Buffer.concat([header(tables), names, ...allocation, ...files.map(([, data]) => data)]);
}
