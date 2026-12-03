/**
 * Minimal ZIP writer using the "store" method (no compression). It is enough
 * for bundling a batch of converted XML files into a single download without
 * pulling in a third-party dependency.
 */

export interface ZipArchiveEntry {
  name: string;
  data: Uint8Array;
}

const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const END_OF_CENTRAL_DIRECTORY_SIZE = 22;
const UTF8_FLAG = 0x0800;

const CRC_TABLE = createCrcTable();

export function buildZipArchive(entries: ZipArchiveEntry[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const encodedEntries = entries.map((entry) => ({
    data: entry.data,
    name: encoder.encode(entry.name),
  }));

  const localSize = encodedEntries.reduce(
    (size, entry) => size + LOCAL_HEADER_SIZE + entry.name.length + entry.data.length,
    0,
  );
  const centralSize = encodedEntries.reduce(
    (size, entry) => size + CENTRAL_HEADER_SIZE + entry.name.length,
    0,
  );

  const archive = new Uint8Array(localSize + centralSize + END_OF_CENTRAL_DIRECTORY_SIZE);
  const view = new DataView(archive.buffer);
  const dos = toDosDateTime(new Date());

  let offset = 0;
  const localOffsets: number[] = [];

  for (const entry of encodedEntries) {
    localOffsets.push(offset);
    const crc = crc32(entry.data);

    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true); // version needed to extract
    view.setUint16(offset + 6, UTF8_FLAG, true);
    view.setUint16(offset + 8, 0, true); // store
    view.setUint16(offset + 10, dos.time, true);
    view.setUint16(offset + 12, dos.date, true);
    view.setUint32(offset + 14, crc, true);
    view.setUint32(offset + 18, entry.data.length, true);
    view.setUint32(offset + 22, entry.data.length, true);
    view.setUint16(offset + 26, entry.name.length, true);
    view.setUint16(offset + 28, 0, true); // extra field length

    let cursor = offset + LOCAL_HEADER_SIZE;
    archive.set(entry.name, cursor);
    cursor += entry.name.length;
    archive.set(entry.data, cursor);
    offset = cursor + entry.data.length;
  }

  const centralStart = offset;

  for (const [index, entry] of encodedEntries.entries()) {
    const crc = crc32(entry.data);

    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true); // version made by
    view.setUint16(offset + 6, 20, true); // version needed to extract
    view.setUint16(offset + 8, UTF8_FLAG, true);
    view.setUint16(offset + 10, 0, true); // store
    view.setUint16(offset + 12, dos.time, true);
    view.setUint16(offset + 14, dos.date, true);
    view.setUint32(offset + 16, crc, true);
    view.setUint32(offset + 20, entry.data.length, true);
    view.setUint32(offset + 24, entry.data.length, true);
    view.setUint16(offset + 28, entry.name.length, true);
    view.setUint16(offset + 30, 0, true); // extra field length
    view.setUint16(offset + 32, 0, true); // comment length
    view.setUint16(offset + 34, 0, true); // disk number
    view.setUint16(offset + 36, 0, true); // internal attributes
    view.setUint32(offset + 38, 0, true); // external attributes
    view.setUint32(offset + 42, localOffsets[index], true);

    offset += CENTRAL_HEADER_SIZE;
    archive.set(entry.name, offset);
    offset += entry.name.length;
  }

  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true); // disk number
  view.setUint16(offset + 6, 0, true); // central directory disk
  view.setUint16(offset + 8, encodedEntries.length, true);
  view.setUint16(offset + 10, encodedEntries.length, true);
  view.setUint32(offset + 12, centralSize, true);
  view.setUint32(offset + 16, centralStart, true);
  view.setUint16(offset + 20, 0, true); // comment length

  return archive;
}

function createCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let value = n;
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value >>> 0;
  }
  return table;
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date: Date): { time: number; date: number } {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day =
    ((Math.max(date.getFullYear(), 1980) - 1980) << 9) |
    ((date.getMonth() + 1) << 5) |
    date.getDate();
  return { time, date: day };
}
