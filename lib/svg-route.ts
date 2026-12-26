// Detects whether a generated route SVG actually contains a visible route
// line, as opposed to a degenerate "dot" or blank output. GPX/TCX/FIT files
// recorded on a treadmill (or any other GPS-less indoor activity) have no
// meaningful coordinates, so the drawn polyline collapses to a single point
// (or fails to render at all) instead of showing a real shape.
export function svgHasVisibleRoute(svgText: string): boolean {
  if (!svgText || svgText.includes("NaN")) return false;

  const pointsMatches = [
    ...svgText.matchAll(/<polyline[^>]*\spoints="([^"]*)"/g),
  ].map((match) => match[1]);

  return pointsListHasVisibleSpan(pointsMatches);
}

function pointsListHasVisibleSpan(pointsList: string[]): boolean {
  if (pointsList.length === 0) return false;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let pointCount = 0;

  for (const points of pointsList) {
    const pairs = points.trim().split(/\s+/).filter(Boolean);
    for (const pair of pairs) {
      const [xStr, yStr] = pair.split(",");
      const x = Number.parseFloat(xStr);
      const y = Number.parseFloat(yStr);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

      pointCount += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  if (pointCount === 0) return false;

  // Below this spread (in SVG user units) the "route" is indistinguishable
  // from a single stationary point, i.e. no real GPS track was recorded.
  const MIN_SPAN = 3;
  const width = maxX - minX;
  const height = maxY - minY;
  return width > MIN_SPAN || height > MIN_SPAN;
}

export type ExtractedPolyline = {
  points: string;
  stroke: string;
  strokeWidth: number;
};

// Pulls out each <polyline> element's points/stroke from a generated route
// SVG so they can be redrawn (e.g. layered together with other runs) without
// re-fetching/re-rendering the original image.
export function extractPolylines(svgText: string): ExtractedPolyline[] {
  if (!svgText) return [];

  const tags = [...svgText.matchAll(/<polyline\b[^>]*\/>/g)].map(
    (match) => match[0],
  );

  const result: ExtractedPolyline[] = [];
  for (const tag of tags) {
    const pointsMatch = tag.match(/\spoints="([^"]*)"/);
    if (!pointsMatch) continue;
    const strokeMatch = tag.match(/\sstroke="([^"]*)"/);
    const strokeWidthMatch = tag.match(/\sstroke-width="([^"]*)"/);
    result.push({
      points: pointsMatch[1],
      stroke: strokeMatch?.[1] ?? "#5b9bd5",
      strokeWidth: Number.parseFloat(strokeWidthMatch?.[1] ?? "10") || 10,
    });
  }

  return result;
}

// Same check as svgHasVisibleRoute, but operating on already-extracted
// polylines so callers that already fetched/parsed them (e.g. for
// animation) don't need to re-fetch the raw SVG text.
export function polylinesHaveVisibleRoute(
  polylines: ExtractedPolyline[],
): boolean {
  return pointsListHasVisibleSpan(polylines.map((polyline) => polyline.points));
}
