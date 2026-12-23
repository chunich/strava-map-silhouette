"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import type { ImageListItem } from "@/lib/api-types";
import ImageGallery from "@/components/ImageGallery";
import RunCalendar, {
  type CalendarDayInfo,
  type CalendarYearOverviewMonth,
} from "@/components/RunCalendar";
import RunDetailModal from "@/components/RunDetailModal";
import TrendsBarChart from "@/components/TrendsBarChart";
import YearRecap from "@/components/YearRecap";
import {
  BEST_EFFORT_COLS,
  type BestEffortSeconds,
  formatDateFromFilename,
  formatHeartRate,
  formatMiles,
  formatMonthDotDay,
  formatPace,
  formatSeconds,
  getDatePartsFromFilename,
} from "@/lib/run-format";
import {
  DISTANCE_BUCKETS,
  getDistanceBucketIndex,
} from "@/lib/distance-buckets";

function parseMiles(image: ImageListItem): number | null {
  const raw = image.metadata?.titleLabel;
  if (raw == null) return null;

  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function isSameValue(a: number | null, b: number | null): boolean {
  if (a == null || b == null) return false;
  return Math.abs(a - b) < 1e-9;
}

type TrendsGranularity = "week" | "month" | "16week" | "year";
type TrendsMetric = "distance" | "time";

const TRENDS_GRANULARITY_OPTIONS: { key: TrendsGranularity; label: string }[] =
  [
    { key: "week", label: "Week" },
    { key: "month", label: "Month" },
    { key: "16week", label: "16-Week" },
    { key: "year", label: "Year" },
  ];

const TRENDS_METRIC_OPTIONS: { key: TrendsMetric; label: string }[] = [
  { key: "distance", label: "Distance" },
  { key: "time", label: "Time" },
];

function getWeekStart(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return d;
}

function weekKey(weekStart: Date): string {
  const year = weekStart.getFullYear();
  const month = String(weekStart.getMonth() + 1).padStart(2, "0");
  const day = String(weekStart.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatWeekLabel(weekStart: Date): string {
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  const startLabel = `${MONTHS[weekStart.getMonth()]} ${weekStart.getDate()}`;
  const endLabel = `${MONTHS[weekEnd.getMonth()]} ${weekEnd.getDate()}`;
  return `${startLabel} - ${endLabel}, ${weekEnd.getFullYear()}`;
}

function formatWeekAxisLabel(weekStart: Date): string {
  const year = String(weekStart.getFullYear()).slice(2);
  return `${MONTHS[weekStart.getMonth()]} ${weekStart.getDate()} '${year}`;
}

export type SummaryView =
  | "home"
  | "calendar"
  | "gallery"
  | "best"
  | "trends"
  | "runs"
  | "recap";

type RunSummaryProps = {
  images: ImageListItem[];
  activeYear: YearTab;
  activeMonth: MonthTab;
  onYearChange: (year: YearTab) => void;
  onMonthChange: (month: MonthTab) => void;
  activeView: SummaryView;
  onViewChange: (view: SummaryView) => void;
  hideFilenames: boolean;
  showImageOverlay: boolean;
  imageColumns: number;
  onToggleFilenames: (checked: boolean) => void;
  onToggleImageOverlay: (checked: boolean) => void;
  onImageColumnsChange: (nextValue: number) => void;
  gallerySortDirection: SortDirection;
  onGallerySortDirectionChange: (direction: SortDirection) => void;
  runsSortDirection: SortDirection;
  onRunsSortDirectionChange: (direction: SortDirection) => void;
  imagesLoading?: boolean;
  imageError?: string | null;
};

export type SortDirection = "asc" | "desc";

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

type YearTab = "ALL" | number;
type MonthTab = "ALL" | number;

type RunPoint = {
  filename: string;
  distanceMiles: number | null;
  activitySeconds: number | null;
  paceSeconds: number | null;
  bestEfforts: BestEffortSeconds;
};

type BadgeRunPoint = {
  year: number | null;
  distanceMiles: number | null;
  paceSeconds: number | null;
  bestEfforts: BestEffortSeconds;
};

const BEST_PACE_DISTANCE_FILTERS: {
  key: keyof BestEffortSeconds;
  label: string;
}[] = [
  { key: "best1MileSeconds", label: "1mi" },
  { key: "best5KSeconds", label: "5K" },
  { key: "best10KSeconds", label: "10K" },
  { key: "bestHalfSeconds", label: "Half" },
];

const BEST_EFFORT_MILES_BY_KEY: Record<keyof BestEffortSeconds, number> =
  Object.fromEntries(
    BEST_EFFORT_COLS.map((col) => [col.key, col.miles]),
  ) as Record<keyof BestEffortSeconds, number>;

function toBestEffortPaceSeconds(
  rawSeconds: number | null,
  metricKey: keyof BestEffortSeconds,
): number | null {
  if (rawSeconds == null) return null;
  const miles = BEST_EFFORT_MILES_BY_KEY[metricKey];
  if (!miles) return null;
  return rawSeconds / miles;
}

type RunListRow = {
  filename: string;
  year: number | null;
  month: number | null;
  day: number | null;
  distanceMiles: number | null;
  activityPaceSeconds: number | null;
  elapsedPaceSeconds: number | null;
  paceSeconds: number | null;
  activitySeconds: number | null;
  elapsedSeconds: number | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  bestEfforts: BestEffortSeconds;
};

type MonthlySummary = {
  year: number;
  month: number;
  runs: number;
  totalMiles: number | null;
  averagePaceSeconds: number | null;
  bestDistanceMiles: number | null;
  bestDistanceFilename: string | null;
  bestDistancePaceSeconds: number | null;
  bestPaceSeconds: number | null;
  bestPaceFilename: string | null;
  bestPaceDistanceMiles: number | null;
  listThumbnailFilename: string | null;
};

type BestEffortColumnWinners = Record<keyof BestEffortSeconds, string | null>;

function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function getFirstWeekdayOfMonth(year: number, month: number): number {
  return new Date(year, month - 1, 1).getDay();
}

export default function RunSummary({
  images,
  activeYear,
  activeMonth,
  onYearChange,
  onMonthChange,
  activeView,
  onViewChange,
  hideFilenames,
  showImageOverlay,
  imageColumns,
  onToggleFilenames,
  onToggleImageOverlay,
  onImageColumnsChange,
  gallerySortDirection,
  onGallerySortDirectionChange,
  runsSortDirection,
  onRunsSortDirectionChange,
  imagesLoading,
  imageError,
}: RunSummaryProps) {
  const activeMonthChipRef = useRef<HTMLButtonElement | null>(null);
  const [selectedRun, setSelectedRun] = useState<{
    filename: string;
    year: number;
    month: number;
  } | null>(null);
  const [bestPaceMetricKey, setBestPaceMetricKey] =
    useState<keyof BestEffortSeconds>("best1MileSeconds");
  const [trendsGranularity, setTrendsGranularity] =
    useState<TrendsGranularity>("week");
  const [trendsMetric, setTrendsMetric] = useState<TrendsMetric>("distance");

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      activeMonthChipRef.current?.scrollIntoView({
        inline: "center",
        block: "nearest",
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [activeYear, activeMonth, imagesLoading]);

  const yearTabs = useMemo(() => {
    const years = new Set<number>();
    for (const image of images) {
      const parts = getDatePartsFromFilename(image.filename);
      if (parts) {
        years.add(parts.year);
      }
    }

    return ["ALL", ...Array.from(years).sort((a, b) => b - a)] as YearTab[];
  }, [images]);

  const yearCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: images.length };

    for (const image of images) {
      const parts = getDatePartsFromFilename(image.filename);
      if (parts) {
        const key = String(parts.year);
        counts[key] = (counts[key] || 0) + 1;
      }
    }

    return counts;
  }, [images]);

  const monthCounts = useMemo(() => {
    const counts = Array.from({ length: 13 }, () => 0);
    if (activeYear === "ALL") return counts;

    for (const image of images) {
      const parts = getDatePartsFromFilename(image.filename);
      if (!parts || parts.year !== activeYear) continue;

      counts[0] += 1;
      counts[parts.month] += 1;
    }

    return counts;
  }, [activeYear, images]);

  const filteredImages = useMemo(() => {
    // LIST view respects both year and month filters.
    if (activeYear === "ALL") return images;

    if (activeMonth === "ALL") {
      return images.filter((image) => {
        const parts = getDatePartsFromFilename(image.filename);
        return parts?.year === activeYear;
      });
    }

    return images.filter((image) => {
      const parts = getDatePartsFromFilename(image.filename);
      return parts?.year === activeYear && parts?.month === activeMonth;
    });
  }, [activeMonth, activeYear, images]);

  const bestScopeImages = useMemo(() => {
    // BEST view is year-scoped only (month filter intentionally ignored).
    if (activeYear === "ALL") return images;

    return images.filter((image) => {
      const parts = getDatePartsFromFilename(image.filename);
      return parts?.year === activeYear;
    });
  }, [activeYear, images]);

  const homeMonthlyStats = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    let previousYear = currentYear;
    let previousMonth = currentMonth - 1;
    if (previousMonth < 1) {
      previousMonth = 12;
      previousYear -= 1;
    }

    function statsFor(year: number, month: number) {
      let runs = 0;
      let totalMiles = 0;
      for (const image of images) {
        const parts = getDatePartsFromFilename(image.filename);
        if (!parts || parts.year !== year || parts.month !== month) continue;
        runs += 1;
        totalMiles += parseMiles(image) ?? 0;
      }
      return { runs, totalMiles };
    }

    return {
      current: statsFor(currentYear, currentMonth),
      previous: statsFor(previousYear, previousMonth),
      currentMonthLabel: MONTHS[currentMonth - 1],
      previousMonthLabel: MONTHS[previousMonth - 1],
    };
  }, [images]);

  const homeYearlyStats = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const previousYear = currentYear - 1;

    function statsFor(year: number) {
      let runs = 0;
      let totalMiles = 0;
      for (const image of images) {
        const parts = getDatePartsFromFilename(image.filename);
        if (!parts || parts.year !== year) continue;
        runs += 1;
        totalMiles += parseMiles(image) ?? 0;
      }
      return { runs, totalMiles };
    }

    return {
      current: statsFor(currentYear),
      previous: statsFor(previousYear),
      currentYearLabel: String(currentYear),
      previousYearLabel: String(previousYear),
    };
  }, [images]);

  const monthlySummaries = useMemo(() => {
    const grouped = new Map<
      string,
      { year: number; month: number; runs: RunPoint[] }
    >();

    for (const image of bestScopeImages) {
      const parts = getDatePartsFromFilename(image.filename);
      if (!parts) continue;

      const distanceMiles = parseMiles(image);
      const activitySeconds = Number.isFinite(
        image.metadata?.metrics?.activityTime,
      )
        ? Number(image.metadata?.metrics?.activityTime)
        : null;
      const derivedPaceSeconds =
        distanceMiles != null && distanceMiles > 0 && activitySeconds != null
          ? activitySeconds / distanceMiles
          : null;
      const bestMileSeconds = Number.isFinite(
        image.metadata?.metrics?.bestMileSeconds,
      )
        ? Number(image.metadata?.metrics?.bestMileSeconds)
        : null;
      const paceSeconds = bestMileSeconds ?? derivedPaceSeconds;
      const key = `${parts.year}-${String(parts.month).padStart(2, "0")}`;

      const m = image.metadata?.metrics;
      const n = (v: number | null | undefined) =>
        Number.isFinite(v) ? Number(v) : null;

      const monthRuns = grouped.get(key) ?? {
        year: parts.year,
        month: parts.month,
        runs: [],
      };

      monthRuns.runs.push({
        filename: image.filename,
        distanceMiles,
        activitySeconds,
        paceSeconds,
        bestEfforts: {
          best1MileSeconds: n(m?.best1MileSeconds),
          best5KSeconds: n(m?.best5KSeconds),
          best10KSeconds: n(m?.best10KSeconds),
          best10MileSeconds: n(m?.best10MileSeconds),
          best20KSeconds: n(m?.best20KSeconds),
          bestHalfSeconds: n(m?.bestHalfSeconds),
          best25KSeconds: n(m?.best25KSeconds),
          best30KSeconds: n(m?.best30KSeconds),
          best35KSeconds: n(m?.best35KSeconds),
          best40KSeconds: n(m?.best40KSeconds),
          bestMarathonSeconds: n(m?.bestMarathonSeconds),
        },
      });

      grouped.set(key, monthRuns);
    }

    const summaries: MonthlySummary[] = [];
    for (const group of grouped.values()) {
      let totalMiles = 0;
      let hasDistance = false;
      let totalPaceMiles = 0;
      let totalPaceSeconds = 0;
      let bestDistanceMiles: number | null = null;
      let bestDistanceFilename: string | null = null;
      let bestDistancePaceSeconds: number | null = null;
      let bestPaceSeconds: number | null = null;
      let bestPaceFilename: string | null = null;
      let bestPaceDistanceMiles: number | null = null;

      for (const run of group.runs) {
        if (run.distanceMiles != null) {
          hasDistance = true;
          totalMiles += run.distanceMiles;

          if (
            bestDistanceMiles == null ||
            run.distanceMiles > bestDistanceMiles
          ) {
            bestDistanceMiles = run.distanceMiles;
            bestDistanceFilename = run.filename;
            bestDistancePaceSeconds = run.paceSeconds;
          }
        }

        if (
          run.activitySeconds != null &&
          run.distanceMiles != null &&
          run.distanceMiles > 0
        ) {
          totalPaceMiles += run.distanceMiles;
          totalPaceSeconds += run.activitySeconds;
        }

        const metricPaceSeconds = toBestEffortPaceSeconds(
          run.bestEfforts[bestPaceMetricKey],
          bestPaceMetricKey,
        );
        if (metricPaceSeconds != null && metricPaceSeconds > 0) {
          if (bestPaceSeconds == null || metricPaceSeconds < bestPaceSeconds) {
            bestPaceSeconds = metricPaceSeconds;
            bestPaceFilename = run.filename;
            bestPaceDistanceMiles = run.distanceMiles;
          }
        }
      }

      const averagePaceSeconds =
        totalPaceMiles > 0 ? totalPaceSeconds / totalPaceMiles : null;

      summaries.push({
        year: group.year,
        month: group.month,
        runs: group.runs.length,
        totalMiles: hasDistance ? totalMiles : null,
        averagePaceSeconds,
        bestDistanceMiles,
        bestDistanceFilename,
        bestDistancePaceSeconds,
        bestPaceSeconds,
        bestPaceFilename,
        bestPaceDistanceMiles,
        listThumbnailFilename:
          bestDistanceFilename ?? group.runs[0]?.filename ?? null,
      });
    }

    return summaries.sort((a, b) => {
      if (a.year !== b.year) return b.year - a.year;
      return b.month - a.month;
    });
  }, [bestScopeImages, bestPaceMetricKey]);

  const allBadgeRuns = useMemo(() => {
    // Badge scope is intentionally independent of UI filters:
    // PB uses global all-activity best, SB uses per-year best.
    const runs: BadgeRunPoint[] = images.map((image) => {
      const parts = getDatePartsFromFilename(image.filename);
      const distanceMiles = parseMiles(image);
      const activitySeconds = Number.isFinite(
        image.metadata?.metrics?.activityTime,
      )
        ? Number(image.metadata?.metrics?.activityTime)
        : null;
      const derivedPaceSeconds =
        distanceMiles != null && distanceMiles > 0 && activitySeconds != null
          ? activitySeconds / distanceMiles
          : null;
      const bestMileSeconds = Number.isFinite(
        image.metadata?.metrics?.bestMileSeconds,
      )
        ? Number(image.metadata?.metrics?.bestMileSeconds)
        : null;

      const m = image.metadata?.metrics;
      const n = (v: number | null | undefined) =>
        Number.isFinite(v) ? Number(v) : null;

      return {
        year: parts?.year ?? null,
        distanceMiles,
        paceSeconds: bestMileSeconds ?? derivedPaceSeconds,
        bestEfforts: {
          best1MileSeconds: n(m?.best1MileSeconds),
          best5KSeconds: n(m?.best5KSeconds),
          best10KSeconds: n(m?.best10KSeconds),
          best10MileSeconds: n(m?.best10MileSeconds),
          best20KSeconds: n(m?.best20KSeconds),
          bestHalfSeconds: n(m?.bestHalfSeconds),
          best25KSeconds: n(m?.best25KSeconds),
          best30KSeconds: n(m?.best30KSeconds),
          best35KSeconds: n(m?.best35KSeconds),
          best40KSeconds: n(m?.best40KSeconds),
          bestMarathonSeconds: n(m?.bestMarathonSeconds),
        },
      };
    });

    return runs;
  }, [images]);

  const listRows = useMemo(() => {
    const rows: RunListRow[] = filteredImages.map((image) => {
      const parts = getDatePartsFromFilename(image.filename);
      const distanceMiles = parseMiles(image);
      const activitySeconds = Number.isFinite(
        image.metadata?.metrics?.activityTime,
      )
        ? Number(image.metadata?.metrics?.activityTime)
        : null;
      const derivedPaceSeconds =
        distanceMiles != null && distanceMiles > 0 && activitySeconds != null
          ? activitySeconds / distanceMiles
          : null;

      const m = image.metadata?.metrics;
      const n = (v: number | null | undefined) =>
        Number.isFinite(v) ? Number(v) : null;
      const elapsedSeconds = n(m?.elapsedTime);
      const elapsedPaceSeconds =
        distanceMiles != null && distanceMiles > 0 && elapsedSeconds != null
          ? elapsedSeconds / distanceMiles
          : null;

      return {
        filename: image.filename,
        year: parts?.year ?? null,
        month: parts?.month ?? null,
        day: parts?.day ?? null,
        distanceMiles,
        activityPaceSeconds: derivedPaceSeconds,
        elapsedPaceSeconds,
        paceSeconds: derivedPaceSeconds,
        activitySeconds,
        elapsedSeconds,
        avgHeartRate: n(m?.avgHeartRate),
        maxHeartRate: n(m?.maxHeartRate),
        bestEfforts: {
          best1MileSeconds: n(m?.best1MileSeconds),
          best5KSeconds: n(m?.best5KSeconds),
          best10KSeconds: n(m?.best10KSeconds),
          best10MileSeconds: n(m?.best10MileSeconds),
          best20KSeconds: n(m?.best20KSeconds),
          bestHalfSeconds: n(m?.bestHalfSeconds),
          best25KSeconds: n(m?.best25KSeconds),
          best30KSeconds: n(m?.best30KSeconds),
          best35KSeconds: n(m?.best35KSeconds),
          best40KSeconds: n(m?.best40KSeconds),
          bestMarathonSeconds: n(m?.bestMarathonSeconds),
        },
      };
    });

    return rows.sort((a, b) =>
      runsSortDirection === "asc"
        ? a.filename.localeCompare(b.filename)
        : b.filename.localeCompare(a.filename),
    );
  }, [filteredImages, runsSortDirection]);

  const calendarDayMap = useMemo(() => {
    const map = new Map<number, CalendarDayInfo>();
    if (typeof activeYear !== "number" || typeof activeMonth !== "number") {
      return map;
    }

    const ascendingRows = [...listRows].sort((a, b) =>
      a.filename.localeCompare(b.filename),
    );

    for (const row of ascendingRows) {
      if (row.day == null) continue;

      const existing = map.get(row.day);
      if (existing) {
        existing.totalMiles += row.distanceMiles ?? 0;
        existing.runCount += 1;
      } else {
        map.set(row.day, {
          totalMiles: row.distanceMiles ?? 0,
          runCount: 1,
          thumbnailFilename: row.filename,
        });
      }
    }

    return map;
  }, [activeYear, activeMonth, listRows]);

  const calendarYearOverview = useMemo<CalendarYearOverviewMonth[]>(() => {
    if (typeof activeYear !== "number" || activeMonth !== "ALL") return [];

    const perMonth: Record<number, Record<number, number>> = {};
    const perMonthMiles: Record<number, Record<number, number>> = {};
    for (const image of images) {
      const parts = getDatePartsFromFilename(image.filename);
      if (!parts || parts.year !== activeYear) continue;

      perMonth[parts.month] = perMonth[parts.month] || {};
      perMonth[parts.month][parts.day] =
        (perMonth[parts.month][parts.day] || 0) + 1;

      perMonthMiles[parts.month] = perMonthMiles[parts.month] || {};
      perMonthMiles[parts.month][parts.day] =
        (perMonthMiles[parts.month][parts.day] || 0) + (parseMiles(image) ?? 0);
    }

    return MONTHS.map((label, index) => {
      const month = index + 1;
      return {
        month,
        label,
        daysInMonth: getDaysInMonth(activeYear, month),
        firstWeekday: getFirstWeekdayOfMonth(activeYear, month),
        dayRunCounts: perMonth[month] || {},
        dayMiles: perMonthMiles[month] || {},
      };
    });
  }, [activeYear, activeMonth, images]);

  const listTotalMiles = useMemo(() => {
    let totalMiles = 0;
    let hasDistance = false;

    for (const row of listRows) {
      if (row.distanceMiles != null) {
        totalMiles += row.distanceMiles;
        hasDistance = true;
      }
    }

    return hasDistance ? totalMiles : null;
  }, [listRows]);

  const listBucketStats = useMemo(() => {
    const counts = new Array(DISTANCE_BUCKETS.length).fill(0);
    let validDistanceRuns = 0;

    for (const row of listRows) {
      const bucketIndex = getDistanceBucketIndex(row.distanceMiles);
      if (bucketIndex == null) continue;
      counts[bucketIndex] += 1;
      validDistanceRuns += 1;
    }

    return DISTANCE_BUCKETS.map((bucket, index) => ({
      ...bucket,
      count: counts[index],
      percent:
        validDistanceRuns > 0
          ? Math.round((counts[index] / validDistanceRuns) * 100)
          : 0,
    }));
  }, [listRows]);

  const bestEffortColumnWinners = useMemo<BestEffortColumnWinners>(() => {
    const winners = Object.fromEntries(
      BEST_EFFORT_COLS.map((col) => [col.key, null]),
    ) as BestEffortColumnWinners;

    for (const { key } of BEST_EFFORT_COLS) {
      let bestValue: number | null = null;
      let bestFilename: string | null = null;

      for (const row of listRows) {
        const value = row.bestEfforts[key];
        if (!Number.isFinite(value) || value == null || value <= 0) continue;

        if (bestValue == null || value < bestValue) {
          bestValue = value;
          bestFilename = row.filename;
        }
      }

      winners[key] = bestFilename;
    }

    return winners;
  }, [listRows]);

  const bestDistanceGlobal = useMemo(() => {
    let value: number | null = null;
    for (const run of allBadgeRuns) {
      if (run.distanceMiles == null) continue;
      if (value == null || run.distanceMiles > value) {
        value = run.distanceMiles;
      }
    }
    return value;
  }, [allBadgeRuns]);

  const bestPaceGlobal = useMemo(() => {
    let value: number | null = null;
    for (const run of allBadgeRuns) {
      const metricPaceSeconds = toBestEffortPaceSeconds(
        run.bestEfforts[bestPaceMetricKey],
        bestPaceMetricKey,
      );
      if (metricPaceSeconds == null) continue;
      if (value == null || metricPaceSeconds < value) {
        value = metricPaceSeconds;
      }
    }
    return value;
  }, [allBadgeRuns, bestPaceMetricKey]);

  const bestDistanceByYear = useMemo(() => {
    const byYear = new Map<number, number>();
    for (const run of allBadgeRuns) {
      if (run.year == null || run.distanceMiles == null) continue;

      const existing = byYear.get(run.year);
      if (existing == null || run.distanceMiles > existing) {
        byYear.set(run.year, run.distanceMiles);
      }
    }
    return byYear;
  }, [allBadgeRuns]);

  const bestPaceByYear = useMemo(() => {
    const byYear = new Map<number, number>();
    for (const run of allBadgeRuns) {
      const metricPaceSeconds = toBestEffortPaceSeconds(
        run.bestEfforts[bestPaceMetricKey],
        bestPaceMetricKey,
      );
      if (run.year == null || metricPaceSeconds == null) continue;

      const existing = byYear.get(run.year);
      if (existing == null || metricPaceSeconds < existing) {
        byYear.set(run.year, metricPaceSeconds);
      }
    }
    return byYear;
  }, [allBadgeRuns, bestPaceMetricKey]);

  const trendsBuckets = useMemo(() => {
    type TrendsBucket = {
      key: string;
      label: string;
      axisLabel: string;
      sortKey: number;
      totalMiles: number;
      totalSeconds: number;
      runCount: number;
    };

    const map = new Map<string, TrendsBucket>();

    for (const image of images) {
      const parts = getDatePartsFromFilename(image.filename);
      if (!parts) continue;

      const distanceMiles = parseMiles(image);
      const activitySeconds = Number.isFinite(
        image.metadata?.metrics?.activityTime,
      )
        ? Number(image.metadata?.metrics?.activityTime)
        : null;
      const runDate = new Date(parts.year, parts.month - 1, parts.day);

      let key: string;
      let label: string;
      let axisLabel: string;
      let sortKey: number;

      if (trendsGranularity === "month") {
        key = `${parts.year}-${String(parts.month).padStart(2, "0")}`;
        label = `${MONTHS[parts.month - 1]} '${String(parts.year).slice(2)}`;
        axisLabel = label;
        sortKey = parts.year * 100 + parts.month;
      } else if (trendsGranularity === "year") {
        key = String(parts.year);
        label = key;
        axisLabel = label;
        sortKey = parts.year;
      } else {
        const weekStart = getWeekStart(runDate);
        key = weekKey(weekStart);
        label = formatWeekLabel(weekStart);
        axisLabel = formatWeekAxisLabel(weekStart);
        sortKey = weekStart.getTime();
      }

      const existing = map.get(key) ?? {
        key,
        label,
        axisLabel,
        sortKey,
        totalMiles: 0,
        totalSeconds: 0,
        runCount: 0,
      };

      if (distanceMiles != null) existing.totalMiles += distanceMiles;
      if (activitySeconds != null) existing.totalSeconds += activitySeconds;
      existing.runCount += 1;

      map.set(key, existing);
    }

    let bucketsArray = Array.from(map.values()).sort(
      (a, b) => a.sortKey - b.sortKey,
    );

    if (trendsGranularity === "16week") {
      const currentWeekStart = getWeekStart(new Date());
      const weeks: TrendsBucket[] = [];
      for (let i = 15; i >= 0; i--) {
        const weekStart = new Date(currentWeekStart);
        weekStart.setDate(weekStart.getDate() - i * 7);
        const key = weekKey(weekStart);
        const existing = map.get(key);
        weeks.push(
          existing ?? {
            key,
            label: formatWeekLabel(weekStart),
            axisLabel: formatWeekAxisLabel(weekStart),
            sortKey: weekStart.getTime(),
            totalMiles: 0,
            totalSeconds: 0,
            runCount: 0,
          },
        );
      }
      bucketsArray = weeks;
    }

    return bucketsArray;
  }, [images, trendsGranularity]);

  const trendsChartBuckets = useMemo(
    () =>
      trendsBuckets.map((bucket) => ({
        key: bucket.key,
        label: bucket.label,
        axisLabel: bucket.axisLabel,
        value:
          trendsMetric === "distance" ? bucket.totalMiles : bucket.totalSeconds,
      })),
    [trendsBuckets, trendsMetric],
  );

  const trendsSummary = useMemo(() => {
    let total = 0;
    for (const bucket of trendsBuckets) {
      total +=
        trendsMetric === "distance" ? bucket.totalMiles : bucket.totalSeconds;
    }
    const average = trendsBuckets.length > 0 ? total / trendsBuckets.length : 0;
    return { total, average };
  }, [trendsBuckets, trendsMetric]);

  function formatTrendsValue(value: number): string {
    if (trendsMetric === "distance") return `${value.toFixed(1)} mi`;
    return formatSeconds(value);
  }

  if (images.length === 0) return null;

  const listRowsCount = listRows.length;

  function renderHomeStatCards(
    cards: {
      key: string;
      label: string;
      value: string;
      delta: number;
      deltaLabel: string;
    }[],
  ) {
    return cards.map((card) => (
      <div key={card.key} className="run-summary-home-card">
        <span className="run-summary-home-label">{card.label}</span>
        <span className="run-summary-home-value">{card.value}</span>
        <span
          className={`run-summary-home-delta ${
            card.delta > 0
              ? "run-summary-home-delta-up"
              : card.delta < 0
                ? "run-summary-home-delta-down"
                : ""
          }`}
        >
          {card.delta > 0 ? "\u2191" : card.delta < 0 ? "\u2193" : "\u2192"}{" "}
          {card.deltaLabel}
        </span>
      </div>
    ));
  }

  function getBadge(
    value: number | null,
    yearly: number | undefined,
    global: number | null,
  ) {
    // Priority: PB if value matches global best, otherwise SB if it matches
    // the year best for that metric.
    if (value == null) return null;
    if (isSameValue(value, global)) return "PB";
    if (yearly != null && isSameValue(value, yearly)) return "SB";
    return null;
  }

  function renderThumbnail(filename: string | null, alt: string) {
    if (!filename) {
      return <div className="run-summary-thumb-placeholder">-</div>;
    }

    const src = `/api/images/${encodeURIComponent(filename)}`;
    return (
      <Image
        className="run-summary-thumb"
        src={src}
        alt={alt}
        width={36}
        height={36}
        unoptimized
      />
    );
  }

  return (
    <>
      <section
        className="run-summary-section"
        aria-label="Run summary by distance, year, and month"
      >
        <div className="run-summary-view-switcher" role="tablist">
          {(
            [
              { view: "home", label: "Home" },
              { view: "calendar", label: "Calendar" },
              { view: "gallery", label: "Gallery" },
              { view: "best", label: "Best" },
              { view: "trends", label: "Trends" },
              { view: "runs", label: `Runs` },
              { view: "recap", label: "Recap" },
            ] as { view: SummaryView; label: string }[]
          ).map(({ view, label }) => (
            <button
              key={view}
              type="button"
              role="tab"
              aria-selected={activeView === view}
              className={`run-summary-view-btn ${view === "home" ? "run-summary-view-btn-home" : ""} ${activeView === view ? "active" : ""}`}
              onClick={() => onViewChange(view)}
              aria-label={view === "home" ? label : undefined}
              title={view === "home" ? label : undefined}
            >
              {view === "home" ? (
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  aria-hidden="true"
                  className="run-summary-home-icon"
                >
                  <path
                    fill="currentColor"
                    d="M12 3.2 2.5 11h2.3v9.1h5.4v-6.2h3.6v6.2h5.4V11h2.3z"
                  />
                </svg>
              ) : (
                label
              )}
              {view === "gallery" && (
                <span
                  role="button"
                  tabIndex={0}
                  className="run-summary-view-sort-toggle"
                  aria-label={`Sort by date, currently ${gallerySortDirection === "asc" ? "ascending" : "descending"}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onViewChange(view);
                    onGallerySortDirectionChange(
                      gallerySortDirection === "asc" ? "desc" : "asc",
                    );
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    event.stopPropagation();
                    onViewChange(view);
                    onGallerySortDirectionChange(
                      gallerySortDirection === "asc" ? "desc" : "asc",
                    );
                  }}
                >
                  {gallerySortDirection === "asc" ? "\u2191" : "\u2193"}
                </span>
              )}
              {view === "runs" && (
                <span
                  role="button"
                  tabIndex={0}
                  className="run-summary-view-sort-toggle"
                  aria-label={`Sort by date, currently ${runsSortDirection === "asc" ? "ascending" : "descending"}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onViewChange(view);
                    onRunsSortDirectionChange(
                      runsSortDirection === "asc" ? "desc" : "asc",
                    );
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    event.stopPropagation();
                    onViewChange(view);
                    onRunsSortDirectionChange(
                      runsSortDirection === "asc" ? "desc" : "asc",
                    );
                  }}
                >
                  {runsSortDirection === "asc" ? "\u2191" : "\u2193"}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="run-summary-filter-chips">
          {activeView !== "trends" && activeView !== "home" && (
            <div className="run-summary-year-chips">
              {yearTabs.map((yearTab) => {
                const isSelected = yearTab === activeYear;
                const yearKey = String(yearTab);
                const count = yearCounts[yearKey] || 0;

                return (
                  <button
                    key={yearKey}
                    type="button"
                    className={`run-summary-chip ${isSelected ? "active" : ""}`}
                    onClick={() => onYearChange(yearTab)}
                  >
                    {yearTab} <span className="chip-count">{count}</span>
                  </button>
                );
              })}
            </div>
          )}

          {activeYear !== "ALL" &&
            activeView !== "best" &&
            activeView !== "trends" &&
            activeView !== "home" &&
            activeView !== "recap" && (
              // Hide month chips while BEST/TRENDS/HOME/RECAP is open to reinforce their own scope.
              <div className="run-summary-month-chips">
                {MONTHS.map((monthName, index) => ({
                  monthName,
                  month: index + 1,
                })).map(({ monthName, month }) => {
                  const isMonthSelected = activeMonth === month;
                  const monthCount = monthCounts[month] || 0;
                  const isMonthDisabled = monthCount === 0;

                  return (
                    <button
                      key={`${activeYear}-${monthName}`}
                      ref={isMonthSelected ? activeMonthChipRef : undefined}
                      type="button"
                      disabled={isMonthDisabled}
                      className={`run-summary-chip month-chip ${isMonthSelected ? "active" : ""} ${isMonthDisabled ? "disabled" : ""}`}
                      onClick={() => onMonthChange(month)}
                    >
                      {monthName}{" "}
                      <span className="chip-count">{monthCount}</span>
                    </button>
                  );
                })}
              </div>
            )}

          <div className="run-summary-panel-wrapper">
            {activeView === "recap" && (
              <YearRecap
                images={images}
                year={
                  activeYear === "ALL"
                    ? ((yearTabs.find((tab) => tab !== "ALL") as number) ??
                      new Date().getFullYear())
                    : activeYear
                }
              />
            )}

            {activeView === "home" && (
              <div className="run-summary-home">
                {renderHomeStatCards(
                  (() => {
                    const monthRunsDelta =
                      homeMonthlyStats.current.runs -
                      homeMonthlyStats.previous.runs;
                    const monthMilesDelta =
                      homeMonthlyStats.current.totalMiles -
                      homeMonthlyStats.previous.totalMiles;
                    const yearRunsDelta =
                      homeYearlyStats.current.runs -
                      homeYearlyStats.previous.runs;
                    const yearMilesDelta =
                      homeYearlyStats.current.totalMiles -
                      homeYearlyStats.previous.totalMiles;
                    return [
                      {
                        key: "month-runs",
                        label: "Runs this month",
                        value: String(homeMonthlyStats.current.runs),
                        delta: monthRunsDelta,
                        deltaLabel: `${Math.abs(monthRunsDelta)} vs ${homeMonthlyStats.previousMonthLabel}`,
                      },
                      {
                        key: "month-miles",
                        label: "Total miles this month",
                        value: homeMonthlyStats.current.totalMiles.toFixed(1),
                        delta: monthMilesDelta,
                        deltaLabel: `${Math.abs(monthMilesDelta).toFixed(1)} mi vs ${homeMonthlyStats.previousMonthLabel}`,
                      },
                      {
                        key: "year-runs",
                        label: "Runs this year",
                        value: String(homeYearlyStats.current.runs),
                        delta: yearRunsDelta,
                        deltaLabel: `${Math.abs(yearRunsDelta)} vs ${homeYearlyStats.previousYearLabel}`,
                      },
                      {
                        key: "year-miles",
                        label: "Total miles this year",
                        value: homeYearlyStats.current.totalMiles.toFixed(1),
                        delta: yearMilesDelta,
                        deltaLabel: `${Math.abs(yearMilesDelta).toFixed(1)} mi vs ${homeYearlyStats.previousYearLabel}`,
                      },
                    ];
                  })(),
                )}
              </div>
            )}

            {activeView === "calendar" &&
              (activeYear !== "ALL" ? (
                <RunCalendar
                  activeYear={activeYear}
                  activeMonth={activeMonth}
                  dayMap={calendarDayMap}
                  daysInMonth={
                    typeof activeMonth === "number"
                      ? getDaysInMonth(activeYear, activeMonth)
                      : 0
                  }
                  firstWeekday={
                    typeof activeMonth === "number"
                      ? getFirstWeekdayOfMonth(activeYear, activeMonth)
                      : 0
                  }
                  yearOverview={calendarYearOverview}
                  renderThumbnail={renderThumbnail}
                />
              ) : (
                <div className="run-summary-panel-empty">
                  Select a year to see the calendar.
                </div>
              ))}

            {activeView === "gallery" && (
              <div className="run-summary-gallery-view">
                <div className="run-summary-gallery-controls">
                  <label className="inline-control">
                    <span className="toggle-switch">
                      <input
                        type="checkbox"
                        checked={hideFilenames}
                        onChange={(event) =>
                          onToggleFilenames(event.target.checked)
                        }
                      />
                      <span
                        className="toggle-switch-track"
                        aria-hidden="true"
                      />
                    </span>
                    Hide filenames
                  </label>

                  <label className="inline-control">
                    <span className="toggle-switch">
                      <input
                        type="checkbox"
                        checked={showImageOverlay}
                        onChange={(event) =>
                          onToggleImageOverlay(event.target.checked)
                        }
                      />
                      <span
                        className="toggle-switch-track"
                        aria-hidden="true"
                      />
                    </span>
                    Show title overlay
                  </label>

                  <label className="inline-control" htmlFor="image-cols">
                    Cols: <span>{imageColumns}</span>
                    <input
                      id="image-cols"
                      type="range"
                      min={1}
                      max={8}
                      step={1}
                      value={imageColumns}
                      onChange={(event) =>
                        onImageColumnsChange(Number(event.target.value))
                      }
                    />
                  </label>
                </div>

                <ImageGallery
                  images={images}
                  activeYear={activeYear}
                  activeMonth={activeMonth}
                  hideFilenames={hideFilenames}
                  showImageOverlay={showImageOverlay}
                  imageColumns={imageColumns}
                  sortDirection={gallerySortDirection}
                  isLoading={imagesLoading}
                  error={imageError}
                />
              </div>
            )}

            {activeView === "best" && (
              <div className="run-summary-best-content">
                <div className="run-summary-list-block">
                  <h3 className="run-summary-list-title">Best Distance</h3>
                  {monthlySummaries.map((row) => {
                    const badge = getBadge(
                      row.bestDistanceMiles,
                      bestDistanceByYear.get(row.year),
                      bestDistanceGlobal,
                    );
                    const dateLabel = formatDateFromFilename(
                      row.bestDistanceFilename,
                      row.year,
                      row.month,
                    );

                    return (
                      <div
                        key={`best-distance-${row.year}-${row.month}`}
                        className={`run-summary-list-row ${
                          row.bestDistanceFilename
                            ? "run-summary-list-row-clickable"
                            : ""
                        }`}
                        role={row.bestDistanceFilename ? "button" : undefined}
                        tabIndex={row.bestDistanceFilename ? 0 : undefined}
                        onClick={() => {
                          if (!row.bestDistanceFilename) return;
                          setSelectedRun({
                            filename: row.bestDistanceFilename,
                            year: row.year,
                            month: row.month,
                          });
                        }}
                        onKeyDown={(event) => {
                          if (!row.bestDistanceFilename) return;
                          if (event.key !== "Enter" && event.key !== " ")
                            return;
                          event.preventDefault();
                          setSelectedRun({
                            filename: row.bestDistanceFilename,
                            year: row.year,
                            month: row.month,
                          });
                        }}
                      >
                        <span className="run-summary-list-date">
                          {dateLabel}
                        </span>
                        <span className="run-summary-list-badge-cell">
                          {badge ? (
                            <span
                              className={`run-summary-badge ${badge === "PB" ? "pb" : "sb"}`}
                            >
                              {badge}
                            </span>
                          ) : (
                            "-"
                          )}
                        </span>
                        <span className="run-summary-list-value run-summary-list-value-stack">
                          <span className="run-summary-list-main-value">
                            {formatMiles(row.bestDistanceMiles)}
                          </span>
                          <span className="run-summary-list-subvalue">
                            {formatPace(row.bestDistancePaceSeconds)}
                          </span>
                        </span>
                        <span className="run-summary-list-thumb-cell">
                          {renderThumbnail(
                            row.bestDistanceFilename,
                            `${row.year}-${String(row.month).padStart(2, "0")} best distance`,
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="run-summary-list-block">
                  <div className="run-summary-list-title-row">
                    <h3 className="run-summary-list-title">Best Pace</h3>
                    <div
                      className="run-summary-best-pace-filter"
                      role="tablist"
                      aria-label="Filter best pace by distance"
                    >
                      {BEST_PACE_DISTANCE_FILTERS.map((option) => (
                        <button
                          key={option.key}
                          type="button"
                          role="tab"
                          aria-selected={bestPaceMetricKey === option.key}
                          className={`run-summary-best-pace-filter-btn ${
                            bestPaceMetricKey === option.key ? "active" : ""
                          }`}
                          onClick={() => setBestPaceMetricKey(option.key)}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {monthlySummaries.map((row) => {
                    const badge = getBadge(
                      row.bestPaceSeconds,
                      bestPaceByYear.get(row.year),
                      bestPaceGlobal,
                    );
                    const dateLabel = formatDateFromFilename(
                      row.bestPaceFilename,
                      row.year,
                      row.month,
                    );

                    return (
                      <div
                        key={`best-pace-${row.year}-${row.month}`}
                        className={`run-summary-list-row ${
                          row.bestPaceFilename
                            ? "run-summary-list-row-clickable"
                            : ""
                        }`}
                        role={row.bestPaceFilename ? "button" : undefined}
                        tabIndex={row.bestPaceFilename ? 0 : undefined}
                        onClick={() => {
                          if (!row.bestPaceFilename) return;
                          setSelectedRun({
                            filename: row.bestPaceFilename,
                            year: row.year,
                            month: row.month,
                          });
                        }}
                        onKeyDown={(event) => {
                          if (!row.bestPaceFilename) return;
                          if (event.key !== "Enter" && event.key !== " ")
                            return;
                          event.preventDefault();
                          setSelectedRun({
                            filename: row.bestPaceFilename,
                            year: row.year,
                            month: row.month,
                          });
                        }}
                      >
                        <span className="run-summary-list-date">
                          {dateLabel}
                        </span>
                        <span className="run-summary-list-badge-cell">
                          {badge ? (
                            <span
                              className={`run-summary-badge ${badge === "PB" ? "pb" : "sb"}`}
                            >
                              {badge}
                            </span>
                          ) : (
                            "-"
                          )}
                        </span>
                        <span className="run-summary-list-value run-summary-list-value-stack">
                          <span className="run-summary-list-main-value">
                            {formatPace(row.bestPaceSeconds)}
                          </span>
                          <span className="run-summary-list-subvalue">
                            {formatMiles(row.bestPaceDistanceMiles)}
                          </span>
                        </span>
                        <span className="run-summary-list-thumb-cell">
                          {renderThumbnail(
                            row.bestPaceFilename,
                            `${row.year}-${String(row.month).padStart(2, "0")} best pace`,
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeView === "trends" && (
              <div className="run-summary-trends-content">
                <div className="run-summary-trends-controls">
                  <div
                    className="run-summary-best-pace-filter"
                    role="tablist"
                    aria-label="Trends granularity"
                  >
                    {TRENDS_GRANULARITY_OPTIONS.map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        role="tab"
                        aria-selected={trendsGranularity === option.key}
                        className={`run-summary-best-pace-filter-btn ${
                          trendsGranularity === option.key ? "active" : ""
                        }`}
                        onClick={() => setTrendsGranularity(option.key)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <div
                    className="run-summary-best-pace-filter"
                    role="tablist"
                    aria-label="Trends metric"
                  >
                    {TRENDS_METRIC_OPTIONS.map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        role="tab"
                        aria-selected={trendsMetric === option.key}
                        className={`run-summary-best-pace-filter-btn ${
                          trendsMetric === option.key ? "active" : ""
                        }`}
                        onClick={() => setTrendsMetric(option.key)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="run-summary-trends-summary">
                  <span>
                    Total:{" "}
                    <strong>{formatTrendsValue(trendsSummary.total)}</strong>
                  </span>
                  <span>
                    Avg per{" "}
                    {trendsGranularity === "16week"
                      ? "week"
                      : trendsGranularity}
                    :{" "}
                    <strong>{formatTrendsValue(trendsSummary.average)}</strong>
                  </span>
                </div>

                <TrendsBarChart
                  buckets={trendsChartBuckets}
                  formatValue={formatTrendsValue}
                />
              </div>
            )}

            {activeView === "runs" && (
              <div className="run-summary-list-content">
                <div className="run-summary-list-block">
                  <div className="run-summary-list-total">
                    <strong>{formatMiles(listTotalMiles)}</strong>
                    <span
                      className="run-summary-list-toggle-mix"
                      aria-hidden="true"
                    >
                      <span className="run-summary-bar-wrapper">
                        {listBucketStats.map((bucket) => (
                          <span
                            key={`mix-${bucket.label}`}
                            className="run-summary-bar-segment run-summary-mix-segment"
                            style={{
                              flex: Math.max(bucket.count, 0),
                              background: bucket.color,
                              minWidth: bucket.count > 0 ? "3px" : "0",
                            }}
                            data-tooltip={`${bucket.label} (${bucket.range}) - ${bucket.percent}%`}
                          />
                        ))}
                      </span>
                    </span>
                  </div>

                  {listRows.map((row) => (
                    <div
                      key={`list-${row.filename}`}
                      className="run-summary-list-row run-summary-list-row-clickable"
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setSelectedRun({
                          filename: row.filename,
                          year: row.year ?? new Date().getFullYear(),
                          month: row.month ?? new Date().getMonth() + 1,
                        })
                      }
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        setSelectedRun({
                          filename: row.filename,
                          year: row.year ?? new Date().getFullYear(),
                          month: row.month ?? new Date().getMonth() + 1,
                        });
                      }}
                    >
                      <span className="run-summary-list-date-value">
                        <span className="run-summary-list-value">
                          {formatMiles(row.distanceMiles)}
                        </span>
                        <span className="run-summary-list-date">
                          {formatMonthDotDay(row.month, row.day)}
                        </span>
                      </span>
                      <span className="run-summary-list-value-secondary">
                        <span className="run-summary-list-pace">
                          {formatPace(row.activityPaceSeconds)}
                        </span>
                        <span className="run-summary-list-meta">
                          Act {formatSeconds(row.activitySeconds)} · Elap{" "}
                          {formatSeconds(row.elapsedSeconds)} · {"♥"}{" "}
                          {formatHeartRate(row.avgHeartRate, row.maxHeartRate)}
                        </span>
                      </span>
                      <span className="run-summary-list-thumb-cell">
                        {renderThumbnail(
                          row.filename,
                          `${row.filename} run summary`,
                        )}
                      </span>
                      <div className="run-summary-best-effort-wrapper">
                        <div className="run-summary-best-effort-grid">
                          {BEST_EFFORT_COLS.map((col, index) => (
                            <span
                              key={`h-${col.key}`}
                              className={`run-summary-bef-cell run-summary-bef-header ${
                                index % 2 === 0
                                  ? "run-summary-bef-col-a"
                                  : "run-summary-bef-col-b"
                              }`}
                            >
                              {col.label}
                            </span>
                          ))}
                          {BEST_EFFORT_COLS.map((col, index) =>
                            (() => {
                              const effortSeconds = row.bestEfforts[col.key];
                              return (
                                <span
                                  key={`v-${col.key}`}
                                  className={`run-summary-bef-cell run-summary-bef-value ${
                                    index % 2 === 0
                                      ? "run-summary-bef-col-a"
                                      : "run-summary-bef-col-b"
                                  } ${
                                    bestEffortColumnWinners[col.key] ===
                                    row.filename
                                      ? "highlight"
                                      : ""
                                  }`}
                                >
                                  <span className="run-summary-bef-value-stack">
                                    <span className="run-summary-bef-pace">
                                      {formatPace(
                                        effortSeconds != null
                                          ? effortSeconds / col.miles
                                          : null,
                                      )}
                                    </span>
                                    <span className="run-summary-bef-time">
                                      {formatSeconds(effortSeconds)}
                                    </span>
                                  </span>
                                </span>
                              );
                            })(),
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {selectedRun && (
        <RunDetailModal
          filename={selectedRun.filename}
          fallbackYear={selectedRun.year}
          fallbackMonth={selectedRun.month}
          onClose={() => setSelectedRun(null)}
          onSelectFilename={(nextFilename) => {
            const parts = getDatePartsFromFilename(nextFilename);
            setSelectedRun({
              filename: nextFilename,
              year: parts?.year ?? selectedRun.year,
              month: parts?.month ?? selectedRun.month,
            });
          }}
        />
      )}
    </>
  );
}
