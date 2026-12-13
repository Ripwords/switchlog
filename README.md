# Switchlog

A private Nintendo Switch and Switch 2 play journal for anyone who registers. Nuxt 4 renders the dashboard. Better Auth handles passwordless sign-in, sessions and rate limiting. Resend delivers one-time sign-in links and account deletion codes. Each player can link one Nintendo Account, browse artwork, see first and last play dates, total minutes and days played, and view Nintendo's most recent 30 recorded play days available in the database.

## Local use

Use Node 24 and Bun. Run `bun install --frozen-lockfile` and `bun run dev`. With no database configured, development shows a labeled sample library. Production never substitutes sample records.

For live data, use a dedicated Neon database. This workspace has a private local `.env` with generated secrets. On a fresh clone, copy `.env.example` to `.env`, generate three independent secrets with `openssl rand -hex 32` and set the following.

| Variable | Purpose |
| --- | --- |
| DATABASE_URL | Neon pooled connection string with a `-pooler` hostname |
| BETTER_AUTH_SECRET | Better Auth session secret |
| SWITCHLOG_KEY | Stable 64-character hex key for AES-256-GCM encryption. Losing it requires players to reconnect. |
| CRON_SECRET | Random secret sent by Vercel as a bearer token |
| BETTER_AUTH_URL | Local origin or canonical HTTPS origin. Production uses VERCEL_PROJECT_PRODUCTION_URL by default. |
| RESEND_API_KEY | Server-only Resend API key with permission to send email from the verified domain. |
| RESEND_FROM_EMAIL | A bare sender address such as `login@yourdomain.com`. Switchlog adds the display name. |
| SYNC_WINDOW_MINUTES | Defaults to 360. Accepts integers from 5 to 1440. |

Run `bun run db:migrate` and restart `bun run dev`. Migrations create Better Auth's tables followed by the application tables. Vercel runs these migrations during production builds. Preview deployments skip migrations. Use a separate database branch and secrets for nonproduction work.

Signed-out visits skip session and library queries when the browser has no Better Auth session cookie. A standard direct Neon endpoint is converted to its pooled hostname automatically. For a session or library error, check the Vercel function logs for `Switchlog request failed` and the stage and error code. No credentials are included in this diagnostic.

## Email sign-in

