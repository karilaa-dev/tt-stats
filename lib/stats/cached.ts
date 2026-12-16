import { cachedQuery } from "@/lib/db/query-cache"
import { getUserStatsRaw, getUserDownloadsRaw } from "./queries"
import { getUserActivityRaw } from "./user-activity"
import { getUserWrappedRaw, saveWrapped, readSavedWrapped } from "./wrapped"
import { getDownloadersRaw } from "@/lib/media/queries"
import type { HistoryFilters, UserActivityRange, WrappedSeason } from "./types"
export const getCachedUserWrapped = (userId: string, season: WrappedSeason) =>
  cachedQuery(
    "account-wrapped:v6",
    { userId, ...season, visibility: "account" },
    async () => {
      const generatedAt = Date.now()
      const data = await getUserWrappedRaw(
        userId,
        season.year,
        undefined,
        generatedAt
      )
      return data
        ? saveWrapped(userId, data, generatedAt)
        : readSavedWrapped(userId)
    }
  )
export const getCachedUserStats = (userId: string) =>
  cachedQuery("account-summary:v2", { userId, visibility: "account" }, () =>
    getUserStatsRaw(userId)
  )
export const getCachedUserActivity = (
  userId: string,
  range: UserActivityRange
) =>
  cachedQuery(
    "account-activity:v2",
    { userId, range, visibility: "account" },
    () => getUserActivityRaw(userId, range)
  )
export const getCachedUserDownloads = (
  userId: string,
  page: number,
  pageSize: number,
  _pool: undefined,
  filters: HistoryFilters
) =>
  cachedQuery(
    // v4: platform attribution, platform filter, and one row per popular post.
    "account-history:v4",
    {
      userId,
      page,
      pageSize,
      ...filters,
      platform: filters.platform ?? "all",
      category:
        filters.sort === "popular"
          ? "popular"
          : (filters.category ?? "history"),
      sort: filters.sort === "popular" ? "newest" : filters.sort,
      visibility: "account",
    },
    () => getUserDownloadsRaw(userId, page, pageSize, undefined, filters)
  )
export const getCachedDownloaders = (downloadId: string, page: number) =>
  cachedQuery("downloaders", { downloadId, page, visibility: "admin" }, () =>
    getDownloadersRaw(downloadId, page)
  )
