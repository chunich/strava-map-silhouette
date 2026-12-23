import { getSupabaseClient } from "@/lib/db/supabaseClient";
import config from "@/config";
import type { ImageMetadata } from "@/lib/api-types";
import { normalizeShape, DEFAULT_SAMPLE_COUNT } from "@/src/routeShapeMatcher";

export { isSupabaseConfigured } from "@/lib/db/supabaseClient";

export interface RunRow {
  id: string;
  source_filename: string;
  activity_type: string;
  activity_date: string | null;
  title_label: string | null;
  metrics: Record<string, unknown>;
  svg_storage_path: string | null;
  raw_storage_path: string | null;
}

export interface DistanceTimeSample {
  distanceMiles: number;
  timeSeconds: number;
}

export interface RoutePoint {
  lat: number;
  lng: number;
}

export interface RouteShape {
  x: number;
  y: number;
}

function toImageMetadata(row: RunRow): ImageMetadata {
  return {
    titleLabel: row.title_label ?? undefined,
    metrics: row.metrics as ImageMetadata["metrics"],
  };
}

/**
 * Lists every run's filename + metadata, newest-filename-sort to match the
 * existing filesystem-based listing (alphabetical by filename, which embeds
 * the date as a prefix).
 */
export async function listRuns(): Promise<
  Array<{ filename: string; metadata: ImageMetadata }>
> {
  const client = getSupabaseClient();
  if (!client) {
    return [];
  }

  const { data, error } = await client
    .from("runs")
    .select(
      "source_filename, activity_type, activity_date, title_label, metrics",
    )
    .order("source_filename", { ascending: true });

  if (error) {
    throw new Error(`Failed to list runs from Supabase: ${error.message}`);
  }

  return (data ?? []).map((row) => ({
    filename: row.source_filename,
    metadata: toImageMetadata(row as RunRow),
  }));
}

/**
 * Looks up a single run's filename/date/title directly, independent of
 * whether it has a run_shapes or run_points row yet. Used as a fallback so
 * callers (e.g. similar-routes) can still identify "this" run even when its
 * shape hasn't been backfilled.
 */
export async function getRunSummary(filename: string): Promise<{
  filename: string;
  titleLabel: string | null;
  activityDate: string | null;
} | null> {
  const client = getSupabaseClient();
  if (!client) {
    return null;
  }

  const { data, error } = await client
    .from("runs")
    .select("source_filename, activity_date, title_label")
    .eq("source_filename", filename)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to look up run: ${error.message}`);
  }
  if (!data) {
    return null;
  }

  return {
    filename: data.source_filename as string,
    titleLabel: (data.title_label as string | null) ?? null,
    activityDate: (data.activity_date as string | null) ?? null,
  };
}

export async function getRunMetadata(
  filename: string,
): Promise<ImageMetadata | null> {
  const client = getSupabaseClient();
  if (!client) {
    return null;
  }

  const { data, error } = await client
    .from("runs")
    .select(
      "source_filename, activity_type, activity_date, title_label, metrics",
    )
    .eq("source_filename", filename)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load run metadata: ${error.message}`);
  }

  return data ? toImageMetadata(data as RunRow) : null;
}

export async function getRunSamples(
  filename: string,
): Promise<DistanceTimeSample[] | null> {
  const client = getSupabaseClient();
  if (!client) {
    return null;
  }

  const { data: run, error: runError } = await client
    .from("runs")
    .select("id")
    .eq("source_filename", filename)
    .maybeSingle();

  if (runError) {
    throw new Error(`Failed to look up run: ${runError.message}`);
  }
  if (!run) {
    return null;
  }

  const { data, error } = await client
    .from("run_samples")
    .select("distance_time_samples")
    .eq("run_id", run.id)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load run samples: ${error.message}`);
  }

  return data ? (data.distance_time_samples as DistanceTimeSample[]) : null;
}

export async function getRunPoints(
  filename: string,
): Promise<RoutePoint[] | null> {
  const client = getSupabaseClient();
  if (!client) {
    return null;
  }

  const { data: run, error: runError } = await client
    .from("runs")
    .select("id")
    .eq("source_filename", filename)
    .maybeSingle();

  if (runError) {
    throw new Error(`Failed to look up run: ${runError.message}`);
  }
  if (!run) {
    return null;
  }

  const { data, error } = await client
    .from("run_points")
    .select("points")
    .eq("run_id", run.id)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load run points: ${error.message}`);
  }

  return data ? (data.points as RoutePoint[]) : null;
}

