import "@/lib/server-only"
import { getTelegramApiBaseUrl } from "@/lib/env"
import { parseMediaId } from "./ids"
import type { StoredMedia } from "./queries"
import type { DownloadMedia } from "./types"

export function mediaUnavailableReason(
  media: StoredMedia | null,
  token = process.env.BOT_TOKEN?.trim()
): string | null {
  if (!media?.telegram_files?.length)
    return "No saved media is available for this download."
  if (!token || !/^\d+:[A-Za-z0-9_-]+$/u.test(token))
    return "Saved media previews are temporarily unavailable."
  if (media.telegram_bot_id !== token.split(":")[0])
    return "This saved file is unavailable. Open the original post."
  return null
}

/**
 * The bot does not store the audio files it sends, so audio plays the sound
 * track of the post's saved video. Slideshows (photos only) have no sound.
 */
export function savedSoundFile(media: StoredMedia | null) {
  const file = media?.telegram_files?.[0]
  return file?.media_type === "video" ? file : null
}

export function describeMedia(
  downloadId: string,
  media: StoredMedia | null
): DownloadMedia {
  if (parseMediaId(downloadId)?.kind === "audio") {
    const sound = savedSoundFile(media)
    const unavailableReason = sound
      ? mediaUnavailableReason(media)
      : "No saved sound is available for this download."
    return {
      unavailableReason,
      items:
        unavailableReason || !sound
          ? []
          : [
              {
                position: sound.position,
                mediaType: "audio",
                url: `/api/media/${downloadId}/${sound.position}`,
              },
            ],
    }
  }
  const unavailableReason = mediaUnavailableReason(media)
  return {
    unavailableReason,
    items: unavailableReason
      ? []
      : (media?.telegram_files ?? []).map((file) => ({
          position: file.position,
          // X animations are stored as silent MP4s by Telegram.
          mediaType:
            file.media_type === "animation" ? "video" : file.media_type,
          url: `/api/media/${downloadId}/${file.position}`,
        })),
  }
}

export class MediaError extends Error {
  constructor(
    message: string,
    readonly status = 502
  ) {
    super(message)
  }
}

// Resolve and stream through the app so the bot token and Telegram URL never
// reach the browser, logs, redirects, or a shared HTTP cache.
export async function streamTelegramFile(
  file: NonNullable<StoredMedia["telegram_files"]>[number],
  request: Request,
  token = process.env.BOT_TOKEN?.trim(),
  fetcher: (url: string, init?: RequestInit) => Promise<Response> = fetch
): Promise<Response> {
  const range = request.headers.get("range")
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/u.test(range))
    throw new MediaError("Invalid media range.", 416)
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120_000)])
  try {
    if (!token)
      throw new MediaError("Saved media previews are temporarily unavailable.")
    const baseUrl = getTelegramApiBaseUrl()
    const metadata = await fetcher(`${baseUrl}/bot${token}/getFile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: file.file_id }),
      signal,
      redirect: "error",
    })
    const result = await metadata.json()
    if (
      !metadata.ok ||
      !result.ok ||
      typeof result.result?.file_path !== "string"
    ) {
      throw new MediaError(
        result.description?.includes("file is too big")
          ? "This file exceeds Telegram's 20 MB preview limit. Open the original post."
          : "Telegram could not retrieve this saved file. Open the original post."
      )
    }
    const path = result.result.file_path as string
    if (
      !/^[A-Za-z0-9_./-]+$/u.test(path) ||
      path.startsWith("/") ||
      path.split("/").includes("..")
    ) {
      throw new MediaError("Telegram returned an invalid file path.")
    }
    const upstream = await fetcher(`${baseUrl}/file/bot${token}/${path}`, {
      headers: range ? { Range: range } : {},
      signal,
      redirect: "error",
    })
    if (![200, 206, 416].includes(upstream.status)) {
      await upstream.body?.cancel()
      throw new MediaError(
        "Telegram could not retrieve this saved file. Try again."
      )
    }
    const headers = new Headers({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Type": file.media_type === "photo" ? "image/jpeg" : "video/mp4",
      "Content-Disposition": "inline",
      "Cross-Origin-Resource-Policy": "same-origin",
    })
    for (const name of ["Content-Length", "Content-Range", "Accept-Ranges"]) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new Response(upstream.body, { status: upstream.status, headers })
  } catch (error) {
    if (error instanceof MediaError) throw error
    throw new MediaError(
      "The saved media could not be loaded. Try again or open the original post."
    )
  }
}
