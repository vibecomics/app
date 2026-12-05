import assert from 'node:assert/strict';
import test from 'node:test';
import { UsageError } from './args';
import { parsePrintOptions } from './print';

const parse = (flags: Record<string, string | true> = {}) =>
  parsePrintOptions([], new Map(Object.entries(flags)), '/work', {});

test('print options default to ./comic.pdf', () => {
  const options = parse();
  assert.deepEqual([options.outFile, options.chrome], ['/work/comic.pdf', undefined]);
});

test('print options take an output file and a Chrome path', () => {
  const options = parse({ out: 'book.pdf', chrome: '/opt/chrome' });
  assert.deepEqual([options.outFile, options.chrome], ['/work/book.pdf', '/opt/chrome']);
});

test('print options fall back to VIBECOMICS_CHROME', () => {
  const options = parsePrintOptions([], new Map(), '/work', { VIBECOMICS_CHROME: '/opt/chrome' });
  assert.equal(options.chrome, '/opt/chrome');
});

test('print options reject mistakes', () => {
  assert.throws(() => parsePrintOptions(['extra'], new Map(), '/work', {}), UsageError);
  assert.throws(() => parse({ width: '600' }), UsageError);
  assert.throws(() => parse({ out: true }), UsageError);
});
