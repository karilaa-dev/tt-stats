import "@/lib/server-only"
import type { Pool } from "pg"
import { DataAccessError, getPool } from "@/lib/db/pool"
import { isFakeDataEnabled } from "@/lib/dev/fake-data"
import { canonicalPostUrl, fullPostUrl } from "@/lib/media/post-links"
import { userHistorySql } from "./history-source"
import {
  WRAPPED_YEAR,
  type Wrapped,
  type WrappedSeason,
  type WrappedVideo,
  type WrappedSnapshot,
} from "./types"

// Both the invitation and the personal action use the same server-side window.
// January finishes the previous year's recap, even if the account is still active.
export function wrappedSeason(
  now = isFakeDataEnabled() ? Date.UTC(WRAPPED_YEAR, 11, 15) : Date.now()
): WrappedSeason | null {
  const year = WRAPPED_YEAR
  if (now < Date.UTC(year, 11, 1) || now >= Date.UTC(year + 1, 1, 1))
    return null
  return { year, complete: now >= Date.UTC(year + 1, 0, 1) }
}

interface WrappedDay {
  day: number
  videos: number
  albums: number
  audio: number
  tiktok: number
  instagram: number
}

export async function hasSavedWrapped(
  userId: string,
  pool: Pick<Pool, "query"> = getPool()
) {
  const { rowCount } = await pool.query(
    "SELECT 1 FROM tt_stats_web.wrapped_recaps WHERE telegram_id = $1::bigint AND recap_year = $2",
    [userId, WRAPPED_YEAR]
  )
  return rowCount === 1
}

export async function readSavedWrapped(
  userId: string,
  pool: Pick<Pool, "query"> = getPool()
): Promise<WrappedSnapshot | null> {
  const { rows } = await pool.query<{ generated_at: Date; payload: Wrapped }>(
    `SELECT generated_at, payload FROM tt_stats_web.wrapped_recaps
     WHERE telegram_id = $1::bigint AND recap_year = $2`,
    [userId, WRAPPED_YEAR]
  )
  if (!rows.length) return null
  const generatedAt = rows[0].generated_at.getTime()
  const season = wrappedSeason(generatedAt)
  return season && { generatedAt, season, data: rows[0].payload }
}

export async function saveWrapped(
  userId: string,
  data: Wrapped,
  generatedAt: number,
  pool: Pick<Pool, "query"> = getPool()
): Promise<WrappedSnapshot> {
  const season = wrappedSeason(generatedAt)
  if (!season) throw new Error("Wrapped generation is closed.")
  await pool.query(
    `INSERT INTO tt_stats_web.wrapped_recaps(telegram_id, recap_year, generated_at, payload)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (telegram_id, recap_year) DO UPDATE SET
       generated_at = EXCLUDED.generated_at, payload = EXCLUDED.payload
     WHERE tt_stats_web.wrapped_recaps.generated_at < EXCLUDED.generated_at`,
    [userId, season.year, new Date(generatedAt), JSON.stringify(data)]
  )
  return { generatedAt, season, data }
}

// Days are UTC epoch days in ascending order. The first occurrence wins ties.
export function summarizeWrapped(
  days: WrappedDay[],
  creator: Wrapped["creator"],
  videoHighlights: WrappedVideo[] = [],
  sharedVideos = 0,
  inline?: Wrapped["inline"]
): Wrapped | null {
  if (!days.length) return null
  const totals = { videos: 0, albums: 0, audio: 0, tiktok: 0, instagram: 0 }
  let bestDay = { day: 0, count: 0 }
  let previous: number | undefined
  let run = 0
  let streak = { start: 0, days: 0 }
  for (const row of days) {
    totals.videos += row.videos
    totals.albums += row.albums
    totals.audio += row.audio
    totals.tiktok += row.tiktok
    totals.instagram += row.instagram
    const count = row.videos + row.albums + row.audio
    if (count > bestDay.count) bestDay = { day: row.day, count }
    run = previous === row.day - 1 ? run + 1 : 1
    if (run > streak.days) streak = { start: row.day - run + 1, days: run }
    previous = row.day
  }
  return {
    ...totals,
    downloads: totals.videos + totals.albums + totals.audio,
    firstDay: days[0].day,
    activeDays: days.length,
    bestDay,
    streak,
    creator,
    sharedVideos,
    ...(inline && { inline }),
    videoHighlights,
  }
}

