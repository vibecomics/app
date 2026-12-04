/** Records a PNG's print resolution (its pHYs chunk), which PDF and print tools size pages by. */

/** Signature (8 bytes) and the IHDR chunk (25): where the new chunk goes. */
const AFTER_HEADER = 33;
const METERS_PER_INCH = 0.0254;

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A copy of a PNG that has no resolution yet, saying it is `dpi` pixels per inch. */
export function withDpi(png: Buffer, dpi: number): Buffer {
  const perMeter = Math.round(dpi / METERS_PER_INCH);
  const chunk = Buffer.alloc(21);
  chunk.writeUInt32BE(9, 0);
  chunk.write('pHYs', 4, 'ascii');
  chunk.writeUInt32BE(perMeter, 8);
  chunk.writeUInt32BE(perMeter, 12);
  chunk.writeUInt8(1, 16); // the unit is the metre
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 17)), 17);
  return Buffer.concat([png.subarray(0, AFTER_HEADER), chunk, png.subarray(AFTER_HEADER)]);
}
