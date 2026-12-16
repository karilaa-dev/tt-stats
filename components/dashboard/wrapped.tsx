import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import { useQuery } from "@tanstack/react-query"
import { actions } from "astro:actions"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  LinkSimpleIcon,
  ArrowCounterClockwiseIcon,
  DownloadSimpleIcon,
  PlayIcon,
  XIcon,
} from "@phosphor-icons/react"
import { Button, buttonVariants } from "@/components/controls"
import { useSession } from "./session-access"
import { WrappedVideoActions } from "./wrapped-video"
import { useHydrated } from "@/lib/dashboard-context"
import { useTranslation } from "@/lib/i18n/provider"
import { otherDownloaders } from "@/lib/i18n/format"
import { databaseAction } from "@/lib/tasks/action"
import type { TelegramUser } from "@/lib/auth/types"
import {
  WRAPPED_PATH,
  WRAPPED_YEAR,
  type Wrapped,
  type WrappedSeason,
  type WrappedVideo,
} from "@/lib/stats/types"
import { WrappedArt, type Artwork } from "./wrapped-art"
import { SavedCover } from "./wrapped-stickers"
import {
  MediaGlyph,
  WrappedPoster,
  saveWrappedCard,
  wrappedTitle,
} from "./wrapped-poster"
import "./wrapped.css"

export function WrappedInvite({
  season,
  archivedOwner,
}: {
  season: WrappedSeason | null
  archivedOwner: string | null
}) {
  const { user } = useSession()
  if (!user) return null
  if (!season)
    return archivedOwner === user.id ? (
      <a
        className={buttonVariants({
          variant: "outline",
          className: "self-start",
        })}
        href={WRAPPED_PATH}
      >
        <PlayIcon weight="fill" aria-hidden="true" /> {wrappedTitle}{" "}
        {WRAPPED_YEAR}
      </a>
    ) : null
  return <Invitation key={user.id} user={user} season={season} />
}