export async function getUserWrappedRaw(
  userId: string,
  year: number,
  pool: Pool = getPool(),
  now = Date.now()
): Promise<Wrapped | null> {
  const from = Date.UTC(year, 0, 1) / 1000
  const until = Math.min(
    Date.UTC(year + 1, 0, 1) / 1000,
    Math.floor(now / 1000) + 1
  )
  try {
    // Compare each stable video once, using the same timestamp/event ID order
    // as personal history. Count other people within the year, but check the
    // first download against the entire history, including earlier group saves.
    const result = await pool.query<{
      days: WrappedDay[] | null
      creator: Wrapped["creator"]
      shared_videos: number
      inline_stats: Wrapped["inline"] | null
      highlights:
        | (Omit<WrappedVideo, "url"> & {
            creator: string | null
            canonicalLink: string | null
            sourceLink: string
          })[]
        | null
    }>(
      `WITH history AS (${userHistorySql}), events AS (
        SELECT h.downloaded_at / 86400 AS day, h.media_kind, h.delivery_surface,
          h.downloaded_at, h.event_id,
          CASE WHEN h.media_kind = 'video' AND trim(d.platform_video_id) <> ''
            THEN h.video_details_id END AS video_details_id,
          CASE WHEN h.media_kind = 'audio' THEN 'tiktok' ELSE d.platform END AS platform,
          lower(ltrim(trim(d.creator_username), '@')) AS username
        FROM history h LEFT JOIN public.video_details d ON d.pk_id = h.video_details_id
        WHERE h.downloaded_at >= $2::bigint AND h.downloaded_at < $3::bigint
          -- The recap covers TikTok and Instagram, plus legacy events without details.
          AND (d.platform IS NULL OR d.platform IN ('tiktok', 'instagram'))
      ), daily AS (
        SELECT day, count(*) FILTER (WHERE media_kind = 'video') AS videos,
          count(*) FILTER (WHERE media_kind = 'images') AS albums,
          count(*) FILTER (WHERE media_kind = 'audio') AS audio,
          count(*) FILTER (WHERE platform = 'tiktok') AS tiktok,
          count(*) FILTER (WHERE platform = 'instagram') AS instagram
        FROM events GROUP BY day
      ), favorite AS (
        SELECT platform, username, count(*) AS count FROM events
        WHERE username ~ '^[a-z0-9_.]{1,32}$'
        GROUP BY platform, username HAVING count(*) > 1
        ORDER BY count(*) DESC, platform, username LIMIT 1
      ), candidates AS (
        SELECT DISTINCT ON (video_details_id) video_details_id, downloaded_at, event_id
        FROM events WHERE video_details_id IS NOT NULL
        ORDER BY video_details_id, downloaded_at, event_id
      ), ranked AS (
        SELECT c.*, audience.* FROM candidates c
        CROSS JOIN LATERAL (
          SELECT count(*) FILTER (WHERE other_in_year) AS others,
            count(*) FILTER (WHERE other_in_year AND came_later) AS later,
            min(first_save) FILTER (WHERE other_in_year) AS next_save,
            bool_and(known AND NOT earlier) AS was_first
          FROM (
            SELECT v.user_id > 0 AND v.user_id <> $1::bigint
                AND bool_or(v.downloaded_at >= $2::bigint AND v.downloaded_at < $3::bigint) AS other_in_year,
              min(v.downloaded_at) AS first_save,
              bool_and(v.downloaded_at IS NOT NULL AND
                (v.downloaded_at, v.pk_id) > (c.downloaded_at, c.event_id)) AS came_later,
              bool_and(v.downloaded_at IS NOT NULL AND v.downloaded_at <= $4::bigint) AS known,
              bool_or((v.downloaded_at, v.pk_id) < (c.downloaded_at, c.event_id)) AS earlier
            FROM public.videos v
            WHERE v.video_details_id = c.video_details_id AND v.user_id <> 0
              AND v.media_kind = 'video'
            GROUP BY v.user_id
          ) per_account
        ) audience WHERE audience.others > 0
      ), winners AS (
        (SELECT * FROM ranked ORDER BY others DESC, downloaded_at DESC, event_id DESC LIMIT 1)
        UNION
        (SELECT * FROM ranked WHERE later > 0
          ORDER BY later DESC, others DESC, downloaded_at DESC, event_id DESC LIMIT 1)
        UNION
        (SELECT * FROM ranked WHERE was_first
          ORDER BY others DESC, downloaded_at DESC, event_id DESC LIMIT 1)
      )
      SELECT (SELECT jsonb_agg(daily ORDER BY day) FROM daily) AS days,
        (SELECT to_jsonb(favorite) FROM favorite) AS creator,
        (SELECT count(*)::int FROM ranked) AS shared_videos,
        (SELECT jsonb_build_object('sends', count(*), 'videos',
          CASE WHEN count(video_details_id) = count(*) THEN count(DISTINCT video_details_id) END)
          FROM events WHERE media_kind = 'video' AND delivery_surface = 'inline'
          HAVING count(*) > 0) AS inline_stats,
        (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'platform', d.platform, 'videoId', trim(d.platform_video_id),
          'downloadId', w.event_id::text, 'laterUsers', w.later,
          'leadSeconds', CASE WHEN w.was_first THEN w.next_save - w.downloaded_at END,
          'creator', d.creator_username, 'canonicalLink', d.canonical_link, 'sourceLink', original.shared_link,
          'day', w.downloaded_at / 86400, 'otherUsers', w.others, 'first', w.was_first
        )) ORDER BY w.others DESC, w.downloaded_at DESC, w.event_id DESC)
        FROM winners w JOIN public.video_details d ON d.pk_id = w.video_details_id
          JOIN public.videos original ON original.pk_id = w.event_id AND original.user_id = $1::bigint) AS highlights`,
      [userId, from, until, Math.floor(now / 1000)]
    )
    const { days, creator, highlights } = result.rows[0]
    return summarizeWrapped(
      days ?? [],
      creator,
      (highlights ?? []).map(
        ({ creator, canonicalLink, sourceLink, ...video }) => {
          const post = canonicalPostUrl({
            ...video,
            creator,
            canonicalLink:
              fullPostUrl(canonicalLink) ?? fullPostUrl(sourceLink),
            mediaKind: "video",
          })
          const url =
            video.platform === "tiktok" && post
              ? "https://www.tiktok.com" +
                new URL(post).pathname.replace("/photo/", "/video/")
              : post
          return { ...video, url }
        }
      ),
      result.rows[0].shared_videos,
      result.rows[0].inline_stats ?? undefined
    )
  } catch (error) {
    throw new DataAccessError(error)
  }
}
