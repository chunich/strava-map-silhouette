"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ControlBar from "@/components/ControlBar";
import DropZone from "@/components/DropZone";
import RunSummary, { type SummaryView } from "@/components/RunSummary";
import StatusBanner from "@/components/StatusBanner";
import StravaActivityList from "@/components/StravaActivityList";
import {
  generateImages,
  generateImagesFromStrava,
  refreshMetadata,
  stitchImages,
  uploadAndProcessFiles,
} from "@/lib/api-client";
import { isRunningActivity } from "@/lib/activity-format";
import type { StatusTone } from "@/lib/api-types";
import { useHealthStatus } from "@/hooks/useHealthStatus";
import { useImageList } from "@/hooks/useImageList";
import { usePersistentState } from "@/hooks/usePersistentState";
import { useStravaActivities } from "@/hooks/useStravaActivities";

type StatusState = {
  tone: StatusTone;
  message: string;
  links?: Array<{ label: string; href: string }>;
};

type OpenSection = "activities" | null;
type YearTab = "ALL" | number;
type MonthTab = "ALL" | number;

const VALID_SUMMARY_VIEWS: SummaryView[] = [
  "home",
  "calendar",
  "gallery",
  "best",
  "trends",
  "runs",
  "recap",
];

function isSummaryView(value: unknown): value is SummaryView {
  return (
    typeof value === "string" &&
    VALID_SUMMARY_VIEWS.includes(value as SummaryView)
  );
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

// Read directly rather than importing config.js, which pulls in Node-only
// deps (@tmcw/togeojson, dotenv) that shouldn't ship in the client bundle.
const WRITE_ACTIONS_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_WRITE_ACTIONS !== "false";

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

function getDefaultScopeFromImages(images: Array<{ filename: string }>): {
  year: number;
  month: number;
} | null {
  if (images.length === 0) return null;

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;

  const byYear = new Map<number, Set<number>>();
  for (const image of images) {
    const parts = getDatePartsFromFilename(image.filename);
    if (!parts) continue;

    const months = byYear.get(parts.year) ?? new Set<number>();
    months.add(parts.month);
    byYear.set(parts.year, months);
  }

  if (byYear.size === 0) return null;

  if (byYear.get(currentYear)?.has(currentMonth)) {
    return { year: currentYear, month: currentMonth };
  }

  const yearsDesc = Array.from(byYear.keys()).sort((a, b) => b - a);
  const fallbackYear = yearsDesc[0];
  const fallbackMonth = Math.max(...Array.from(byYear.get(fallbackYear) ?? []));

  return { year: fallbackYear, month: fallbackMonth };
}

export default function DashboardApp() {
  const { healthStatus, refreshHealth } = useHealthStatus();
  const {
    images,
    isRefreshing: imagesLoading,
    refreshImages: reloadImages,
  } = useImageList();
  const {
    activities,
    isLoading: activitiesLoading,
    loadActivities,
  } = useStravaActivities();
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusState | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [activitiesError, setActivitiesError] = useState<string | null>(null);
  const [hideFilenames, setHideFilenames] = useState(true);
  const [showImageOverlay, setShowImageOverlay] = useState(true);
  const [imageColumns, setImageColumns] = usePersistentState(
    "runner-tracker:imageColumns",
    3,
    isPositiveNumber,
  );
  const [gallerySortDirection, setGallerySortDirection] = useState<
    "asc" | "desc"
  >("desc");
  const [runsSortDirection, setRunsSortDirection] = useState<"asc" | "desc">(
    "desc",
  );
  const [showRunningOnly, setShowRunningOnly] = useState(false);
  const [openSection, setOpenSection] = useState<OpenSection>(null);
  const [activeView, setActiveView] = usePersistentState<SummaryView>(
    "runner-tracker:activeView",
    "calendar",
    isSummaryView,
  );
  const [activeYear, setActiveYear] = useState<YearTab>(() =>
    new Date().getFullYear(),
  );
  const [activeMonth, setActiveMonth] = useState<MonthTab>(
    () => new Date().getMonth() + 1,
  );
  const didInitDateScope = useRef(false);

  const dismissStatus = useCallback(() => {
    setStatus(null);
  }, []);
  const visibleActivityCount = showRunningOnly
    ? activities.filter((activity) => isRunningActivity(activity)).length
    : activities.length;

  const toggleSection = useCallback((section: Exclude<OpenSection, null>) => {
    setOpenSection((current) => (current === section ? null : section));
  }, []);

  const refreshImages = useCallback(
    async (options?: { switchView?: boolean }) => {
      if (options?.switchView !== false) {
        setActiveView("gallery");
      }
      setLoadingAction("refresh");
      setImageError(null);
      try {
        const nextImages = await reloadImages();
        if (!didInitDateScope.current) {
          const defaultScope = getDefaultScopeFromImages(nextImages);
          if (defaultScope) {
            setActiveYear(defaultScope.year);
            setActiveMonth(defaultScope.month);
          }
          didInitDateScope.current = true;
        }
        setStatus({
          tone: "info",
          message: `Loaded ${nextImages.length} image(s).`,
        });
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Failed to load images";
        setImageError(msg);
        setStatus({ tone: "error", message: msg });
      } finally {
        setLoadingAction(null);
      }
    },
    [reloadImages],
  );

  const handleDropZoneProcessed = useCallback(
    async (response: Awaited<ReturnType<typeof uploadAndProcessFiles>>) => {
      setStatus({
        tone: response.summary.successful > 0 ? "success" : "error",
        message: `Processed ${response.summary.successful} of ${response.summary.total} file(s).${response.summary.failed ? ` ${response.summary.failed} failed.` : ""}`,
      });
      await refreshImages({ switchView: false });
    },
    [refreshImages],
  );

  const handleDropZoneError = useCallback((message: string) => {
    setStatus({ tone: "error", message });
  }, []);

  const runRefreshMetadata = useCallback(async () => {
    setLoadingAction("refresh-stats");
    setStatus({
      tone: "info",
      message: "Refreshing stats from source files...",
    });
    try {
      const response = await refreshMetadata();
      setStatus({
        tone: response.summary.updated > 0 ? "success" : "info",
        message: `Stats refreshed: ${response.summary.updated} updated, ${response.summary.skipped} skipped.${response.summary.failed ? ` ${response.summary.failed} failed.` : ""}`,
      });
      void reloadImages();
    } catch (error) {
      setStatus({
        tone: "error",
        message:
          error instanceof Error ? error.message : "Metadata refresh failed",
      });
    } finally {
      setLoadingAction(null);
    }
  }, [reloadImages]);

  const runGenerateFromFiles = useCallback(async () => {
    setLoadingAction("gpx");
    setStatus({
      tone: "info",
      message: "Generating images from GPX/TCX files...",
    });
    try {
      const response = await generateImages();
      setStatus({
        tone: "success",
        message: `Generated ${response.summary.successful} of ${response.summary.total} image(s).${response.summary.failed ? ` ${response.summary.failed} failed.` : ""}${response.summary.skipped ? ` ${response.summary.skipped} skipped.` : ""}`,
      });
      await refreshImages();
    } catch (error) {
      setStatus({
        tone: "error",
        message: error instanceof Error ? error.message : "Generation failed",
      });
    } finally {
      setLoadingAction(null);
    }
  }, [refreshImages]);

  const runGenerateFromStrava = useCallback(async () => {
    setLoadingAction("strava");
    setStatus({ tone: "info", message: "Generating images from Strava..." });
    try {
      const response = await generateImagesFromStrava();
      setStatus({
        tone: "success",
        message: `Generated ${response.summary.successful} of ${response.summary.total} Strava image(s).${response.summary.failed ? ` ${response.summary.failed} failed.` : ""}${response.summary.skipped ? ` ${response.summary.skipped} skipped.` : ""}`,
      });
      await refreshImages();
    } catch (error) {
      setStatus({
        tone: "error",
        message:
          error instanceof Error ? error.message : "Strava generation failed",
      });
    } finally {
      setLoadingAction(null);
    }
  }, [refreshImages]);

  const runStitch = useCallback(async () => {
    setLoadingAction("stitch");
    setStatus({ tone: "info", message: "Stitching images..." });
    try {
      const response = await stitchImages();
      const stitchedLinks = response.results
        .filter((result) => Boolean(result.success && result.pngFile))
        .map((result) => ({
          label: String(result.pngFile),
          href: `/api/images/${encodeURIComponent(String(result.pngFile))}`,
        }));

      setStatus({
        tone: "success",
        message: `Stitch complete for ${response.summary.successful} year(s).`,
        links: stitchedLinks,
      });
    } catch (error) {
      setStatus({
        tone: "error",
        message: error instanceof Error ? error.message : "Stitch failed",
      });
    } finally {
      setLoadingAction(null);
    }
  }, []);

  const loadStravaActivities = useCallback(async () => {
    setLoadingAction("load-strava");
    setStatus({ tone: "info", message: "Loading Strava activities..." });
    setActivitiesError(null);
    try {
      const response = await loadActivities();
      setOpenSection("activities");
      setStatus({
        tone: "success",
        message: `${response.message} Showing ${response.activities.length} activities.`,
      });
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Failed to load Strava activities";
      setActivitiesError(msg);
      setStatus({ tone: "error", message: msg });
    } finally {
      setLoadingAction(null);
    }
  }, [loadActivities]);

  useEffect(() => {
    async function bootstrap() {
      await refreshHealth();
      await refreshImages({ switchView: false });
    }

    void bootstrap();
  }, [refreshHealth, refreshImages]);

  return (
    <main className="dashboard-wrap">
      <ControlBar
        healthStatus={healthStatus}
        loadingAction={loadingAction}
        writeActionsEnabled={WRITE_ACTIONS_ENABLED}
        onRefresh={() => {
          void refreshImages({ switchView: false });
        }}
        onRefreshMetadata={() => {
          void runRefreshMetadata();
        }}
        onGenerateFromFiles={() => {
          void runGenerateFromFiles();
        }}
        onGenerateFromStrava={() => {
          void runGenerateFromStrava();
        }}
        onStitch={() => {
          void runStitch();
        }}
        onLoadStrava={() => {
          void loadStravaActivities();
        }}
      />

      {WRITE_ACTIONS_ENABLED && (
        <DropZone
          disabled={Boolean(loadingAction)}
          onProcessed={(response) => {
            void handleDropZoneProcessed(response);
          }}
          onError={handleDropZoneError}
        />
      )}

      {status ? (
        <StatusBanner
          tone={status.tone}
          message={status.message}
          links={status.links}
          onDismiss={dismissStatus}
        />
      ) : null}

      <RunSummary
        images={images}
        activeYear={activeYear}
        activeMonth={activeMonth}
        onYearChange={(year) => {
          setActiveYear(year);
          setActiveMonth("ALL");
        }}
        onMonthChange={setActiveMonth}
        activeView={activeView}
        onViewChange={setActiveView}
        hideFilenames={hideFilenames}
        showImageOverlay={showImageOverlay}
        imageColumns={imageColumns}
        onToggleFilenames={setHideFilenames}
        onToggleImageOverlay={setShowImageOverlay}
        onImageColumnsChange={setImageColumns}
        gallerySortDirection={gallerySortDirection}
        onGallerySortDirectionChange={setGallerySortDirection}
        runsSortDirection={runsSortDirection}
        onRunsSortDirectionChange={setRunsSortDirection}
        imagesLoading={imagesLoading}
        imageError={imageError}
      />

      <section className="dashboard-section" style={{ display: "none" }}>
        <h2 className="accordion-heading">
          <button
            type="button"
            className="accordion-toggle"
            aria-expanded={openSection === "activities"}
            aria-controls="activities-panel"
            onClick={() => toggleSection("activities")}
          >
            <span>Strava Activities ({visibleActivityCount})</span>
            <span className="accordion-icon" aria-hidden="true">
              {openSection === "activities" ? "-" : "+"}
            </span>
          </button>
        </h2>
        <div
          id="activities-panel"
          className={`accordion-panel ${openSection === "activities" ? "expanded" : "collapsed"}`}
          aria-hidden={openSection !== "activities"}
        >
          <div className="accordion-panel-content">
            <StravaActivityList
              activities={activities}
              showRunningOnly={showRunningOnly}
              onToggleRunningOnly={setShowRunningOnly}
              isLoading={activitiesLoading}
              error={activitiesError}
            />
          </div>
        </div>
      </section>
    </main>
  );
}
