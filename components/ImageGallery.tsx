"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import type { ImageListItem } from "@/lib/api-types";
import { useHasRoute } from "@/hooks/useHasRoute";
import TreadmillIcon from "@/components/TreadmillIcon";

type ImageGalleryProps = {
  images: ImageListItem[];
  activeYear: "ALL" | number;
  activeMonth: "ALL" | number;
  hideFilenames: boolean;
  showImageOverlay: boolean;
  imageColumns: number;
  sortDirection?: "asc" | "desc";
  isLoading?: boolean;
  error?: string | null;
};

function getDistanceCategory(metadata?: {
  titleLabel?: string;
}): number | null {
  const distanceMiles = metadata?.titleLabel
    ? Number.parseFloat(metadata.titleLabel)
    : Number.NaN;

  if (Number.isNaN(distanceMiles)) return null;
  if (distanceMiles >= 26.2) return 4;
  if (distanceMiles >= 13.1) return 3;
  if (distanceMiles >= 6.2) return 2;
  if (distanceMiles >= 3.1) return 1;
  return 0;
}

function getDatePartsFromFilename(
  filename: string,
): { year: number; month: number } | null {
  const match = filename.match(/^(\d{4})-(\d{2})-(\d{2})_/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || month < 1 || month > 12) return null;

  return { year, month };
}

function formatSeconds(value: number): string {
  const total = Math.max(0, Math.round(value));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}'${String(seconds).padStart(2, "0")}"`;
}

export default function ImageGallery({
  images,
  activeYear,
  activeMonth,
  hideFilenames,
  showImageOverlay,
  imageColumns,
  sortDirection = "asc",
  isLoading = false,
  error = null,
}: ImageGalleryProps) {
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevRects = useRef<Map<string, DOMRect>>(new Map());
  const hoveredCategoryRef = useRef<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Filter images based on selected year/month, then sort by date.
  const filteredImages = useMemo(() => {
    const scopedImages = images.filter((image) => {
      if (activeYear === "ALL") return true;

      const parts = getDatePartsFromFilename(image.filename);
      if (!parts) return false;

      if (activeMonth === "ALL") {
        return parts.year === activeYear;
      }

      return parts.year === activeYear && parts.month === activeMonth;
    });

    return [...scopedImages].sort((a, b) =>
      sortDirection === "asc"
        ? a.filename.localeCompare(b.filename)
        : b.filename.localeCompare(a.filename),
    );
  }, [images, activeYear, activeMonth, sortDirection]);

  useLayoutEffect(() => {
    const nextRects = new Map<string, DOMRect>();
    for (const [filename, element] of cardRefs.current) {
      nextRects.set(filename, element.getBoundingClientRect());
    }

    // Animate from previous layout position to current (FLIP)
    for (const [filename, element] of cardRefs.current) {
      const previous = prevRects.current.get(filename);
      const next = nextRects.get(filename);
      if (!previous || !next) continue;

      const deltaX = previous.left - next.left;
      const deltaY = previous.top - next.top;

      if (Math.abs(deltaX) < 0.5 && Math.abs(deltaY) < 0.5) continue;

      element.animate(
        [
          { transform: `translate(${deltaX}px, ${deltaY}px)` },
          { transform: "translate(0, 0)" },
        ],
        {
          duration: 220,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        },
      );
    }

    prevRects.current = nextRects;
  }, [filteredImages, imageColumns, hideFilenames, showImageOverlay]);

  if (isLoading) {
    return <p className="empty-state loading-pulse">Loading images...</p>;
  }

  if (error) {
    return <p className="empty-state section-error">{error}</p>;
  }

  if (filteredImages.length === 0) {
    return (
      <p className="empty-state">
        No images generated yet. Use GPX/TCX/FIT or Strava to generate.
      </p>
    );
  }

  return (
    <div
      ref={gridRef}
      className="image-grid"
      style={
        {
          gridTemplateColumns: `repeat(${imageColumns}, minmax(0, 1fr))`,
          "--cols": imageColumns,
        } as React.CSSProperties
      }
    >
      {filteredImages.map(({ filename, metadata }) => (
        <ImageGalleryCard
          key={filename}
          filename={filename}
          metadata={metadata}
          category={getDistanceCategory(metadata)}
          showImageOverlay={showImageOverlay}
          imageColumns={imageColumns}
          hideFilenames={hideFilenames}
          registerCardRef={(element) => {
            if (element) {
              cardRefs.current.set(filename, element);
            } else {
              cardRefs.current.delete(filename);
            }
          }}
          onHoverCategory={(category) => {
            hoveredCategoryRef.current = category;
            updateCardStyles();
          }}
        />
      ))}
    </div>
  );

  function updateCardStyles() {
    const hovered = hoveredCategoryRef.current;
    if (!gridRef.current) return;

    const cards = gridRef.current.querySelectorAll(".image-card");
    cards.forEach((card) => {
      const dataCategory = card.getAttribute("data-category");
      const category = dataCategory ? Number.parseInt(dataCategory, 10) : null;

      card.classList.toggle(
        "is-category-match",
        hovered !== null && category === hovered,
      );
      card.classList.toggle("is-dim", hovered !== null && category !== hovered);
    });
  }
}

