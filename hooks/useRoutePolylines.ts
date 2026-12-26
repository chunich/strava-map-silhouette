"use client";

import { useEffect, useState } from "react";
import { extractPolylines, type ExtractedPolyline } from "@/lib/svg-route";

// Module-level cache so every overlay tile for the same filename only
// fetches and parses the SVG once per session, no matter how many
// components mount (mirrors hooks/useHasRoute.ts).
const polylineCache = new Map<string, ExtractedPolyline[]>();
const pendingFetches = new Map<string, Promise<ExtractedPolyline[]>>();

async function fetchPolylines(filename: string): Promise<ExtractedPolyline[]> {
  try {
    const response = await fetch(`/api/images/${encodeURIComponent(filename)}`);
    if (!response.ok) return [];
    const text = await response.text();
    return extractPolylines(text);
  } catch {
    return [];
  }
}

/**
 * Returns the extracted polyline(s) (points + stroke color) for a run's
 * generated SVG, so they can be redrawn layered on top of other runs.
 */
export function useRoutePolylines(filename: string): ExtractedPolyline[] {
  const [polylines, setPolylines] = useState<ExtractedPolyline[]>(
    () => polylineCache.get(filename) ?? [],
  );

  useEffect(() => {
    const cached = polylineCache.get(filename);
    if (cached !== undefined) {
      setPolylines(cached);
      return;
    }

    let cancelled = false;
    let promise = pendingFetches.get(filename);
    if (!promise) {
      promise = fetchPolylines(filename);
      pendingFetches.set(filename, promise);
    }

    promise.then((result) => {
      polylineCache.set(filename, result);
      pendingFetches.delete(filename);
      if (!cancelled) setPolylines(result);
    });

    return () => {
      cancelled = true;
    };
  }, [filename]);

  return polylines;
}
