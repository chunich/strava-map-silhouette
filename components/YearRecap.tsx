"use client";

import { useEffect, useMemo, useRef } from "react";
import type { ImageListItem } from "@/lib/api-types";
import { getDatePartsFromFilename } from "@/lib/run-format";
import { usePersistentState } from "@/hooks/usePersistentState";
import { useRoutePolylines } from "@/hooks/useRoutePolylines";
import { polylinesHaveVisibleRoute } from "@/lib/svg-route";
import TreadmillIcon from "@/components/TreadmillIcon";

// How long (in seconds) each route takes to draw itself before looping.
// Tweak this one number to experiment with faster/slower animation speed.
const ROUTE_DRAW_DURATION_SECONDS = 2.5;

// Stagger (in seconds) applied between each run's draw-in start within a
// month, so routes don't all animate in perfect lockstep.
const ROUTE_DRAW_STAGGER_SECONDS = 0.15;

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
      <svg
        className="year-recap-skyline"
        viewBox="60 30 725 210"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M67 233 H82 L90 97 H96 V48 V97 H110 V65 V97 H115 L122 150 L128 160 V175 L134 178 V190 L140 196 V135 H148 L150 128 L154 135 H168 L172 130 L178 135 L184 140 V235 H190 V160 L195 150 L204 143 L213 155 V210 H228 V108 H242 V103 H252 L262 110 V180 L268 160 L272 140 L280 130 L290 135 L298 145 L304 160 V228 H312 Q312 185 345 185 Q378 185 380 228 H383 V145 H411 V163 H397 V228 H420 V100 L428 92 H438 V77 H442 V90 L446 100 V200 H455 V125 H492 V135 H498 V228 H502 V183 H535 V172 L545 168 H560 L568 175 V183 H592 V135 L602 125 L612 122 L632 130 L645 145 V195 H655 V75 H662 V35 H665 V75 L675 78 V38 H678 V60 H682 V78 L690 100 V115 L698 125 V190 H710 V135 L716 125 H728 L733 130 V148 L742 155 V175 L750 180 V210 H757 V233 H780" />
      </svg>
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
  const polylines = useRoutePolylines(image.filename);
  const hasRoute = polylinesHaveVisibleRoute(polylines);
  const titleLabel = image.metadata?.titleLabel;

  return (
    <div className="year-recap-tile">
      {hasRoute ? (
        <svg viewBox="0 0 300 300" className="year-recap-tile-svg">
          {polylines.map((polyline, index) => (
            <AnimatedRoutePolyline
              key={`${image.filename}-${index}`}
              points={polyline.points}
              stroke={polyline.stroke}
              strokeWidth={polyline.strokeWidth}
              opacity={1}
              delay={0}
            />
          ))}
        </svg>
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
        {images.map((image, index) => (
          <MonthOverlayRoutes
            key={image.filename}
            filename={image.filename}
            delayIndex={index}
          />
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

function MonthOverlayRoutes({
  filename,
  delayIndex,
}: {
  filename: string;
  delayIndex: number;
}) {
  const polylines = useRoutePolylines(filename);
  const delay = (delayIndex % 8) * ROUTE_DRAW_STAGGER_SECONDS;

  return (
    <>
      {polylines.map((polyline, index) => (
        <AnimatedRoutePolyline
          key={`${filename}-${index}`}
          points={polyline.points}
          stroke={polyline.stroke}
          delay={delay}
        />
      ))}
    </>
  );
}

function AnimatedRoutePolyline({
  points,
  stroke,
  delay,
  strokeWidth = 3,
  opacity = 0.55,
}: {
  points: string;
  stroke: string;
  delay: number;
  strokeWidth?: number;
  opacity?: number;
}) {
  const ref = useRef<SVGPolylineElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const length = node.getTotalLength();
    node.style.strokeDasharray = `${length}`;
    node.style.setProperty("--route-length", `${length}`);
  }, [points]);

  // Pause the (otherwise continuous) draw-in animation whenever the route
  // scrolls out of view, so only the routes actually on screen keep
  // repainting every frame. This keeps a full year's worth of tiles (or a
  // month's worth of overlaid routes) from all animating at once.
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        node.style.animationPlayState = entry.isIntersecting
          ? "running"
          : "paused";
      },
      { rootMargin: "150px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <polyline
      ref={ref}
      points={points}
      stroke={stroke}
      fill="none"
      strokeWidth={strokeWidth}
      strokeLinejoin="round"
      strokeLinecap="round"
      opacity={opacity}
      className="year-recap-overlay-route"
      style={{
        animationDuration: `${ROUTE_DRAW_DURATION_SECONDS}s`,
        animationDelay: `${delay}s`,
        animationPlayState: "paused",
      }}
    />
  );
}
