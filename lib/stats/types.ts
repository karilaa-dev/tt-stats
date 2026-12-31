export const CHAT_SCOPES = ["users", "groups", "all"] as const
export const STATS_RANGES = ["24h", "7d", "31d", "all"] as const
export const DOWNLOAD_PLATFORMS = [
  "all",
  "tiktok",
  "instagram",
  "x",
  "pinterest",
] as const
export const SERIES_METRICS = ["users", "videos", "music"] as const
export const STATS_DATASETS = ["rolling_24h", "daily"] as const

export type ChatScope = (typeof CHAT_SCOPES)[number]
export type StatsRange = (typeof STATS_RANGES)[number]
export type DownloadPlatform = (typeof DOWNLOAD_PLATFORMS)[number]
export const USER_ACTIVITY_RANGES = ["31d", "90d", "1y", "all"] as const
export type UserActivityRange = (typeof USER_ACTIVITY_RANGES)[number]
export interface UserActivity {
  points: TimeSeriesPoint[]
  interval: "day" | "week" | "month"
}
export interface WrappedSeason {
  year: number
  complete: boolean
}
export const WRAPPED_YEAR = 2026
export const WRAPPED_PATH = `/wrapped-${WRAPPED_YEAR}`
export interface WrappedSnapshot {
  season: WrappedSeason
  generatedAt: number
  data: Wrapped
}
type WrappedPlatform = "tiktok" | "instagram"
export interface WrappedVideo {
  platform: WrappedPlatform
  videoId: string
  downloadId: string
  url: string | null
  day: number
  otherUsers: number
  laterUsers: number
  first: boolean
  /** Seconds to the next distinct personal account, for first discoveries. */
  leadSeconds?: number
}
export interface Wrapped {
  downloads: number
  videos: number
  albums: number
  audio: number
  tiktok: number
  instagram: number
  firstDay: number
  activeDays: number
  bestDay: { day: number; count: number }
  streak: { start: number; days: number }
  sharedVideos: number
  /** Absent for older snapshots or no sends. Legacy posts can lack stable IDs. */
  inline?: { sends: number; videos: number | null }
  /** Overall, later downloaders and first discoveries, one entry per video. */
  videoHighlights: WrappedVideo[]
  creator: {
    platform: WrappedPlatform
    username: string
    count: number
  } | null
}
export type SeriesMetric = (typeof SERIES_METRICS)[number]
export type StatsDataset = (typeof STATS_DATASETS)[number]
export type StatsJobStatus = "queued" | "running" | "succeeded" | "failed"

export interface SnapshotMetadata {
  dataset: StatsDataset
  refreshedAt: number
  windowStartEpoch: number
  windowEndEpoch: number
}

export interface StatsJob {
  dataset: StatsDataset
  jobName: string
  schedule: string
  active: boolean
  lastStatus: string | null
  lastStartedAt: number | null
  lastFinishedAt: number | null
  lastDurationMs: number | null
  snapshot: SnapshotMetadata | null
  pendingRequest: ManualRefreshRequest | null
}

export interface StatsJobRun {
  id: string
  status: string
  startedAt: number | null
  finishedAt: number | null
  durationMs: number | null
}

export interface ManualRefreshRequest {
  id: string
  dataset: StatsDataset
  status: StatsJobStatus
  requestedAt: number
  startedAt: number | null
  finishedAt: number | null
}

export interface MetricCount {
  total: string
  uniqueUsers: string
}

export interface StatsBreakdown {
  chats: string
  music: MetricCount
  downloads: MetricCount & {
    images: string
    uniqueImageUsers: string
    cacheHits: string
  }
}

export interface OverviewStats {
  users: {
    all: StatsBreakdown
    last24Hours: StatsBreakdown
  }
  groups: {
    all: StatsBreakdown
    last24Hours: StatsBreakdown
  }
  generatedAt: number
}

export interface TimeSeriesPoint {
  bucketEpoch: number
  count: number
}

export interface UserStats {
  userId: string
  registeredAt: number | null
  language: string
  referral: string | null
  fileMode: boolean
  downloads: string
  images: string
  audio?: string
  uniqueVideos?: string
  firstDownloadAt?: number | null
  latestDownloadAt?: number | null
  activity?: TimeSeriesPoint[]
}

export interface HistoryFilters {
  savedMediaOnly?: boolean
  /** Audio is TikTok-only; legacy downloads without details match All only. */
  platform?: DownloadPlatform
  from?: number
  until?: number
  mediaKind: "all" | "video" | "images" | "audio"
  discovery: "all" | "others" | "first"
  category?: "history" | "popular"
  /** popular is accepted for links and clients predating categories. */
  sort: "newest" | "oldest" | "popular"
}

export interface UserDownload {
  platform: Exclude<DownloadPlatform, "all"> | null
  videoId: string | null
  canonicalUrl: string | null
  viewsDisplay: string | null
  likesDisplay: string | null
  id: string
  downloadedAt: number | null
  sharedLink: string
  mediaKind: "video" | "images" | "audio"
  cacheHit: boolean
  videoDetailsId: string | null
  hasSavedMedia: boolean
  otherUniqueChats?: string
  isFirstDownloader?: boolean | null
  /** Popular downloads list each post once; this counts the account's repeats. */
  timesDownloaded?: string
}

export interface PaginatedUserDownloads {
  items: UserDownload[]
  page: number
  pageSize: number
  total: string
  totalPages: number
}

export interface RankedValue {
  value: string
  count: string
}

export interface OtherStats {
  fileModeUsers: string
  languages: RankedValue[]
  topDownloaders: RankedValue[]
}
