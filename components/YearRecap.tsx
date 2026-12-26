"use client";

import { useMemo } from "react";
import type { ImageListItem } from "@/lib/api-types";
import { getDatePartsFromFilename } from "@/lib/run-format";
import { usePersistentState } from "@/hooks/usePersistentState";
import { useHasRoute } from "@/hooks/useHasRoute";
import { useRoutePolylines } from "@/hooks/useRoutePolylines";
import TreadmillIcon from "@/components/TreadmillIcon";

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

type RecapView = "grid" | "overlay";

function isRecapView(value: unknown): value is RecapView {
  return value === "grid" || value === "overlay";
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

type YearRecapProps = {
  images: ImageListItem[];
  year: number;
};

function parseMiles(image: ImageListItem): number | null {
  const raw = image.metadata?.titleLabel;
  if (raw == null) return null;
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatMonthDay(month: number, day: number): string {
  return `${MONTHS[month - 1]} ${day}`;
}

export default function YearRecap({ images, year }: YearRecapProps) {
  const [showMiOverlay, setShowMiOverlay] = usePersistentState(
    "runner-tracker:recapShowMiOverlay",
    true,
    isBoolean,
  );
  const [recapView, setRecapView] = usePersistentState<RecapView>(
    "runner-tracker:recapView",
    "grid",
    isRecapView,
  );

  const yearImages = useMemo(() => {
    return images
      .filter((image) => {
        const parts = getDatePartsFromFilename(image.filename);
        return parts?.year === year;
      })
      .sort((a, b) => a.filename.localeCompare(b.filename));
  }, [images, year]);

  const yearImagesByMonth = useMemo(() => {
    const byMonth: ImageListItem[][] = Array.from({ length: 12 }, () => []);
    for (const image of yearImages) {
      const parts = getDatePartsFromFilename(image.filename);
      if (parts) byMonth[parts.month - 1].push(image);
    }
    return byMonth;
  }, [yearImages]);

  const stats = useMemo(() => {
    let totalMiles = 0;
    let totalSeconds = 0;
    let longestMiles = 0;
    const monthlyMiles = Array.from({ length: 12 }, () => 0);

    for (const image of yearImages) {
      const miles = parseMiles(image) ?? 0;
      totalMiles += miles;
      if (miles > longestMiles) longestMiles = miles;

      const activityTime = image.metadata?.metrics?.activityTime;
      if (Number.isFinite(activityTime)) {
        totalSeconds += Number(activityTime);
      }

      const parts = getDatePartsFromFilename(image.filename);
      if (parts) monthlyMiles[parts.month - 1] += miles;
    }

    return {
      totalMiles,
      totalRuns: yearImages.length,
      totalHours: totalSeconds / 3600,
      longestMiles,
      monthlyMiles,
    };
  }, [yearImages]);

  const firstParts = yearImages.length
    ? getDatePartsFromFilename(yearImages[0].filename)
    : null;
  const lastParts = yearImages.length
    ? getDatePartsFromFilename(yearImages[yearImages.length - 1].filename)
    : null;

  if (yearImages.length === 0) {
    return <div className="year-recap-empty">No runs found for {year}.</div>;
  }

  const maxMonthlyMiles = Math.max(...stats.monthlyMiles, 1);

  return (
    <div className="year-recap">
      <div className="year-recap-header">
        <div>
          <span className="year-recap-eyebrow">Year in Review</span>
          <div className="year-recap-year">{year}</div>
        </div>
        {firstParts && lastParts && (
          <div className="year-recap-range">
            <span className="year-recap-range-label">
              First &ndash; latest run
            </span>
            <strong>
              {formatMonthDay(firstParts.month, firstParts.day)} &ndash;{" "}
              {formatMonthDay(lastParts.month, lastParts.day)}
            </strong>
          </div>
        )}
      </div>

      <div className="year-recap-stats">
        <div className="year-recap-stat">
          <span className="year-recap-stat-label">Total distance (mi)</span>
          <span className="year-recap-stat-value">
            {stats.totalMiles.toLocaleString(undefined, {
              maximumFractionDigits: 0,
            })}
          </span>
        </div>
        <div className="year-recap-stat">
          <span className="year-recap-stat-label">Total run activities</span>
          <span className="year-recap-stat-value">{stats.totalRuns}</span>
        </div>
        <div className="year-recap-stat">
          <span className="year-recap-stat-label">Running time (hours)</span>
          <span className="year-recap-stat-value">
            {stats.totalHours.toLocaleString(undefined, {
              maximumFractionDigits: 0,
            })}
          </span>
        </div>
        <div className="year-recap-stat">
          <span className="year-recap-stat-label">Longest distance (mi)</span>
          <span className="year-recap-stat-value">
            {stats.longestMiles.toFixed(1)}
          </span>
        </div>
      </div>

      <div className="year-recap-grid-controls">
        <div className="run-summary-chip-group">
          <button
            type="button"
            className={`run-summary-chip${recapView === "grid" ? " active" : ""}`}
            onClick={() => setRecapView("grid")}
          >
            Grid
          </button>
          <button
            type="button"
            className={`run-summary-chip${recapView === "overlay" ? " active" : ""}`}
            onClick={() => setRecapView("overlay")}
          >
            By Month
          </button>
        </div>
        {recapView === "grid" && (
          <label className="inline-control">
            <span className="toggle-switch">
              <input
                type="checkbox"
                checked={showMiOverlay}
                onChange={(event) => setShowMiOverlay(event.target.checked)}
              />
              <span className="toggle-switch-track" aria-hidden="true" />
            </span>
            Show mi overlay
          </label>
        )}
      </div>

      {recapView === "grid" ? (
        <div className="year-recap-grid">
          {yearImages.map((image) => (
            <YearRecapTile
              key={image.filename}
              image={image}
              showMiOverlay={showMiOverlay}
            />
          ))}
        </div>
      ) : (
        <div className="year-recap-overlay-grid">
          {yearImagesByMonth.map((monthImages, index) => (
            <MonthOverlayCard
              key={MONTHS[index]}
              label={MONTHS[index]}
              images={monthImages}
              miles={stats.monthlyMiles[index]}
            />
          ))}
        </div>
      )}

      <div className="year-recap-monthly">
        <span className="year-recap-monthly-title">Monthly mileage (mi)</span>
        <div className="year-recap-monthly-bars">
          {stats.monthlyMiles.map((miles, index) => (
            <div key={MONTHS[index]} className="year-recap-month-col">
              <span className="year-recap-month-value">
                {Math.round(miles)}
              </span>
              <div
                className="year-recap-month-bar"
                style={{
                  height: `${Math.max((miles / maxMonthlyMiles) * 100, miles > 0 ? 4 : 0)}%`,
                }}
              />
              <span className="year-recap-month-label">{MONTHS[index]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function YearRecapTile({
  image,
  showMiOverlay,
}: {
  image: ImageListItem;
  showMiOverlay: boolean;
}) {
  const hasRoute = useHasRoute(image.filename);
  const titleLabel = image.metadata?.titleLabel;

  return (
    <div className="year-recap-tile">
      {hasRoute ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={`/api/images/${encodeURIComponent(image.filename)}`}
          alt={image.filename}
        />
      ) : (
        <div className="image-no-route" title="Indoor / treadmill run">
          <TreadmillIcon className="treadmill-icon" />
        </div>
      )}
      {showMiOverlay && titleLabel && (
        <div className="image-overlay-title">
          <span className="overlay-label">
            {titleLabel}
            <span className="overlay-label-unit"> mi</span>
          </span>
        </div>
      )}
    </div>
  );
}

function MonthOverlayCard({
  label,
  images,
  miles,
}: {
  label: string;
  images: ImageListItem[];
  miles: number;
}) {
  return (
    <div className="year-recap-overlay-card">
      <svg viewBox="0 0 300 300" className="year-recap-overlay-svg">
        {images.map((image) => (
          <MonthOverlayRoutes key={image.filename} filename={image.filename} />
        ))}
      </svg>
      <span className="year-recap-overlay-month-label">{label}</span>
      <span className="year-recap-overlay-month-miles">
        {Math.round(miles)} mi &middot; {images.length} run
        {images.length === 1 ? "" : "s"}
      </span>
    </div>
  );
}

function MonthOverlayRoutes({ filename }: { filename: string }) {
  const polylines = useRoutePolylines(filename);

  return (
    <>
      {polylines.map((polyline, index) => (
        <polyline
          key={`${filename}-${index}`}
          points={polyline.points}
          stroke={polyline.stroke}
          fill="none"
          strokeWidth={3}
          strokeLinejoin="round"
          strokeLinecap="round"
          opacity={0.55}
        />
      ))}
    </>
  );
}
