import "@/lib/server-only"

import type { HistoryCsvRow } from "@/lib/csv/format"
import { bucketSecondsForRange } from "@/lib/stats/time-series"
import type {
  HistoryFilters,
  ChatScope,
  DownloadPlatform,
  OtherStats,
  OverviewStats,
  PaginatedUserDownloads,
  RankedValue,
  SeriesMetric,
  SnapshotMetadata,
  StatsBreakdown,
  StatsJob,
  StatsRange,
  TimeSeriesPoint,
  UserDownload,
  UserStats,
  UserActivity,
  UserActivityRange,
  Wrapped,
} from "@/lib/stats/types"
import type { PopularVideos } from "@/lib/media/types"

const FAKE_NOW_EPOCH = 1_786_338_000

const scopeScale: Record<ChatScope, number> = {
  users: 1,
  groups: 0.16,
  all: 1.16,
}

const rangeScale: Record<StatsRange, number> = {
  "24h": 1 / 365,
  "7d": 7 / 365,
  "31d": 31 / 365,
  all: 1,
}

const fakeUsers: Record<string, UserStats> = {
  "123456789": {
    userId: "123456789",
    registeredAt: FAKE_NOW_EPOCH - 31_622_400,
    language: "en",
    referral: "telegram-channel",
    fileMode: true,
    downloads: "1842",
    images: "216",
  },
  "-1009876543210": {
    userId: "-1009876543210",
    registeredAt: FAKE_NOW_EPOCH - 12_960_000,
    language: "uk",
    referral: "group-invite",
    fileMode: false,
    downloads: "9567",
    images: "1104",
  },
  "9007199254740993": {
    userId: "9007199254740993",
    registeredAt: FAKE_NOW_EPOCH - 604_800,
    language: "de",
    referral: null,
    fileMode: false,
    downloads: "42",
    images: "7",
    audio: "3",
    uniqueVideos: "29",
  },
}

const fakeHistory: HistoryCsvRow[] = [
  {
    Time: "2026-08-10T04:58:00.000Z",
    Video: "https://www.tiktok.com/@demo/video/7539876543210000001",
    Type: "video",
  },
  {
    Time: "2026-08-09T21:14:12.000Z",
    Video: "https://www.instagram.com/p/DEMO_IMAGE_ALBUM/",
    Type: "images",
  },
  {
    Time: "2026-08-09T14:31:00.000Z",
    Video: "https://x.com/demo/status/1950259395432239396",
    Type: "images",
  },
  {
    Time: "2026-08-08T09:02:44.000Z",
    Video: 'https://example.test/video,with-a-comma-and-"quotes"',
    Type: "video",
  },
]

