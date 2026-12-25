import Link from "next/link";
import DropZone from "@/components/DropZone";
import type { GenerateImagesResponse } from "@/lib/api-types";

type ControlBarProps = {
  healthStatus: "checking" | "ok" | "error";
  loadingAction: string | null;
  writeActionsEnabled: boolean;
  onRefresh: () => void;
  onRefreshMetadata: () => void;
  onGenerateFromFiles: () => void;
  onDropZoneProcessed: (response: GenerateImagesResponse) => void;
  onDropZoneError: (message: string) => void;
};

export default function ControlBar({
  healthStatus,
  loadingAction,
  writeActionsEnabled,
  onRefresh,
  onRefreshMetadata,
  onGenerateFromFiles,
  onDropZoneProcessed,
  onDropZoneError,
}: ControlBarProps) {
  const healthText =
    healthStatus === "ok"
      ? "API: OK"
      : healthStatus === "error"
        ? "API: Error"
        : "API: Checking...";
  const busy = Boolean(loadingAction);
  const refreshStatsLabel =
    loadingAction === "refresh-stats" ? "Refreshing..." : "Refresh Stats";
  const refreshLabel =
    loadingAction === "refresh" ? "Refreshing..." : "Refresh";
  const gpxLabel = loadingAction === "gpx" ? "Generating..." : "GPX/TCX/FIT";

  return (
    <div className="control-bar" aria-busy={busy}>
      <button type="button" onClick={onRefresh} disabled={busy}>
        {refreshLabel}
      </button>
      {writeActionsEnabled && (
        <>
          <button type="button" onClick={onRefreshMetadata} disabled={busy}>
            {refreshStatsLabel}
          </button>
          <button type="button" onClick={onGenerateFromFiles} disabled={busy}>
            {gpxLabel}
          </button>
          <DropZone
            disabled={busy}
            onProcessed={onDropZoneProcessed}
            onError={onDropZoneError}
          />
        </>
      )}

      {!writeActionsEnabled && (
        <span className="control-bar-readonly-note">Read-only mode</span>
      )}

      <Link href="/pace-planner" className="control-bar-nav-link">
        Pace Planner
      </Link>

      <div className={`health-label health-${healthStatus} control-bar-health`}>
        {healthText}
      </div>
    </div>
  );
}
