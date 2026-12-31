import {
  getCachedUserStats,
  getCachedUserActivity,
  getCachedUserDownloads,
  getCachedDownloaders,
} from "@/lib/stats/cached"
import { initializeWebsiteSchema } from "@/lib/db/website"
import { canReadMedia } from "@/lib/media/access"
import { POPULAR_RANKING_VERSION } from "@/lib/media/types"
import { getUserActivityRaw } from "@/lib/stats/user-activity"
import { getUserWrappedRaw } from "@/lib/stats/wrapped"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { cancellableQuery } from "@/lib/db/cancellation"
import { DatabaseTask, withDatabaseTask } from "@/lib/tasks/server"
import { readFile } from "node:fs/promises"
import { Pool } from "pg"

import { getHistoryCsvResponse } from "@/lib/csv/history"
import { getPool } from "@/lib/db/pool"

import {
  getOtherStatsRaw,
  getOverviewRaw,
  getReferralStatsRaw,
  getManualRefreshRequestRaw,
  getStatsBreakdownRaw,
  getPlatformStatsBreakdownRaw,
  getStatsJobsRaw,
  getTimeSeriesRaw,
  getUserDownloadsRaw,
  getUserStatsRaw,
  requestStatsJobRunRaw,
  setStatsJobActiveRaw,
  updateStatsJobScheduleRaw,
} from "@/lib/stats/queries"

import {
  getDownloadersRaw,
  getPopularVideosRaw,
  getStoredMedia,
} from "@/lib/media/queries"

const run = process.env.RUN_DATABASE_INTEGRATION === "1"
const runPgCron = process.env.RUN_PG_CRON_INTEGRATION === "1"
const integration = describe.runIf(run)
const now = 2_000_074_937
const windowEnd = Math.floor(now / 3600) * 3600
let pool: Pool

