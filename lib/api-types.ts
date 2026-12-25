export type StatusTone = "success" | "error" | "info";

export type ApiErrorPayload = {
  error: string;
  message?: string;
  hint?: string;
};

export type HealthResponse = {
  status: string;
  config: {
    sourceDir: string;
    outputDir: string;
    filterType: string;
  };
};

export type ImageMetadata = {
  titleLabel?: string;
  metrics?: {
    activityTime?: number | null;
    elapsedTime?: number | null;
    totalTime?: number | null;
    avgHeartRate?: number | null;
    maxHeartRate?: number | null;
    totalAscent?: number | null;
    totalDescent?: number | null;
    bestMileSeconds?: number | null;
    best1MileSeconds?: number | null;
    best5KSeconds?: number | null;
    best10KSeconds?: number | null;
    best10MileSeconds?: number | null;
    best20KSeconds?: number | null;
    bestHalfSeconds?: number | null;
    best25KSeconds?: number | null;
    best30KSeconds?: number | null;
    best35KSeconds?: number | null;
    best40KSeconds?: number | null;
    bestMarathonSeconds?: number | null;
  };
};

export type ImageListItem = {
  filename: string;
  metadata?: ImageMetadata;
};

export type ImageListResponse = {
  images: ImageListItem[];
};

export type SimilarRouteMatch = {
  filename: string;
  titleLabel: string | null;
  activityDate: string | null;
  score: number;
  isSource?: boolean;
};

export type SimilarRoutesResponse = {
  matches: SimilarRouteMatch[];
};

export type GeneratedImageResult = {
  gpxFile: string;
  success: boolean;
  outputImage: string | null;
  error: string | null;
};

export type RefreshMetadataResponse = {
  message: string;
  summary: {
    total: number;
    updated: number;
    skipped: number;
    failed: number;
  };
};

export type GenerateImagesResponse = {
  message: string;
  summary: {
    total: number;
    successful: number;
    failed: number;
    skipped?: number;
  };
  results: GeneratedImageResult[];
};