const fakeDownloads: UserDownload[] = Array.from({ length: 27 }, (_, index) => {
  const images = index % 5 === 2
  const audio = !images && [3, 11, 15].includes(index)
  const legacy = index % 4 === 3 && !audio
  const reel = [9, 21].includes(index)
  const instagramId = `DEMO_${reel ? "REEL" : "ALBUM"}_${String(index + 1).padStart(2, "0")}`
  const instagramUrl = `https://www.instagram.com/${reel ? "reel" : "p"}/${instagramId}/`
  const tiktokUrl = `https://www.tiktok.com/@demo/video/${7539876543210000001n + BigInt(index)}`
  return {
    platform: legacy ? null : images || reel ? "instagram" : "tiktok",
    videoId: legacy
      ? null
      : images || reel
        ? instagramId
        : String(7539876543210000001n + BigInt(index)),
    canonicalUrl: legacy ? null : images || reel ? instagramUrl : tiktokUrl,
    viewsDisplay: index % 4 === 3 ? null : "1.2M",
    likesDisplay: index % 4 === 3 ? null : "0",
    id: `${audio ? "audio:" : ""}${10_000 - index}`,
    downloadedAt: FAKE_NOW_EPOCH - index * 14_417,
    sharedLink: images || reel ? instagramUrl : tiktokUrl,
    mediaKind: audio ? "audio" : images ? "images" : "video",
    cacheHit: index % 3 !== 0,
    otherUniqueChats: String(index % 7),
    isFirstDownloader: index % 4 === 0 ? true : index % 4 === 3 ? null : false,
    videoDetailsId: audio || index % 4 === 3 ? null : String(index + 1),
    // Audio plays the sound of the post's saved video when one exists.
    hasSavedMedia: audio ? index === 3 : index % 4 !== 3 && index % 6 !== 4,
  }
})
// Repeat downloads of the same post: two more of the second video, one more
// of the first audio. They stay separate in history and merge in Popular.
// Each pair already shares its discovery and first-downloader status.
for (const [repeat, original] of [
  [13, 1],
  [25, 1],
  [15, 3],
] as const) {
  const { id, downloadedAt, cacheHit } = fakeDownloads[repeat]!
  fakeDownloads[repeat] = {
    ...fakeDownloads[original]!,
    id: fakeDownloads[original]!.id.startsWith("audio:")
      ? `audio:${id.replace(/^audio:/u, "")}`
      : id,
    downloadedAt,
    cacheHit,
  }
}
// X and Pinterest downloads appear in history and rankings, outside the Wrapped sample.
const xDownloads = (["video", "images"] as const).map((mediaKind, index) => {
  const videoId = String(1950259395432239395n + BigInt(index))
  return {
    platform: "x" as const,
    videoId,
    mediaKind,
    canonicalUrl: `https://x.com/demo/status/${videoId}`,
    sharedLink: `https://twitter.com/demo/status/${videoId}?s=20`,
    viewsDisplay: index === 0 ? "25.7K" : null,
    likesDisplay: index === 0 ? "1.2K" : "0",
    id: String(9000 - index),
    downloadedAt: FAKE_NOW_EPOCH - (8 + index) * 14_417 - 60,
    cacheHit: index === 0,
    videoDetailsId: String(100 + index),
    hasSavedMedia: true,
    otherUniqueChats: "4",
    isFirstDownloader: index === 0,
  }
})
const pinterestDownloads = (["video", "images"] as const).map(
  (mediaKind, index) => {
    const videoId = index === 0 ? "1098245059138853643" : "858146904010573850"
    const canonicalUrl = `https://www.pinterest.com/pin/${videoId}/`
    return {
      platform: "pinterest" as const,
      videoId,
      mediaKind,
      canonicalUrl,
      sharedLink: index === 0 ? "https://pin.it/3vYQ7zmM5" : canonicalUrl,
      viewsDisplay: index === 0 ? "184K" : null,
      likesDisplay: index === 0 ? "1.9K" : null,
      id: String(8900 - index),
      downloadedAt: FAKE_NOW_EPOCH - (10 + index) * 14_417 - 60,
      cacheHit: index === 0,
      videoDetailsId: String(110 + index),
      hasSavedMedia: true,
      otherUniqueChats: "2",
      isFirstDownloader: index === 0,
    }
  }
)
const historyDownloads: UserDownload[] = [
  ...fakeDownloads,
  ...xDownloads,
  ...pinterestDownloads,
]

const fakePost = (item: UserDownload) =>
  item.mediaKind === "audio"
    ? `audio:${item.videoId}`
    : item.videoDetailsId
      ? `video:${item.videoDetailsId}`
      : `event:${item.id}`

export function getFakePopularVideos(
  page: number,
  range: StatsRange,
  pageSize = 20,
  platform: DownloadPlatform = "all"
): PopularVideos {
  // Rankings count each post once, so repeat downloads are not separate rows.
  const linked = fakeDownloads.filter(
    (item, index) =>
      item.mediaKind === "video" &&
      item.platform === "tiktok" &&
      item.videoDetailsId !== null &&
      fakeDownloads.findIndex((other) => fakePost(other) === fakePost(item)) ===
        index
  )
  const scale = { "24h": 0.1, "7d": 0.3, "31d": 0.6, all: 1 }[range]
  const items = Array.from({ length: 27 }, (_, index) => {
    const source =
      index === 7
        ? xDownloads[0]
        : index === 8
          ? pinterestDownloads[0]
          : linked[index]
    const instagram = index % 5 === 4
    const videoId = instagram
      ? `DEMO_TOP_REEL_${String(index + 1).padStart(2, "0")}`
      : (source?.videoId ?? String(7539876543210001000n + BigInt(index)))
    return {
      downloadId: source?.id ?? String(20_000 + index),
      videoId,
      platform: instagram
        ? ("instagram" as const)
        : (source?.platform ?? ("tiktok" as const)),
      sharedLink: instagram
        ? `https://www.instagram.com/reel/${videoId}/`
        : (source?.canonicalUrl ??
          `https://www.tiktok.com/@demo/video/${videoId}`),
      hasSavedMedia: source?.hasSavedMedia ?? index % 4 !== 3,
      uniqueChats: String(Math.ceil(Math.max(1, 60 - index * 2) * scale)),
      firstDownloadedAt:
        FAKE_NOW_EPOCH - Math.floor(86400 * scale) - index * 60,
      lastDownloadedAt: FAKE_NOW_EPOCH - index * 60,
    }
  }).filter((item) => platform === "all" || item.platform === platform)
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    page,
    hasMore: items.length > page * pageSize,
    range,
    platform,
    refreshedAt: 1_800_000_000,
  }
}

