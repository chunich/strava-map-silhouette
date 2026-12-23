import { NextResponse } from "next/server";
import {
  getRunPoints,
  getRunShape,
  getRunSummary,
  isSupabaseConfigured,
  listRunShapes,
  listRunsWithPoints,
  type RoutePoint,
} from "@/lib/db/runsRepository";
import {
  compareRoutes,
  compareShapes,
  normalizeShape,
  blendWithDistance,
  DEFAULT_SAMPLE_COUNT,
} from "@/src/routeShapeMatcher";

const DEFAULT_TOP = 10;
const MAX_TOP = 50;

function parseMiles(titleLabel: string | null): number | null {
  if (!titleLabel) return null;
  const value = Number(titleLabel);
  return Number.isFinite(value) && value > 0 ? value : null;
}

type SimilarRouteMatch = {
  filename: string;
  titleLabel: string | null;
  activityDate: string | null;
  score: number;
  isSource?: boolean;
};

/**
 * GET /api/images/:filename/similar-routes?top=10
 * Ranks every other run by route-shape similarity to the given run
 * (translation/scale/rotation/start-point/direction invariant).
 *
 * Reads precomputed shapes from Supabase's run_shapes table (small,
 * fixed-size payload per run) rather than the full-resolution run_points
 * polylines. Falls back to deriving shapes from run_points on the fly if
 * run_shapes hasn't been backfilled yet (see scripts/backfillRunShapes.js).
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ filename: string }> | { filename: string } },
) {
  let filename = "";

  try {
    ({ filename } = await Promise.resolve(params));

    if (!filename) {
      return NextResponse.json(
        {
          error: "Missing filename",
          message: "Filename route parameter is required",
        },
        { status: 400 },
      );
    }

    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        {
          error: "Not available",
          message:
            "Route-shape matching requires Supabase (run_shapes) to be configured.",
        },
        { status: 501 },
      );
    }

    let sourcePoints: RoutePoint[] | null = null;
    let sourceShape = await getRunShape(filename);
    if (!sourceShape) {
      sourcePoints = await getRunPoints(filename);
      sourceShape = sourcePoints
        ? normalizeShape(sourcePoints, DEFAULT_SAMPLE_COUNT)
        : null;
    }
    if (!sourceShape) {
      return NextResponse.json(
        {
          error: "Not found",
          message: "No route data stored for this run.",
        },
        { status: 404 },
      );
    }

    const { searchParams } = new URL(req.url);
    const requestedTop = Number(searchParams.get("top"));
    const top = Math.min(
      MAX_TOP,
      Math.max(1, Number.isFinite(requestedTop) ? requestedTop : DEFAULT_TOP),
    );

    const shapeCandidates = await listRunShapes();
    let matches: SimilarRouteMatch[];
    let sourceRun: SimilarRouteMatch | null = null;

    if (shapeCandidates.length > 0) {
      const sourceRow = shapeCandidates.find(
        (run) => run.filename === filename,
      );
      if (sourceRow) {
        sourceRun = {
          filename: sourceRow.filename,
          titleLabel: sourceRow.titleLabel,
          activityDate: sourceRow.activityDate,
          score: 100,
          isSource: true,
        };
      }
      const sourceMiles = parseMiles(sourceRow?.titleLabel ?? null);

      matches = shapeCandidates
        .filter((run) => run.filename !== filename)
        .map((run) => {
          const comparison = compareShapes(sourceShape, run.shape);
          return comparison
            ? {
                filename: run.filename,
                titleLabel: run.titleLabel,
                activityDate: run.activityDate,
                score: blendWithDistance(
                  comparison.score,
                  sourceMiles,
                  parseMiles(run.titleLabel),
                ),
              }
            : null;
        })
        .filter((row): row is SimilarRouteMatch => row !== null);
    } else {
      // run_shapes hasn't been backfilled yet (e.g. fresh Supabase project)
      // - fall back to the slower, full-resolution run_points comparison so
      // the feature still works, just without the precomputed-shape
      // speedup.
      sourcePoints = sourcePoints ?? (await getRunPoints(filename));
      const pointCandidates = sourcePoints ? await listRunsWithPoints() : [];
      const sourceRow = pointCandidates.find(
        (run) => run.filename === filename,
      );
      if (sourceRow) {
        sourceRun = {
          filename: sourceRow.filename,
          titleLabel: sourceRow.titleLabel,
          activityDate: sourceRow.activityDate,
          score: 100,
          isSource: true,
        };
      }
      const sourceMiles = parseMiles(sourceRow?.titleLabel ?? null);

      matches = pointCandidates
        .filter((run) => run.filename !== filename)
        .map((run) => {
          const comparison = compareRoutes(
            sourcePoints as RoutePoint[],
            run.points,
          );
          return comparison
            ? {
                filename: run.filename,
                titleLabel: run.titleLabel,
                activityDate: run.activityDate,
                score: blendWithDistance(
                  comparison.score,
                  sourceMiles,
                  parseMiles(run.titleLabel),
                ),
              }
            : null;
        })
        .filter((row): row is SimilarRouteMatch => row !== null);
    }

    // If this run hasn't been backfilled into run_shapes/run_points yet (or
    // its filename otherwise didn't turn up in either candidate list), we
    // can still identify "this" run directly instead of silently dropping
    // the "THIS" entry from the results.
    if (!sourceRun) {
      const summary = await getRunSummary(filename);
      if (summary) {
        sourceRun = {
          filename: summary.filename,
          titleLabel: summary.titleLabel,
          activityDate: summary.activityDate,
          score: 100,
          isSource: true,
        };
      }
    }

    matches.sort((a, b) => b.score - a.score);

    const ranked = sourceRun
      ? [sourceRun, ...matches.slice(0, top)]
      : matches.slice(0, top);

    return NextResponse.json({ matches: ranked });
  } catch (error) {
    console.error(
      `[GET /api/images/${filename || "unknown"}/similar-routes] Error:`,
      error,
    );

    return NextResponse.json(
      {
        error: "Failed to find similar routes",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}
