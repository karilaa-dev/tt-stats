import { describe, expect, it } from "vitest"
import {
  dashboardSearchString,
  parseDashboardSearch,
} from "@/lib/dashboard-search"
import { queryKeys } from "@/lib/stats/query-keys"
import { DOWNLOAD_PLATFORMS } from "@/lib/stats/types"
import { getFakeStatsBreakdown } from "@/lib/dev/fake-data"

describe("platform breakdown navigation", () => {
  it.each(["instagram", "x", "pinterest"])(
    "restores %s together with the audience and reporting period",
    (platform) => {
      const search = parseDashboardSearch(
        `?platform=${platform}&scope=groups&range=31d`
      )
      expect(search).toMatchObject({
        platform,
        scope: "groups",
        range: "31d",
      })
      expect(parseDashboardSearch(dashboardSearchString(search))).toEqual(
        search
      )
      expect(parseDashboardSearch("?platform=unknown").platform).toBe("all")
      expect(dashboardSearchString({ platform: "all" })).toBe("")
    }
  )

  it("keeps the X filter with the saved album history URL", () => {
    const filters = {
      platform: "x",
      mediaKind: "images",
      savedMediaOnly: true,
    } as const
    expect(parseDashboardSearch(dashboardSearchString(filters))).toMatchObject(
      filters
    )
  })

  it("keeps platform results in separate browser cache entries", () => {
    const keys = DOWNLOAD_PLATFORMS.map((platform) =>
      JSON.stringify(queryKeys.breakdown("all", "24h", platform))
    )
    expect(new Set(keys).size).toBe(5)
    const rankings = DOWNLOAD_PLATFORMS.map((platform) =>
      JSON.stringify(queryKeys.popularVideos("31d", 1, platform))
    )
    expect(new Set(rankings).size).toBe(5)
    expect(queryKeys.breakdown("all", "24h")).toEqual(
      queryKeys.breakdown("all", "24h", "all")
    )
  })

  it("supplies distinct sample totals and attributes audio only to TikTok", () => {
    const all = getFakeStatsBreakdown("all", "24h")
    const tiktok = getFakeStatsBreakdown("all", "24h", "tiktok")
    const instagram = getFakeStatsBreakdown("all", "24h", "instagram")
    const x = getFakeStatsBreakdown("all", "24h", "x")
    expect(BigInt(tiktok.downloads.total)).toBeLessThan(
      BigInt(all.downloads.total)
    )
    expect(BigInt(instagram.downloads.total)).toBeLessThan(
      BigInt(tiktok.downloads.total)
    )
    expect(instagram.music).toEqual({ total: "0", uniqueUsers: "0" })
    expect(BigInt(x.downloads.total)).toBeGreaterThan(0n)
    expect(BigInt(x.downloads.total)).toBeLessThan(BigInt(all.downloads.total))
    const pin = getFakeStatsBreakdown("all", "24h", "pinterest")
    expect(BigInt(pin.downloads.total)).toBeGreaterThan(0n)
    expect(pin.music).toEqual({ total: "0", uniqueUsers: "0" })
    expect(x.music).toEqual({ total: "0", uniqueUsers: "0" })
    expect(tiktok.music).toEqual(all.music)
  })
})
