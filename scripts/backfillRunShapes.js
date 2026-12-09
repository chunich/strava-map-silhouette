#!/usr/bin/env node
/**
 * One-time backfill: computes the normalized route shape (see
 * src/routeShapeMatcher.js normalizeShape()) for every run that already has
 * a run_points row but no run_shapes row yet, and upserts it into
 * run_shapes. Run this once after applying the run_shapes table from
 * supabase/schema.sql.
 *
 * New runs synced after this (via processFileActivities.js or
 * backfillToSupabase.js) get their shape computed automatically by
 * src/supabaseSync.js, so this script never needs to run again except to
 * backfill older data.
 *
 * Usage: node scripts/backfillRunShapes.js
 */
const { createClient } = require("@supabase/supabase-js");
const config = require("../config");
const {
  normalizeShape,
  DEFAULT_SAMPLE_COUNT,
} = require("../src/routeShapeMatcher");

function getSupabaseClient() {
  const { url, serviceRoleKey } = config.supabase;
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, { auth: { persistSession: false } });
}

async function main() {
  const client = getSupabaseClient();
  if (!client) {
    console.error(
      "Supabase is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY in .env first.",
    );
    process.exit(1);
  }

  const { data: pointRows, error: pointsError } = await client
    .from("run_points")
    .select("run_id, points");
  if (pointsError) {
    console.error(`Failed to fetch run_points: ${pointsError.message}`);
    process.exit(1);
  }

  const { data: shapeRows, error: shapesError } = await client
    .from("run_shapes")
    .select("run_id");
  if (shapesError) {
    console.error(
      `Failed to fetch run_shapes (has the table been created from supabase/schema.sql?): ${shapesError.message}`,
    );
    process.exit(1);
  }

  const existingShapeRunIds = new Set((shapeRows || []).map((r) => r.run_id));
  const toProcess = (pointRows || []).filter(
    (row) => !existingShapeRunIds.has(row.run_id),
  );

  console.log(
    `Found ${pointRows.length} run(s) with points, ${toProcess.length} missing a shape.`,
  );

  let succeeded = 0;
  let skipped = 0;
  let failed = 0;

  for (const [index, row] of toProcess.entries()) {
    process.stdout.write(
      `[${index + 1}/${toProcess.length}] ${row.run_id}... `,
    );
    try {
      const shape = normalizeShape(row.points, DEFAULT_SAMPLE_COUNT);
      if (!shape) {
        console.log("skipped (too few points)");
        skipped += 1;
        continue;
      }

      const { error } = await client.from("run_shapes").upsert(
        {
          run_id: row.run_id,
          shape,
          sample_count: DEFAULT_SAMPLE_COUNT,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "run_id" },
      );
      if (error) throw new Error(error.message);

      succeeded += 1;
      console.log("done");
    } catch (error) {
      failed += 1;
      console.log(`FAILED: ${error.message}`);
    }
  }

  console.log(
    `\nBackfill complete. Succeeded: ${succeeded}, Skipped: ${skipped}, Failed: ${failed}.`,
  );
}

main().catch((error) => {
  console.error("backfillRunShapes crashed:", error);
  process.exit(1);
});
