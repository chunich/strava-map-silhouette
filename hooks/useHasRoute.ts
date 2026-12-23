"use client";

import { useEffect, useState } from "react";
import { svgHasVisibleRoute } from "@/lib/svg-route";

// Module-level cache so every tile/card for the same filename only fetches
// and parses the SVG once per session, no matter how many components mount.
const routeCache = new Map<string, boolean>();
const pendingFetches = new Map<string, Promise<boolean>>();

async function fetchHasRoute(filename: string): Promise<boolean> {
  try {
    const response = await fetch(`/api/images/${encodeURIComponent(filename)}`);
    if (!response.ok) return true; // Fail open: don't hide a real route on error.
    const text = await response.text();
    return svgHasVisibleRoute(text);
  } catch {
    return true;
  }
}

/**
 * Returns whether the generated SVG for `filename` contains a visible route
 * line. Defaults to `true` (assume it has a route) until the check resolves,
 * so nothing changes visually for the common case.
 */
export function useHasRoute(filename: string): boolean {
  const [hasRoute, setHasRoute] = useState<boolean>(
    () => routeCache.get(filename) ?? true,
  );

  useEffect(() => {
    const cached = routeCache.get(filename);
    if (cached !== undefined) {
      setHasRoute(cached);
      return;
    }

    let cancelled = false;
    let promise = pendingFetches.get(filename);
    if (!promise) {
      promise = fetchHasRoute(filename);
      pendingFetches.set(filename, promise);
    }

    promise.then((result) => {
      routeCache.set(filename, result);
      pendingFetches.delete(filename);
      if (!cancelled) setHasRoute(result);
    });

    return () => {
      cancelled = true;
    };
  }, [filename]);

  return hasRoute;
}
