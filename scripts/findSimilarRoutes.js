#!/usr/bin/env node
/**
 * POC: find existing runs whose *route shape* most closely matches a given
 * source route, ranked best-to-worst with a 0-100 similarity score.
 * Matching is independent of location, scale, rotation, start point, and
 * traversal direction (see src/routeShapeMatcher.js).
 *
 * Reads precomputed shapes from the Supabase `run_shapes` table (fast,
 * fixed-size payload per run - see scripts/backfillRunShapes.js), falling
 * back to the full-resolution `run_points` table for any run that hasn't
 * been backfilled yet.
 *
 * Usage:
 *   node scripts/findSimilarRoutes.js --run <source_filename_or_stem>
 *   node scripts/findSimilarRoutes.js --file <path/to/activity.gpx|.tcx|.fit>
 *   [--top 10] [--samples 48]
 */
const fs = require("fs").promises;
const path = require("path");
const { createClient } = require("@supabase/supabase-js");
const config = require("../config");
const { parseGPX } = require("../src/gpxParser");
const { parseTCX } = require("../src/tcxParser");
const { parseFIT } = require("../src/fitParser");
const { activityToGeoJSON } = require("../src/geoJsonConverter");
const {
  compareShapes,
  normalizeShape,
  blendWithDistance,
  routeLengthMeters,
} = require("../src/routeShapeMatcher");

const METERS_PER_MILE = 1609.34;

function parseArgs(argv) {
  const args = { top: 10, samples: 48 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--run") args.run = argv[++i];
    else if (arg === "--file") args.file = argv[++i];
    else if (arg === "--top") args.top = parseInt(argv[++i], 10);
    else if (arg === "--samples") args.samples = parseInt(argv[++i], 10);
  }
  return args;
}

function getSupabaseClient() {
  const { url, serviceRoleKey } = config.supabase;
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, { auth: { persistSession: false } });
}

async function fetchAllRunsWithShapes(client) {
  const { data: runs, error: runsError } = await client
    .from("runs")
    .select("id, source_filename, activity_type, activity_date, title_label");
  if (runsError) {
    throw new Error(`Failed to fetch runs: ${runsError.message}`);
  }

  const { data: shapeRows, error: shapesError } = await client
    .from("run_shapes")
    .select("run_id, shape");
  if (shapesError) {
    throw new Error(`Failed to fetch run_shapes: ${shapesError.message}`);
  }

  const shapesByRunId = new Map(
    (shapeRows || []).map((row) => [row.run_id, row.shape]),
  );

  return (runs || []).map((run) => ({
    ...run,
    shape: shapesByRunId.get(run.id) || null,
  }));
}

async function fetchPointsForRunIds(client, runIds) {
  if (runIds.length === 0) return new Map();
  const { data: pointRows, error } = await client
    .from("run_points")
    .select("run_id, points")
    .in("run_id", runIds);
  if (error) {
    throw new Error(`Failed to fetch run_points: ${error.message}`);
  }
  return new Map((pointRows || []).map((row) => [row.run_id, row.points]));
}

async function parsePolylineFromFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const fileContent =
    ext === ".fit"
      ? await fs.readFile(filePath)
      : await fs.readFile(filePath, "utf-8");

  if (ext === ".tcx") {
    const activity = parseTCX(fileContent);
    return (activity.coordinates || []).map(([lng, lat]) => ({ lng, lat }));
  }
  if (ext === ".fit") {
    const activity = await parseFIT(fileContent);
    return (activity.coordinates || []).map(([lng, lat]) => ({ lng, lat }));
  }
  if (ext === ".gpx") {
    const activity = parseGPX(fileContent);
    if (activity.coordinates && activity.coordinates.length) {
      return activity.coordinates.map(([lng, lat]) => ({ lng, lat }));
    }
    const geoJSON = activityToGeoJSON({ gpxContent: fileContent });
    const line = (geoJSON?.features || []).find(
      (f) => f.geometry && f.geometry.type === "LineString",
    );
    return line
      ? line.geometry.coordinates.map(([lng, lat]) => ({ lng, lat }))
      : [];
  }
  throw new Error(`Unsupported file extension: ${ext}`);
}

