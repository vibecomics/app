import { clamp } from '../utils/geometry';
import type { Point } from '../utils/geometry';

interface Box extends Point {
  width: number;
  height: number;
}

interface PointerShape {
  /** Where the pointer leaves the bubble. */
  edge: Point;
  tip: Point;
  /** The two corners of the wedge's base. Both lie inside the bubble's body, so only a triangle shows outside it. */
  joint: [Point, Point];
  /** Unit vector from the bubble's centre toward the tip. */
  direction: Point;
  /** Distance from the edge to the tip. */
  length: number;
}

/** Corner radius of a speech bubble; matches `.bubble`'s border-radius in App.css. */
export const SPEECH_RADIUS = 14;
const BURST_SPIKES = 14;
/** Radii of a shout's burst as shares of half the bubble's size: spike tips, and the notches between them. */
const BURST_OUTER = 0.98;
const BURST_INNER = 0.78;

/** The corners of a shout bubble's burst, in a 100 × 100 box that is stretched to the bubble. */
export function burstPoints(): Point[] {
  return Array.from({ length: BURST_SPIKES * 2 }, (_, i) => {
    const angle = (i * Math.PI) / BURST_SPIKES - Math.PI / 2;
    const radius = 50 * (i % 2 ? BURST_INNER : BURST_OUTER);
    return { x: 50 + radius * Math.cos(angle), y: 50 + radius * Math.sin(angle) };
  });
}

/**
 * The geometry of a bubble's pointer, in pixels: a wedge from the point where
 * the line from the bubble's centre to `tip` crosses its edge (the box's, or
 * for a burst the ellipse through its notches). Null when the tip lies inside
 * the bubble.
 */
export function pointerShape(box: Box, tip: Point, burst = false): PointerShape | null {
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const dx = tip.x - centre.x;
  const dy = tip.y - centre.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return null;

  const direction = { x: dx / distance, y: dy / distance };
  const reach = burst
    ? BURST_INNER / Math.hypot(direction.x / (box.width / 2), direction.y / (box.height / 2))
    : Math.min(
        direction.x ? box.width / 2 / Math.abs(direction.x) : Infinity,
        direction.y ? box.height / 2 / Math.abs(direction.y) : Infinity
      );
  if (reach >= distance) return null;

  const edge = { x: centre.x + direction.x * reach, y: centre.y + direction.y * reach };
  const half = Math.min(16, Math.max(4, Math.min(box.width, box.height) * 0.16));

  return {
    edge,
    tip,
    joint: burst ? burstJoint(box, edge, direction, half) : boxJoint(box, edge, tip, half),
    direction,
    length: distance - reach,
  };
}

/** The ends of a wedge base of half-width `half`, centred on `at`, across the unit vector `along`. */
function baseAcross(at: Point, along: Point, half: number): [Point, Point] {
  return [
    { x: at.x - along.y * half, y: at.y + along.x * half },
    { x: at.x + along.y * half, y: at.y - along.x * half },
  ];
}

/**
 * A rounded box's wedge base: centred far enough in from every side (and so
 * from the rounded corners) that neither end can stick out, and turned to face
 * the tip from there.
 */
function boxJoint(box: Box, edge: Point, tip: Point, half: number): [Point, Point] {
  const inset = Math.max(half, SPEECH_RADIUS) + 2;
  const insetX = Math.min(inset, box.width / 2);
  const insetY = Math.min(inset, box.height / 2);
  const at = {
    x: clamp(edge.x, box.x + insetX, box.x + box.width - insetX),
    y: clamp(edge.y, box.y + insetY, box.y + box.height - insetY),
  };
  const distance = Math.hypot(tip.x - at.x, tip.y - at.y);
  return baseAcross(at, { x: (tip.x - at.x) / distance, y: (tip.y - at.y) / distance }, half);
}

/** A burst's wedge base: stepped in from the edge until both ends are within the notches. */
function burstJoint(box: Box, edge: Point, direction: Point, half: number): [Point, Point] {
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const limit = BURST_INNER * Math.cos(Math.PI / BURST_SPIKES);
  const inside = (p: Point) =>
    Math.hypot((p.x - centre.x) / (box.width / 2), (p.y - centre.y) / (box.height / 2)) <= limit;
  const reach = Math.hypot(edge.x - centre.x, edge.y - centre.y);
  for (let depth = 4; depth < reach; depth += 2) {
    const at = { x: edge.x - direction.x * depth, y: edge.y - direction.y * depth };
    const joint = baseAcross(at, direction, half);
    if (joint.every(inside)) return joint;
  }
  return baseAcross(centre, direction, half);
}