export function isFakeDataEnabled(): boolean {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.TT_STATS_FAKE_DATA === "true"
  )
}

function scaledCount(
  base: number,
  scope: ChatScope,
  range: StatsRange
): string {
  return Math.max(
    0,
    Math.round(base * scopeScale[scope] * rangeScale[range])
  ).toString()
}

export function getFakeStatsBreakdown(
  scope: ChatScope,
  range: StatsRange,
  platform: DownloadPlatform = "all"
): StatsBreakdown {
  const share = {
    all: 1,
    tiktok: 0.72,
    instagram: 0.22,
    x: 0.04,
    pinterest: 0.01,
  }[platform]
  const hasMusic = platform === "all" || platform === "tiktok"
  const count = (base: number) => scaledCount(base * share, scope, range)
  return {
    chats: scaledCount(92_480, scope, range),
    music: {
      total: scaledCount(hasMusic ? 468_240 : 0, scope, range),
      uniqueUsers: scaledCount(hasMusic ? 38_920 : 0, scope, range),
    },
    downloads: {
      total: count(1_384_760),
      uniqueUsers: count(81_340),
      images: count(216_890),
      uniqueImageUsers: count(43_680),
      cacheHits: count(932_410),
    },
  }
}

export function getFakeOverview(): OverviewStats {
  return {
    users: {
      all: getFakeStatsBreakdown("users", "all"),
      last24Hours: getFakeStatsBreakdown("users", "24h"),
    },
    groups: {
      all: getFakeStatsBreakdown("groups", "all"),
      last24Hours: getFakeStatsBreakdown("groups", "24h"),
    },
    generatedAt: FAKE_NOW_EPOCH,
  }
}

export function getFakeTimeSeries(
  metric: SeriesMetric,
  range: StatsRange
): TimeSeriesPoint[] {
  const bucketSeconds = bucketSecondsForRange(range)
  const pointCount: Record<StatsRange, number> = {
    "24h": 48,
    "7d": 168,
    "31d": 31,
    all: 180,
  }
  const halfHourlyBase: Record<SeriesMetric, number> = {
    users: 7,
    videos: 96,
    music: 31,
  }
  const endBucket =
    Math.floor(FAKE_NOW_EPOCH / bucketSeconds) * bucketSeconds - bucketSeconds
  const length = pointCount[range]
  const dailyScale = bucketSeconds === 86_400 ? 21 : 1

  return Array.from({ length }, (_, index) => {
    const cycle = 0.72 + Math.sin(index / 4) * 0.2 + (index % 7) * 0.045
    return {
      bucketEpoch: endBucket - (length - index - 1) * bucketSeconds,
      count:
        index % 37 === 0
          ? 0
          : Math.max(
              0,
              Math.round(halfHourlyBase[metric] * dailyScale * cycle)
            ),
    }
  })
}

export function getFakeSnapshotMetadata(): SnapshotMetadata[] {
  const rollingEnd = Math.floor(FAKE_NOW_EPOCH / 1800) * 1800
  const dayEnd = Math.floor(FAKE_NOW_EPOCH / 86_400) * 86_400
  return [
    {
      dataset: "rolling_24h",
      refreshedAt: FAKE_NOW_EPOCH,
      windowStartEpoch: rollingEnd - 86_400,
      windowEndEpoch: rollingEnd,
    },
    {
      dataset: "daily",
      refreshedAt: FAKE_NOW_EPOCH - 18_000,
      windowStartEpoch: dayEnd - 180 * 86_400,
      windowEndEpoch: dayEnd,
    },
  ]
}