function Invitation({
  user,
  season,
}: {
  user: TelegramUser
  season: WrappedSeason
}) {
  const { t } = useTranslation()
  const hydrated = useHydrated()
  const [open, setOpen] = useState(false)
  const [compact, setCompact] = useState(false)
  const key = `ttgrab:wrapped:${season.year}:${season.complete}:${user.id}`
  useEffect(() => {
    try {
      setCompact(sessionStorage.getItem(key) === "dismissed")
    } catch {
      // Storage is optional in private browsing.
    }
  }, [key])
  function minimize() {
    setCompact(true)
    try {
      sessionStorage.setItem(key, "dismissed")
    } catch {
      // Still minimize the invitation for this page.
    }
  }
  const start = () => setOpen(true)
  const title = `${wrappedTitle} ${season.year}`
  return (
    <>
      {compact ? (
        <Button className="self-start" variant="outline" onClick={start}>
          <PlayIcon weight="fill" aria-hidden="true" /> {title}
        </Button>
      ) : (
        <section className="wrapped-invite" aria-label={title}>
          <div>
            <h2>
              {wrappedTitle} <span>{season.year}</span>
            </h2>
            <p>
              {t(
                season.complete
                  ? "Your year in downloads."
                  : "Your year in downloads, so far."
              )}
            </p>
            <button
              className="wrapped-button"
              disabled={!hydrated}
              onClick={start}
            >
              {t("View my Wrapped")}{" "}
              <ArrowRightIcon weight="bold" aria-hidden="true" />
            </button>
          </div>
          <SavedCover />
          <button
            className="wrapped-icon wrapped-dismiss"
            disabled={!hydrated}
            aria-label={t("Minimize invitation")}
            onClick={minimize}
          >
            <XIcon weight="bold" aria-hidden="true" />
          </button>
        </section>
      )}
      {open && (
        <WrappedDialog
          user={user}
          season={season}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

export function WrappedDialog({
  user,
  season,
  login,
  onClose,
}: {
  user: TelegramUser | null
  season: WrappedSeason | null
  login?: string | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      className="wrapped-dialog"
      aria-label={`${wrappedTitle} ${WRAPPED_YEAR}`}
      ref={dialog}
      onClose={onClose}
      closedby="any"
    >
      {user ? (
        <WrappedStory key={user.id} user={user} season={season} />
      ) : (
        <div className="wrapped-frame">
          <StoryHeader year={WRAPPED_YEAR} />
          <div className="wrapped-page">
            <SavedCover />
            <h2>
              {t(season ? "Your year in downloads." : "Your saved Wrapped")}
            </h2>
            <p>{t("Log in to view your own private recap.")}</p>
            {login && (
              <p role="status">
                {t(
                  login === "cancelled"
                    ? "Login was cancelled. You can try again whenever you're ready."
                    : login === "unavailable"
                      ? "Telegram login is temporarily unavailable. Please try again later."
                      : "Telegram login could not be verified. Please try again."
                )}
              </p>
            )}
            <a
              className="wrapped-button"
              href={`/api/auth/telegram/start?wrapped=${WRAPPED_YEAR}`}
            >
              {t("Log in with Telegram")}
            </a>
          </div>
        </div>
      )}
    </dialog>
  )
}

function WrappedStory({
  user,
  season,
}: {
  user: TelegramUser
  season: WrappedSeason | null
}) {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ["stats", "me", user.id, "wrapped", season],
    queryFn: ({ signal }) =>
      databaseAction(actions.getMyWrapped, {}, signal, { quiet: true }),
    staleTime: 300_000,
  })
  if (query.data)
    return (
      <Story
        data={query.data.data}
        name={user.name}
        season={query.data.season}
        savedAt={!season ? query.data.generatedAt : undefined}
      />
    )
  return (
    <div className="wrapped-frame">
      <StoryHeader year={WRAPPED_YEAR} />
      <div className="wrapped-page">
        <SavedCover />
        {query.isPending ? (
          <p role="status">
            {t(season ? "Creating your Wrapped" : "Loading your Wrapped")}…
          </p>
        ) : !season &&
          query.error &&
          "code" in query.error &&
          query.error.code === "NOT_FOUND" ? (
          <>
            <h2>{t("No saved Wrapped")}</h2>
            <p>
              {t(
                "Only recaps created in December 2026 or January 2027 are available."
              )}
            </p>
          </>
        ) : query.isError ? (
          <>
            <h2 role="alert">{t("We couldn’t load your Wrapped.")}</h2>
            <button
              className="wrapped-button"
              onClick={() => void query.refetch()}
            >
              {t("Try again")}
            </button>
          </>
        ) : (
          <>
            <h2>
              {t("No downloads in {0}.").replace("{0}", String(WRAPPED_YEAR))}
            </h2>
            <p>
              {t("Wrapped counts downloads linked to your Telegram account.")}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function StoryHeader({ year, summary }: { year: number; summary?: boolean }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(timer)
  }, [copied])
  async function copyLink() {
    const url = new URL(WRAPPED_PATH, window.location.origin).href
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      window.prompt(t("Copy Wrapped link"), url)
    }
  }
  return (
    <header className="wrapped-header">
      <h1>
        {summary ? (
          t("Your year in downloads.")
        ) : (
          <>
            {wrappedTitle} <span>{year}</span>
          </>
        )}
      </h1>
      <button
        className="wrapped-icon wrapped-share"
        onClick={copyLink}
        aria-label={t("Copy Wrapped link")}
        title={t("Everyone opens their own Wrapped.")}
      >
        {copied ? (
          <CheckIcon weight="bold" aria-hidden="true" />
        ) : (
          <LinkSimpleIcon weight="bold" aria-hidden="true" />
        )}
      </button>
      <span className="sr-only" role="status">
        {copied ? t("Link copied") : ""}
      </span>
      <form method="dialog">
        <button className="wrapped-icon" aria-label={t("Close")}>
          <XIcon weight="bold" aria-hidden="true" />
        </button>
      </form>
    </header>
  )
}

const dayTime = (day: number) => day * 86_400_000

interface StoryProps {
  data: Wrapped
  name: string
  season: WrappedSeason
  savedAt?: number
}

interface Slide {
  id: Artwork | "play" | "early" | "summary"
  title: string
  content: ReactNode | ((active: boolean) => ReactNode)
  video?: WrappedVideo
}

function digits(value: string) {
  return { "--digits": value.length } as CSSProperties
}

function HeadStart({ video }: { video: WrappedVideo }) {
  const { t, locale } = useTranslation()
  const seconds = video.leadSeconds
  if (!video.first || seconds == null) return null
  const [unit, scale]: [string, number] =
    seconds >= 86400
      ? ["day", 86400]
      : seconds >= 3600
        ? ["hour", 3600]
        : seconds >= 60
          ? ["minute", 60]
          : ["second", 1]
  const duration = new Intl.NumberFormat(locale, {
    style: "unit",
    unit,
    unitDisplay: "short",
  }).format(Math.max(1, Math.floor(seconds / scale)))
  return (
    <p>
      {t("Your head start")} · {seconds === 0 && "< "}
      {duration}
    </p>
  )
}

function useWrappedSlides({ data, name, season, savedAt }: StoryProps) {
  const { t, locale } = useTranslation()
  const number = (value: number) => value.toLocaleString(locale)
  const dates = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  })
  const days = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "day",
    unitDisplay: "long",
  })
  const { bestDay, streak, creator, inline } = data
  const total = number(data.downloads)
  const mix = [
    [t("Videos"), data.videos],
    [t("Images"), data.albums],
    [t("Audio"), data.audio],
  ] as const
  const bestDate = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(dayTime(bestDay.day))
  const saves =
    locale === "en"
      ? `${number(bestDay.count)} ${bestDay.count === 1 ? "save" : "saves"}`
      : `↓ ${number(bestDay.count)}`
  const rows: [string, string][] = [
    [t("Active days"), number(data.activeDays)],
    [t("Longest streak"), days.format(streak.days)],
    [t("Busiest day"), `${bestDate} · ${saves}`],
  ]
  if (data.tiktok !== data.instagram)
    rows.push([
      t("Top platform"),
      data.tiktok > data.instagram ? "TikTok" : "Instagram",
    ])
  if (inline?.sends)
    rows.push([t("Inline video messages"), number(inline.sends)])
  const title = t(season.complete ? "Total downloads" : "Downloads so far")
  const majority = data.downloads / 2
  const mixTitle =
    data.videos > majority
      ? "Videos stole the show"
      : data.albums > majority
        ? "You had an eye for images"
        : data.audio > majority
          ? "You came for the sound"
          : "Your mix"
  const slides: Slide[] = [
    {
      id: "play",
      title,
      content: (
        <>
          <p className="wrapped-name">
            {t("Made for")} <bdi>{name}</bdi>
          </p>
          <SavedCover total={total} />
          <h2 className="wrapped-tally">
            <span className="sr-only">
              {total} {title}
            </span>
            <span aria-hidden="true">
              {t("Downloads")}{" "}
              <span className="wrapped-pill">
                {season.complete ? season.year : t("so far")}
              </span>
            </span>
          </h2>
          <p>
            {t("Your first save was on {0}.").replace(
              "{0}",
              dates.format(dayTime(data.firstDay))
            )}
            {savedAt && (
              <>
                {" "}
                {t("Saved on {0}.").replace(
                  "{0}",
                  new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium",
                    timeZone: "UTC",
                  }).format(savedAt)
                )}
              </>
            )}
          </p>
        </>
      ),
    },
    {
      id: "mix",
      title: t(mixTitle),
      content: (
        <dl className="wrapped-mix">
          {mix.map(([label, count], i) => (
            <div key={label}>
              <dt>
                <MediaGlyph index={i} />
                {label}
              </dt>
              <dd style={digits(number(count))}>{number(count)}</dd>
            </div>
          ))}
        </dl>
      ),
    },
  ]
  if (bestDay.count > 1)
    slides.push({
      id: "day",
      title: t("Your busiest day"),
      content: (
        <>
          <strong className="wrapped-pill">
            {dates.format(dayTime(bestDay.day))}
          </strong>
          <p>
            {t("You hit {0} downloads in a single day.").replace(
              "{0}",
              number(bestDay.count)
            )}{" "}
            <small>(UTC)</small>
          </p>
        </>
      ),
    })
  if (streak.days > 1)
    slides.push({
      id: "streak",
      title: t("Your longest streak"),
      content: (
        <>
          <strong className="wrapped-pill">{days.format(streak.days)}</strong>
          <p>
            {dates.formatRange(
              dayTime(streak.start),
              dayTime(streak.start + streak.days - 1)
            )}{" "}
            <small>(UTC)</small>
          </p>
        </>
      ),
    })
  if (creator)
    slides.push({
      id: "creator",
      title: t("Your top creator"),
      content: (
        <>
          <strong className="wrapped-pill wrapped-handle">
            @{creator.username}
          </strong>
          <p>
            {t("You saved their work {0} times on {1}.")
              .replace("{0}", number(creator.count))
              .replace(
                "{1}",
                creator.platform === "tiktok" ? "TikTok" : "Instagram"
              )}
          </p>
        </>
      ),
    })
  if (inline?.sends)
    slides.push({
      id: "inline",
      title: t("Straight to the chat"),
      content: (
        <>
          <strong
            className="wrapped-number"
            style={digits(number(inline.sends))}
          >
            {number(inline.sends)}
          </strong>
          <p>
            {t(
              inline.sends === 1
                ? "video sent with @ttgrab in Telegram’s inline mode."
                : "times you sent a video with @ttgrab in Telegram’s inline mode."
            )}
          </p>
          {inline.videos != null && inline.sends > 1 && (
            <p className="wrapped-pill">
              {inline.videos === inline.sends ? (
                t("A different video every time!")
              ) : (
                <>
                  {t("Different videos")} · {number(inline.videos)}
                </>
              )}
            </p>
          )}
        </>
      ),
    })
  if (data.sharedVideos > 1)
    slides.push({
      id: "shared",
      title: t("Great minds scroll alike"),
      content: (
        <>
          <strong
            className="wrapped-number"
            style={digits(number(data.sharedVideos))}
          >
            {number(data.sharedVideos)}
          </strong>
          <p>
            {t("Videos you and other people downloaded in {0}.").replace(
              "{0}",
              String(season.year)
            )}
          </p>
        </>
      ),
    })
  // Highlights arrive in popularity order, the same tiebreaker used for
  // later downloaders. Give the record to one video even when the counts tie.
  const laterWinner = data.videoHighlights.reduce<WrappedVideo | undefined>(
    (best, video) =>
      video.laterUsers > (best?.laterUsers ?? 0) ? video : best,
    undefined
  )
  const early = data.videoHighlights.slice(1)
  // When two different posts won the early-download categories, compare
  // them together instead of repeating the same story on successive slides.
  const standalone =
    early.length > 1 ? data.videoHighlights.slice(0, 1) : data.videoHighlights
  for (const [index, video] of standalone.entries()) {
    const date = dates.format(dayTime(video.day))
    const after = index !== 0 || video.laterUsers === video.otherUsers
    const record =
      video === laterWinner &&
      data.sharedVideos > 1 &&
      (index === 0 || video.first)
    slides.push({
      id: index === 0 ? "popular" : video.first ? "first" : "ahead",
      title: t(
        index === 0
          ? data.sharedVideos === 1
            ? "One video in common"
            : "Your most popular find"
          : video.first
            ? "First on @ttgrab"
            : "Personal record"
      ),
      video,
      content: (
        <>
          <p>
            {t(
              video.first && index === 0
                ? "You were first on {0}."
                : "You downloaded it on {0}."
            ).replace("{0}", date)}
          </p>
          <strong className="wrapped-audience">
            {otherDownloaders(
              BigInt(after ? video.laterUsers : video.otherUsers),
              locale,
              after
            )}
          </strong>
          <HeadStart video={video} />
          {video === laterWinner && (!after || record) && (
            <p>
              {!after &&
                t("That includes {0} who came after you.").replace(
                  "{0}",
                  number(video.laterUsers)
                )}{" "}
              {record && t("Your record for a single video.")}
            </p>
          )}
        </>
      ),
    })
  }
  if (early.length > 1)
    slides.push({
      id: "early",
      title: t("Your early finds"),
      content: (active) => (
        <>
          {early.map((video) => {
            const label = t(
              video.first ? "First on @ttgrab" : "Personal record"
            )
            return (
              <section
                key={video.downloadId}
                className="wrapped-find"
                aria-label={label}
              >
                <div>
                  <WrappedArt kind={video.first ? "first" : "ahead"} />
                  <div>
                    <h3>{label}</h3>
                    {video.first ? (
                      <HeadStart video={video} />
                    ) : (
                      <p>{dates.format(dayTime(video.day))}</p>
                    )}
                  </div>
                </div>
                <strong>
                  {otherDownloaders(
                    BigInt(video.laterUsers),
                    locale,
                    !video.first
                  )}
                </strong>
                {active && <WrappedVideoActions video={video} compact />}
              </section>
            )
          })}
        </>
      ),
    })
  slides.push({
    id: "summary",
    title: t("Your year in downloads."),
    content: (
      <WrappedPoster
        year={season.year}
        total={[t("Downloads"), total]}
        mix={mix.map(([label, count]) => [label, number(count)])}
        rows={rows}
        shared={
          data.sharedVideos
            ? {
                stat: [t("Videos in common"), number(data.sharedVideos)],
                caption: t(
                  data.sharedVideos === 1
                    ? "video you and others downloaded"
                    : "videos you and others downloaded"
                ),
              }
            : undefined
        }
      />
    ),
  })
  return slides
}

