import assert from 'node:assert/strict';
import test from 'node:test';
import { withDpi } from './pngDpi';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

test('withDpi adds a pHYs chunk after the header and leaves the rest alone', () => {
  const out = withDpi(PIXEL, 300);
  assert.equal(out.length, PIXEL.length + 21);
  assert.equal(out.toString('ascii', 37, 41), 'pHYs');
  assert.equal(out.readUInt32BE(41), 11811);
  assert.deepEqual(out.subarray(0, 33), PIXEL.subarray(0, 33));
  assert.deepEqual(out.subarray(54), PIXEL.subarray(33));
});
