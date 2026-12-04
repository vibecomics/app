import assert from 'node:assert/strict';
import { test } from 'node:test';
import { burstPoints, pointerShape, SPEECH_RADIUS } from './bubbleShape';

const box = { x: 0, y: 0, width: 200, height: 100 };

test('a burst has alternating spike tips and notches inside its 100 × 100 box', () => {
  const points = burstPoints();
  assert.equal(points.length % 2, 0);
  for (const { x, y } of points) assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 100);
  const radius = (p: { x: number; y: number }) => Math.hypot(p.x - 50, p.y - 50);
  assert.ok(radius(points[0]) > radius(points[1]));
});

test('a burst pointer starts inside the bounding box, where a plain one starts on it', () => {
  const tip = { x: 100, y: 200 };
  const plain = pointerShape(box, tip)!;
  const burst = pointerShape(box, tip, true)!;
  assert.equal(plain.edge.y, 100);
  assert.ok(burst.edge.y < plain.edge.y);
  assert.ok(burst.length > plain.length);
});

test("a pointer's base stays inside the rounded box, even when aimed at or past a corner", () => {
  const r = SPEECH_RADIUS;
  const insideRounded = (p: { x: number; y: number }) => {
    const nearX = Math.min(Math.max(p.x, r), box.width - r);
    const nearY = Math.min(Math.max(p.y, r), box.height - r);
    return Math.hypot(p.x - nearX, p.y - nearY) < r;
  };
  for (let degrees = 0; degrees < 360; degrees++) {
    const angle = (degrees * Math.PI) / 180;
    const tip = { x: 100 + 250 * Math.cos(angle), y: 50 + 250 * Math.sin(angle) };
    for (const end of pointerShape(box, tip)!.joint) assert.ok(insideRounded(end), `${degrees}°`);
  }
});
