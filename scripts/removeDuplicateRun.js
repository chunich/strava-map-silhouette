#!/usr/bin/env node
/**
 * One-off: inspect and delete a specific duplicate run row from Supabase by
 * source_filename. Deleting from `runs` cascades to run_samples/run_points/
 * run_shapes (see supabase/schema.sql). Pass --dry-run to only inspect.
 *
 * Usage: node scripts/removeDuplicateRun.js "<source_filename>" [--dry-run]
 */
const { createClient } = require("@supabase/supabase-js");
const config = require("../config");

function getSupabaseClient() {
  const { url, serviceRoleKey } = config.supabase;
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, { auth: { persistSession: false } });
}

async function main() {
  const filename = process.argv[2];
  const dryRun = process.argv.includes("--dry-run");
  if (!filename) {
    console.error(
      'Usage: node scripts/removeDuplicateRun.js "<source_filename>" [--dry-run]',
    );
    process.exit(1);
  }

  const client = getSupabaseClient();
  if (!client) {
    console.error(
      "Supabase is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY in .env first.",
    );
    process.exit(1);
  }

  const { data: row, error: fetchError } = await client
    .from("runs")
    .select(
      "id, source_filename, title_label, svg_storage_path, raw_storage_path",
    )
    .eq("source_filename", filename)
    .maybeSingle();

  if (fetchError) {
    console.error(`Failed to look up run: ${fetchError.message}`);
    process.exit(1);
  }

  if (!row) {
    console.log(`No run row found with source_filename = ${filename}`);
    process.exit(0);
  }

  console.log("Found row:", row);

  if (dryRun) {
    console.log("Dry run: not deleting.");
    return;
  }

  const { error: deleteError } = await client
    .from("runs")
    .delete()
    .eq("id", row.id);

  if (deleteError) {
    console.error(`Failed to delete run: ${deleteError.message}`);
    process.exit(1);
  }

  console.log(`Deleted run row ${row.id} (${row.source_filename}).`);

  if (row.svg_storage_path) {
    const { error } = await client.storage
      .from(config.supabase.buckets.runSvgs)
      .remove([row.svg_storage_path]);
    if (error) {
      console.error(`Failed to delete SVG storage object: ${error.message}`);
    } else {
      console.log(`Deleted SVG storage object: ${row.svg_storage_path}`);
    }
  }

  if (row.raw_storage_path) {
    const { error } = await client.storage
      .from(config.supabase.buckets.rawActivities)
      .remove([row.raw_storage_path]);
    if (error) {
      console.error(`Failed to delete raw storage object: ${error.message}`);
    } else {
      console.log(`Deleted raw storage object: ${row.raw_storage_path}`);
    }
  }
}

main();