[Verify a sending domain in Resend](https://resend.com/docs/dashboard/domains/introduction). Configure both Resend variables in Vercel Production. Keep link tracking disabled for authentication emails. Set BETTER_AUTH_URL to the canonical HTTPS origin when using a custom domain. Do not copy the localhost value into production.

New and returning players use the same email form. [Better Auth magic links](https://www.better-auth.com/docs/plugins/magic-link) expire after ten minutes and are consumed once. The verification table stores a digest of the sign-in token. First use creates a verified account. Returning players keep their account ID and Nintendo data. Password sign-in and registration routes are disabled. Account deletion requires entering a separate confirmation code emailed to the signed-in user. Never log email links, verification codes or API keys.

## Nintendo connection

1. Register for Switchlog and accept the connection disclosure. Choose **Start connection** and open Nintendo's sign-in page.
2. Sign in on Nintendo's site. Copy the link on **Select this person** back into the one-time return field in the same browser within ten minutes. Only use a deployment you trust. Keep the link private.
3. The server checks the return scheme, state, logged-in user and PKCE verifier. It requests the account identity from Nintendo, stores a digest of the Nintendo ID to prevent duplicate connections and stores the encrypted Nintendo session. Switchlog never needs the Nintendo password.
4. Use **Account settings** to disconnect and erase the saved connection, library and activity. Deleting the Switchlog account also cascades to these records. Signing out leaves scheduled updates enabled.

This is an unofficial integration with the [Nintendo Store Play Activity interface](https://github.com/robtme/nintendo-go). The connection uses the My Nintendo app's account flow and can request access to additional profile information such as email, linked IDs and Mii data. Switchlog persists the identity digest, encrypted credential, Nintendo nickname, profile image URL and activity data. The header uses the available Nintendo Account image or Mii, which can differ from the console user icon. If the image is unavailable, it displays an initial. Disconnecting removes those fields along with the library. An operator with both the database and encryption key can use the Nintendo session. Never log request bodies or cookies. Review Nintendo's terms and obtain appropriate authorization before operating this for other people. A supported partner login would be preferable for public distribution.

Nintendo can change this interface or revoke a session. Live authorization needs verification on a real account. [Nintendo explains](https://en-americas-support.nintendo.com/app/answers/detail/a_id/68647/) that activity can take a day to appear. The initial history and recent daily breakdown depend on what Nintendo returns. Empty or malformed responses keep the previous snapshot and set a retry delay. A revoked session prompts the player to reconnect.

## Play calendar

Select Calendar beside Play overview or open a day from the daily chart. Each month shows recorded hours, active dates and distinct games. Selecting a date opens that day's games in descending playtime order. The Activity list still covers the latest 30 play days.

Nintendo's [Parental Controls calendar](https://www.nintendo.com/au/support/articles/how-to-check-the-play-time-and-usage-activity/) uses linked consoles. Switchlog reads the signed-in player's [Nintendo Store activity](https://en-americas-support.nintendo.com/app/answers/detail/a_id/68647/), which already includes recent daily totals per title. Each sync saves these records under the dates Nintendo supplied. The regular sync uses the linked player's Store account. Parental Controls reports require a separate Nintendo sign-in.

The authenticated `/api/calendar?month=YYYY-MM` route queries only that player's stored month in Neon. Browsing the calendar never triggers a Nintendo sync. Older saved dates remain accessible as new ones arrive. A blank day means there is no daily record. Lifetime totals cannot reconstruct missing dates. Disconnecting Nintendo removes the entire calendar.

### Extended History on the web

After linking Nintendo Store, open **Calendar → Extended History**. You need a console paired with Nintendo Switch Parental Controls and authorization to view that console's reports. Review the access notice, sign in on Nintendo's site and copy the one-time return link to the same browser. Choose the console and your own player profile. No Python installation, separate backend service or additional environment variable is required.

This is an unofficial integration. The requested console permission can grant broader access than play reports. The backend only reads owned consoles and play summaries. It never changes settings. Household profiles may be visible during setup. Only the selected profile's game times are saved. The setup expires after ten minutes per step. A single-use browser cookie protects each step. The server encrypts the Nintendo session and selected IDs in Neon using SWITCHLOG_KEY. Keep the key private and never log callbacks, cookies or Nintendo payloads.

The Vercel migration creates history_setup and extended_history, plus a reference on play_days. Browser visits and Vercel Cron resume the backfill in batches of three advertised months, then check for new reports on the normal rolling schedule. Store reports take precedence. Disconnecting Extended History removes its session and synced dates, keeping Store dates and separate manual imports. A revoked session requires reconnecting.

**Check month** makes one direct report request for the selected month, including dates before the advertised list. Nintendo may return no report. The application never estimates missing game minutes. A paired console, profile availability and Nintendo's retained data determine coverage. The implementation uses the [public client's report definitions](https://github.com/pantherale0/pynintendoparental/blob/main/pynintendoparental/const.py) and published examples below. Confirm the authorization scopes and report access with a real account before relying on the integration.

### Optional local import

This optional import requires a console already paired with [Nintendo Switch Parental Controls](https://www.nintendo.com/au/support/articles/how-to-check-the-play-time-and-usage-activity/). Only use a console and profile you are authorized to access. The regular Store sync continues to run on its schedule.

1. Open **Calendar → Import older play days** and download the helper. The same file is in `public/switchlog_history.py`. Review it before running. It uses [pynintendoparental 2.7.1](https://pypi.org/project/pynintendoparental/2.7.1/), an unofficial client.
2. In the download folder run `uv run switchlog_history.py` with [uv](https://docs.astral.sh/uv/). Open the printed Nintendo sign-in URL in your own browser. Paste the private return link only into the hidden terminal prompt. The helper uses an in-memory session. Keep the terminal output private.
3. Select your paired console and your own profile. The helper reads the advertised monthly reports and recent daily reports. Reports can contain other household members' data. Processing stays local and only the selected profile's dates, game IDs, titles and minutes go into `switchlog-history.json`. The file is private play history. Remove it after import.
4. In the calendar choose that file, check the date range and select **Add missing days**. The importer accepts up to 1 MiB and 10,000 game rows. It adds only dates that have no stored record. For overlapping reports from multiple consoles, the first saved date wins. A subsequent Store sync for the same date replaces the import. **Remove imported days** deletes only records still marked as imported.

To check a specific month with the local helper, use `uv run switchlog_history.py --month 2025-11`. This requests that month directly and writes a separate dated export if Nintendo supplies records.

The [monthly example](https://raw.githubusercontent.com/pantherale0/pynintendoparental/main/tests/fixtures/device_monthly_summary.json) has per-player `summary.dailyStats[].games[applicationId].totalTime` and a ranking with game metadata. The [daily example](https://raw.githubusercontent.com/pantherale0/pynintendoparental/main/tests/fixtures/device_daily_summaries.json) has `players[].playedGames[].playingTime`. The helper reads those game minutes and skips days still being calculated in the daily report. It ignores household totals, menu time, and older formats that use different units. Missing reports cannot be reconstructed from lifetime totals. Availability depends on the console and the months Nintendo still provides.

## Sync and hosting

The daily chart shows the 7 or 30 calendar days ending on Nintendo’s latest recorded play date. Gaps mean no activity was reported. Select a bar to see the daily breakdown. The yearly view groups titles by the first play date in Malaysia time and omits unknown dates. The ring chart counts games by completed hours or by platform. Its segments filter the library.

The production migration adds a nullable profile column to existing player rows. A linked player without a stored profile gets a one-time refresh on their next eligible visit. Subsequent playtime syncs refresh the nickname and avatar using the same access token. A profile service failure retains the cached profile.

Each authenticated visit looks up only the session owner's data. A conditional SQL update grants one refresh lease per player. No database connection remains checked out while waiting on Nintendo. A successful update saves the game list and daily records atomically. Repeated days are updated in place. A transient failure retains the previous data and delays retry for 15 minutes.

[Vercel Cron](https://vercel.com/docs/cron-jobs/manage-cron-jobs) calls `/api/cron` at 22:00 UTC daily, around 06:00 Malaysia time. It processes due accounts four at a time, stopping new batches after 225 seconds in a 300-second function. Monitor failures or remaining work as registrations grow. Visits independently check the same rolling window.

The project targets Singapore. Choose a nearby Neon region. Following [Neon pooling guidance](https://neon.com/docs/connect/connection-pooling) and [Vercel's Fluid Compute guidance](https://vercel.com/kb/guide/connection-pooling-with-functions), one shared node-postgres pool per instance uses up to four connections, a five-second idle timeout and attachDatabasePool. Private responses use no-store. Neon is already the durable cache, so there is no Upstash dependency.

## CI and deployment

GitHub Actions runs type checking, unit tests and the production handler suite on pull requests and pushes to main. It uses a temporary PostgreSQL engine and simulated Resend and Nintendo calls. No live credentials are needed in GitHub.

Vercel runs `bun run build:vercel` from `vercel.json`. After Nuxt builds successfully, the production job checks configuration, applies [Better Auth migrations](https://www.better-auth.com/docs/concepts/database) and initializes Switchlog tables. Missing production secrets or a database migration error fail the build. The production database role needs schema permissions. Preview and local builds skip this step. GitHub checks run independently of Vercel. No separate production migration command is needed.

- `bun run test` runs the authentication, isolation, Nintendo fixture, lease and deployment guard tests against local PGlite where applicable.
- `bun run typecheck` checks Nuxt types. `bun run test:production` builds the Vercel bundle and tests its actual HTTP handlers in process with two accounts, a temporary PostgreSQL engine and simulated Nintendo responses.
- `bun run check:accounts` verifies the live GitHub and Vercel identities and an owned Ripwords team. The script stops if it cannot verify the requested account.
- `bun run deploy:first` is for the first publication from a clean unlinked Git repository. It verifies accounts, creates and links the scoped Switchlog project, sets production secrets, creates a private GitHub repository, connects Git and deploys. It does not provision Neon. For an existing deployment use the linked Git workflow. Keep secrets outside Git.