export function getFakeStatsJobs(): StatsJob[] {
  const snapshots = getFakeSnapshotMetadata()
  return [
    {
      dataset: "rolling_24h",
      jobName: "tt-stats-rolling-24h",
      schedule: "*/5 * * * *",
      active: true,
      lastStatus: "succeeded",
      lastStartedAt: FAKE_NOW_EPOCH - 8,
      lastFinishedAt: FAKE_NOW_EPOCH - 4,
      lastDurationMs: 4_200,
      snapshot: snapshots[0],
      pendingRequest: null,
    },
    {
      dataset: "daily",
      jobName: "tt-stats-daily",
      schedule: "7 0 * * *",
      active: true,
      lastStatus: "succeeded",
      lastStartedAt: FAKE_NOW_EPOCH - 18_060,
      lastFinishedAt: FAKE_NOW_EPOCH - 18_000,
      lastDurationMs: 60_000,
      snapshot: snapshots[1],
      pendingRequest: null,
    },
  ]
}

export function getFakeUserStats(userId: string): UserStats | null {
  const user = fakeUsers[userId]
  return user
    ? {
        ...user,
        audio: user.audio ?? "84",
        uniqueVideos: user.uniqueVideos ?? "1280",
        firstDownloadAt: FAKE_NOW_EPOCH - 31_622_400,
        latestDownloadAt: FAKE_NOW_EPOCH - 3600,
        activity: Array.from({ length: 31 }, (_, index) => ({
          bucketEpoch:
            Math.floor(FAKE_NOW_EPOCH / 86400) * 86400 - (30 - index) * 86400,
          count: (index * 7) % 19,
        })),
      }
    : null
}

// The 27 demo downloads span six consecutive UTC days in August 2026.
export function getFakeUserWrapped(userId: string): Wrapped | null {
  if (!fakeUsers[userId]) return null
  const firstDay = Math.floor(fakeDownloads.at(-1)!.downloadedAt! / 86400)
  return {
    downloads: 27,
    videos: 19,
    albums: 5,
    audio: 3,
    tiktok: 18,
    instagram: 6,
    firstDay,
    activeDays: 6,
    bestDay: { day: firstDay + 1, count: 6 },
    streak: { start: firstDay, days: 6 },
    creator: { username: "demo", platform: "tiktok", count: 18 },
    inline: { sends: 8, videos: 6 },
    sharedVideos: new Set(
      fakeDownloads
        .filter(
          (video) =>
            video.mediaKind === "video" &&
            video.videoId &&
            Number(video.otherUniqueChats) > 0
        )
        .map((video) => video.videoId)
    ).size,
    videoHighlights: [6, 5, 4].map((index) => {
      const video = fakeDownloads[index]!
      return {
        platform: "tiktok",
        videoId: video.videoId!,
        downloadId: video.id,
        url: video.canonicalUrl,
        day: Math.floor(video.downloadedAt! / 86400),
        otherUsers: Number(video.otherUniqueChats),
        laterUsers: index === 6 ? 2 : Number(video.otherUniqueChats),
        first: video.isFirstDownloader === true,
        ...(video.isFirstDownloader ? { leadSeconds: 42 * 60 } : {}),
      }
    }),
  }
}

export function getFakeUserActivity(
  userId: string,
  range: UserActivityRange
): UserActivity {
  const interval = range === "31d" ? "day" : range === "90d" ? "week" : "month"
  if (!fakeUsers[userId]) return { interval, points: [] }
  if (range === "31d")
    return { interval, points: getFakeUserStats(userId)!.activity! }
  const length = range === "90d" ? 13 : range === "1y" ? 12 : 24
  const current = new Date(FAKE_NOW_EPOCH * 1000)
  return {
    interval,
    points: Array.from({ length }, (_, index) => ({
      bucketEpoch:
        interval === "month"
          ? Date.UTC(
              current.getUTCFullYear(),
              current.getUTCMonth() - length + 1 + index,
              1
            ) / 1000
          : Math.floor(FAKE_NOW_EPOCH / 86400) * 86400 -
            (length - index - 1) * 7 * 86400,
      count: 20 + ((index * 29) % 127),
    })),
  }
}