function ImageGalleryCard({
  filename,
  metadata,
  category,
  showImageOverlay,
  imageColumns,
  hideFilenames,
  registerCardRef,
  onHoverCategory,
}: {
  filename: string;
  metadata?: ImageListItem["metadata"];
  category: number | null;
  showImageOverlay: boolean;
  imageColumns: number;
  hideFilenames: boolean;
  registerCardRef: (element: HTMLDivElement | null) => void;
  onHoverCategory: (category: number | null) => void;
}) {
  const hasRoute = useHasRoute(filename);

  return (
    <div
      data-category={category}
      ref={registerCardRef}
      className="image-card"
      onMouseEnter={() => onHoverCategory(category)}
      onMouseLeave={() => onHoverCategory(null)}
    >
      <div
        className="image-thumb"
        onFocus={() => onHoverCategory(category)}
        onBlur={() => onHoverCategory(null)}
      >
        {hasRoute ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={`/api/images/${encodeURIComponent(filename)}`}
            alt={filename}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.opacity = "0.3";
              (e.currentTarget as HTMLImageElement).alt =
                `Failed to load: ${filename}`;
            }}
          />
        ) : (
          <div className="image-no-route" title="Indoor / treadmill run">
            <TreadmillIcon className="treadmill-icon" />
          </div>
        )}
        {showImageOverlay && metadata?.titleLabel && (
          <div className="image-overlay-title">
            <span className="overlay-label">
              {metadata.titleLabel}
              <span className="overlay-label-unit"> mi</span>
            </span>
            {imageColumns <= 7 &&
              metadata.metrics &&
              (() => {
                const distMiles = Number.parseFloat(metadata.titleLabel ?? "");
                const actTime = metadata.metrics.activityTime;
                const avgPaceSeconds =
                  Number.isFinite(actTime) &&
                  Number.isFinite(distMiles) &&
                  distMiles > 0
                    ? (actTime as number) / distMiles
                    : null;
                return (
                  <div className="overlay-metrics">
                    {avgPaceSeconds != null && (
                      <span>⏱ {formatSeconds(avgPaceSeconds)}/mi</span>
                    )}
                    {metadata.metrics.avgHeartRate != null && (
                      <span>♥ {metadata.metrics.avgHeartRate} avg</span>
                    )}
                    {metadata.metrics.maxHeartRate != null && (
                      <span>♥ {metadata.metrics.maxHeartRate} max</span>
                    )}
                    {metadata.metrics.bestMileSeconds != null && (
                      <span>
                        🏅 {formatSeconds(metadata.metrics.bestMileSeconds)}{" "}
                        best
                      </span>
                    )}
                  </div>
                );
              })()}
          </div>
        )}
      </div>
      {!hideFilenames ? (
        <div className="filename" title={filename}>
          {filename}
        </div>
      ) : null}
    </div>
  );
}
