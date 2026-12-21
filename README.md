# @ttgrab Stats

An analytics website for the current [`tt-bot`](https://github.com/karilaa-dev/tt-bot) PostgreSQL schema. PostgreSQL builds complete-bucket statistics snapshots on a fixed cadence; the web application is a responsive, non-blocking read layer over those snapshots.

One administrative `DB_URL` handles reads, website storage, snapshot setup, and
operations. Aggregate statistics and ranked-video previews are public. Telegram
OAuth gives people access to their own statistics, history, media, and CSV exports.
The verified account matching `ADMIN_TELEGRAM_ID` can access Operations and look
up other accounts.

## Stack

- Node.js 22.12+, [Astro](https://astro.build/) with the Node adapter, React islands, and TypeScript
- Astro Actions for validated server calls; TanStack Query for background refreshes and previous-data retention
- TanStack Charts for accessible responsive SVG time series
- TanStack Table for ranked data and pagination
- TanStack Form for the Telegram chat lookup
- [Rare UI](https://www.rareui.com/) Bounce Sidebar and Animated Counter, site-owned Base UI controls, and Tailwind CSS 4
- PostgreSQL through `pg`

TanStack Charts is currently pre-alpha. The lockfile pins the tested release used by this project.

## App structure

Astro routes live in `src/pages`. Each dashboard page hydrates its own React island, sharing the shell in `components/dashboard/dashboard-shell.tsx`. Filters and lookup pagination stay in the URL and support browser back/forward. URLs omit default history filters and page 1; period and audience stay explicit so shared links keep their meaning. `src/actions` validates server inputs and calls the existing PostgreSQL query layer. Database and credential modules are blocked from browser builds.

Pages render with the verified session and, for public statistics, the page's
initial data (`lib/page-data.ts`), so navigation, login state and totals appear
without a loading flash. Server rendering waits at most one second for that
data; slower reads continue in the browser with skeleton placeholders. The
browser re-checks the session once after hydration.

The notification monitor starts with the dev server and with `bun run start`, and closes its listeners on shutdown. `bun run build` bundles it separately as `dist/monitor.mjs`.

The always-dark workspace uses a desktop sidebar and a mobile bottom dock with
an accessible section drawer. White text and cyan/red accents match the @ttgrab
logo. Fonts and the Twemoji chart favicon are served locally. Components use
Rare UI and Base UI, with no shadcn dependency or copied shadcn components.

## Requirements

- [Bun](https://bun.sh/) 1.4.2, pinned in `.bun-version` and `package.json`
- A tt-bot v6 PostgreSQL database, verified against v6.0.10
- PostgreSQL 11+ with [`pg_cron`](https://github.com/citusdata/pg_cron) 1.5+ available
- HTTPS for production admin sessions

Copy the example environment file and replace every placeholder:

```bash
cp .env.example .env.local
```

Required runtime variables:

```dotenv
DB_URL=postgresql://database-user:password@host:5432/ttbot-db

# Numeric Telegram account ID; Telegram OAuth must also be configured.
ADMIN_TELEGRAM_ID=
```

Optional variables:

```dotenv
DB_POOL_SIZE=5
# Match tt-bot and tt-scrap for chat lookups and saved media.
BOT_TOKEN=12345:telegram-bot-token
TELEGRAM_API_BASE_URL=https://api.telegram.org
SCRAP_DB_SCHEMA=public

# Telegram-calculated MAU also needs both MTProto credentials.
TELEGRAM_API_ID=123456
TELEGRAM_API_HASH=your-32-character-api-hash

# Configure exactly one video-inactivity notification destination:
VIDEO_INACTIVITY_WEBHOOK_URL=https://example.com/webhooks/tt-stats
# VIDEO_INACTIVITY_NTFY_URL=https://ntfy.sh/private-topic
# VIDEO_INACTIVITY_NTFY_TOKEN=optional-bearer-token
```

Use `DB_URL` for the database containing the bot tables. The stats role needs its own setup permissions. For scraper monitoring, use the same `SCRAP_DB_SCHEMA` as tt-scrap in that database.

Only set `TELEGRAM_API_BASE_URL` to a trusted Bot API server. Chat, avatar and media requests send `BOT_TOKEN` there. The server must support HTTP file downloads with relative file paths. OAuth and MTProto settings are independent.

When a destination is configured, the app checks `public.videos` at startup and
every minute. The rolling PostgreSQL refresh also emits a transactional `NOTIFY`
after each successful run so it can trigger an immediate check without making
the monitor depend on that job's schedule or active state. It sends a warning
after five minutes without a download and one urgent follow-up at ten minutes
of total inactivity. A download after at least five quiet minutes sends a
recovery notification that the bot is working and resets the escalation cycle.
Listener connections recover automatically, delivery failures retry on the next
check, and PostgreSQL state plus an advisory lock prevent duplicate alerts
across restarts and multiple app instances. The Operations page includes a
test button that sends a notification without changing monitor state. Generic
webhooks receive JSON; ntfy destinations receive the message and priority
headers expected by an ntfy topic URL.

At startup, the app creates missing `tt_stats_web` tables and indexes under a
database lock. Existing rows and definitions are preserved. Incompatible tables
fail readiness with an explicit error, requiring an intentional migration.
Builds require no database connection. Use `bun run start` for production so the
storage checks and cleanup worker run before the HTTP server starts.

Website tables are `users`, `sessions`, `login_transactions`, `query_cache`,
`wrapped_recaps`, and `instagram_dead_notifications`.
Profiles contain the verified Telegram ID, display name, username, and first/last
login times. Website users do not need a corresponding bot-owned `public.users`
row. Session tokens are stored only as SHA-256 hashes. OAuth transactions expire
after ten minutes and are consumed atomically once.

PostgreSQL refreshes the completed rolling 24-hour snapshot every five minutes
and daily-backed snapshots at 00:07 UTC. Browsers poll inexpensive snapshot
metadata every five minutes and reload daily-backed views when their snapshot
version changes, including after manual rebuilds.

Public statistics (overview, breakdowns, time series, referrals, audience and
Top videos) are cached in each app process by snapshot version. The server
re-reads `tt_stats_cache.refresh_metadata` at most every ten seconds, and any
cached result is reused for at most one minute, which bounds saved-media
availability on ranking pages. Concurrent identical reads share one query, a
cancelled request never cancels the shared read, and failures are not cached.
A completed manual rebuild is visible on the next read. Recent views refresh every five
minutes; operational status keeps its separate polling interval. Previous results
remain visible during refresh. Personal and admin summaries, activity, history pages, and downloader lists use
five-minute database cache entries. Each process also keeps a bounded copy
(32 MiB) of entries it has read or written until their stored expiry, so
repeated page loads skip the cache round trip, and identical requests in one
process share a single fill. Keys include account identity, visibility,
filters, ordering, and pagination. Expiring leases deduplicate concurrent fills
across app instances; history comparisons share the same cache, and derived
results inherit their earliest expiry. Errors, cancellations, and payloads over
1 MiB are not cached. Every five minutes, expired entries and sessions are
removed in short transactions of up to 1,000 rows per table; a run continues
for up to 25 batches while a table still fills a batch. CSV exports and media authorization
remain live. Browser reloads do not bypass the cache.

The rolling charts use 48 completed 30-minute buckets. All-time snapshots keep
daily history, while the read API groups unusually long histories to at most 720
lossless chart intervals. Invalid pre-2000 event epochs are excluded from shared
statistics so sentinel values cannot expand a graph back to 1970.

All configuration is server-only. The production build does not require runtime secrets, allowing an image to be built before secrets are injected.

## PostgreSQL installation and database privileges

Use the same administrative `DB_URL` for every command and for the application.
Superusers are supported. Other roles need database CREATE/TEMPORARY, access to
the bot source tables and cron schema, and permission to manage the existing
`tt_stats_cache` and `tt_stats_web` objects. Setup accepts inherited ownership
privileges as well as superuser access.

Preload `pg_cron`, configure it for the application database, and set
`cron.timezone` to UTC. The website does not change host PostgreSQL settings.
Create the extension through `DB_URL`, then apply the source indexes outside a
transaction:

```bash
psql "$DB_URL" -c 'CREATE EXTENSION IF NOT EXISTS pg_cron'
psql "$DB_URL" -f database/002_stats_snapshot_indexes.sql
```

Log in with the configured Telegram admin account and use `/dashboard/jobs` to
install or repair the snapshot schema and schedules. For manual setup, apply
`001` and `004` through the same connection. Files `000` and `003` are optional
grant helpers for an existing administrative role, also executed using `DB_URL`.

The final file seeds both snapshots and installs only these named jobs:

- `tt-stats-rolling-24h` — `*/5 * * * *`
- `tt-stats-daily` — `7 0 * * *`

Verify `tt_stats_cache.refresh_metadata` and the sanitized run history on the
Operations page (`/dashboard/jobs`) before deploying the web application.

For a manual refresh, check `tt_stats_cache.get_manual_refresh_request(id)` and
the dataset's refresh timestamp. A one-off job removes its own schedule, and
`pg_cron` can report `job canceled` even when the refresh committed. Check
recurring jobs separately in `tt_stats_cache.list_stats_jobs()`.

For rollback, first redeploy the preceding web version and then run
`database/rollback_stats_snapshots.sql` as an administrator. It unschedules TT
Stats jobs and drops only the additive cache schema; source indexes are retained.

## Upgrading an existing deployment

After deploying a new @ttgrab Stats build, open `/dashboard/jobs` and use **Update
database definitions** when diagnostics report an update. This applies the
additive snapshot changes, including `breakdown.cache_hits`, and queues both
snapshot rebuilds. Wait for both rebuilds to succeed. Deploying application code
alone does not update the installed PostgreSQL definitions.

Apply `database/002_stats_snapshot_indexes.sql` separately with `psql` as the
source-table owner, outside a transaction. The tt-bot v6.0.10 source indexes
include a BRIN time index and a user-first history index; neither replaces TT
Stats' time-first B-tree index for the monitor's latest-download lookup. A bot
migration that replaces `videos` may require reapplying the @ttgrab Stats indexes.

The monitor runs at most one check per web process. Failed checks discard their
database connection so an active query or aborted transaction cannot be reused
by dashboard requests. PostgreSQL's statement deadline precedes the client read
deadline. Repeated timeouts after the definitions and indexes are installed still
require checking database load and connectivity.

Compatibility tests use the source-table definitions from
[tt-bot v6.0.10](https://github.com/karilaa-dev/tt-bot/blob/v6.0.10/src/db/migrations.ts),
including `users.richads_last_shown_at`, `video_details`, and the video history
foreign key and delivery constraints. @ttgrab Stats reads download events from
`videos` and does not count cache entries in `video_details` as downloads.

## Local development

`DB_URL` may point to a local PostgreSQL server, for example `postgresql://tt_stats:password@127.0.0.1:5432/ttbot-db`.

```bash
bun install --frozen-lockfile
bun run dev
```

Open <http://localhost:3000>. To run the interface without PostgreSQL in development, set `TT_STATS_FAKE_DATA=true`; example lookup IDs are `123456789`, `-1009876543210`, and `9007199254740993`.

`bun run dev` stays in the foreground and prints startup and request logs,
including in agent terminals. The script sets `ASTRO_DEV_BACKGROUND=1` to prevent
Astro 7 from spawning another background process. Host and port flags still work:
`bun run dev --host 0.0.0.0 --port 3001`. Use the URL printed at startup; Astro
selects another port if the requested one is occupied. Stop the server with Ctrl+C.

All scripts explicitly use Bun as their runtime. Astro retains its Vite pipeline and `@astrojs/node` adapter, whose standalone output runs on Bun. The notification monitor uses `Bun.build`. PostgreSQL pooling, LISTEN/NOTIFY, and cursor-based CSV streaming retain `pg` and `pg-query-stream`.

The test suite runs Vitest on Bun to preserve per-file jsdom environments, hoisted mocks, and asynchronous fake timers. Use `bun run test`, which invokes the configured suite, rather than Bun's separate `bun test` runner.

Useful commands:

```bash
bun run lint
bun run typecheck
bun run test
bun run build
bun run start
```

Database integration tests are opt-in locally because they recreate the `users`, `video_details`, `videos`, and `music` tables in the configured test database. Never target a production database:

```bash
RUN_DATABASE_INTEGRATION=1 \
TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:5432/tt_stats_test \
bun run test
```

GitHub Actions runs lint, type checks, unit tests, the production and Railpack
builds, and browser tests that need no seeded session. PostgreSQL integration
tests, signed-in browser flows, and the proxy and cancellation scripts run
locally against disposable databases.

To include job management locally, set
`RUN_PG_CRON_INTEGRATION=1` on a disposable server with `pg_cron` preloaded
and `cron.database_name` set to the test database. On PostgreSQL 19 set
`cron.launch_active_jobs=off` so scheduled runs cannot race the tests.

## Routes

- `/dashboard` — private-user and group overview
- `/dashboard/analytics` — registration, video, and music time series
- `/dashboard/detailed` — linkable scope and range filters
- `/dashboard/me` — Telegram login, personal statistics, seasonal Wrapped, filtered history, and CSV export
- `/wrapped` — redirects to the latest edition, currently `/wrapped-2026`
- `/wrapped-2026` — opens the viewer’s own @ttgrab Wrapped, with Telegram login if needed
- `/admin` — Telegram access page for the configured administrator
- `/dashboard/users` — admin-only user/group lookup, filtered history, and CSV export
- `/dashboard/videos` — public most-downloaded videos by period, ranked by unique chats with public media previews
- `/dashboard/referrals` — top referral values
- `/dashboard/other` — file mode, languages, and top downloaders
- `/dashboard/jobs` — Operations: fixed database schedules, run history, and asynchronous run-now controls
- `/api/health` — detail-free database/configuration health check

The health endpoint returns only `{"status":"ok"}` with HTTP 200 or `{"status":"unavailable"}` with HTTP 503.

## Login and access

Configure `TELEGRAM_OAUTH_CLIENT_ID` and `TELEGRAM_OAUTH_CLIENT_SECRET` from
**Login Widget** in your bot's @BotFather settings. Use Telegram's default RS256
signing algorithm. Configure both fields in BotFather.

| Field | Production value |
| --- | --- |
| Trusted Origins | `https://stats.ttgrab.app` |
| Redirect URIs | `https://stats.ttgrab.app/api/auth/telegram/callback` |

The callback alone lets Telegram display its login page, but an in-app request
can fail with `Bot domain invalid` if the website origin is missing.

`APP_ORIGIN` defaults to `https://stats.ttgrab.app`. Set it consistently when
building and running a deployment on another domain. Local OAuth development
may use an explicitly registered localhost HTTP callback; production requires
HTTPS. The build needs no OAuth secret. Missing configuration leaves public
statistics usable and shows a login-unavailable message.

When a signed-out visitor opens Stats in Telegram's in-app browser, Stats
checks for [in-app OAuth support](https://core.telegram.org/api/url-authorization#oauth-authorization-for-mini-apps)
and requests login once per tab. The request comes from the Stats origin.
Telegram controls whether it shows a confirmation. A successful login reloads
the current page with its filters. Canceling or signing out leaves automatic
login disabled in that tab. The login button can start another request.

The [Telegram login SDK](https://telegram.org/js/telegram-login.js) in-app
protocol returns a signed ID token to the browser. The server verifies the
signature against Telegram's keys, issuer, audience, timestamps and single-use
nonce before creating a session. Ordinary browsers use the redirect flow with
an authorization code, PKCE S256, single-use state and nonce. Both flows request
only `openid profile` and use the verified Telegram `id` claim for bot records.
The client secret stays on the server.

Client authentication follows Telegram's documented
`Authorization: Basic base64(client_id:client_secret)` format. Credentials are
not form-encoded before Base64 encoding; encoding an underscore as `%5F`, for
example, changes the secret Telegram receives and results in `invalid_client`.

Telegram can return an OAuth error with HTTP 200. A Telegram-specific adapter
marks these error responses as HTTP 400 internally so `openid-client` reports
the actual provider error instead of a misleading missing-access-token error.
Successful responses are unchanged and undergo the library's full validation.

If Telegram approves a login but the site reports that it could not be verified,
check the application log for `[telegram-login] callback failed` or
`[telegram-login] in-app verification failed`. It records only
allowlisted error codes, failure reasons, claim names, and algorithm names, never
tokens, credentials, or profile values. Nested library errors are inspected to
distinguish failures sharing `OAUTH_INVALID_RESPONSE`. For example,
`missing_nonce` means the ID token omitted the requested nonce,
`unexpected_signing_algorithm` includes the returned `algorithm`, and
`invalid_access_token` indicates an unsupported access-token response format.
`invalid_client` indicates rejected OAuth client credentials;
`invalid_grant` indicates a rejected code, redirect URI, or PKCE verifier. A JWT
validation error includes the failing claim name when available. Keep RS256
selected in BotFather and verify that the server clock is correct. After changing
configuration or restarting, start a new login instead of reusing a callback URL.

Telegram sessions last seven days in PostgreSQL and use opaque HttpOnly cookies.
Logout revokes the session and its admin access. Sessions and OAuth transactions
survive process restarts and are shared across instances. Rate limits and active
query-progress records remain process-local. Auth queries use reserved connection
capacity so a saturated statistics pool cannot block logout or cancellation.

**@ttgrab Wrapped 2026** appears on My profile after Telegram login from
December 1, 2026 through January 31, 2027 (UTC). Opening it generates a recap
of personal video, image and audio downloads since January 1, 2026. **Images**
counts downloaded image posts, with each multi-image post counted once. December
shows the year to date. January covers the completed year, with a separate
five-minute cache entry. The recap uses UTC days and ignores undated and
future events. The invitation can be minimized for the current tab. **Save
card** creates a PNG in the browser without account or creator names. It includes
the media breakdown, streak and videos in common alongside the main totals. In
development, fake-data mode uses December 15 so the story can be tested anytime.

**Sent in chats** counts video messages sent through @ttgrab in
Telegram’s inline mode. Sending the same video twice counts as two sends
and one distinct video. The distinct count appears only when every sent video
has a stable post ID. These sends already count toward the download total.
The recap has no information about recipients. The slide and PNG row appear
only for recaps with recorded inline sends.

**Copy Wrapped link** shares `/wrapped-2026` so the link keeps its year.
`/wrapped` follows the latest edition with a temporary redirect. Both URLs
use the same public 1200 × 630 banner and description for link previews. The deployed
`APP_ORIGIN` supplies the canonical and image URLs at build time. Each visitor
signs in to see their own recap. The first successful generation saves a
private snapshot in `tt_stats_web.wrapped_recaps`. Opening it again can update
that snapshot. From February 1, 2027 onward, only accounts with saved recaps
can replay them from My profile or the direct link. December snapshots keep
their year-to-date totals if the user never returned in January. Empty histories
and failed requests do not create archives. Cache cleanup leaves snapshots intact.
Separate database owners should provision the table from `database/005_website.sql`
and grant the application role SELECT, INSERT and UPDATE on it.

Wrapped counts distinct videos the viewer and at least one other personal
Telegram account downloaded in 2026. Each person counts once per video.
Image posts, audio, groups and placeholder IDs are excluded from that count.
Highlights cover the widest audience, the most people who first downloaded
a video after the viewer, and the most popular video the viewer found first.
Earlier downloaders who come back for another copy do not count as new viewers.
“First on @ttgrab” checks all recorded video downloads, including earlier years
and group chats, ordering by timestamp and event ID. Missing or future timestamps
prevent a first claim. The head start measures the time between the viewer's first
save and the next distinct personal account's first save. When the two early
finds are different videos, they share one slide. Each video appears once. Other downloaders
remain anonymous. Opening a highlight checks whether its video is still
available through the account's media proxy. **Watch here** plays cached
videos on the site. TikTok links use desktop post URLs without share tokens.

Users can read only their own account's records. Group records belong to the
group ID and cannot be attributed to individual members from this schema.
Navigation always links to **My Profile**; signed-out visitors see the Telegram
login button on that page. Download history defaults to all time, with compact
rows on desktop and stacked details on mobile. Preferences show language names.
History has optional **From date** and **Through date** controls. Both use the
browser's local calendar; the full end date is included, even on daylight-saving
transition days. The server receives UTC boundaries and uses an exclusive upper
bound. Changing filters resets pagination to page one; pagination and browser
back/forward preserve the selected dates, media type, and ordering.
**Only saved media** limits history to posts with a saved Telegram file ID. This
filter runs before counts, sorting, and pagination, and combines with the other
filters. **View media** appears only on records with saved media, including albums.
The browser receives an availability flag, never the stored file IDs.
**Downloaded by others** and **You were first** show posts downloaded by at
least one other distinct chat. The latter requires a known first-downloader
status for the account. These views default to **Most downloaded by others**;
**Newest first** remains available. Comparisons use all recorded history,
including events outside the selected dates, and happen before pagination.
Only records with a stable `video_details_id` participate in these comparisons.
Legacy downloads remain in history, but do not receive other-downloader or
first-downloader badges and do not match either discovery filter. Saved URLs are
not used to infer that two legacy downloads refer to the same video.
Repeated downloads remain separate history events, except in Popular downloads,
which lists each post once. Popularity comparisons run
once per distinct candidate post and use the indexes in
`database/002_stats_snapshot_indexes.sql`; ordinary history only compares posts
on the requested page. CSV export continues to include the full history.
Personal activity offers 31 days (daily), 90 days (weekly), one year (monthly),
and all time (monthly). PostgreSQL filters by account using the existing history
index before aggregating. Longer periods load on demand and stay fresh in the
browser cache for five minutes; the initial daily chart reuses the profile data.
Public media is limited to representative download IDs in the published Top
videos snapshots. Private media requires ownership or admin access; an owner's
preview does not depend on the rankings schema being installed or current.
Metadata failures log a sanitized database error category under
`[media] metadata unavailable`. All files
continue through the server proxy; the Telegram Bot API 20 MB limit remains.

Set `ADMIN_TELEGRAM_ID` to the one numeric Telegram account ID allowed to manage
the website. An unset value disables admin access; a malformed ID fails runtime
validation. Admin status is checked from the verified Telegram session on every
request, never from a username or a stored profile flag. `/admin` provides the
Telegram login entry point. The old token endpoint and admin cookies grant no
access. A first login is required after upgrading from in-memory sessions.

## Rate limits and production security

Rate limits apply to verified Telegram account IDs across all their sessions.
Anonymous traffic and login attempts use the trusted client IP. Verified admins
are exempt from usage limits. A login attempt without admin authentication is
still limited. Static assets and the detail-free health endpoint are excluded.

| Class | Replenishment | Burst |
| --- | --- | --- |
| Dynamic pages and data | 120/minute | 60 |
| Media metadata | 60/minute | 20 |
| Media streams and ranges | 240/minute | 60 |
| CSV exports | 5/10 minutes | 2 |
| Login attempts | 10/10 minutes | 5 |

Use the `RATE_LIMIT_<CLASS>_COUNT` and `RATE_LIMIT_<CLASS>_BURST` overrides in
`.env.example`. Four media streams may be active per non-admin identity.
Completion, disconnect, cancellation, and stream failure release their slots.
HTTP 429 includes `Retry-After`; browser data requests respect the cooldown.
Bounded stores reject excess entries instead of evicting blocked identities.

The trusted proxy is part of the security boundary. Dokploy/Traefik must discard
client-supplied forwarding headers and supply the real client IP in
`X-Forwarded-For`. Only trust configured upstream proxy addresses. The backend
port must be reachable only by this proxy, never directly from the internet.
Astro's hostname allowlist is not a substitute for this network restriction.

Serve only `dist/client` as public static assets. Never mount the repository,
`dist/server`, environment files, or dependency directories in a public file
server. The app blocks sensitive paths and source maps, enforces a 16 KB body
limit, rejects cross-origin mutations, and disables shared caching of private
responses. Production CSP hashes Astro scripts;
inline styles remain permitted for the component and chart libraries.

## Deploying the new rankings

Top videos now ranks **All platforms**, **TikTok**, and **Instagram** separately
for every period. Each platform keeps its own top 1,000, so Instagram is not
limited to the videos that also reach the combined ranking. This is snapshot
definitions version 11 (`ranking_version = 5`). After deploying, use
**Operations → Update database definitions** and let both rolling and daily
rebuilds complete; Top videos shows its unavailable state until then. The update
adds a `platform` column to `tt_stats_cache.popular_videos`, keeps existing rows
as All platforms, and changes its primary key to `(range, platform, position)`.
No grants or source indexes change.

Breakdown now supports **All platforms**, **TikTok**, and **Instagram**, together
with the existing audience and period filters. Platform selection is saved in
the URL. Install snapshot definitions version 10 using **Operations → Update
database definitions** and let both rolling and daily rebuilds complete. Separate
runtime roles also need the updated `003_stats_snapshot_grants.sql` grants.
Platform views show an unavailable state until their snapshots are ready.

Platform attribution comes from `video_details.platform`; older downloads without
that identity remain in All platforms only. Download totals include videos and
image albums; music is counted separately and belongs to TikTok. Registered chats
are global and appear only in All platforms. Page reads use indexed snapshot rows
and do not scan source download history.

The ranking with first and last download dates is schema version 9. In
Operations, **Update database definitions** installs the change and queues both
rolling and daily rebuilds. A manual installation uses the documented SQL
procedure. Apply any missing indexes from `database/002_stats_snapshot_indexes.sql`
outside a transaction. All four ranking periods must reach
`ranking_version = 5` (version 11 definitions, above). The app waits for
rankings with the new date fields
while that refresh is pending. Schedule the update during deployment;
Top videos is unavailable until the definitions and rankings are ready.

The source bot tables are not rewritten. Added source indexes support identity
and first-download comparisons. Personal history comparisons require a stable
video ID and skip legacy links. Timestamp gaps produce an unknown first
downloader rather than treating a cache miss as proof of being first.

Validation includes `bun run lint`, `bun run typecheck`, `bun run test`,
`bun run build`, `bun run test:browser`, and
`bun scripts/check-production-proxy.mjs`. Database integration requires an
explicit `TEST_DB_URL` whose database name includes `test`; the suite destroys
only that disposable test schema. Browser tests include production CSP checks
and therefore require a current build.

## Telegram chat details

Opening a specific user or group in `/dashboard/users` fetches its name, chat
type, and optional `@username` through Telegram's
[`getChat`](https://core.telegram.org/bots/api#getchat). Set `BOT_TOKEN` to the
bot that has access to those chats. No `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`,
or personal login is required. The lookup uses the existing admin session.

Telegram details load independently of saved chat records and download history.
Missing usernames, inaccessible chats, missing configuration, and temporary
failures have explicit fallback messages. IDs remain visible. Successful reads
are cached for one hour per bot and chat in server memory, with up to 500 cached
entries; concurrent reads for the same chat share a request. Failures are cached
for one minute, or longer when Telegram requests a retry delay. Requests time out
after eight seconds. Only display fields reach the browser; bot credentials and
raw Telegram errors stay on the server. Fake-data mode displays labeled sample
profiles without calling Telegram.

## Saved media and popular videos

User download history includes **View media** for videos and image albums.
Previews use the current `video_details.telegram_files` cache, so older events
without linked or saved media show an unavailable message and retain the original
post link. Cache entries may change after a download; previews are not an archive
of the exact file originally delivered.

Some saved videos are H.265 (HEVC). Browsers without an HEVC decoder play those
files as sound only, with no picture. The preview detects a video whose picture
has no dimensions after its metadata loads, explains that only the sound can
play, and offers **Download video** and the original post. Failed previews also
offer the download.

Set `BOT_TOKEN` to the same bot that owns the saved files. Previewing media does
not require `TELEGRAM_API_ID` or `TELEGRAM_API_HASH`. The app checks the stored
`telegram_bot_id` before retrieving files. Media streams through an authenticated
endpoint; credentials and Telegram file URLs never reach the browser. Telegram's
[hosted Bot API](https://core.telegram.org/bots/api#getfile) limits downloads to
20 MB. Larger, expired, or unsupported files can still be opened at the original
post.

**Other downloaders** is available only to admins. It lists other users and
groups sharing a video identity and links to their user lookup pages. The
selected chat is excluded. Personal history shows anonymous counts and a
separate first-downloader badge regardless of cache status.

**Top videos** at `/dashboard/videos` is public and shows up to 1,000 videos per
period: 24 hours, 7 days, 31 days, and Total. Published Top videos previews are
public, other previews require ownership or admin access, and arbitrary user
lookups require admin access. Ranking counts distinct chats, counting each group
as one chat and excluding placeholder ID zero. Only video downloads count: audio
(`music`) and image albums are excluded. A **Platform** filter selects All
platforms, TikTok, or Instagram and is saved in the URL; each row shows the
video's platform logo.
Only events with a stable `video_details_id` and a non-empty platform video ID
participate. Legacy links are excluded before selecting the top 1,000. The table
displays the platform video ID, first download, and last download within the
selected period, with dates shown in the browser's time zone. Missing or invalid
timestamps show **Not recorded**. **View media** appears
only while the video has saved Telegram file IDs. Availability is checked when
reading each page, so removed files do not require rebuilding rankings. This is a
snapshot for each period. The 24-hour ranking updates every five minutes and
ends at the last completed half-hour. The 7- and 31-day rankings use complete UTC
days and refresh daily, together with Total. Records with missing timestamps
appear only in Total. Page reads use the stored rank index; opening or paging
this view does not scan download history. The background jobs calculate
distinct-chat counts across every candidate before selecting the top 1,000 and keep the previous snapshot
readable until the new one commits.

Personal profiles and admin user lookup show the Telegram profile photo, with a
user or group icon when unavailable. Photos are proxied through an authenticated
route so Telegram bot credentials remain on the server.

Account history includes video, image album, and audio events. Audio records use
the TikTok post ID stored in `music.video_id`; their IDs are prefixed with `audio:`
to distinguish them from video history entries. The Audio filter, date filters,
pagination, activity, totals, and CSV export include these events. Audio popularity
and first-downloader comparisons use other audio events for the same post.
The bot does not store the audio files it sends, so **Play audio** opens an audio
player for the sound track of the post's saved video. It is offered when that
post's first saved file is a video; TikTok slideshows have no saved sound. The
dialog notes that this can differ slightly from the delivered audio file. Audio
media uses the history ID (`audio:` and the `music.pk_id`) on the same
authenticated media routes, is never public, and requires ownership or admin
access. **Show only records with media preview** includes audio with a saved
sound. The player has play/pause, 10-second skips, seeking, playback speed,
mute, and volume; closing it stops the stream. CSV exports include a `Type` column (`video`, `images`, or
`audio`). Install the additional music history and identity indexes from
`database/002_stats_snapshot_indexes.sql` outside a transaction.

After upgrading, open Operations and use **Update database definitions**, which
queues both rolling and daily rebuilds. Wait for the selected period to finish.
Until then, visitors see an unavailable message and admins see setup instructions. The page displays its own snapshot timestamp. Separate
runtime roles also need the updated grants in `003_stats_snapshot_grants.sql`.

Existing runtime roles need `SELECT` on `public.video_details`. Reapply
`database/003_stats_snapshot_grants.sql` as the database administrator with
`app_role` set to the runtime role. Setup diagnostics check this permission.

## Telegram MAU

Overview shows Telegram's own monthly active user count, fetched through MTProto using `users.getUsers` with `inputUserSelf`. Telegram documents the count as `user.bot_active_users`, which can be absent for small bots. The HTTP Bot API does not expose this field. This metric is independent of the dashboard's audience and period filters.

Configure `BOT_TOKEN`, `TELEGRAM_API_ID`, and `TELEGRAM_API_HASH`. Obtain the API ID/hash at [my.telegram.org/apps](https://my.telegram.org/apps). No personal Telegram session or phone login is needed. Authorization is kept only in server memory; the integration does not call `getUpdates`, change webhooks, or send messages. Reads are coalesced and cached for 12 hours per app instance, including failures. The browser also checks every 12 hours while the dashboard is open. Telegram updates the underlying count once every 24 hours. Missing configuration, unpublished counts, and failures have separate states and never display as zero. Fake-data mode shows a labeled sample count. Optional Telegram configuration does not affect database health checks.

References: [Telegram user fields](https://core.telegram.org/constructor/user), [bot-accessible users.getUsers](https://core.telegram.org/method/users.getUsers), and [bot authorization](https://core.telegram.org/method/auth.importBotAuthorization).

## Dokploy and Railpack

Connect this repository as a Bun application. `bun run build` builds Astro and the notification monitor. `bun run start` starts the monitor and Astro's standalone server on Bun from `dist/server/entry.mjs`. Set `HOST=0.0.0.0` and the platform-provided `PORT`. Supply production secrets through the platform environment. Bun automatically loads `.env` files, including `.env.local`, so keep local secret files out of the deployment image.

Set `APP_ORIGIN` to the public HTTPS origin at build time and runtime; it configures Astro's site and allowed proxy hostname as well as the OAuth callback. Keep origin checking enabled. `bun scripts/check-production-proxy.mjs` tests the built server with proxy headers and confirms that unrelated origins remain blocked.

Railpack detects Bun from `packageManager` and `bun.lock`. Keep its generated install step: it copies the package manifest and lockfile before running `bun install --frozen-lockfile`, including the development dependencies needed by Astro. Replacing `steps.install.commands` also removes those copy commands and causes a missing `package.json` error. The checked-in `railpack.json` only sets the Bun start command. CI builds the deployment image with Railpack 0.15.4, matching Dokploy.

Set the health check path to `/api/health`. Keep PostgreSQL private where possible and allow only the deployment network to reach it.

## Security and privacy

### Database request progress

Personal and admin data reads and CSV exports show a cancellable dialog after
650 ms. Fast requests keep their inline loading state. Public snapshot reads,
saved-media previews (which have their own loading state inside the media
dialog), and background refreshes of data already on screen never open the
dialog; they are still cancelled when their view closes. Popularity sorting
reports completed comparison batches; CSV exports report processed rows. Remaining
time is estimated from completed work. Other queries use the previous request's
duration when available, with an approximate percentage. A first request with no
measurable progress stays indeterminate rather than inventing a percentage.

History comparisons start with 64 distinct stable video IDs to show progress
promptly, then use batches of up to 1,024. Legacy links never trigger comparison
queries. Joins compare each batch together using the bot's video identity index.
Those indexes still improve performance on large databases. Completed comparisons
are reused across pages, dates, media filters, and sorting for five minutes in
`tt_stats_web.query_cache`. Entries are account-scoped and shared between app
instances. Derived history pages inherit the earliest comparison expiry; layering
caches does not extend freshness. Histories above 20,000 distinct stable video IDs
use the database-only ranking path to bound application memory.

Progress and cancellation use `/api/tasks`, bound to the verified browser session
or trusted anonymous IP. Requests have a two-minute deadline, a limit of eight
active tasks per session, and a global limit of 500. Progress checks share one
batched request every 1.5 seconds and respect read cooldowns. Cancellation remains
available during a cooldown. Closing private views or logging out cancels their
requests. These controls affect reads; admin job mutations retain their existing
job controls.

PostgreSQL cancellation uses the application's own checked-out backend ID and
the same database role. It needs no superuser or `pg_signal_backend` grant.
Reserve four additional database connections beyond `DB_POOL_SIZE`: two for
cancellation and two for live session checks.
The read connection is discarded after cancellation, and the existing statement
timeout remains the fallback if the control connection cannot be reached.
See [PostgreSQL's cancellation permissions](https://www.postgresql.org/docs/17/functions-admin.html#FUNCTIONS-ADMIN-SIGNAL).

Active task state is process-local and disappears on restart. Comparison results
are stored in PostgreSQL and shared across instances.
Keep one application process, as with login sessions and usage limits.

### Troubleshooting history requests

Server logs under `[database]` report failed queries, queries taking at least one
second, and a heartbeat every five seconds while a query is pending. The logs
include the request ID, query ID, stage, elapsed time, connection wait time, pool
usage, comparison batch size and progress, and a sanitized PostgreSQL error code.
`waiting_for_connection` means SQL has not started; `executing` means PostgreSQL
has received the query and may be executing or waiting for a database lock.
Cancellation failures are logged too. SQL, query parameters, download links,
account IDs, credentials, and raw exception messages are excluded.

Temporarily set `DB_QUERY_DEBUG=true` and restart to also log every query start,
successful completion, and comparison-cache hit count. Reproduce the request and
collect the lines with the same `requestId`, then disable verbose logging.

The build includes a read-only diagnostic command. Run it on the application's
network with its existing `DB_URL` environment variable:

```sh
bun dist/diagnose-history.mjs <user-id>
# Inspect the first comparison's plan without executing that comparison:
bun dist/diagnose-history.mjs <user-id> --explain
```

The command runs the same popularity-history code used by the website. It reports
database settings, table-size estimates, index structure, query timings, and
result counts. On PostgreSQL 19, `--explain` also reports estimated cache capacity,
distinct keys, lookups and hit percentage for Memoize nodes when present.
Plan output omits cache keys, conditions and literals. It uses one read-only
connection, a 30-second statement timeout, a two-minute overall deadline, and
supports Ctrl+C cancellation. It does not create indexes or change database data.
Connection errors and query failures exit nonzero. `--explain` still reads the
account's candidate identities but does not run the comparison or fetch history.
Never use the integration tests or `check-database-progress.mjs` against the real
database; those checks modify their isolated test database.

### Access controls

- The database connection should use the constrained PostgreSQL role described above.
- Server authorization protects mutations and individual user data, including direct action and CSV requests.
- Aggregate queries read database snapshots. Interactive user queries and popularity comparisons share a five-minute database cache.
- Job wrappers resolve fixed commands internally. Browser input can change only the cron expression and active state of the two @ttgrab Stats jobs.
- The optional notification monitor can update only its singleton escalation-state row; webhook and ntfy credentials remain server-only.
- Treat `BOT_TOKEN`, `TELEGRAM_API_HASH`, notification URLs/tokens, and the exported IDs as sensitive; they are never intentionally logged.

## Website storage and browser tests

Use isolated PostgreSQL databases whose names contain `test`. Test setup may
reset fixture schemas and tables. `TEST_DB_URL` is a test-runner input; the
application still receives only `DB_URL`.

```bash
bun run lint
bun run typecheck
bun run test
TEST_DB_URL=postgresql://user:password@localhost/tt_stats_test bun run test:integration
bun run build
TEST_DB_URL=postgresql://user:password@localhost/tt_stats_browser_test bun run test:browser
```

Browser fixtures seed hashed Telegram sessions directly into the isolated test
database. They do not add a production login shortcut. Production proxy and
cancellation scripts also require `TEST_DB_URL`.

## Attribution and license

The Bounce Sidebar and Animated Counter are from [Rare UI](https://www.rareui.com/), by Swami Malode. Their source has been adapted for Astro navigation, dashboard icons, accessibility, and reduced motion. Rare UI permits personal and commercial use and modification; do not resell its components as a kit.

@ttgrab Stats is adapted from the database-backed statistics in [`tt-bot` v5.4.6](https://github.com/karilaa-dev/tt-bot/tree/v5.4.6/stats), created by Kyryl Andreiev. Changes include a web interface, current v6 schema mapping, completed UTC-duration buckets displayed in each visitor's timezone, PostgreSQL-managed snapshots, streaming CSV, and constrained job controls.

This repository follows tt-bot's Creative Commons Attribution-NonCommercial 4.0 International licensing posture. See [LICENSE.md](LICENSE.md).

The attached @ttgrab logo is served unchanged. The chart favicon is Twemoji
17.0.3 from https://github.com/jdecked/twemoji, graphics by Twitter and contributors,
licensed under CC BY 4.0. A copy of the graphics license is served at
`/twemoji-license.txt`. Barlow Condensed and IBM Plex fonts are distributed under
their bundled open font licenses.

## Languages and history presentation

The website supports English, Russian, and Ukrainian. Server rendering reads
`Accept-Language`; an explicit selection overrides it in the validated
`tt_stats_locale` browser cookie for one year. Language is never saved in the
database or included in database cache keys. Page titles, controls, notifications,
dates, counts, and plural forms follow the selection. Stored IDs, URLs, engagement
strings, logs, and CSV column names remain unchanged. Bot language preferences
are independent and display a flag with the localized language name. Cyrillic
IBM Plex fonts are served locally.

History links use `video_details.platform_video_id`, `canonical_link`, and
`creator_username`. Short/mobile share links appear beneath a canonical link;
legacy entries retain their original URL. Stored `views_display` and
`likes_display` are joined in the history query, trimmed, and returned independently
as nullable strings. Zero and abbreviated values are preserved. The expanded
history response uses a new cache version; no schema migration is needed.

Download history and Popular downloads are separate categories. Download history
lists every event; Popular downloads lists each post once (by stable video or
audio identity), shows how many times the account downloaded it, and uses the
newest or oldest of those downloads to match the chosen order. Legacy links
without an ID are never merged. Both support Newest/Oldest ordering; Popular
first ranks by other downloaders, then applies the chosen chronological order
and event-ID tie-breaker. A **Platform** filter (All platforms, TikTok,
Instagram) applies to both categories and is saved in the URL. Audio is TikTok
only; downloads without video details appear only under All platforms. Each row
shows its platform. Unknown timestamps sort
last. Legacy `sort=popular` URLs select Popular + Newest. Filters reset pagination.
Albums support previous/next buttons, horizontal swipes, and keyboard arrows,
without automatic advancement or wrapping.

Administrators have an **Update now** menu for Recent statistics and Daily
statistics. It queues the existing authorized PostgreSQL jobs, tracks their
status, and reloads the affected views after success. Duplicate pending requests
are disabled. Failed rebuilds retain existing snapshots. Operations retains its
schedule and maintenance controls. Non-admin visitors have no update control.

### Scraper accounts and Instagram death alerts

Admins can open **Scraper accounts** at `/dashboard/accounts`. Both the page and
its action require the Telegram admin session. The page refreshes every minute
and reads tt-scrap's `scrap_instagram_accounts`, `scrap_instagram_attempts`,
`scrap_identities`, and `scrap_proxies` tables from `DB_URL`. Set
`SCRAP_DB_SCHEMA` if tt-scrap uses a schema other than `public`. Missing tables,
older definitions, and missing SELECT permissions appear as unavailable sections,
not healthy accounts or zero usage. tt-stats never migrates or writes these source tables.

Instagram status uses `dead`, `dead_reason`, `dead_at`, and `cooldown_until`.
TikTok status is a persisted checkpoint, including identity and proxy cooldowns,
assignments, failures, and last use. It does not represent live leases or a fresh
login test. Live Instagram accounts and available TikTok sessions are the default
views, with filters for dead accounts and cooldowns. Expired cooldowns are hidden;
last request errors remain in expandable history and do not imply a dead account.
Credentials, proxy URLs, cookies, and session objects are not returned
to the browser.

Download methods show App (primary) and fallback outcomes separately: attempts,
successes, failures, unfinished attempts, and success rates for 24 hours, 7 days,
30 days, or all time. Fallback is used after App failure in the App-first flow.
The source tracks **extractions, not completed video downloads**; it also includes
explicit legacy-mode requests. It cannot distinguish those from automatic
fallback, count media items, or establish completed delivery. Cache hits do not
create attempt rows. Unfinished attempts can include interrupted requests.

The background monitor starts with `bun run start`, checks on startup and every
minute, and works with the dashboard closed. It reuses `VIDEO_INACTIVITY_NTFY_URL`
and its token, or accepts a separate `INSTAGRAM_DEAD_NTFY_URL` and optional
`INSTAGRAM_DEAD_NTFY_TOKEN`. A dedicated URL never inherits the other topic's token.
No ntfy URL means no death alerts; fake-data mode always disables them.

Already-dead accounts alert on the first check. Up to 25 new incidents are grouped
per check. Successful sends are recorded in
`tt_stats_web.instagram_dead_notifications` (created by normal website startup),
with an advisory lock to coordinate app instances. Failed sends retry on the next
check. Recovery clears the recorded incident; a new `dead_at` also triggers a new
alert. Delivery is at least once: an interruption after ntfy accepts a message
but before the database commits may repeat it. Death/recovery transitions entirely
between checks cannot be observed. The dashboard reports destination configuration,
not confirmed notification delivery; monitor failures are logged server-side.

The app role needs SELECT on the four source tables, plus SELECT, INSERT, UPDATE,
and DELETE on `tt_stats_web.instagram_dead_notifications`. For example, substitute
your actual role and scraper schema when provisioning permissions:

```sql
GRANT USAGE ON SCHEMA public TO tt_stats_app;
GRANT SELECT ON public.scrap_instagram_accounts, public.scrap_instagram_attempts,
  public.scrap_identities, public.scrap_proxies TO tt_stats_app;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON tt_stats_web.instagram_dead_notifications TO tt_stats_app;
```

Apply source grants after tt-scrap has created its tables. Existing installations
where a separate owner creates website tables must apply `database/005_website.sql`
and the notification table grants as that owner before restarting the app.
