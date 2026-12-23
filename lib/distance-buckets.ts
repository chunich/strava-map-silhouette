// Shared distance-bucket definitions used to color-code runs by distance
// across the app (Trends histogram, Calendar day cells, etc.). Kept in a
// neutral module (not a UI component) so multiple components can import it
// without creating circular dependencies.
export type DistanceBucketDef = {
  label: string;
  range: string;
  color: string;
};

export const DISTANCE_BUCKETS: DistanceBucketDef[] = [
  { label: "< 5K", range: "< 3.1 mi", color: "#e88ac4" },
  { label: "5K - 10K", range: "3.1 - 6.2 mi", color: "#e8a631" },
  { label: "10K - Half", range: "6.2 - 13.1 mi", color: "#3b55ff" },
  { label: "Half - Full", range: "13.1 - 26.2 mi", color: "#9c2abc" },
  { label: "Marathon+", range: ">= 26.2 mi", color: "#29e483" },
];

export function getDistanceBucketIndex(
  distanceMiles: number | null,
): number | null {
  if (distanceMiles == null) return null;
  if (distanceMiles >= 26.2) return 4;
  if (distanceMiles >= 13.1) return 3;
  if (distanceMiles >= 6.2) return 2;
  if (distanceMiles >= 3.1) return 1;
  return 0;
}
