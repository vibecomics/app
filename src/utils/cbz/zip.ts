/**
 * A minimal ZIP writer — a CBZ is just a zip of JPEGs — shared by the Node CBZ generator
 * (src/cli/cbz.ts, which deflates each entry) and the browser's in-app "Export to CBZ"
 * (src/components/exportCbz.ts, which has no synchronous compressor available and stores
 * entries uncompressed instead; a CBZ reader accepts either).
 */
export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Builds a ZIP from `entries`, in order. `deflate`, if given, compresses each entry (stored as
 * method 8, "deflate"); without it, entries are stored uncompressed (method 0, "store").
 */
export function buildZip(
  entries: ZipEntry[],
  deflate?: (data: Uint8Array) => Uint8Array
): Uint8Array {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = new TextEncoder().encode(name);
    const crc = crc32(data);
    const compressed = deflate ? deflate(data) : data;
    const method = deflate ? 8 : 0;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, method, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, compressed.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBuf.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBuf, compressed);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, method, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, compressed.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBuf.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBuf);

    offset += local.byteLength + nameBuf.length + compressed.length;
  }
  const centralBuf = concat(central);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralBuf.byteLength, true);
  end.setUint32(16, offset, true);
  return concat([...chunks, centralBuf, new Uint8Array(end.buffer)]);
}