export function getFakeUserDownloads(
  userId: string,
  requestedPage: number,
  pageSize: number,
  filters: HistoryFilters = {
    mediaKind: "all",
    discovery: "all",
    sort: "newest",
  }
): PaginatedUserDownloads {
  const downloads = (fakeUsers[userId] ? historyDownloads : []).filter(
    (item) => {
      return (
        (!filters.savedMediaOnly || item.hasSavedMedia) &&
        (filters.mediaKind === "all" || filters.mediaKind === item.mediaKind) &&
        (!filters.platform ||
          filters.platform === "all" ||
          filters.platform === item.platform) &&
        (filters.from === undefined ||
          (item.downloadedAt !== null && item.downloadedAt >= filters.from)) &&
        (filters.until === undefined ||
          (item.downloadedAt !== null && item.downloadedAt < filters.until)) &&
        (filters.discovery === "all" ||
          (BigInt(item.otherUniqueChats ?? "0") > 0n &&
            (filters.discovery !== "first" || item.isFirstDownloader === true)))
      )
    }
  )
  {
    const direction = filters.sort === "oldest" ? 1 : -1
    downloads.sort(
      (a, b) =>
        (filters.category === "popular" || filters.sort === "popular"
          ? Number(
              BigInt(b.otherUniqueChats ?? "0") -
                BigInt(a.otherUniqueChats ?? "0")
            )
          : 0) ||
        (a.downloadedAt === null
          ? b.downloadedAt === null
            ? 0
            : 1
          : b.downloadedAt === null
            ? -1
            : direction * (a.downloadedAt - b.downloadedAt)) ||
        direction *
          Number(
            BigInt(a.id.replace(/^audio:/u, "")) -
              BigInt(b.id.replace(/^audio:/u, ""))
          )
    )
  }
  let listed = downloads
  if (filters.category === "popular" || filters.sort === "popular") {
    // Popular lists each post once, keeping the first event in the sort order.
    const counts = new Map<string, number>()
    for (const item of downloads)
      counts.set(fakePost(item), (counts.get(fakePost(item)) ?? 0) + 1)
    listed = downloads
      .filter(
        (item, index) =>
          downloads.findIndex((other) => fakePost(other) === fakePost(item)) ===
          index
      )
      .map((item) => ({
        ...item,
        timesDownloaded: String(counts.get(fakePost(item))),
      }))
  }
  const totalPages = Math.ceil(listed.length / pageSize)
  const page = totalPages ? Math.min(requestedPage, totalPages) : 1
  const offset = (page - 1) * pageSize

  return {
    items: listed.slice(offset, offset + pageSize),
    page,
    pageSize,
    total: String(listed.length),
    totalPages,
  }
}

export function getFakeReferralStats(): RankedValue[] {
  return [
    ["telegram-channel", "18420"],
    ["friend", "12380"],
    ["tiktok-profile", "9860"],
    ["group-invite", "7450"],
    ["instagram-bio", "6120"],
    ["youtube", "4890"],
    ["partner-bot", "3710"],
    ["website", "2940"],
    ["qr-campaign", "1820"],
    ["summer-2026", "940"],
  ].map(([value, count]) => ({ value, count }))
}

export function getFakeOtherStats(): OtherStats {
  const languageCodes = [
    "en",
    "uk",
    "de",
    "es",
    "fr",
    "pl",
    "pt",
    "it",
    "tr",
    "cs",
    "nl",
    "ro",
    "id",
    "ru",
    "ar",
    "ja",
    "ko",
    "vi",
    "th",
    "sv",
    "fi",
    "da",
    "no",
    "hu",
    "el",
    "he",
    "hi",
    "sk",
    "bg",
    "lt",
  ]

  return {
    fileModeUsers: "28470",
    languages: languageCodes.map((value, index) => ({
      value,
      count: Math.max(120, 48_000 - index * 1_620).toString(),
    })),
    topDownloaders: [
      { value: "-1009876543210", count: "9567" },
      { value: "123456789", count: "1842" },
      { value: "839201756", count: "1720" },
      { value: "-1001122334455", count: "1688" },
      { value: "9007199254740993", count: "1541" },
      { value: "772510048", count: "1410" },
      { value: "-1005566778899", count: "1324" },
      { value: "631849205", count: "1298" },
      { value: "515902384", count: "1174" },
      { value: "-1004433221100", count: "1032" },
    ],
  }
}

export function getFakeHistory(): HistoryCsvRow[] {
  return fakeHistory
}