export interface RunPointsRow {
  filename: string;
  titleLabel: string | null;
  activityDate: string | null;
  points: RoutePoint[];
}

/**
 * Lists every run's route polyline alongside its filename/date/title, for
 * route-shape similarity comparisons. Runs with no stored points are
 * omitted.
 */
export async function listRunsWithPoints(): Promise<RunPointsRow[]> {
  const client = getSupabaseClient();
  if (!client) {
    return [];
  }

  const { data: runs, error: runsError } = await client
    .from("runs")
    .select("id, source_filename, activity_date, title_label");
  if (runsError) {
    throw new Error(`Failed to list runs: ${runsError.message}`);
  }

  const { data: pointRows, error: pointsError } = await client
    .from("run_points")
    .select("run_id, points");
  if (pointsError) {
    throw new Error(`Failed to load run_points: ${pointsError.message}`);
  }

  const pointsByRunId = new Map<string, RoutePoint[]>(
    (pointRows ?? []).map((row) => [
      row.run_id as string,
      row.points as RoutePoint[],
    ]),
  );

  return (runs ?? [])
    .map((run) => ({
      filename: run.source_filename as string,
      titleLabel: (run.title_label as string | null) ?? null,
      activityDate: (run.activity_date as string | null) ?? null,
      points: pointsByRunId.get(run.id as string) ?? [],
    }))
    .filter((row) => row.points.length >= 2);
}

