import assert from 'node:assert/strict';
import test from 'node:test';
import { UsageError } from './args';
import { parseRenderOptions } from './render';

const parse = (positional: string[], flags: Record<string, string | true> = {}) =>
  parseRenderOptions(positional, new Map(Object.entries(flags)), '/work', {});

test('render options default to everything at 800 px, tripled', () => {
  const options = parse([]);
  assert.deepEqual(
    [options.target, options.pageIndex, options.outDir, options.width, options.scale],
    ['all', undefined, '/work/render', 800, 3]
  );
});

test('render options take a target, a page and sizes', () => {
  const options = parse(['panels'], { page: '2', out: 'x', width: '600', scale: '2' });
  assert.deepEqual(
    [options.target, options.pageIndex, options.outDir, options.width, options.scale],
    ['panels', 2, '/work/x', 600, 2]
  );
});

test('render options reject mistakes', () => {
  assert.throws(() => parse(['covers']), UsageError);
  assert.throws(() => parse([], { page: '-1' }), UsageError);
  assert.throws(() => parse([], { width: 'wide' }), UsageError);
  assert.throws(() => parse([], { out: true }), UsageError);
  assert.throws(() => parse([], { dpi: '300' }), UsageError);
});
