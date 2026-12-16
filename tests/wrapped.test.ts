import { describe, expect, it } from "vitest"
import { wrappedSeason, summarizeWrapped } from "@/lib/stats/wrapped"

describe("@ttgrab Wrapped", () => {
  it("opens in December 2026 and keeps the same year through January 2027 UTC", () => {
    const december = Date.UTC(2026, 11, 1)
    const january = Date.UTC(2027, 0, 1)
    const february = Date.UTC(2027, 1, 1)
    expect(wrappedSeason(december - 1)).toBeNull()
    for (const date of [december, january - 1])
      expect(wrappedSeason(date)).toEqual({ year: 2026, complete: false })
    for (const date of [january, february - 1])
      expect(wrappedSeason(date)).toEqual({ year: 2026, complete: true })
    expect(wrappedSeason(february)).toBeNull()
    expect(wrappedSeason(Date.UTC(2027, 11, 1))).toBeNull()
  })

  it("breaks streaks at gaps, keeps the first tied peak and handles sparse data", () => {
    const rows = [1, 4, 5, 6, 8, 9, 10].map((day) => ({
      day,
      videos: 1,
      audio: 0,
      albums: 0,
      instagram: 0,
      tiktok: 0,
    }))
    expect(summarizeWrapped([], null)).toBeNull()
    expect(summarizeWrapped(rows.slice(0, 1), null)).toMatchObject({
      downloads: 1,
      activeDays: 1,
      streak: { start: 1, days: 1 },
    })
    expect(summarizeWrapped(rows, null)).toMatchObject({
      downloads: 7,
      activeDays: 7,
      bestDay: { day: 1, count: 1 },
      streak: { start: 4, days: 3 },
    })
  })
})