export async function getRunShape(
  filename: string,
): Promise<RouteShape[] | null> {
  const client = getSupabaseClient();
  if (!client) {
    return null;
  }

  const { data: run, error: runError } = await client
    .from("runs")
    .select("id")
    .eq("source_filename", filename)
    .maybeSingle();

  if (runError) {
    throw new Error(`Failed to look up run: ${runError.message}`);
  }
  if (!run) {
    return null;
  }

  const { data, error } = await client
    .from("run_shapes")
    .select("shape")
    .eq("run_id", run.id)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load run shape: ${error.message}`);
  }

  return data ? (data.shape as RouteShape[]) : null;
}

export interface RunShapeRow {
  filename: string;
  titleLabel: string | null;
  activityDate: string | null;
  shape: RouteShape[];
}

/**
 * Lists every run's precomputed, fixed-length route shape alongside its
 * filename/date/title, for route-shape similarity comparisons. This reads a
 * small, fixed-size payload per run (see run_shapes in supabase/schema.sql)
 * instead of each run's full-resolution run_points polyline. Runs with no
 * stored shape (not yet backfilled) are omitted.
 */
export async function listRunShapes(): Promise<RunShapeRow[]> {
  const client = getSupabaseClient();
  if (!client) {
    return [];
  }

  const { data: runs, error: runsError } = await client
    .from("runs")
    .select("id, source_filename, activity_date, title_label");
  if (runsError) {
    throw new Error(`Failed to list runs: ${runsError.message}`);
  }

  const { data: shapeRows, error: shapesError } = await client
    .from("run_shapes")
    .select("run_id, shape");
  if (shapesError) {
    throw new Error(`Failed to load run_shapes: ${shapesError.message}`);
  }

  const shapesByRunId = new Map<string, RouteShape[]>(
    (shapeRows ?? []).map((row) => [
      row.run_id as string,
      row.shape as RouteShape[],
    ]),
  );

  return (runs ?? [])
    .map((run) => ({
      filename: run.source_filename as string,
      titleLabel: (run.title_label as string | null) ?? null,
      activityDate: (run.activity_date as string | null) ?? null,
      shape: shapesByRunId.get(run.id as string) ?? [],
    }))
    .filter((row) => row.shape.length >= 2);
}

export interface RunSvgResult {
  buffer: Buffer;
  updatedAt: string | null;
}

export async function getRunSvg(
  filename: string,
): Promise<RunSvgResult | null> {
  const client = getSupabaseClient();
  if (!client) {
    return null;
  }

  const { data: run, error: runError } = await client
    .from("runs")
    .select("svg_storage_path, updated_at")
    .eq("source_filename", filename)
    .maybeSingle();

  if (runError) {
    throw new Error(`Failed to look up run: ${runError.message}`);
  }
  if (!run?.svg_storage_path) {
    return null;
  }

  const { data, error } = await client.storage
    .from(config.supabase.buckets.runSvgs)
    .download(run.svg_storage_path);

  if (error) {
    throw new Error(`Failed to download SVG from storage: ${error.message}`);
  }

  return {
    buffer: Buffer.from(await data.arrayBuffer()),
    updatedAt: run.updated_at ?? null,
  };
}

export interface UpsertRunInput {
  filename: string;
  activityType: string;
  activityDate: string | null;
  titleLabel: string;
  metrics: Record<string, unknown>;
  svgContent: string;
  rawFileContent: Buffer;
  rawFileExt: string;
  distanceTimeSamples: DistanceTimeSample[];
  points: RoutePoint[];
}

/**
 * Uploads the SVG + raw source file to Storage and upserts the run's
 * metadata, samples, and polyline rows. No-ops (returns false) when
 * Supabase isn't configured, so callers can keep writing local files as the
 * source of truth until a project is set up.
 */
export async function upsertRun(input: UpsertRunInput): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) {
    return false;
  }

  const svgStoragePath = input.filename;
  const rawStoragePath = input.filename.replace(/\.svg$/i, input.rawFileExt);

  const { error: svgUploadError } = await client.storage
    .from(config.supabase.buckets.runSvgs)
    .upload(svgStoragePath, Buffer.from(input.svgContent, "utf-8"), {
      contentType: "image/svg+xml",
      upsert: true,
    });
  if (svgUploadError) {
    throw new Error(`Failed to upload SVG: ${svgUploadError.message}`);
  }

  const { error: rawUploadError } = await client.storage
    .from(config.supabase.buckets.rawActivities)
    .upload(rawStoragePath, input.rawFileContent, { upsert: true });
  if (rawUploadError) {
    throw new Error(`Failed to upload raw file: ${rawUploadError.message}`);
  }

  const { data: runRow, error: upsertError } = await client
    .from("runs")
    .upsert(
      {
        source_filename: input.filename,
        activity_type: input.activityType,
        activity_date: input.activityDate,
        title_label: input.titleLabel,
        metrics: input.metrics,
        svg_storage_path: svgStoragePath,
        raw_storage_path: rawStoragePath,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "source_filename" },
    )
    .select("id")
    .single();

  if (upsertError) {
    throw new Error(`Failed to upsert run row: ${upsertError.message}`);
  }

  const runId = runRow.id as string;

  if (input.distanceTimeSamples.length) {
    const { error: samplesError } = await client.from("run_samples").upsert(
      {
        run_id: runId,
        distance_time_samples: input.distanceTimeSamples,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "run_id" },
    );
    if (samplesError) {
      throw new Error(`Failed to upsert samples: ${samplesError.message}`);
    }
  }

  if (input.points.length) {
    const { error: pointsError } = await client.from("run_points").upsert(
      {
        run_id: runId,
        points: input.points,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "run_id" },
    );
    if (pointsError) {
      throw new Error(`Failed to upsert points: ${pointsError.message}`);
    }

    const shape = normalizeShape(input.points, DEFAULT_SAMPLE_COUNT);
    if (shape) {
      const { error: shapeError } = await client.from("run_shapes").upsert(
        {
          run_id: runId,
          shape,
          sample_count: DEFAULT_SAMPLE_COUNT,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "run_id" },
      );
      if (shapeError) {
        throw new Error(`Failed to upsert shape: ${shapeError.message}`);
      }
    }
  }

  return true;
}