function Story(props: StoryProps) {
  const { t } = useTranslation()
  const slides = useWrappedSlides(props)
  const [current, setCurrent] = useState(0)
  const [saveError, setSaveError] = useState(false)
  const track = useRef<HTMLDivElement>(null)
  const nextButton = useRef<HTMLButtonElement>(null)
  const index = Math.min(current, slides.length - 1)
  const pageLabel = (i: number) =>
    t("Page {0} of {1}")
      .replace("{0}", String(i + 1))
      .replace("{1}", String(slides.length))
  const last = index === slides.length - 1
  function go(next: number) {
    const el = track.current
    if (!el || next < 0 || next >= slides.length) return
    el.scrollLeft = el.clientWidth * next
    setCurrent(next)
  }
  async function save() {
    const poster =
      track.current?.querySelector<SVGSVGElement>(".wrapped-poster")
    if (!poster) return
    setSaveError(false)
    try {
      await saveWrappedCard(poster, props.season.year)
    } catch {
      setSaveError(true)
    }
  }
  return (
    <div
      className="wrapped-frame"
      data-slide={slides[index].id}
      onKeyDown={(event) => {
        if (event.altKey || event.metaKey || event.ctrlKey) return
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          event.preventDefault()
          if ((event.target as HTMLElement).closest(".wrapped-video-actions"))
            nextButton.current?.focus()
          go(index + (event.key === "ArrowRight" ? 1 : -1))
        }
      }}
    >
      <nav className="wrapped-progress" aria-label={t("Choose a slide")}>
        {slides.map(({ id, title }, i) => (
          <button
            key={id}
            onClick={() => go(i)}
            aria-current={index === i ? "step" : undefined}
            aria-label={`${i + 1}. ${title}`}
          />
        ))}
      </nav>
      <StoryHeader year={props.season.year} summary={last} />
      <div
        className="wrapped-track"
        ref={track}
        onScroll={({ currentTarget: el }) => {
          if (el.clientWidth)
            setCurrent(
              Math.min(
                slides.length - 1,
                Math.max(0, Math.round(el.scrollLeft / el.clientWidth))
              )
            )
        }}
      >
        {slides.map(({ id, title, content, video }, i) => (
          <div
            className="wrapped-page"
            data-card={id}
            key={id}
            data-active={i === index}
            aria-hidden={i !== index}
            inert={i !== index}
            role="group"
            aria-label={pageLabel(i)}
          >
            {id !== "play" && id !== "summary" && (
              <>
                <h2>{title}</h2>
                {id !== "early" && (
                  <WrappedArt
                    kind={id}
                    day={
                      id === "day"
                        ? new Date(dayTime(props.data.bestDay.day)).getUTCDate()
                        : undefined
                    }
                  />
                )}
              </>
            )}
            {typeof content === "function" ? content(i === index) : content}
            {video && i === index && <WrappedVideoActions video={video} />}
          </div>
        ))}
      </div>
      <p className="sr-only" role="status">
        {pageLabel(index)} · {slides[index].title}
      </p>
      {last && saveError && (
        <p role="alert">{t("Couldn’t save the card. Try a screenshot.")}</p>
      )}
      <footer className="wrapped-navigation">
        <button
          className="wrapped-icon"
          aria-disabled={index === 0}
          aria-label={t("Previous")}
          onClick={() => go(index - 1)}
        >
          <ArrowLeftIcon weight="bold" aria-hidden="true" />
        </button>
        {last ? (
          <button
            className="wrapped-button"
            onClick={save}
            onKeyDown={(event) => {
              // The save button disappears when navigating back from the card.
              if (event.key === "ArrowLeft") nextButton.current?.focus()
            }}
          >
            <DownloadSimpleIcon weight="bold" aria-hidden="true" />{" "}
            {t("Save card")}
          </button>
        ) : (
          <span>
            {index + 1} / {slides.length}
          </span>
        )}
        <button
          autoFocus
          ref={nextButton}
          className="wrapped-icon"
          onClick={() => go(last ? 0 : index + 1)}
          aria-label={t(last ? "Replay" : "Next")}
        >
          {last ? (
            <ArrowCounterClockwiseIcon weight="bold" aria-hidden="true" />
          ) : (
            <ArrowRightIcon weight="bold" aria-hidden="true" />
          )}
        </button>
      </footer>
    </div>
  )
}