function findMatchingRun(runs, query) {
  const normalized = query.toLowerCase().replace(/\.svg$/i, "");
  return (
    runs.find(
      (run) =>
        run.source_filename.toLowerCase().replace(/\.svg$/i, "") === normalized,
    ) ||
    runs.find((run) => run.source_filename.toLowerCase().includes(normalized))
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.run && !args.file) {
    console.error(
      "Usage: node scripts/findSimilarRoutes.js --run <filename_or_stem> | --file <path> [--top 10] [--samples 48]",
    );
    process.exit(1);
  }

  const client = getSupabaseClient();
  if (!client) {
    console.error(
      "Supabase is not configured (SUPABASE_URL / SUPABASE_SECRET_KEY missing). " +
        "This POC compares against run_shapes, which requires Supabase.",
    );
    process.exit(1);
  }

  console.log("Fetching runs + precomputed route shapes from Supabase...");
  const runs = await fetchAllRunsWithShapes(client);
  const withShape = runs.filter((r) => r.shape && r.shape.length >= 2);
  console.log(
    `Loaded ${runs.length} run(s), ${withShape.length} with a precomputed shape.`,
  );

  let sourceShape;
  let sourceLabel;
  let sourceMiles = null;
  let excludeRunId = null;

  if (args.file) {
    sourceLabel = `file: ${path.basename(args.file)}`;
    const sourcePoints = await parsePolylineFromFile(args.file);
    sourceShape = normalizeShape(sourcePoints, args.samples);
    sourceMiles = routeLengthMeters(sourcePoints) / METERS_PER_MILE;
  } else {
    const match = findMatchingRun(runs, args.run);
    if (!match) {
      console.error(`No run found matching "${args.run}".`);
      process.exit(1);
    }
    sourceLabel = match.title_label
      ? `${match.source_filename} (${match.title_label})`
      : match.source_filename;
    excludeRunId = match.id;
    sourceShape = match.shape;
    sourceMiles = Number(match.title_label) || null;
    if (!sourceShape) {
      const pointsByRunId = await fetchPointsForRunIds(client, [match.id]);
      const points = pointsByRunId.get(match.id);
      sourceShape = points ? normalizeShape(points, args.samples) : null;
    }
  }

  if (!sourceShape) {
    console.error("Source route has too few points to compare.");
    process.exit(1);
  }

  console.log(`\nSource shape: ${sourceLabel}\n`);

  // Every shape compared below must have the same length. Reuse the
  // source's own sample count (either DEFAULT_SAMPLE_COUNT, from a
  // precomputed run_shapes row, or args.samples if the source was derived
  // on the fly) rather than args.samples directly, so the two always agree.
  const sampleCount = sourceShape.length;

  // Runs missing a precomputed shape (not yet backfilled - see
  // scripts/backfillRunShapes.js) are resampled on the fly from their
  // full-resolution run_points instead, so the POC still covers every run.
  const candidates = runs.filter((r) => r.id !== excludeRunId);
  const missingShapeIds = candidates
    .filter((r) => !r.shape || r.shape.length !== sampleCount)
    .map((r) => r.id);
  const fallbackPointsByRunId = await fetchPointsForRunIds(
    client,
    missingShapeIds,
  );

  const results = [];
  for (const run of candidates) {
    const runShape =
      run.shape && run.shape.length === sampleCount
        ? run.shape
        : (() => {
            const points = fallbackPointsByRunId.get(run.id);
            return points ? normalizeShape(points, sampleCount) : null;
          })();

    const comparison = runShape ? compareShapes(sourceShape, runShape) : null;
    if (!comparison) continue;
    const score = blendWithDistance(
      comparison.score,
      sourceMiles,
      Number(run.title_label) || null,
    );
    results.push({
      filename: run.source_filename,
      title: run.title_label,
      date: run.activity_date,
      score,
      rmse: comparison.rmse,
    });
  }

  results.sort((a, b) => b.score - a.score);

  const top = results.slice(0, args.top);
  console.log(`Top ${top.length} most similar route shapes:\n`);
  top.forEach((r, i) => {
    const label = r.title ? `${r.filename} (${r.title})` : r.filename;
    console.log(
      `${String(i + 1).padStart(2)}. score=${r.score.toFixed(1).padStart(5)}  rmse=${r.rmse.toFixed(4)}  ${r.date || ""}  ${label}`,
    );
  });
}

main().catch((error) => {
  console.error("findSimilarRoutes failed:", error.message);
  process.exit(1);
});
