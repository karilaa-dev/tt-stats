import "@/lib/server-only"
import type { Pool, QueryResultRow } from "pg"
import { DataAccessError, getPool } from "@/lib/db/pool"
import type { DownloadPlatform, StatsRange } from "@/lib/stats/types"
import { parseVideoPlatform } from "@/lib/stats/validation"
import { parseMediaId } from "./ids"
import type { Downloaders, PopularVideos } from "./types"
import { POPULAR_RANKING_VERSION } from "./types"
import { savedMediaSql } from "./saved"

async function read<T extends QueryResultRow>(
  pool: Pool,
  sql: string,
  values: unknown[]
) {
  try {
    return (await pool.query<T>(sql, values)).rows
  } catch (error) {
    throw new DataAccessError(error)
  }
}

export interface StoredMedia {
  telegram_bot_id: string | null
  telegram_files:
    | {
        position: number
        media_type: "photo" | "video" | "animation"
        file_id: string
      }[]
    | null
}

/** Audio IDs resolve to the saved files of the TikTok post the sound came from. */
export async function getStoredMedia(
  downloadId: string,
  pool = getPool()
): Promise<StoredMedia | null> {
  const media = parseMediaId(downloadId)
  if (!media) return null
  const rows = await read<StoredMedia>(
    pool,
    media.kind === "audio"
      ? `SELECT d.telegram_bot_id::text, d.telegram_files
         FROM public.music m
         LEFT JOIN public.video_details d
           ON d.platform = 'tiktok' AND d.platform_video_id = m.video_id::text
         WHERE m.pk_id = $1::bigint`
      : `SELECT d.telegram_bot_id::text, d.telegram_files
         FROM public.videos v
         LEFT JOIN public.video_details d ON d.pk_id = v.video_details_id
         WHERE v.pk_id = $1::bigint`,
    [media.id]
  )
  return rows[0] ?? null
}

export async function getDownloadersRaw(
  downloadId: string,
  page: number,
  pool = getPool()
): Promise<Downloaders> {
  // Only a cache-hit history entry can open this lookup. Match the stable
  // content identity, never shared URLs or Telegram file IDs that can rotate.
  const rows = await read<{
    user_id: string
    downloads: string
    last_downloaded_at: string | null
  }>(
    pool,
    `SELECT v.user_id::text, count(*)::text AS downloads,
            max(v.downloaded_at)::text AS last_downloaded_at
     FROM public.videos source
     JOIN public.videos v ON v.video_details_id = source.video_details_id
     WHERE source.pk_id = $1::bigint
       AND v.user_id <> source.user_id AND v.user_id <> 0
     GROUP BY v.user_id
     ORDER BY count(*) DESC, v.user_id
     LIMIT 21 OFFSET $2`,
    [downloadId, (page - 1) * 20]
  )
  return {
    items: rows.slice(0, 20).map((row) => ({
      userId: row.user_id,
      downloads: row.downloads,
      lastDownloadedAt:
        row.last_downloaded_at === null ? null : Number(row.last_downloaded_at),
    })),
    page,
    hasMore: rows.length > 20,
  }
}

export async function getPopularVideosRaw(
  page: number,
  pool = getPool(),
  range: StatsRange = "all",
  platform: DownloadPlatform = "all"
): Promise<PopularVideos> {
  const rows = await read<{
    download_id: string | null
    shared_link: string | null
    video_id: string | null
    video_platform: string | null
    has_saved_media: boolean
    unique_chats: string | null
    first_downloaded_at: string | null
    last_downloaded_at: string | null
    refreshed_at: string
  }>(
    pool,
    `SELECT ranking.download_id::text, ranking.shared_link, ranking.video_id,
            details.platform AS video_platform,
            ${savedMediaSql("ranking.video_details_id")} AS has_saved_media,
            ranking.unique_chats::text,
            ranking.first_downloaded_at::text, ranking.last_downloaded_at::text,
            extract(epoch FROM metadata.refreshed_at)::text AS refreshed_at
     FROM tt_stats_cache.popular_videos_metadata metadata
     LEFT JOIN LATERAL (
       SELECT download_id, shared_link, video_details_id, video_id, unique_chats, position,
         first_downloaded_at, last_downloaded_at
       FROM tt_stats_cache.popular_videos
       WHERE range = $2 AND platform = $4 AND position > $1::bigint
       ORDER BY position
       LIMIT 21
     ) ranking ON true
     LEFT JOIN public.video_details details ON details.pk_id = ranking.video_details_id
     WHERE metadata.singleton AND metadata.range = $2 AND metadata.ranking_version = $3
     ORDER BY ranking.position`,
    [(page - 1) * 20, range, POPULAR_RANKING_VERSION, platform]
  )
  if (!rows.length) throw new DataAccessError(undefined, "snapshotsMissing")
  const items = rows.flatMap((row) =>
    row.download_id === null
      ? []
      : [
          {
            downloadId: row.download_id,
            sharedLink: row.shared_link!,
            videoId: row.video_id!,
            platform: parseVideoPlatform(row.video_platform),
            hasSavedMedia: row.has_saved_media,
            uniqueChats: row.unique_chats!,
            firstDownloadedAt:
              row.first_downloaded_at == null
                ? null
                : Number(row.first_downloaded_at),
            lastDownloadedAt:
              row.last_downloaded_at == null
                ? null
                : Number(row.last_downloaded_at),
          },
        ]
  )
  return {
    items: items.slice(0, 20),
    page,
    hasMore: items.length > 20,
    refreshedAt: Number(rows[0]!.refreshed_at),
    range,
    platform,
  }
}
