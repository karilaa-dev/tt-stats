import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useQuery } from "@tanstack/react-query"
import { ArrowUpRightIcon, PlayIcon, XIcon } from "@phosphor-icons/react"
import { useTranslation } from "@/lib/i18n/provider"
import { mediaQueryOptions } from "@/lib/media/query-options"
import type { WrappedVideo } from "@/lib/stats/types"
import { MediaPreview } from "./download-dialog"

function OriginalVideo({
  video,
  compact = false,
}: {
  video: WrappedVideo
  compact?: boolean
}) {
  const { t } = useTranslation()
  const platform = video.platform === "tiktok" ? "TikTok" : "Instagram"
  const label = t("Open in {0}").replace("{0}", platform)
  return video.url ? (
    <a
      href={video.url}
      target="_blank"
      rel="noopener noreferrer"
      className="wrapped-original"
      aria-label={compact ? `${label} (${t("opens in a new tab")})` : undefined}
    >
      {compact ? platform : label}
      <ArrowUpRightIcon aria-hidden="true" weight="bold" />
      <span className="sr-only">{t("opens in a new tab")}</span>
    </a>
  ) : (
    <span>
      {platform} · <bdi>{video.videoId}</bdi>
    </span>
  )
}

// A second native dialog stays above the story in the browser's top layer.
// The portal keeps the media controls outside the animated slide and its styles.
function Player({
  video,
  onClose,
}: {
  video: WrappedVideo
  onClose: () => void
}) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return createPortal(
    <dialog
      ref={dialog}
      closedby="any"
      className="wrapped-player"
      aria-label={t("Saved media")}
      onKeyDown={(event) => event.stopPropagation()}
      onClose={(event) => {
        event.stopPropagation()
        onClose()
      }}
    >
      <header>
        <OriginalVideo video={video} />
        <form method="dialog">
          <button className="wrapped-icon" aria-label={t("Close")}>
            <XIcon weight="bold" aria-hidden="true" />
          </button>
        </form>
      </header>
      <MediaPreview
        selection={{
          id: video.downloadId,
          mode: "media",
          videoId: video.videoId,
          platform: video.platform,
          sharedLink: video.url ?? "",
        }}
      />
    </dialog>,
    document.body
  )
}

export function WrappedVideoActions({
  video,
  compact = false,
}: {
  video: WrappedVideo
  compact?: boolean
}) {
  const { t } = useTranslation()
  const [watching, setWatching] = useState(false)
  // A saved recap can outlive the cached media. Only request metadata for
  // the current slide. MediaPreview fetches the file when the player opens.
  const media = useQuery(mediaQueryOptions(video.downloadId))
  const canWatch =
    media.data?.items[0]?.mediaType === "video" && !media.data.unavailableReason
  return (
    <div className="wrapped-video-actions">
      {canWatch && (
        <button
          aria-haspopup="dialog"
          className="wrapped-button"
          onClick={() => setWatching(true)}
        >
          <PlayIcon weight="fill" aria-hidden="true" />
          {t("Watch here")}
        </button>
      )}
      <OriginalVideo video={video} compact={compact && canWatch} />
      {watching && <Player video={video} onClose={() => setWatching(false)} />}
    </div>
  )
}
