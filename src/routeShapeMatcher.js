/**
 * Route shape matching utilities.
 *
 * Compares two GPS polylines ([{ lat, lng }, ...]) purely on *shape*,
 * ignoring absolute location, scale, rotation, start point, and traversal
 * direction. Used by scripts/findSimilarRoutes.js to rank existing runs by
 * similarity to a source route.
 *
 * Approach:
 *  1. Project lat/lng to local planar meters (equirectangular approximation
 *     around each route's own centroid - fine at the scale of a single run).
 *  2. Resample to a fixed number of points by arc length, so routes with
 *     different numbers of GPS samples become directly comparable.
 *  3. Center at the centroid and scale by RMS radius (translation + scale
 *     invariance).
 *  4. Search over cyclic start-point shifts and both traversal directions;
 *     for each candidate alignment, compute the optimal rotation in closed
 *     form (2D orthogonal Procrustes) and the resulting RMSE. The best
 *     (lowest) RMSE found is the similarity measure.
 */

const EARTH_RADIUS_M = 6371000;

// Number of arc-length-resampled points used to represent a normalized route
// shape. Shared by ingest-time precomputation (src/supabaseSync.js) and
// on-the-fly comparisons so stored shapes are always comparable.
const DEFAULT_SAMPLE_COUNT = 48;

function toLocalXY(points) {
  if (!points.length) return [];
  const lat0 = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
  const lng0 = points.reduce((sum, p) => sum + p.lng, 0) / points.length;
  const cosLat0 = Math.cos((lat0 * Math.PI) / 180);

  return points.map((p) => ({
    x: (((p.lng - lng0) * Math.PI) / 180) * EARTH_RADIUS_M * cosLat0,
    y: (((p.lat - lat0) * Math.PI) / 180) * EARTH_RADIUS_M,
  }));
}

function dedupeConsecutive(points) {
  const result = [];
  for (const p of points) {
    const last = result[result.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) {
      result.push(p);
    }
  }
  return result;
}

function resampleByArcLength(xyPoints, sampleCount) {
  const pts = dedupeConsecutive(xyPoints);
  if (pts.length < 2) return null;

  const cumulative = [0];
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    cumulative.push(cumulative[i - 1] + Math.hypot(dx, dy));
  }
  const totalLength = cumulative[cumulative.length - 1];
  if (totalLength <= 0) return null;

  const samples = [];
  for (let s = 0; s < sampleCount; s++) {
    const target = (totalLength * s) / (sampleCount - 1);
    let lo = 0;
    let hi = cumulative.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] < target) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const idx = Math.max(1, lo);
    const segStart = cumulative[idx - 1];
    const segEnd = cumulative[idx];
    const t = segEnd > segStart ? (target - segStart) / (segEnd - segStart) : 0;
    const a = pts[idx - 1];
    const b = pts[idx];
    samples.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }
  return samples;
}

/**
 * Converts a raw [{ lat, lng }] polyline into a normalized, fixed-length
 * shape ({ x, y }[]) suitable for comparison. Returns null if the route has
 * too few distinct points to form a shape.
 */
function normalizeShape(points, sampleCount = DEFAULT_SAMPLE_COUNT) {
  const xy = toLocalXY(points);
  const resampled = resampleByArcLength(xy, sampleCount);
  if (!resampled) return null;

  const cx = resampled.reduce((s, p) => s + p.x, 0) / resampled.length;
  const cy = resampled.reduce((s, p) => s + p.y, 0) / resampled.length;
  const centered = resampled.map((p) => ({ x: p.x - cx, y: p.y - cy }));

  const rms = Math.sqrt(
    centered.reduce((s, p) => s + p.x * p.x + p.y * p.y, 0) / centered.length,
  );
  if (rms <= 0) return null;

  return centered.map((p) => ({ x: p.x / rms, y: p.y / rms }));
}

function reverseShape(shape) {
  return [...shape].reverse();
}

function shiftShape(shape, offset) {
  const n = shape.length;
  const shifted = new Array(n);
  for (let i = 0; i < n; i++) {
    shifted[i] = shape[(i + offset) % n];
  }
  return shifted;
}

/**
 * RMSE between shape `a` and shape `b` after applying the optimal rotation
 * (closed-form 2D orthogonal Procrustes) that best aligns `b` onto `a`.
 * Both shapes must be the same length and already centered/scaled.
 */
function alignedRmse(a, b) {
  let num = 0;
  let den = 0;
  for (let i = 0; i < a.length; i++) {
    num += a[i].x * b[i].y - a[i].y * b[i].x;
    den += a[i].x * b[i].x + a[i].y * b[i].y;
  }
  const theta = Math.atan2(num, den);
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  let sumSq = 0;
  for (let i = 0; i < a.length; i++) {
    const rx = b[i].x * cos - b[i].y * sin;
    const ry = b[i].x * sin + b[i].y * cos;
    const dx = a[i].x - rx;
    const dy = a[i].y - ry;
    sumSq += dx * dx + dy * dy;
  }
  return Math.sqrt(sumSq / a.length);
}

/**
 * Finds the best RMSE between two equal-length normalized shapes, searching
 * over all cyclic start-point shifts and both traversal directions of `b`.
 */
function bestRmse(shapeA, shapeB) {
  const n = shapeA.length;
  let best = Infinity;
  for (const base of [shapeB, reverseShape(shapeB)]) {
    for (let shift = 0; shift < n; shift++) {
      const rmse = alignedRmse(shapeA, shiftShape(base, shift));
      if (rmse < best) best = rmse;
    }
  }
  return best;
}

/** Converts an RMSE (in normalized shape units) to a 0-100 score, higher = more similar. */
function rmseToScore(rmse) {
  return Math.max(0, Math.round((1 / (1 + rmse)) * 1000) / 10);
}

/**
 * Compares two already-normalized, equal-length shapes (as produced by
 * normalizeShape) and returns their similarity. Cheap - no resampling or
 * projection work, just the shift/rotation search - so this is the function
 * to use when shapes have been precomputed and stored (e.g. in the
 * run_shapes table) rather than derived from raw lat/lng on every request.
 */
function compareShapes(shapeA, shapeB) {
  if (!shapeA || !shapeB || shapeA.length !== shapeB.length) return null;
  const rmse = bestRmse(shapeA, shapeB);
  return { rmse, score: rmseToScore(rmse) };
}

/**
 * Compares two raw [{ lat, lng }] polylines and returns their shape
 * similarity, or null if either route has too few usable points.
 */
function compareRoutes(pointsA, pointsB, sampleCount = DEFAULT_SAMPLE_COUNT) {
  const shapeA = normalizeShape(pointsA, sampleCount);
  const shapeB = normalizeShape(pointsB, sampleCount);
  return compareShapes(shapeA, shapeB);
}

module.exports = {
  DEFAULT_SAMPLE_COUNT,
  normalizeShape,
  compareShapes,
  compareRoutes,
  rmseToScore,
};