integration("PostgreSQL statistics queries", () => {
  it("builds Wrapped from one account's in-year events through the current second", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const db = client as unknown as Pool
      const start = Date.UTC(2026, 0, 1) / 1000
      const end = Date.UTC(2027, 0, 1) / 1000
      await client.query(
        "INSERT INTO users(user_id) VALUES (998080), (998081), (998082)"
      )
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id, creator_username)
        VALUES (998080, 'tiktok', '998080', '@Demo'), (998081, 'instagram', 'reel', 'demo'),
          (998083, 'x', '1987654321098765432', 'excluded'),
          (998084, 'pinterest', '1098245059138853643', 'excluded')`)
      // X and Pinterest would add a third streak day, a winning creator, inline sends and
      // a popular video. Account 998082 has only X until the inline test.
      await client.query(
        `INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface)
        VALUES (998080, 998080, $1::bigint - 1, 'old', 'video', 'chat'),
          (998080, 998080, $1, 'post', 'video', 'chat'),
          (998080, 998081, $1, 'album', 'images', 'chat'),
          (998080, NULL, $1::bigint + 86400, 'legacy', 'video', 'chat'),
          (998080, 998083, $1::bigint + 172800, 'x mixed', 'video', 'inline'),
          (998080, 998083, $1::bigint + 172801, 'x repeat', 'video', 'chat'),
          (998080, 998083, $1::bigint + 172802, 'x album', 'images', 'chat'),
          (998080, 998084, $1::bigint + 172804, 'pin album', 'images', 'inline'),
          (998080, 998084, $1::bigint + 172805, 'pin video', 'video', 'chat'),
          (998082, 998083, $1::bigint + 172803, 'x only', 'video', 'inline'),
          (998080, 998080, NULL, 'undated', 'video', 'chat'),
          (998081, 998080, $1, 'another account', 'video', 'chat')`,
        [start]
      )
      await client.query(
        `INSERT INTO music(user_id, downloaded_at, video_id)
        VALUES (998080, $1::bigint + 1, 998080), (998080, $2::bigint - 1, 998082),
          (998080, $2, 998080), (998081, $1, 998080)`,
        [start, end]
      )
      const day = start / 86400
      expect(
        await getUserWrappedRaw("998080", 2026, db, start * 1000)
      ).toMatchObject({
        downloads: 2,
        activeDays: 1,
        creator: null,
      })
      expect(
        await getUserWrappedRaw("998080", 2026, db, (end + 10) * 1000)
      ).toEqual({
        downloads: 5,
        videos: 2,
        audio: 2,
        albums: 1,
        tiktok: 3,
        instagram: 1,
        firstDay: day,
        activeDays: 3,
        bestDay: { day, count: 3 },
        streak: { start: day, days: 2 },
        creator: { username: "demo", platform: "tiktok", count: 2 },
        sharedVideos: 1,
        videoHighlights: [
          {
            platform: "tiktok",
            videoId: "998080",
            downloadId: expect.stringMatching(/^\d+$/u),
            url: "https://www.tiktok.com/@Demo/video/998080",
            day,
            otherUsers: 1,
            laterUsers: 1,
            first: false,
          },
        ],
      })
      expect(await getUserWrappedRaw("998082", 2026, db, end * 1000)).toBeNull()
      // Inline is a subset of the same downloads, scoped to the sender.
      await client.query(
        `INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface)
        VALUES (998082, 998080, $1, 'one', 'video', 'inline'),
          (998082, 998080, $1, 'repeat', 'video', 'inline'),
          (998082, 998081, $1, 'different', 'video', 'inline'),
          (998082, 998080, $1, 'ordinary download', 'video', 'chat'),
          (998082, 998081, $1, 'image post', 'images', 'inline'),
          (998080, 998080, $1, 'another sender', 'video', 'inline'),
          (998082, NULL, $1::bigint+1, 'legacy', 'video', 'inline'),
          (998082, 998080, $2, 'next year', 'video', 'inline')`,
        [start, end]
      )
      expect(
        await getUserWrappedRaw("998082", 2026, db, start * 1000)
      ).toMatchObject({
        downloads: 5,
        videos: 4,
        inline: { sends: 3, videos: 2 },
      })
      expect(
        (await getUserWrappedRaw("998082", 2026, db, (end + 1) * 1000))?.inline
      ).toEqual({ sends: 4, videos: null })
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("ranks distinct people in the recap year and verifies first discoveries across all time", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const start = Date.UTC(2026, 0, 1) / 1000
      await client.query(`INSERT INTO users(user_id)
        VALUES (998090), (998091), (998092), (998093), (998094), (-998090), (0)
        ON CONFLICT DO NOTHING`)
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id, canonical_link)
        VALUES (998090, 'instagram', 'best', 'https://www.instagram.com/reel/best/?share=private'),
          (998091, 'tiktok', '998091', 'https://vm.tiktok.com/expires/'),
          (998092, 'tiktok', '998092', NULL), (998093, 'instagram', 'solo', NULL)`)
      await client.query(
        `INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface)
         SELECT person, post, $1::bigint + delta, 'private share', kind, 'chat'
         FROM (VALUES
           (998091,998090,-1,'video'), (998094,998090,-1,'video'), (998090,998090,1,'video'),
           (998091,998090,2,'video'), (998092,998090,3,'video'),
           (998093,998090,4,'video'), (998093,998090,5,'video'),
           (998094,998090,6,'video'),
           (998090,998091,86400,'video'), (998090,998091,86401,'video'),
           (998092,998091,86402,'video'), (998092,998091,86403,'video'),
           (998093,998091,86404,'video'), (-998090,998091,86405,'video'),
           (0,998091,86406,'video'), (998094,998091,86407,'images'),
           (998094,998091,31536000,'video'),
           (998090,998092,90000,'video'), (998091,998092,NULL,'video'),
           (998092,998092,90001,'video'), (998093,998092,90002,'video'),
           (998094,998092,90003,'video'),
           (998090,998093,91000,'video')
         ) v(person,post,delta,kind)`,
        [start]
      )
      await client.query(
        "UPDATE videos SET shared_link='https://tiktok.com/@creator/video/998091?tracking=expired' WHERE user_id=998090 AND video_details_id=998091"
      )
      const read = (seconds: number) =>
        getUserWrappedRaw(
          "998090",
          2026,
          client as unknown as Pool,
          (start + seconds) * 1000
        )
      expect((await read(1))?.videoHighlights).toEqual([])
      const recap = await read(31536001)
      expect(recap?.sharedVideos).toBe(3)
      expect(recap?.videoHighlights).toMatchObject([
        {
          platform: "instagram",
          videoId: "best",
          url: "https://www.instagram.com/reel/best/",
          day: start / 86400,
          otherUsers: 4,
          laterUsers: 2,
          first: false,
        },
        { videoId: "998092", otherUsers: 3, laterUsers: 3, first: false },
        {
          platform: "tiktok",
          videoId: "998091",
          url: "https://www.tiktok.com/@creator/video/998091",
          day: start / 86400 + 1,
          otherUsers: 2,
          laterUsers: 2,
          first: true,
          leadSeconds: 2,
        },
      ])
      expect(recap?.videoHighlights[0]).not.toHaveProperty("leadSeconds")
      // A post that wins all three highlights should only appear once.
      await client.query(
        "DELETE FROM videos WHERE video_details_id = 998090 AND downloaded_at < $1",
        [start]
      )
      expect((await read(31536001))?.videoHighlights).toMatchObject([
        {
          videoId: "best",
          first: true,
          otherUsers: 4,
          laterUsers: 4,
          leadSeconds: 1,
        },
      ])
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("merges audio and post downloads without ID collisions and compares audio independently", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const db = client as unknown as Pool
      await client.query(
        "INSERT INTO users(user_id) VALUES (998090), (998091), (998092)"
      )
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id, creator_username, telegram_bot_id, telegram_files)
        VALUES (998090, 'tiktok', '7539876543210000090', 'audio_creator', 123,
          '[{"position":0,"media_type":"video","file_id":"video","file_unique_id":"video-unique"}]')`)
      await client.query(`INSERT INTO videos(pk_id,user_id,video_details_id,downloaded_at,shared_link,media_kind,delivery_surface) VALUES
        (998090,998090,998090,1700000010,'https://vm.tiktok.com/audio-post','video','chat'),
        (998091,998092,998090,1600000000,'https://vm.tiktok.com/video-only','video','chat')`)
      await client.query(`INSERT INTO music(pk_id,user_id,downloaded_at,video_id) VALUES
        (998090,998090,1700000000,7539876543210000090),
        (998091,998090,1700000010,7539876543210000090),
        (998092,998091,1700000020,7539876543210000090),
        (998093,998090,NULL,7539876543210000091)`)
      const base = {
        mediaKind: "all",
        discovery: "all",
        sort: "newest",
      } as const
      const history = await getUserDownloadsRaw("998090", 1, 20, db, base)
      expect(history.total).toBe("4")
      expect(new Set(history.items.map((item) => item.id)).size).toBe(4)
      expect(
        history.items.filter((item) => item.mediaKind === "audio")
      ).toHaveLength(3)
      const audio = history.items.find((item) => item.id === "audio:998090")!
      expect(audio).toMatchObject({
        platform: "tiktok",
        videoId: "7539876543210000090",
        canonicalUrl:
          "https://www.tiktok.com/@audio_creator/video/7539876543210000090",
        // The post's saved video provides the sound for the audio player.
        hasSavedMedia: true,
        videoDetailsId: null,
        otherUniqueChats: "1",
        isFirstDownloader: true,
      })
      const unknown = history.items.at(-1)!
      expect(unknown).toMatchObject({
        id: "audio:998093",
        platform: "tiktok",
        downloadedAt: null,
        videoId: "7539876543210000091",
        canonicalUrl: "https://www.tiktok.com/@/video/7539876543210000091",
        isFirstDownloader: null,
        hasSavedMedia: false,
      })
      const second = await getUserDownloadsRaw("998090", 2, 2, db, base)
      expect(second.items.map((item) => item.id)).toEqual([
        "audio:998090",
        "audio:998093",
      ])
      expect(
        (
          await getUserDownloadsRaw("998090", 1, 20, db, {
            ...base,
            mediaKind: "audio",
          })
        ).total
      ).toBe("3")
      expect(
        (
          await getUserDownloadsRaw("998090", 1, 20, db, {
            ...base,
            mediaKind: "video",
          })
        ).total
      ).toBe("1")
      expect(
        (
          await getUserDownloadsRaw("998090", 1, 20, db, {
            ...base,
            savedMediaOnly: true,
          })
        ).items.map((item) => item.id)
      ).toEqual(["audio:998091", "998090", "audio:998090"])
      // Music records are TikTok sounds only.
      for (const [platform, total] of [
        ["tiktok", "4"],
        ["instagram", "0"],
        ["x", "0"],
        ["all", "4"],
      ] as const)
        expect(
          (
            await getUserDownloadsRaw("998090", 1, 20, db, {
              ...base,
              platform,
            })
          ).total
        ).toBe(total)
      // Popular lists the repeated sound once, keeping the newest event.
      const popularAudio = await getUserDownloadsRaw("998090", 1, 20, db, {
        ...base,
        mediaKind: "audio",
        category: "popular",
      })
      expect(
        popularAudio.items.map((item) => [item.id, item.timesDownloaded])
      ).toEqual([
        ["audio:998091", "2"],
        ["audio:998093", "1"],
      ])
      const sound = await getStoredMedia("audio:998090", db)
      expect(sound?.telegram_files?.[0]?.media_type).toBe("video")
      expect(
        (await getStoredMedia("audio:998093", db))?.telegram_files
      ).toBeNull()
      const owner = {
        admin: false,
        user: { id: "998090", name: "Owner", username: null },
      }
      const listener = {
        admin: false,
        user: { id: "998091", name: "Listener", username: null },
      }
      // The same sound downloaded by another chat stays private to that chat.
      expect(await canReadMedia(owner, "audio:998090", db)).toBe(true)
      expect(await canReadMedia(listener, "audio:998090", db)).toBe(false)
      expect(await canReadMedia(listener, "audio:998092", db)).toBe(true)
      expect(
        await canReadMedia({ admin: false, user: null }, "audio:998090", db)
      ).toBe(false)
      expect(
        await canReadMedia({ admin: true, user: null }, "audio:998090", db)
      ).toBe(true)
      for (const discovery of ["all", "others", "first"] as const) {
        const ranked = await getUserDownloadsRaw("998090", 1, 20, db, {
          ...base,
          mediaKind: "audio",
          category: "popular",
          discovery,
          from: 1700000005,
        })
        expect(ranked.items.map((item) => item.id)).toEqual(["audio:998091"])
        expect(ranked.items[0]?.isFirstDownloader).toBe(true)
      }
      expect(await getUserStatsRaw("998090", db)).toMatchObject({
        downloads: "4",
        audio: "3",
        images: "0",
        uniqueVideos: "1",
        firstDownloadAt: 1700000000,
        latestDownloadAt: 1700000010,
      })
      expect(
        (await getUserActivityRaw("998090", "all", db)).points.reduce(
          (sum, point) => sum + point.count,
          0
        )
      ).toBe(3)
      await client.query(
        "UPDATE music SET downloaded_at = NULL WHERE pk_id = 998092"
      )
      const uncertain = await getUserDownloadsRaw("998090", 1, 20, db, base)
      expect(
        uncertain.items.find((item) => item.id === audio.id)?.isFirstDownloader
      ).toBeNull()
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })
  it("joins platform metadata and stored engagement once, orders categories, and separates cached filters", async () => {
    await pool.query("INSERT INTO users(user_id) VALUES (998080), (998081)")
    await pool.query(`INSERT INTO video_details(pk_id,platform,platform_video_id,creator_username,canonical_link,views_display,likes_display) VALUES
      (998080,'tiktok','7539876543210000080','alice','https://www.tiktok.com/@alice/video/7539876543210000080?tracking=1',' 1.2M ',' 0 '),
      (998081,'tiktok','7539876543210000081','bob',null,' ','25'),
      (998082,'tiktok','7539876543210000082',null,null,'0',null)`)
    await pool.query(`INSERT INTO videos(pk_id,user_id,video_details_id,downloaded_at,shared_link,media_kind,delivery_surface) VALUES
      (998080,998080,998080,1700000000,'https://vm.tiktok.com/ABC','video','chat'),
      (998081,998080,998081,1700000000,'https://vm.tiktok.com/DEF','video','chat'),
      (998082,998080,998082,null,'https://vm.tiktok.com/GHI','video','chat'),
      (998083,998081,998080,1700000001,'https://vm.tiktok.com/ABC','video','chat'),
      (998084,998080,null,1699999999,'https://example.test/legacy','video','chat')`)
    const base = {
      mediaKind: "all",
      discovery: "all",
      category: "history",
      sort: "newest",
    } as const
    try {
      const newest = await getCachedUserDownloads(
        "998080",
        1,
        20,
        undefined,
        base
      )
      expect(newest.items.map((row) => row.id)).toEqual([
        "998081",
        "998080",
        "998084",
        "998082",
      ])
      expect(newest.items[1]).toMatchObject({
        videoId: "7539876543210000080",
        canonicalUrl: "https://www.tiktok.com/@alice/video/7539876543210000080",
        viewsDisplay: "1.2M",
        likesDisplay: "0",
      })
      expect(newest.items[0]).toMatchObject({
        viewsDisplay: null,
        likesDisplay: "25",
      })
      expect(newest.items[3]).toMatchObject({
        viewsDisplay: "0",
        likesDisplay: null,
      })
      expect(newest.items[2]).toMatchObject({
        videoId: null,
        canonicalUrl: null,
        viewsDisplay: null,
        likesDisplay: null,
      })
      const oldest = await getCachedUserDownloads("998080", 1, 20, undefined, {
        ...base,
        sort: "oldest",
      })
      expect(oldest.items.map((row) => row.id)).toEqual([
        "998084",
        "998080",
        "998081",
        "998082",
      ])
      const popular = await getCachedUserDownloads("998080", 1, 20, undefined, {
        ...base,
        category: "popular",
        sort: "oldest",
      })
      expect(popular.items.map((row) => row.id)).toEqual([
        "998080",
        "998084",
        "998081",
        "998082",
      ])
      expect(popular.items[0]).toMatchObject({
        viewsDisplay: "1.2M",
        likesDisplay: "0",
      })
      const page1 = await getUserDownloadsRaw("998080", 1, 2, pool, {
        ...base,
        sort: "oldest",
      })
      const page2 = await getUserDownloadsRaw("998080", 2, 2, pool, {
        ...base,
        sort: "oldest",
      })
      expect([...page1.items, ...page2.items]).toEqual(oldest.items)
      const locker = await pool.connect()
      try {
        await locker.query("BEGIN")
        await locker.query(
          "LOCK TABLE public.videos,public.video_details IN ACCESS EXCLUSIVE MODE"
        )
        const cached = await getCachedUserDownloads(
          "998080",
          1,
          20,
          undefined,
          { ...base, category: "popular", sort: "oldest" }
        )
        expect(cached).toEqual(popular)
      } finally {
        await locker.query("ROLLBACK")
        locker.release()
      }
    } finally {
      await pool.query("DELETE FROM videos WHERE user_id IN (998080,998081)")
      await pool.query(
        "DELETE FROM video_details WHERE pk_id BETWEEN 998080 AND 998082"
      )
      await pool.query("DELETE FROM users WHERE user_id IN (998080,998081)")
    }
  })
  it("filters saved media before pagination and discovery without exposing file IDs", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const db = client as unknown as Pool
      await client.query("INSERT INTO users(user_id) VALUES (998051), (998052)")
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id, telegram_bot_id, telegram_files) VALUES
        (998051, 'tiktok', 'saved-video', 123, '[{"position":0,"media_type":"video","file_id":"private-saved-video","file_unique_id":"unique-saved-video"}]'),
        (998052, 'instagram', 'saved-album', 123, '[{"position":0,"media_type":"photo","file_id":"private-saved-photo","file_unique_id":"unique-saved-photo"}]'),
        (998053, 'tiktok', 'without-file-id', NULL, NULL)`)
      await client.query(`INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface, cache_hit) VALUES
        (998051, 998051, 1700000000, 'https://example.test/saved-first', 'video', 'chat', false),
        (998051, 998051, 1700000001, 'https://example.test/saved-repeat', 'video', 'chat', true),
        (998052, 998051, 1700000002, 'https://example.test/saved-other', 'video', 'chat', true),
        (998051, 998052, 1700000003, 'https://example.test/album', 'images', 'chat', false),
        (998051, 998053, 1700000004, 'https://example.test/no-media', 'video', 'chat', true),
        (998051, NULL, 1700000005, 'https://example.test/saved-first', 'video', 'chat', true)`)
      const all = await getUserDownloadsRaw("998051", 1, 20, db)
      expect(all.total).toBe("5")
      expect(all.items.map((item) => item.hasSavedMedia)).toEqual([
        false,
        false,
        true,
        true,
        true,
      ])
      for (const sort of ["newest", "popular"] as const) {
        const filters = {
          mediaKind: "all" as const,
          discovery: "all" as const,
          sort,
          savedMediaOnly: true,
        }
        // Popular merges the two downloads of the same saved video.
        const popular = sort === "popular"
        const first = await getUserDownloadsRaw("998051", 1, 2, db, filters)
        const last = await getUserDownloadsRaw("998051", 99, 2, db, filters)
        expect(first).toMatchObject({
          total: popular ? "2" : "3",
          totalPages: popular ? 1 : 2,
          page: 1,
        })
        expect(first.items).toHaveLength(2)
        expect(last).toMatchObject({
          total: popular ? "2" : "3",
          page: popular ? 1 : 2,
        })
        expect(last.items).toHaveLength(popular ? 2 : 1)
        if (popular)
          expect(
            first.items.find((item) => item.videoDetailsId === "998051")
          ).toMatchObject({ timesDownloaded: "2", downloadedAt: 1700000001 })
        expect(
          [...first.items, ...last.items].every((item) => item.hasSavedMedia)
        ).toBe(true)
        expect(JSON.stringify(first)).not.toMatch(
          /private-saved|telegram_files|file_id/
        )
        for (const discovery of ["others", "first"] as const) {
          const filtered = await getUserDownloadsRaw("998051", 1, 20, db, {
            ...filters,
            discovery,
            from: 1700000001,
            until: 1700000004,
          })
          expect(filtered.total).toBe("1")
          expect(filtered.items[0]).toMatchObject({
            downloadedAt: 1700000001,
            hasSavedMedia: true,
            otherUniqueChats: "1",
            isFirstDownloader: true,
          })
        }
        const album = await getUserDownloadsRaw("998051", 1, 20, db, {
          ...filters,
          mediaKind: "images",
        })
        expect(album.total).toBe("1")
        expect(album.items[0]?.mediaKind).toBe("images")
        const instagram = await getUserDownloadsRaw("998051", 1, 20, db, {
          ...filters,
          platform: "instagram",
        })
        expect(instagram.items.map((item) => item.platform)).toEqual([
          "instagram",
        ])
        expect(instagram.items[0]?.mediaKind).toBe("images")
      }
      // Legacy downloads without video details belong to All platforms only.
      for (const [platform, total] of [
        ["all", "5"],
        ["tiktok", "3"],
        ["instagram", "1"],
      ] as const)
        expect(
          (
            await getUserDownloadsRaw("998051", 1, 20, db, {
              mediaKind: "all",
              discovery: "all",
              sort: "newest",
              platform,
            })
          ).total
        ).toBe(total)
      await client.query(
        "UPDATE video_details SET telegram_files = NULL, telegram_bot_id = NULL WHERE pk_id IN (998051, 998052)"
      )
      expect(
        (
          await getUserDownloadsRaw("998051", 1, 20, db, {
            mediaKind: "all",
            discovery: "all",
            sort: "popular",
            savedMediaOnly: true,
          })
        ).total
      ).toBe("0")
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("keeps legacy entries in the large-account fallback while filtering only stable IDs", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query("INSERT INTO users(user_id) VALUES (998031), (998032)")
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id)
        SELECT n, 'tiktok', 'large-history-' || n FROM generate_series(550000, 570000) n`)
      await client.query(`INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface)
        SELECT 998031, n, 1700000000, 'https://example.test/large-history/' || n, 'video', 'chat'
        FROM generate_series(550000, 570000) n`)
      await client.query(`INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface) VALUES
        (998032, 550000, 1700000001, 'https://example.test/stable-alias', 'video', 'chat'),
        (998031, NULL, 1700000002, 'https://example.test/shared-legacy', 'video', 'chat'),
        (998032, NULL, 1700000003, 'https://example.test/shared-legacy', 'video', 'chat')`)
      const adapter = client as unknown as Pool
      const result = await getUserDownloadsRaw("998031", 1, 20, adapter, {
        mediaKind: "all",
        discovery: "all",
        sort: "popular",
      })
      expect(result.total).toBe("20002")
      expect(result.items[0]).toMatchObject({
        videoDetailsId: "550000",
        otherUniqueChats: "1",
        isFirstDownloader: true,
      })
      expect(result.items[1]).toMatchObject({
        videoDetailsId: null,
        otherUniqueChats: "0",
        isFirstDownloader: null,
      })
      const others = await getUserDownloadsRaw("998031", 1, 20, adapter, {
        mediaKind: "all",
        discovery: "others",
        sort: "popular",
      })
      expect(others.total).toBe("1")
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("runs the read-only diagnostic command and redacts query plans and records", async () => {
    // This suite requires an isolated test database. Separate CLI connections
    // need committed fixtures, removed in finally before subsequent tests.
    await pool.query("INSERT INTO users(user_id) VALUES (998041)")
    await pool.query(
      "INSERT INTO video_details(pk_id, platform, platform_video_id) VALUES (998041, 'tiktok', 'diagnostic-sentinel')"
    )
    try {
      await pool.query(`INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface)
        VALUES (998041, 998041, 1700000000, 'https://example.test/private-diagnostic-sentinel', 'video', 'chat')`)
      for (const flags of [[], ["--explain"]]) {
        const process = Bun.spawn(
          ["bun", "scripts/diagnose-history.ts", "998041", ...flags],
          {
            env: {
              ...globalThis.process.env,
              DB_URL: globalThis.process.env.TEST_DB_URL,
            },
            stdout: "pipe",
            stderr: "pipe",
          }
        )
        const [stdout, stderr, exit] = await Promise.all([
          new Response(process.stdout).text(),
          new Response(process.stderr).text(),
          process.exited,
        ])
        expect(exit, stderr).toBe(0)
        expect(stdout).toContain('"read_only":true')
        expect(stdout).toContain(
          flags.length ? '"event":"plan"' : '"event":"history.completed"'
        )
        expect(stdout + stderr).not.toMatch(
          /998041|diagnostic-sentinel|postgresql:\/\/|SELECT|Index Cond|Filter|Cache Key/
        )
      }
    } finally {
      await pool.query("DELETE FROM videos WHERE user_id = 998041")
      await pool.query("DELETE FROM video_details WHERE pk_id = 998041")
      await pool.query("DELETE FROM users WHERE user_id = 998041")
    }
  })

  it("keeps legacy history but never compares its links or assigns downloader badges", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query("INSERT INTO users(user_id) VALUES (998003), (998004)")
      await client.query(`INSERT INTO videos(user_id, downloaded_at, shared_link, media_kind, delivery_surface)
        SELECT CASE WHEN n <= 2271 THEN 998003 ELSE 998004 END, 1700000000 + n,
          'https://example.test/legacy-performance/' || ((n - 1) % 5000), 'video', 'chat'
        FROM generate_series(1, 102271) n`)
      await client.query("ANALYZE videos")
      await client.query("SET LOCAL statement_timeout = '1500ms'")
      const execute = vi.fn((text: string, values: unknown[]) =>
        client.query(text, values)
      )
      const adapter = { query: execute } as unknown as Pool
      for (const sort of ["popular", "newest"] as const) {
        const result = await getUserDownloadsRaw("998003", 1, 20, adapter, {
          mediaKind: "all",
          discovery: "all",
          sort,
        })
        expect(result.total).toBe("2271")
        expect(result.items).toHaveLength(20)
        expect(
          result.items.every(
            (item) =>
              item.otherUniqueChats === "0" && item.isFirstDownloader === null
          )
        ).toBe(true)
      }
      for (const discovery of ["others", "first"] as const) {
        const result = await getUserDownloadsRaw("998003", 1, 20, adapter, {
          mediaKind: "all",
          discovery,
          sort: "popular",
        })
        expect(result.total).toBe("0")
        expect(result.items).toEqual([])
      }
      // The old path scanned the entire table four times for 2,271 legacy links.
      expect(
        execute.mock.calls.filter(([sql]) => sql.includes("WITH identities AS"))
      ).toHaveLength(0)
      expect(
        execute.mock.calls.every(
          ([sql]) => !sql.includes("md5(") && !sql.includes("shared_link =")
        )
      ).toBe(true)
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })
  it("reuses comparisons when a date filter selects a later repeat of the same post", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query("INSERT INTO users(user_id) VALUES (998001), (998002)")
      await client.query(
        "INSERT INTO video_details(pk_id, platform, platform_video_id) VALUES (998010, 'tiktok', 'cached-stable-post')"
      )
      await client.query(`INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface)
        VALUES (998001, 998010, 1700000000, 'https://example.test/repeated-cache', 'video', 'chat'),
          (998001, 998010, 1700000100, 'https://example.test/repeated-cache', 'video', 'chat'),
          (998002, 998010, 1700000200, 'https://example.test/repeated-cache', 'video', 'chat')`)
      const execute = vi.fn((text: string, values: unknown[]) =>
        client.query(text, values)
      )
      const adapter = { query: execute } as unknown as Pool
      const filters = {
        mediaKind: "all",
        discovery: "first",
        sort: "popular",
      } as const
      const all = await getUserDownloadsRaw("998001", 1, 20, adapter, filters)
      // Both downloads are one post in Popular, shown at the newest download.
      expect(all.total).toBe("1")
      expect(all.items[0]).toMatchObject({
        downloadedAt: 1700000100,
        timesDownloaded: "2",
      })
      const filtered = await getUserDownloadsRaw("998001", 1, 20, adapter, {
        ...filters,
        from: 1700000050,
      })
      expect(filtered.total).toBe("1")
      expect(filtered.items[0]).toMatchObject({
        downloadedAt: 1700000100,
        otherUniqueChats: "1",
        isFirstDownloader: true,
      })
      expect(
        execute.mock.calls.filter(([sql]) => sql.includes("WITH identities AS"))
      ).toHaveLength(1)
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("keeps a tracked CSV cancellable until its stream finishes", async () => {
    const task = new DatabaseTask()
    const response = await withDatabaseTask(task, () =>
      getHistoryCsvResponse("1")
    )
    expect(response.status).toBe(200)
    expect(task.status().phase).toBe("Exporting downloads")
    task.controller.abort()
    await expect(response.text()).rejects.toThrow()
    expect((await getPool().query("SELECT 1 AS healthy")).rows[0].healthy).toBe(
      1
    )
  })
  it("reuses completed popularity comparisons across pages and discovery filters", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query(
        "INSERT INTO video_details(pk_id, platform, platform_video_id) VALUES (998020, 'tiktok', 'cached-across-pages')"
      )
      await client.query(
        "UPDATE videos SET video_details_id = 998020 WHERE user_id IN (1, 2)"
      )
      const execute = vi.fn((text: string, values: unknown[]) =>
        client.query(text, values)
      )
      const adapter = { query: execute } as unknown as Pool
      await getUserDownloadsRaw("1", 1, 1, adapter, {
        mediaKind: "all",
        discovery: "all",
        sort: "popular",
      })
      const comparisons = () =>
        execute.mock.calls.filter(([sql]) => sql.includes("WITH identities AS"))
          .length
      expect(comparisons()).toBe(1)
      await getUserDownloadsRaw("1", 2, 1, adapter, {
        mediaKind: "all",
        discovery: "others",
        sort: "popular",
      })
      expect(comparisons()).toBe(1)
      await getUserDownloadsRaw("2", 1, 1, adapter, {
        mediaKind: "all",
        discovery: "others",
        sort: "popular",
      })
      expect(comparisons()).toBe(2)
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("cancels the actual PostgreSQL query even when the read pool is full", async () => {
    const readPool = new Pool({
      connectionString: process.env.TEST_DB_URL,
      max: 1,
      application_name: "tt-stats-cancellation-test",
      statement_timeout: 5000,
    })
    const controller = new AbortController()
    const query = cancellableQuery(
      readPool,
      "SELECT pg_sleep(10)",
      [],
      controller.signal
    ).then(
      () => "unexpected completion",
      (error) => error.code
    )
    try {
      let active = false
      for (let attempt = 0; attempt < 100; attempt++) {
        const result = await pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE application_name = 'tt-stats-cancellation-test' AND state = 'active'"
        )
        if (result.rowCount) {
          active = true
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      expect(active).toBe(true)
      const started = Date.now()
      controller.abort()
      expect(await query).toBe("57014")
      expect(Date.now() - started).toBeLessThan(2000)
      expect(
        (await readPool.query("SELECT 1 AS healthy")).rows[0].healthy
      ).toBe(1)
    } finally {
      controller.abort()
      await query
      await readPool.end()
    }
  })
  beforeAll(async () => {
    const connectionString = process.env.TEST_DB_URL
    if (
      !connectionString ||
      !new URL(connectionString).pathname.includes("test")
    )
      throw new Error(
        "An explicit isolated TEST_DB_URL with a test database name is required"
      )
    process.env.DB_URL = connectionString
    pool = new Pool({ connectionString })
    await initializeWebsiteSchema(pool)
    await pool.query("TRUNCATE tt_stats_web.query_cache")
    await pool.query("DROP SCHEMA IF EXISTS tt_stats_cache CASCADE")
    await pool.query("DROP TABLE IF EXISTS music, videos, users CASCADE")
    await pool.query("DROP TABLE IF EXISTS video_details CASCADE")
    await pool.query(
      await readFile(
        new URL("../fixtures/tt-bot-v6.0.10.sql", import.meta.url),
        "utf8"
      )
    )
    // Model the bot's Pinterest migration without editing the frozen release fixture.
    await pool.query(`ALTER TABLE public.video_details
      DROP CONSTRAINT video_details_platform_check,
      ADD CONSTRAINT video_details_platform_check CHECK (platform IN ('tiktok', 'instagram', 'x', 'pinterest'))`)
    await pool.query(
      `INSERT INTO users (user_id, registered_at, lang, link, file_mode) VALUES
       (1, $1, 'en', 'alpha', TRUE),
       (2, $2, 'uk', 'beta', FALSE),
       (-10, $3, 'en', 'alpha', TRUE),
       (-20, $4, 'de', NULL, FALSE),
       (0, $5, 'zz', 'zero', TRUE),
       (3, NULL, 'fr', 'null-time', TRUE),
       (4, $6, 'es', 'unfinished', TRUE),
       (5, $7, 'it', 'future', TRUE),
       (6, 0, 'pt', 'invalid-epoch', TRUE)`,
      [
        windowEnd - 10,
        windowEnd - 86_400,
        windowEnd - 20,
        windowEnd - 700_000,
        windowEnd - 5,
        windowEnd + 10,
        now + 100,
      ]
    )
    await pool.query(
      `INSERT INTO videos (user_id, downloaded_at, shared_link, media_kind, delivery_surface, delivery_mode, cache_hit) VALUES
       (1, $1, 'https://example.test/new', 'video', 'chat', 'media', TRUE),
       (1, $2, 'https://example.test/images,"quoted"', 'images', 'inline', NULL, FALSE),
       (1, $3, 'https://example.test/old', 'video', 'chat', 'document', FALSE),
       (2, $4, 'https://example.test/boundary', 'video', 'chat', 'media', FALSE),
       (-10, $5, 'https://example.test/group-image', 'images', 'chat', 'media', FALSE),
       (-20, $6, 'https://example.test/group-old', 'video', 'chat', 'media', FALSE),
       (0, $7, 'https://example.test/zero', 'video', 'chat', 'media', FALSE),
       (3, NULL, 'https://example.test/null-time', 'video', 'chat', 'media', FALSE),
       (4, $8, 'https://example.test/unfinished', 'video', 'chat', 'media', FALSE),
       (5, $9, 'https://example.test/future', 'video', 'chat', 'media', FALSE),
       (6, 0, 'https://example.test/invalid-epoch', 'video', 'chat', 'media', FALSE)`,
      [
        windowEnd - 10,
        windowEnd - 20,
        windowEnd - 86_401,
        windowEnd - 86_400,
        windowEnd - 30,
        windowEnd - 700_000,
        windowEnd - 2,
        windowEnd + 10,
        now + 100,
      ]
    )
    await pool.query(
      `INSERT INTO music (user_id, downloaded_at, video_id) VALUES
       (1, $1, 101), (2, $2, 102), (-10, $3, 103), (0, $4, 104),
       (6, 0, 105)`,
      [windowEnd - 10, windowEnd - 86_400, windowEnd - 20, windowEnd - 1]
    )
    const schema = await readFile(
      new URL("../../database/001_stats_snapshot_schema.sql", import.meta.url),
      "utf8"
    )
    await pool.query(schema)
    await pool.query(
      "CALL tt_stats_cache.refresh_rolling_24h(to_timestamp($1))",
      [now]
    )
    await pool.query("CALL tt_stats_cache.refresh_daily(to_timestamp($1))", [
      now,
    ])
  })

  afterAll(async () => {
    if (pool) await pool.end()
    await getPool().end()
  })

  it("serves repeated interactive requests without reading locked bot source tables", async () => {
    const reads = () =>
      Promise.all([
        getCachedUserStats("1"),
        getCachedUserActivity("1", "90d"),
        getCachedUserDownloads("1", 1, 20, undefined, {
          sort: "newest",
          mediaKind: "all",
          discovery: "all",
          savedMediaOnly: false,
        }),
        getCachedDownloaders("1", 1),
      ])
    const first = await reads()
    const locker = await pool.connect()
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      await locker.query("BEGIN")
      await locker.query(
        "LOCK TABLE public.users, public.videos, public.music, public.video_details IN ACCESS EXCLUSIVE MODE"
      )
      const cached = await Promise.race([
        reads(),
        new Promise((_, reject) => {
          timeout = setTimeout(
            () =>
              reject(new Error("Cached requests read locked source tables")),
            1500
          )
        }),
      ])
      expect(cached).toEqual(first)
    } finally {
      clearTimeout(timeout)
      await locker.query("ROLLBACK")
      locker.release()
    }
  })

  it("returns overview and exact scoped breakdown counts as strings", async () => {
    const overview = await getOverviewRaw(pool)
    expect(overview.users.all.chats).toBe("2")
    expect(overview.groups.all.chats).toBe("2")
    expect(overview.users.last24Hours.downloads).toEqual({
      total: "3",
      uniqueUsers: "2",
      images: "1",
      uniqueImageUsers: "1",
      cacheHits: "1",
    })
    const allChats = await getStatsBreakdownRaw("all", "24h", pool)
    expect(allChats.chats).toBe("3")
    expect(allChats.downloads.cacheHits).toBe("1")
  })

  it("distinguishes an empty platform snapshot from a snapshot awaiting its first refresh", async () => {
    const empty = await getPlatformStatsBreakdownRaw(
      "all",
      "24h",
      "instagram",
      pool
    )
    expect(empty.downloads).toEqual({
      total: "0",
      uniqueUsers: "0",
      images: "0",
      uniqueImageUsers: "0",
      cacheHits: "0",
    })
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query(
        "DELETE FROM tt_stats_cache.platform_breakdown WHERE platform = 'instagram' AND scope = 'all' AND range = '24h'"
      )
      await expect(
        getPlatformStatsBreakdownRaw(
          "all",
          "24h",
          "instagram",
          client as unknown as Pool
        )
      ).rejects.toMatchObject({ kind: "snapshotsMissing" })
      expect(
        (await getStatsBreakdownRaw("all", "24h", client as unknown as Pool))
          .downloads.total
      ).not.toBe("0")
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("snapshots platforms across periods and audiences without guessing legacy identities", async () => {
    const client = await pool.connect()
    const db = client as unknown as Pool
    const end = Math.floor(now / 86400) * 86400
    try {
      await client.query("BEGIN")
      await client.query(
        "INSERT INTO users(user_id) VALUES (998100), (-998100)"
      )
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id) VALUES
        (998100, 'tiktok', 'platform-tiktok'), (998101, 'instagram', 'platform-instagram'),
        (998102, 'x', '1987654321098765432'), (998103, 'x', '1987654321098765433'),
        (998104, 'pinterest', '1098245059138853643'), (998105, 'pinterest', '858146904010573850')`)
      await client.query(`UPDATE video_details SET
        canonical_link = 'https://twitter.com/demo/status/1987654321098765432/photo/1?ref=abc',
        views_display = '1.2M', likes_display = '23K', telegram_bot_id = 123,
        telegram_files = '[{"position":0,"media_type":"photo","file_id":"photo","file_unique_id":"a"},
                           {"position":1,"media_type":"video","file_id":"video","file_unique_id":"b"}]'
        WHERE pk_id = 998102`)
      await client.query(
        `INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface, cache_hit) VALUES
        (998100, 998100, $1 - 10, 'https://example.test/tiktok-video', 'video', 'chat', TRUE),
        (998100, 998100, $1 - 20, 'https://example.test/tiktok-album', 'images', 'chat', FALSE),
        (-998100, 998100, $1 - 86400, 'https://example.test/tiktok-boundary', 'video', 'chat', FALSE),
        (998100, 998100, $1 - 86401, 'https://example.test/tiktok-older', 'video', 'chat', FALSE),
        (998100, 998101, $1 - 30, 'https://example.test/instagram-video', 'video', 'chat', TRUE),
        (-998100, 998101, $1 - 40, 'https://example.test/instagram-album', 'images', 'chat', TRUE),
        (998100, 998102, $1 - 41, 'https://x.com/demo/status/1987654321098765432', 'video', 'inline', FALSE),
        (-998100, 998102, $1 - 42, 'https://x.com/demo/status/1987654321098765432', 'video', 'chat', TRUE),
        (998100, 998103, $1 - 43, 'https://x.com/demo/status/1987654321098765433', 'images', 'chat', FALSE),
        (998100, 998104, $1 - 44, 'https://pin.it/3vYQ7zmM5', 'video', 'inline', FALSE),
        (-998100, 998105, $1 - 45, 'https://www.pinterest.com/pin/858146904010573850/', 'images', 'chat', TRUE),
        (998100, NULL, $1 - 50, 'https://www.tiktok.com/@legacy/video/123', 'video', 'chat', TRUE),
        (0, 998100, $1 - 60, 'https://example.test/zero-chat', 'video', 'chat', TRUE),
        (998100, 998101, $1, 'https://example.test/unfinished', 'video', 'chat', TRUE)`,
        [end]
      )
      const pins = await getUserDownloadsRaw("998100", 1, 20, db, {
        platform: "pinterest",
        mediaKind: "all",
        discovery: "all",
        sort: "newest",
      })
      expect(pins.total).toBe("1")
      expect(pins.items[0]).toMatchObject({
        platform: "pinterest",
        videoId: "1098245059138853643",
        canonicalUrl: "https://www.pinterest.com/pin/1098245059138853643/",
        sharedLink: "https://pin.it/3vYQ7zmM5",
      })
      const history = await getUserDownloadsRaw("998100", 1, 20, db, {
        platform: "x",
        mediaKind: "all",
        discovery: "all",
        sort: "newest",
      })
      expect(history.total).toBe("2")
      expect(history.items).toMatchObject([
        {
          platform: "x",
          mediaKind: "video",
          videoId: "1987654321098765432",
          canonicalUrl: "https://x.com/demo/status/1987654321098765432",
          hasSavedMedia: true,
          viewsDisplay: "1.2M",
          likesDisplay: "23K",
          otherUniqueChats: "1",
        },
        {
          platform: "x",
          mediaKind: "images",
          canonicalUrl: "https://x.com/i/status/1987654321098765433",
          hasSavedMedia: false,
        },
      ])
      expect(
        (await getStoredMedia(history.items[0]!.id, db))?.telegram_files
      ).toMatchObject([
        { position: 0, media_type: "photo", file_id: "photo" },
        { position: 1, media_type: "video", file_id: "video" },
      ])
      await client.query(
        "CALL tt_stats_cache.refresh_rolling_24h(to_timestamp($1))",
        [end]
      )
      const verify = async (range: "24h" | "7d" | "31d" | "all") => {
        const tiktok = await getPlatformStatsBreakdownRaw(
          "all",
          range,
          "tiktok",
          db
        )
        expect(tiktok.downloads).toEqual({
          total: range === "24h" ? "3" : "4",
          uniqueUsers: "2",
          images: "1",
          uniqueImageUsers: "1",
          cacheHits: "1",
        })
        const instagram = await getPlatformStatsBreakdownRaw(
          "all",
          range,
          "instagram",
          db
        )
        expect(instagram.downloads).toEqual({
          total: "2",
          uniqueUsers: "2",
          images: "1",
          uniqueImageUsers: "1",
          cacheHits: "2",
        })
        expect(instagram.music).toEqual({ total: "0", uniqueUsers: "0" })
        const pinterest = await getPlatformStatsBreakdownRaw(
          "all",
          range,
          "pinterest",
          db
        )
        expect(pinterest.downloads).toEqual({
          total: "2",
          uniqueUsers: "2",
          images: "1",
          uniqueImageUsers: "1",
          cacheHits: "1",
        })
        expect(pinterest.music).toEqual({ total: "0", uniqueUsers: "0" })
        expect(
          (await getPlatformStatsBreakdownRaw("groups", range, "pinterest", db))
            .downloads.images
        ).toBe("1")
        const pins = await getPopularVideosRaw(1, db, range, "pinterest")
        expect(pins.items).toMatchObject([
          {
            platform: "pinterest",
            videoId: "1098245059138853643",
            uniqueChats: "1",
          },
        ])
        const x = await getPlatformStatsBreakdownRaw("all", range, "x", db)
        expect(x.downloads).toEqual({
          total: "3",
          uniqueUsers: "2",
          images: "1",
          uniqueImageUsers: "1",
          cacheHits: "1",
        })
        expect(x.music).toEqual({ total: "0", uniqueUsers: "0" })
        expect(
          (await getPlatformStatsBreakdownRaw("groups", range, "x", db))
            .downloads.total
        ).toBe("1")
        expect(
          (await getPlatformStatsBreakdownRaw("users", range, "x", db))
            .downloads.total
        ).toBe("2")
        const ranking = await getPopularVideosRaw(1, db, range, "x")
        expect(ranking.items).toMatchObject([
          {
            platform: "x",
            videoId: "1987654321098765432",
            uniqueChats: "2",
            hasSavedMedia: true,
          },
        ])
        expect(
          await canReadMedia(
            { admin: false, user: null },
            ranking.items[0]!.downloadId,
            db
          )
        ).toBe(true)
        const aggregate = await getStatsBreakdownRaw("all", range, db)
        expect(tiktok.music).toEqual(aggregate.music)
        expect(BigInt(aggregate.downloads.total)).toBeGreaterThan(
          BigInt(tiktok.downloads.total) +
            BigInt(instagram.downloads.total) +
            BigInt(x.downloads.total) +
            BigInt(pinterest.downloads.total)
        )
        const privateUsers = await getPlatformStatsBreakdownRaw(
          "users",
          range,
          "tiktok",
          db
        )
        expect(privateUsers.downloads.uniqueUsers).toBe("1")
        expect(privateUsers.downloads.total).toBe(range === "24h" ? "2" : "3")
        const groups = await getPlatformStatsBreakdownRaw(
          "groups",
          range,
          "instagram",
          db
        )
        expect(groups.downloads).toMatchObject({
          total: "1",
          images: "1",
          uniqueUsers: "1",
          cacheHits: "1",
        })
      }
      await verify("24h")
      // Job stages are normally removed on commit; release them before the other job.
      await client.query(
        "DROP TABLE tt_stats_breakdown_stage, tt_stats_series_stage"
      )
      await client.query(
        "CALL tt_stats_cache.refresh_daily(to_timestamp($1))",
        [end]
      )
      for (const range of ["7d", "31d", "all"] as const) await verify(range)
      await client.query(
        "LOCK TABLE public.videos, public.video_details IN ACCESS EXCLUSIVE MODE"
      )
      await getPlatformStatsBreakdownRaw("all", "7d", "instagram", pool)
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("allows owners to preview their media independently of ranking schema availability", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query(
        "ALTER TABLE tt_stats_cache.popular_videos_metadata RENAME COLUMN ranking_version TO unavailable_version"
      )
      const db = client as unknown as Pool
      const id = (
        await client.query(
          "SELECT min(pk_id)::text AS id FROM videos WHERE user_id = 1"
        )
      ).rows[0].id
      expect(
        await canReadMedia(
          { admin: false, user: { id: "1", name: "Owner", username: null } },
          id,
          db
        )
      ).toBe(true)
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("groups personal activity in UTC, bounds detail, and isolates accounts", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query(`INSERT INTO users(user_id) VALUES (777), (778)`)
      await client.query(`INSERT INTO videos(user_id, downloaded_at, shared_link, media_kind, delivery_surface, cache_hit)
        SELECT 777, floor(extract(epoch FROM now()))::bigint - n * 86400,
          'https://example.test/activity/' || n, 'video', 'chat', false FROM generate_series(0, 800) n`)
      await client.query(`INSERT INTO videos(user_id, downloaded_at, shared_link, media_kind, delivery_surface, cache_hit) VALUES
        (777, 0, 'https://example.test/invalid', 'video', 'chat', false),
        (777, 9999999999, 'https://example.test/future', 'video', 'chat', false),
        (778, extract(epoch FROM now())::bigint - 10, 'https://example.test/other', 'video', 'chat', false)`)
      await client.query("SET LOCAL TIME ZONE 'Pacific/Auckland'")
      const db = client as unknown as Pool
      const total = await getUserActivityRaw("777", "all", db)
      expect(total.interval).toBe("month")
      expect(total.points.length).toBeLessThanOrEqual(28)
      expect(total.points.reduce((sum, p) => sum + p.count, 0)).toBe(801)
      expect(
        total.points.every(
          (p) => new Date(p.bucketEpoch * 1000).getUTCDate() === 1
        )
      ).toBe(true)
      expect((await getUserActivityRaw("777", "31d", db)).points).toHaveLength(
        31
      )
      expect(
        (await getUserActivityRaw("777", "90d", db)).points.length
      ).toBeLessThanOrEqual(14)
      expect((await getUserActivityRaw("777", "1y", db)).points).toHaveLength(
        12
      )
      expect(
        (await getUserActivityRaw("778", "all", db)).points.reduce(
          (s, p) => s + p.count,
          0
        )
      ).toBe(1)
      expect(
        (await getUserActivityRaw("779", "all", db)).points.every(
          (p) => p.count === 0
        )
      ).toBe(true)
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("upgrades the installed platform checks repeatedly without losing existing snapshots", async () => {
    const schema = await readFile(
      new URL("../../database/001_stats_snapshot_schema.sql", import.meta.url),
      "utf8"
    )
    // Keep both installations inside the same rollback-only test transaction.
    const definitions = schema.replace(/^BEGIN;|COMMIT;\s*$/gu, "")
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await client.query(`
        DELETE FROM tt_stats_cache.platform_breakdown WHERE platform IN ('x', 'pinterest');
        ALTER TABLE tt_stats_cache.platform_breakdown
          DROP CONSTRAINT platform_breakdown_platform_check,
          ADD CHECK (platform IN ('tiktok', 'instagram'));
        ALTER TABLE tt_stats_cache.popular_videos
          DROP CONSTRAINT popular_videos_platform_check,
          ADD CHECK (platform IN ('all', 'tiktok', 'instagram'));
        INSERT INTO tt_stats_cache.popular_videos
          (platform, position, download_id, shared_link, downloads, unique_chats)
          VALUES ('instagram', 1, 998104, 'saved', 1, 1);
      `)
      await client.query(definitions)
      await client.query(`
        INSERT INTO tt_stats_cache.platform_breakdown
          (scope, range, platform, chats, downloads, download_users, images, image_users, music, music_users)
          VALUES ('all', '24h', 'x', 1, 1, 1, 0, 0, 0, 0), ('all', '24h', 'pinterest', 1, 1, 1, 0, 0, 0, 0);
        INSERT INTO tt_stats_cache.popular_videos
          (platform, position, download_id, shared_link, downloads, unique_chats)
          VALUES ('x', 1, 998105, 'new', 1, 1), ('pinterest', 1, 998106, 'new pin', 1, 1);
      `)
      await client.query(definitions)
      expect(
        (
          await client.query(
            "SELECT platform FROM tt_stats_cache.popular_videos WHERE download_id IN (998104, 998105, 998106) ORDER BY platform"
          )
        ).rows
      ).toEqual([
        { platform: "instagram" },
        { platform: "pinterest" },
        { platform: "x" },
      ])
      expect(
        (
          await client.query(
            "SELECT downloads FROM tt_stats_cache.platform_breakdown WHERE platform = 'x'"
          )
        ).rows
      ).toEqual([{ downloads: "1" }])
      for (const table of ["platform_breakdown", "popular_videos"]) {
        await client.query("SAVEPOINT invalid_platform")
        await expect(
          client.query(
            `UPDATE tt_stats_cache.${table} SET platform = 'unsupported' WHERE platform = 'x'`
          )
        ).rejects.toMatchObject({ code: "23514" })
        await client.query("ROLLBACK TO SAVEPOINT invalid_platform")
      }
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("identifies an outdated snapshot column and repairs it without changing tt-bot tables", async () => {
    const before = await pool.query(
      "SELECT count(*)::text AS count FROM public.videos"
    )
    await pool.query(
      "ALTER TABLE tt_stats_cache.breakdown DROP COLUMN cache_hits"
    )
    try {
      await expect(getOverviewRaw(pool)).rejects.toMatchObject({
        kind: "snapshotSchema",
      })
    } finally {
      await pool.query(
        await readFile(
          new URL(
            "../../database/001_stats_snapshot_schema.sql",
            import.meta.url
          ),
          "utf8"
        )
      )
      await pool.query(
        "CALL tt_stats_cache.refresh_rolling_24h(to_timestamp($1))",
        [now]
      )
      await pool.query("CALL tt_stats_cache.refresh_daily(to_timestamp($1))", [
        now,
      ])
    }
    expect(
      (await getOverviewRaw(pool)).users.last24Hours.downloads.cacheHits
    ).toBe("1")
    expect(
      (await pool.query("SELECT count(*)::text AS count FROM public.videos"))
        .rows
    ).toEqual(before.rows)
  })

  it("zero-fills analytics and excludes the zero ID", async () => {
    const points = await getTimeSeriesRaw("videos", "24h", pool)
    expect(points).toHaveLength(48)
    expect(points.at(-1)?.bucketEpoch).toBe(windowEnd - 1800)
    expect(points.reduce((sum, point) => sum + point.count, 0)).toBe(4)
    expect(points.some((point) => point.count === 0)).toBe(true)
    expect(
      (await getTimeSeriesRaw("users", "all", pool)).reduce(
        (sum, point) => sum + point.count,
        0
      )
    ).toBe(4)
    expect(
      (await getTimeSeriesRaw("users", "all", pool))[0]?.bucketEpoch
    ).toBeGreaterThanOrEqual(946_684_800)
    expect(
      (await getTimeSeriesRaw("music", "24h", pool)).reduce(
        (sum, point) => sum + point.count,
        0
      )
    ).toBe(3)
  })

  it("builds only completed, expected-size buckets and matching cards", async () => {
    const sevenDays = await getTimeSeriesRaw("videos", "7d", pool)
    const month = await getTimeSeriesRaw("videos", "31d", pool)
    expect(sevenDays).toHaveLength(168)
    expect(month).toHaveLength(31)
    expect(sevenDays.at(-1)?.bucketEpoch).toBe(windowEnd - 3600)
    expect(month.at(-1)?.bucketEpoch).toBe(windowEnd - 86_400)

    for (const range of ["24h", "7d", "31d", "all"] as const) {
      const cards = await getStatsBreakdownRaw("all", range, pool)
      const [users, videos, music] = await Promise.all([
        getTimeSeriesRaw("users", range, pool),
        getTimeSeriesRaw("videos", range, pool),
        getTimeSeriesRaw("music", range, pool),
      ])
      const total = (points: typeof users) =>
        points.reduce((sum, point) => sum + point.count, 0)
      expect(Number(cards.chats)).toBe(total(users))
      expect(Number(cards.downloads.total)).toBe(total(videos))
      expect(Number(cards.music.total)).toBe(total(music))
    }
  })

  it("bounds an unusually long all-time chart without losing counts", async () => {
    await pool.query(
      "DELETE FROM tt_stats_cache.time_series WHERE metric = 'videos' AND range = 'all'"
    )
    await pool.query(`
      INSERT INTO tt_stats_cache.time_series (
        metric, range, bucket_epoch, count
      )
      SELECT 'videos', 'all', 946684800 + day * 86400, 1
      FROM generate_series(0, 1499) AS days(day)
    `)

    const points = await getTimeSeriesRaw("videos", "all", pool)
    expect(points.length).toBeLessThanOrEqual(720)
    expect(points.reduce((total, point) => total + point.count, 0)).toBe(1500)

    await pool.query("CALL tt_stats_cache.refresh_daily(to_timestamp($1))", [
      now,
    ])
  })

  it("preserves the preceding snapshot when a refresh fails", async () => {
    for (const refresh of [
      {
        dataset: "rolling_24h",
        range: "24h",
        command: "CALL tt_stats_cache.refresh_rolling_24h(to_timestamp($1))",
        nextNow: now + 3600,
      },
      {
        dataset: "daily",
        range: "all",
        command: "CALL tt_stats_cache.refresh_daily(to_timestamp($1))",
        nextNow: now + 86_400,
      },
    ] as const) {
      const before = await getStatsBreakdownRaw("all", refresh.range, pool)
      const metadataBefore = await pool.query(
        "SELECT * FROM tt_stats_cache.refresh_metadata WHERE dataset = $1",
        [refresh.dataset]
      )
      await pool.query("ALTER TABLE public.videos RENAME TO videos_unavailable")
      try {
        await expect(
          pool.query(refresh.command, [refresh.nextNow])
        ).rejects.toThrow()
      } finally {
        await pool.query(
          "ALTER TABLE public.videos_unavailable RENAME TO videos"
        )
      }
      expect(await getStatsBreakdownRaw("all", refresh.range, pool)).toEqual(
        before
      )
      const metadataAfter = await pool.query(
        "SELECT * FROM tt_stats_cache.refresh_metadata WHERE dataset = $1",
        [refresh.dataset]
      )
      expect(metadataAfter.rows).toEqual(metadataBefore.rows)
    }
  })

  it("looks up lossless IDs and user attributes", async () => {
    expect(await getUserStatsRaw("-10", pool)).toMatchObject({
      userId: "-10",
      language: "en",
      referral: "alpha",
      fileMode: true,
      downloads: "2",
      images: "1",
      audio: "1",
    })
    expect(await getUserStatsRaw("999", pool)).toBeNull()
  })

  it("paginates user downloads in newest-first order", async () => {
    const firstPage = await getUserDownloadsRaw("1", 1, 2, pool)
    expect(firstPage).toMatchObject({
      page: 1,
      pageSize: 2,
      total: "4",
      totalPages: 2,
    })
    expect(firstPage.items.map((item) => item.sharedLink)).toEqual([
      "https://example.test/new",
      "https://www.tiktok.com/@/video/101",
    ])
    expect(firstPage.items.map((item) => item.cacheHit)).toEqual([true, false])

    const clampedPage = await getUserDownloadsRaw("1", 99, 2, pool)
    expect(clampedPage.page).toBe(2)
    expect(clampedPage.items.map((item) => item.sharedLink)).toEqual([
      'https://example.test/images,"quoted"',
      "https://example.test/old",
    ])
  })

  it("resolves albums, lists related chats independently of cache, and ranks unique chats by video identity", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      // Use a single transaction so these events cannot change other statistics tests.
      const db = client as unknown as Pool
      await client.query(`INSERT INTO video_details (pk_id, platform, platform_video_id, telegram_bot_id, telegram_files)
        VALUES (100, 'tiktok', 'same-post', 123, '[{"position":0,"media_type":"video","file_id":"video-file","file_unique_id":"unique-video"},{"position":1,"media_type":"photo","file_id":"photo-file","file_unique_id":"unique-photo"}]')`)
      await client.query(`INSERT INTO videos (pk_id, user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface, cache_hit) VALUES
        (100, 1, 100, 10, 'https://example.test/alias-a', 'video', 'chat', true),
        (101, 2, 100, 20, 'https://example.test/alias-b', 'video', 'chat', false),
        (102, 2, 100, 30, 'https://example.test/alias-c', 'video', 'chat', true),
        (103, -10, 100, NULL, 'https://example.test/alias-d', 'video', 'chat', true),
        (104, 1, NULL, 40, 'https://example.test/alias-a', 'video', 'chat', true),
        (105, 1, NULL, 50, 'https://example.test/legacy', 'video', 'chat', false),
        (106, 2, NULL, 60, 'https://example.test/legacy', 'video', 'chat', false),
        (107, 2, NULL, 70, 'https://example.test/legacy', 'images', 'chat', false)`)
      expect(
        (await getStoredMedia("100", db))?.telegram_files?.map(
          (file) => file.media_type
        )
      ).toEqual(["video", "photo"])
      expect(await getStoredMedia("999999", db)).toBeNull()
      expect(await getDownloadersRaw("100", 1, db)).toEqual({
        page: 1,
        hasMore: false,
        items: [
          { userId: "2", downloads: "2", lastDownloadedAt: 30 },
          { userId: "-10", downloads: "1", lastDownloadedAt: null },
        ],
      })
      expect(
        (await getDownloadersRaw("101", 1, db)).items.map((item) => item.userId)
      ).toEqual(["-10", "1"])
      expect((await getDownloadersRaw("104", 1, db)).items).toEqual([])
      expect((await getDownloadersRaw("100", 2, db)).items).toEqual([])
      await client.query(
        "SELECT tt_stats_cache._refresh_popular_videos(to_timestamp($1))",
        [now]
      )
      // Cached pages remain readable even when the source table is unavailable.
      await client.query(
        "ALTER TABLE public.videos RENAME TO videos_unavailable"
      )
      const ranked = await getPopularVideosRaw(1, db)
      expect(ranked.items[0]).toMatchObject({
        downloadId: "100",
        uniqueChats: "3",
        videoId: "same-post",
        hasSavedMedia: true,
      })
      expect(ranked.items).toHaveLength(1)
      expect(JSON.stringify(ranked)).not.toContain("video-file")
      await client.query(
        "UPDATE video_details SET telegram_files = NULL, telegram_bot_id = NULL WHERE pk_id = 100"
      )
      expect((await getPopularVideosRaw(1, db)).items[0]?.hasSavedMedia).toBe(
        false
      )
      expect((await getPopularVideosRaw(2, db)).items).toEqual([])
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("bounds persisted video rankings and stops pagination at 1,000 videos", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const db = client as unknown as Pool
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id)
        SELECT 700000 + n, 'tiktok', 'ranking-' || n FROM generate_series(1, 1101) n`)
      await client.query(`INSERT INTO videos (user_id, video_details_id, shared_link, media_kind, delivery_surface)
        SELECT 1, 700000 + n, 'https://example.test/ranking/' || n, 'video', 'chat'
        FROM generate_series(1, 1100) n CROSS JOIN generate_series(1, 5) repeats`)
      await client.query(`INSERT INTO videos (user_id, video_details_id, shared_link, media_kind, delivery_surface)
        VALUES (1, 701101, 'https://example.test/unique-winner', 'video', 'chat'), (2, 701101, 'https://example.test/unique-winner', 'video', 'chat')`)
      await client.query(`INSERT INTO videos (user_id, shared_link, media_kind, delivery_surface)
        SELECT user_id, 'https://example.test/legacy-most-popular', 'video', 'chat'
        FROM users WHERE user_id <> 0`)
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id)
        VALUES (701102, 'tiktok', '   ')`)
      await client.query(`INSERT INTO videos (user_id, video_details_id, shared_link, media_kind, delivery_surface)
        SELECT user_id, 701102, 'https://example.test/missing-video-id', 'video', 'chat'
        FROM users WHERE user_id <> 0`)
      // A less popular Instagram video misses the combined top 1,000 but
      // leads the Instagram ranking.
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id)
        VALUES (701103, 'instagram', 'instagram-reel')`)
      await client.query(`INSERT INTO videos (user_id, video_details_id, shared_link, media_kind, delivery_surface)
        VALUES (1, 701103, 'https://www.instagram.com/reel/instagram-reel/', 'video', 'chat')`)
      await client.query(
        "SELECT tt_stats_cache._refresh_popular_videos(to_timestamp($1))",
        [now]
      )
      const count = await client.query(
        "SELECT platform, count(*)::int AS count FROM tt_stats_cache.popular_videos WHERE range = 'all' GROUP BY platform ORDER BY platform"
      )
      expect(count.rows).toEqual([
        { platform: "all", count: 1000 },
        { platform: "instagram", count: 1 },
        { platform: "tiktok", count: 1000 },
      ])
      const winner = (await getPopularVideosRaw(1, db)).items[0]!
      expect(winner.videoId).toBe("ranking-1101")
      expect(winner.platform).toBe("tiktok")
      expect(
        (await getPopularVideosRaw(1, db, "all", "tiktok")).items[0]?.videoId
      ).toBe("ranking-1101")
      const instagram = await getPopularVideosRaw(1, db, "all", "instagram")
      expect(instagram).toMatchObject({ platform: "instagram", hasMore: false })
      expect(instagram.items).toEqual([
        expect.objectContaining({
          videoId: "instagram-reel",
          platform: "instagram",
          uniqueChats: "1",
        }),
      ])
      expect(
        (await getPopularVideosRaw(50, db, "all", "instagram")).items
      ).toEqual([])
      expect(
        await canReadMedia(
          { admin: false, user: null },
          instagram.items[0]!.downloadId,
          db
        )
      ).toBe(true)
      const lastPage = await getPopularVideosRaw(50, db)
      expect(lastPage.items).toHaveLength(20)
      expect(lastPage.hasMore).toBe(false)
      expect((await getPopularVideosRaw(51, db)).items).toEqual([])
      expect(
        await canReadMedia({ admin: false, user: null }, winner.downloadId, db)
      ).toBe(true)
      // Old snapshots must not restore legacy public media or stale rankings.
      await client.query(
        "UPDATE tt_stats_cache.popular_videos_metadata SET ranking_version = 6"
      )
      await expect(getPopularVideosRaw(1, db)).rejects.toMatchObject({
        kind: "snapshotsMissing",
      })
      expect(
        await canReadMedia({ admin: false, user: null }, winner.downloadId, db)
      ).toBe(false)
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("distinguishes an unbuilt video ranking from a completed empty snapshot", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const db = client as unknown as Pool
      await client.query("DELETE FROM tt_stats_cache.popular_videos_metadata")
      await expect(getPopularVideosRaw(1, db)).rejects.toMatchObject({
        kind: "snapshotsMissing",
      })
      await client.query("DELETE FROM tt_stats_cache.popular_videos")
      await client.query(
        "INSERT INTO tt_stats_cache.popular_videos_metadata (singleton, refreshed_at, ranking_version) VALUES (TRUE, to_timestamp($1), $2)",
        [now, POPULAR_RANKING_VERSION]
      )
      expect(await getPopularVideosRaw(1, db)).toEqual({
        items: [],
        page: 1,
        hasMore: false,
        refreshedAt: now,
        range: "all",
        platform: "all",
      })
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("counts downloads and unique chats within each ranking period without replacing other periods", async () => {
    const client = await pool.connect()
    const end = Math.floor(now / 86400) * 86400
    try {
      await client.query("BEGIN")
      const db = client as unknown as Pool
      await client.query("DELETE FROM public.videos")
      await client.query(
        "INSERT INTO video_details (pk_id, platform, platform_video_id) VALUES (900, 'tiktok', 'period-test')"
      )
      await client.query(
        `INSERT INTO videos (user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface)
        SELECT user_id, 900, CASE WHEN age IS NULL THEN NULL ELSE $1::bigint - age END,
          'https://example.test/period-linked/' || user_id, 'video', 'chat'
        FROM (VALUES (1, 1), (1, 2), (2, 86400), (3, 86401), (-10, 604800),
          (-20, 604801), (0, 2678400), (4, 2678401), (5, NULL), (6, 0)) events(user_id, age)`,
        [end]
      )
      await client.query(
        `INSERT INTO videos (user_id, downloaded_at, shared_link, media_kind, delivery_surface) VALUES
        (1, $1::bigint - 1, 'https://example.test/period-legacy', 'video', 'chat'),
        (2, $1::bigint - 86401, 'https://example.test/period-legacy', 'video', 'chat'),
        (1, $1::bigint - 1, 'https://example.test/period-legacy', 'images', 'chat')`,
        [end]
      )
      const cases = [
        ["24h", "3", "2", "1"],
        ["7d", "5", "4", "2"],
        ["31d", "6", "5", "2"],
        ["all", "9", "8", "2"],
      ] as const
      for (const [range] of cases) {
        await client.query(
          "SELECT tt_stats_cache._refresh_popular_videos(to_timestamp($1), $2)",
          [end + 600, range]
        )
      }
      for (const [range, , uniqueChats] of cases) {
        const ranking = await getPopularVideosRaw(1, db, range)
        expect(ranking.range).toBe(range)
        expect(ranking.items[0]).toMatchObject({ uniqueChats })
        expect(ranking.items[0]).toMatchObject({
          firstDownloadedAt:
            end -
            (range === "24h"
              ? 86400
              : range === "7d"
                ? 604800
                : range === "31d"
                  ? 604801
                  : 2678401),
          lastDownloadedAt: range === "all" ? end : end - 1,
        })
        expect(ranking.items[0]).not.toHaveProperty("downloads")
        expect(ranking.items[0]?.videoId).toBe("period-test")
        expect(ranking.items).toHaveLength(1)
      }
      await client.query(
        "SELECT tt_stats_cache._refresh_popular_videos(to_timestamp($1), '24h')",
        [end + 1800]
      )
      expect((await getPopularVideosRaw(1, db, "all")).refreshedAt).toBe(
        end + 600
      )
      expect((await getPopularVideosRaw(1, db, "24h")).refreshedAt).toBe(
        end + 1800
      )
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("compares all history, handles repeat downloads and uncertain timestamps, and filters personal history", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const db = client as unknown as Pool
      const epoch = Math.floor(Date.now() / 1000) - 100
      await client.query(
        `INSERT INTO video_details (pk_id, platform, platform_video_id) VALUES (990, 'tiktok', 'personal-test')`
      )
      await client.query(
        `INSERT INTO videos (pk_id, user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface, cache_hit) VALUES
        (99001, 1, 990, $1::bigint, 'https://example.test/first', 'video', 'chat', true),
        (99002, 2, 990, $1::bigint, 'https://example.test/alias', 'video', 'chat', false),
        (99003, 2, 990, $1::bigint + 1, 'https://example.test/repeat', 'video', 'chat', false),
        (99004, -10, 990, $1::bigint + 2, 'https://example.test/group', 'video', 'chat', true),
        (99005, 0, 990, NULL, 'https://example.test/placeholder', 'video', 'chat', true)`,
        [epoch]
      )
      const first = (await getUserDownloadsRaw("1", 1, 20, db)).items.find(
        (item) => item.id === "99001"
      )
      expect(first).toMatchObject({
        isFirstDownloader: true,
        otherUniqueChats: "2",
        cacheHit: true,
      })
      const repeated = (await getUserDownloadsRaw("2", 1, 20, db)).items.filter(
        (item) => item.videoDetailsId === "990"
      )
      expect(repeated).toHaveLength(2)
      expect(
        repeated.every(
          (item) =>
            item.isFirstDownloader === false && item.otherUniqueChats === "2"
        )
      ).toBe(true)
      const filtered = await getUserDownloadsRaw("1", 1, 20, db, {
        from: epoch - 86400,
        until: epoch + 100,
        mediaKind: "video",
        discovery: "all",
        sort: "newest",
      })
      expect(filtered.items.map((item) => item.id)).toEqual(["99001"])
      const anonymous = { admin: false, user: null }
      const owner = {
        admin: false,
        user: { id: "1", name: "Owner", username: null },
      }
      const stranger = {
        admin: false,
        user: { id: "3", name: "Stranger", username: null },
      }
      expect(await canReadMedia(owner, "99001", db)).toBe(true)
      expect(await canReadMedia(stranger, "99001", db)).toBe(false)
      expect(await canReadMedia(anonymous, "99001", db)).toBe(false)
      expect(await canReadMedia({ admin: true, user: null }, "99001", db)).toBe(
        true
      )
      await client.query("SELECT tt_stats_cache._refresh_popular_videos(now())")
      expect(await canReadMedia(anonymous, "99001", db)).toBe(true)
      expect(await canReadMedia(anonymous, "99003", db)).toBe(false)
      expect(await canReadMedia(anonymous, "999999999", db)).toBe(false)
      const stats = await getUserStatsRaw("1", db)
      expect(stats?.activity).toHaveLength(31)
      expect(stats?.latestDownloadAt).toBe(epoch)
      await client.query(
        "UPDATE videos SET downloaded_at = NULL WHERE pk_id = 99002"
      )
      expect(
        (await getUserDownloadsRaw("1", 1, 20, db)).items.find(
          (item) => item.id === "99001"
        )?.isFirstDownloader
      ).toBeNull()
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("filters and ranks all matching history before pagination with global first-downloader comparisons", async () => {
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const db = client as unknown as Pool
      const base = 1786233600
      await client.query(
        "INSERT INTO users(user_id) VALUES (4001), (4002), (4003), (-4004)"
      )
      await client.query(`INSERT INTO video_details(pk_id, platform, platform_video_id)
        SELECT n, 'tiktok', 'discovery-' || n FROM generate_series(5501, 5504) n`)
      await client.query(
        `INSERT INTO videos(pk_id, user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface, cache_hit) VALUES
        (91001, 4001, 5501, $1::bigint - 1000, 'https://example.test/alpha-first', 'video', 'chat', true),
        (91002, 4001, 5501, $1::bigint + 5, 'https://example.test/alpha-repeat', 'video', 'chat', false),
        (91003, 4002, 5501, $1::bigint + 10, 'https://example.test/alpha-alias', 'video', 'chat', false),
        (91004, 4002, 5501, $1::bigint + 11, 'https://example.test/alpha-again', 'video', 'chat', false),
        (91005, -4004, 5501, $1::bigint + 12, 'https://example.test/alpha-group', 'video', 'chat', false),
        (91006, 0, 5501, NULL, 'https://example.test/placeholder', 'video', 'chat', false),
        (91007, 4002, 5502, $1::bigint - 2000, 'https://example.test/beta-first', 'video', 'chat', false),
        (91008, 4001, 5502, $1::bigint + 6, 'https://example.test/beta', 'video', 'chat', false),
        (91009, 4003, 5502, $1::bigint + 8, 'https://example.test/beta-other', 'video', 'chat', false),
        (91010, -4004, 5502, $1::bigint + 9, 'https://example.test/beta-group', 'video', 'chat', false),
        (91011, 4001, 5503, $1::bigint + 20, 'https://example.test/tie', 'video', 'chat', true),
        (91012, 4002, 5503, $1::bigint + 20, 'https://example.test/tie-other', 'video', 'chat', false),
        (91013, 4001, 5504, $1::bigint + 21, 'https://example.test/uncertain', 'video', 'chat', true),
        (91014, 4002, 5504, NULL, 'https://example.test/unknown-time', 'video', 'chat', false),
        (91015, 4001, NULL, $1::bigint + 22, 'https://example.test/legacy', 'video', 'chat', true),
        (91016, 4002, NULL, $1::bigint + 23, 'https://example.test/legacy', 'video', 'chat', false),
        (91017, 4003, NULL, $1::bigint + 24, 'https://example.test/legacy?different', 'video', 'chat', false),
        (91018, 4003, NULL, $1::bigint + 24, 'https://example.test/legacy', 'images', 'chat', false)`,
        [base]
      )
      await client.query(
        `INSERT INTO videos(user_id, downloaded_at, shared_link, media_kind, delivery_surface, cache_hit)
        SELECT 4001, $1::bigint + n, 'https://example.test/unshared/' || n, 'video', 'chat', false
        FROM generate_series(500, 524) n`,
        [base]
      )
      const filters = {
        from: base,
        until: base + 600,
        mediaKind: "video" as const,
        discovery: "others" as const,
        sort: "popular" as const,
      }
      const firstPage = await getUserDownloadsRaw("4001", 1, 2, db, filters)
      expect(firstPage).toMatchObject({ total: "4", totalPages: 2, page: 1 })
      expect(
        firstPage.items.map((item) => [item.id, item.otherUniqueChats])
      ).toEqual([
        ["91008", "3"],
        ["91002", "2"],
      ])
      expect(firstPage.items[1]?.isFirstDownloader).toBe(true)
      expect(
        (await getUserDownloadsRaw("4001", 2, 2, db, filters)).items.map(
          (item) => item.id
        )
      ).toEqual(["91013", "91011"])
      expect(
        await getUserDownloadsRaw("4001", 99, 2, db, filters)
      ).toMatchObject({ page: 2, items: [{ id: "91013" }, { id: "91011" }] })
      const pioneers = await getUserDownloadsRaw("4001", 1, 20, db, {
        ...filters,
        discovery: "first",
      })
      expect(pioneers.total).toBe("2")
      expect(pioneers.items.map((item) => item.id)).toEqual(["91002", "91011"])
      expect(
        pioneers.items.every(
          (item) =>
            item.isFirstDownloader === true &&
            BigInt(item.otherUniqueChats!) > 0n
        )
      ).toBe(true)
      expect(
        (
          await getUserDownloadsRaw("4001", 1, 2, db, {
            ...filters,
            discovery: "all",
          })
        ).items.map((item) => item.id)
      ).toEqual(["91008", "91002"])
      const datesOnly = await getUserDownloadsRaw("4001", 1, 20, db, {
        ...filters,
        until: base + 20,
        discovery: "all",
        sort: "newest",
      })
      expect(datesOnly.items.map((item) => item.id)).toEqual(["91008", "91002"])
      const empty = await getUserDownloadsRaw("4001", 99, 20, db, {
        ...filters,
        from: base + 600,
      })
      expect(empty).toMatchObject({
        page: 1,
        total: "0",
        totalPages: 0,
        items: [],
      })
    } finally {
      await client.query("ROLLBACK")
      client.release()
    }
  })

  it("includes X status links for videos and albums in the ordinary CSV export", async () => {
    try {
      await pool.query(`
        INSERT INTO users(user_id) VALUES (998106);
        INSERT INTO video_details(pk_id, platform, platform_video_id) VALUES
          (998106, 'x', '1987654321098765432'), (998107, 'x', '1987654321098765433');
        INSERT INTO videos(user_id, video_details_id, downloaded_at, shared_link, media_kind, delivery_surface) VALUES
          (998106, 998106, 1730000000, 'https://x.com/demo/status/1987654321098765432', 'video', 'chat'),
          (998106, 998107, 1730000001, 'https://twitter.com/demo/status/1987654321098765433', 'images', 'inline');
      `)
      const csv = await (await getHistoryCsvResponse("998106")).text()
      expect(csv).toContain(
        "https://x.com/demo/status/1987654321098765432,video"
      )
      expect(csv).toContain(
        "https://twitter.com/demo/status/1987654321098765433,images"
      )
    } finally {
      await pool.query(`
        DELETE FROM videos WHERE user_id = 998106;
        DELETE FROM video_details WHERE pk_id IN (998106, 998107);
        DELETE FROM users WHERE user_id = 998106;
      `)
    }
  })

  it("streams escaped CSV in newest-first order with protected headers", async () => {
    const response = await getHistoryCsvResponse("1")
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="user_1.csv"'
    )
    const csv = await response.text()
    expect(csv).toContain("Time,Video,Type")
    expect(csv).toContain("https://www.tiktok.com/@/video/101,audio")
    expect(csv).toContain('"https://example.test/images,""quoted"""')
    expect(csv.indexOf("https://example.test/new")).toBeLessThan(
      csv.indexOf("https://example.test/old")
    )
  })

  it("returns deterministic referral, language, file mode, and downloader rankings", async () => {
    expect(await getReferralStatsRaw(pool)).toEqual([
      { value: "alpha", count: "2" },
      { value: "beta", count: "1" },
    ])
    const other = await getOtherStatsRaw(pool)
    expect(other.fileModeUsers).toBe("2")
    expect(other.languages[0]).toEqual({ value: "en", count: "2" })
    expect(other.topDownloaders[0]).toEqual({ value: "1", count: "3" })
  })

  it.runIf(runPgCron)(
    "manages only fixed pg_cron jobs and queues idempotent manual work",
    async () => {
      await pool.query("CREATE EXTENSION IF NOT EXISTS pg_cron")
      await pool.query(`
        SELECT cron.schedule(
          'tt-stats-rolling-24h',
          '*/5 * * * *',
          'CALL tt_stats_cache.refresh_rolling_24h()'
        );
        SELECT cron.schedule(
          'tt-stats-daily',
          '7 0 * * *',
          'CALL tt_stats_cache.refresh_daily()'
        )
      `)

      const jobs = await getStatsJobsRaw(pool)
      expect(jobs.map((job) => job.jobName).sort()).toEqual([
        "tt-stats-daily",
        "tt-stats-rolling-24h",
      ])
      const rollingBefore = jobs.find((job) => job.dataset === "rolling_24h")
      const dailyBefore = jobs.find((job) => job.dataset === "daily")

      await expect(
        updateStatsJobScheduleRaw("rolling_24h", "not a cron schedule", pool)
      ).rejects.toThrow()
      expect(
        (await getStatsJobsRaw(pool)).find(
          (job) => job.dataset === "rolling_24h"
        )?.schedule
      ).toBe(rollingBefore?.schedule)

      await setStatsJobActiveRaw("rolling_24h", false, pool)
      const paused = await getStatsJobsRaw(pool)
      expect(paused.find((job) => job.dataset === "rolling_24h")?.active).toBe(
        false
      )
      expect(paused.find((job) => job.dataset === "daily")?.active).toBe(
        dailyBefore?.active
      )
      await setStatsJobActiveRaw("rolling_24h", true, pool)

      const startedAt = performance.now()
      const requestId = await requestStatsJobRunRaw("rolling_24h", pool)
      expect(performance.now() - startedAt).toBeLessThan(2_000)
      expect((await getManualRefreshRequestRaw(requestId, pool))?.status).toBe(
        "queued"
      )
      const request = await pool.query<{
        job_name: string
      }>(
        "SELECT job_name FROM tt_stats_cache.manual_refresh_requests WHERE id = $1",
        [requestId]
      )
      const jobName = request.rows[0]?.job_name
      expect(jobName).toBe(`tt-stats-manual-${requestId}`)
      await pool.query(
        "CALL tt_stats_cache.run_manual_refresh($1, 'rolling_24h', $2)",
        [requestId, jobName]
      )
      const firstResult = await getManualRefreshRequestRaw(requestId, pool)
      await pool.query(
        "CALL tt_stats_cache.run_manual_refresh($1, 'rolling_24h', $2)",
        [requestId, jobName]
      )
      expect(await getManualRefreshRequestRaw(requestId, pool)).toEqual(
        firstResult
      )
      expect(firstResult?.status).toBe("succeeded")

      await expect(
        pool.query(
          "SELECT tt_stats_cache.update_stats_job_schedule($1, '* * * * *')",
          ["rolling_24h'); DELETE FROM cron.job; --"]
        )
      ).rejects.toThrow()
      const commands = await pool.query<{ jobname: string; command: string }>(
        `SELECT jobname, command FROM cron.job
         WHERE jobname IN ('tt-stats-rolling-24h', 'tt-stats-daily')
         ORDER BY jobname`
      )
      expect(commands.rows).toEqual([
        {
          jobname: "tt-stats-daily",
          command: "CALL tt_stats_cache.refresh_daily()",
        },
        {
          jobname: "tt-stats-rolling-24h",
          command: "CALL tt_stats_cache.refresh_rolling_24h()",
        },
      ])

      const roleName = `tt_stats_app_test_${process.pid}`
      await pool.query(`CREATE ROLE ${roleName} NOLOGIN`)
      try {
        await pool.query(`
          GRANT USAGE ON SCHEMA tt_stats_cache TO ${roleName};
          GRANT SELECT ON tt_stats_cache.refresh_metadata,
                          tt_stats_cache.breakdown,
                          tt_stats_cache.time_series,
                          tt_stats_cache.rankings,
                          tt_stats_cache.scalars
          TO ${roleName};
          GRANT EXECUTE ON FUNCTION tt_stats_cache.list_stats_jobs()
          TO ${roleName}
        `)
        const client = await pool.connect()
        try {
          await client.query(`SET ROLE ${roleName}`)
          await expect(
            client.query("SELECT * FROM tt_stats_cache.list_stats_jobs()")
          ).resolves.toBeTruthy()
          await expect(
            client.query(
              "UPDATE tt_stats_cache.scalars SET value = 0 WHERE name = 'file_mode_users'"
            )
          ).rejects.toThrow()
          await expect(client.query("SELECT * FROM cron.job")).rejects.toThrow()
          await expect(
            client.query("SELECT tt_stats_cache._job_name('daily')")
          ).rejects.toThrow()
          await expect(
            client.query("CALL tt_stats_cache.refresh_rolling_24h()")
          ).rejects.toThrow()
        } finally {
          await client.query("RESET ROLE")
          client.release()
        }
      } finally {
        await pool.query(`DROP OWNED BY ${roleName}`)
        await pool.query(`DROP ROLE ${roleName}`)
      }
    }
  )
})
