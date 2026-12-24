# Hosting Switchlog

[Back to Switchlog](../README.md) · [Configuration](#configuration) · [Deployment and CI](#deployment-and-ci) · [Sync and history](#sync-and-history) · [Data and access](#data-and-access)

The [sample library](../README.md#quick-start) runs locally without credentials. For real accounts, you’ll need a Postgres database, a verified email sender and a stable encryption key. The included deployment targets Vercel in Singapore.

## Configuration

1. Create a dedicated Neon database near the application region. Use a separate database or branch for development and previews.
2. [Verify a sending domain in Resend](https://resend.com/docs/dashboard/domains/introduction). Create a sending key for that domain and disable link tracking for sign-in emails.
3. On a fresh clone, copy [`.env.example`](../.env.example) to `.env`. Keep existing environments and keys intact.
4. Generate three **different** secrets by running `openssl rand -hex 32` three times. Assign one result each to `BETTER_AUTH_SECRET`, `SWITCHLOG_KEY` and `CRON_SECRET`.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Neon connection string with a `-pooler` hostname. The migration role needs permission to create and alter tables. |
| `BETTER_AUTH_SECRET` | Server secret for Better Auth, at least 32 characters. |
| `SWITCHLOG_KEY` | Stable 64-character hexadecimal key for AES-256-GCM encryption. Losing this key requires players to reconnect. |
| `CRON_SECRET` | Secret Vercel sends as a bearer token to `/api/cron`. Required for production builds. |
| `BETTER_AUTH_URL` | `http://localhost:3000` locally. Use your canonical HTTPS origin for a custom domain. If omitted on Vercel, the app uses `VERCEL_PROJECT_PRODUCTION_URL`. |
| `RESEND_API_KEY` | Server-only API key with permission to send email from the verified domain. |
| `RESEND_FROM_EMAIL` | Bare sender address, such as `login@example.com`. Switchlog adds the display name. |
| `SYNC_WINDOW_MINUTES` | Optional integer from `5` to `1440`. Defaults to `360` minutes. |

After installing dependencies, initialise the database and start the app.

```sh
bun run db:migrate
bun run dev
```

Check that the email link returns to the expected origin, the emailed code also signs you in, and the first sign-in opens **Link your Nintendo Account**. See [Connect your account](../README.md#connect-your-account).

## Deployment and CI

1. Import the repository into Vercel and use its root as the project directory. [`vercel.json`](../vercel.json) sets the build command, region and daily cron schedule.
2. Add the server variables under Production. Use the production origin for `BETTER_AUTH_URL` or omit it for the default Vercel domain. Keep secrets out of Git.
3. For a personal deployment, restrict who can reach the site. Email registration is open by default. Ensure your access controls still allow email callbacks and authenticated cron requests.
4. Deploy and verify that the build logs show `Better Auth and Switchlog tables ready.` Then check sign-in and the first sync.

**Production migrations.** `bun run build:vercel` builds Nuxt, then runs [the migration script](../scripts/migrate.ts). In production it checks configuration, runs [Better Auth migrations](https://www.better-auth.com/docs/concepts/database) and initialises the application tables. Missing required secrets or a migration error fail the build. Local and preview builds skip this step. Run `bun run db:migrate` separately against the intended development or preview database.

**GitHub Actions.** The [checks workflow](../.github/workflows/ci.yml) runs on pull requests and pushes to `main`. It runs type checks, TypeScript and Python tests, then exercises the compiled Vercel handlers with two accounts and temporary PostgreSQL through PGlite. Nintendo and Resend calls are simulated. GitHub needs no live credentials. Vercel handles production migrations independently.

**Maintainer scripts.** `bun run check:accounts` verifies the configured maintainer’s GitHub and Vercel identities. `bun run deploy:first` is specific to that maintainer’s initial publication from a clean, unlinked repository. It creates a private GitHub repository and Vercel project, sets secrets and deploys. It expects an existing Neon database. Forks and existing deployments should use the Git workflow above.

## Sync and history

| Trigger | Behaviour |
| --- | --- |
| Sync now or pull-to-sync | Both refresh Store playtime and connected Extended History immediately. After checking new reports and gaps, any spare slots in the three-month batch retry previously checked months with no saved days, in rotation. A manual request starts a 60-second cooldown across tabs and devices. Automatic pulls do not start this cooldown. |
| Signed-in visit | Checks the current player’s last successful sync against the rolling window. An existing player missing profile data also gets a profile refresh. |
| Daily cron | [Vercel Cron](https://vercel.com/docs/cron-jobs/manage-cron-jobs) calls `/api/cron` at 22:00 UTC, or 06:00 the next day in Malaysia. It processes up to four due jobs at a time and stops starting batches after 225 seconds of a 300-second function. |
| Calendar navigation | Switchlog reuses complete months from Activity. A cache miss loads one month from `/api/calendar?month=YYYY-MM`. Changing months makes no request to Nintendo. |
| Extended History | Visits and cron fetch up to three months per batch. Switchlog checks listed reports first, then requests missing months directly. Once caught up, the normal rolling window applies. |
| Check month | Requests one month directly, including months outside the advertised list. Each player can check six in quick succession, with one more available every ten seconds. |

A database lease prevents overlapping refreshes for the same player and connection. The server releases database connections while waiting for Nintendo. A successful Store refresh writes the library and daily records atomically. Repeated dates update in place. A transient failure keeps the previous snapshot and delays automatic retries by 15 minutes. A manual retry is available after the manual cooldown. Profile lookup failures preserve the saved avatar and nickname.

### Query performance

Better Auth joins the session and user in one lookup. A signed-in visit with a current library runs one more statement for the dashboard. A visit that needs a Store refresh claims the job, saves the result and reads the updated dashboard in three statements. The server releases its database connection between statements.

| Path | How work is bounded |
| --- | --- |
| Library | One player snapshot supplies search, charts and artwork. The grid and list scroll continuously. Large libraries render nearby rows as you scroll without additional database requests. |
| Activity | The dashboard includes the latest 30 recorded days. **Load earlier days** sends the oldest visible date to `/api/history?before=YYYY-MM-DD`. Each indexed read returns up to 30 earlier days and keeps games from the same day together. |
| Cron | One statement claims up to four jobs across the two queues. Each batch uses at most one bulk save for Store and one for Extended History. Each Nintendo connection still needs its own requests. |
| Imports and corrections | One statement inserts missing dates and returns their count and earliest date. Sync skips rewrites of unchanged daily records. |
| Cleanup | Expiry indexes cover sign-in links, codes and unfinished setups. Partial indexes cover eligible Store and Extended History jobs, imported dates and days owned by Extended History. |

### Calendar performance

If the dashboard’s latest 30 recorded days only cover part of a month, the calendar fetches the full month. This also covers the case where all 31 days have records.

The calendar uses the year and month as the page key. One query reads at most 31 daily rows, including all games on each day. The existing primary key on `(player, played)` supports the date range, the earliest date and the newest days. A partial index on `extension` helps Postgres find the calendar rows to remove when disconnecting Extended History.

Each open dashboard keeps up to six fetched months in memory for two minutes. Refreshing the library replaces that cache, including after Extended History changes. Calendar responses stay out of the service worker and persistent browser storage.

### Missing days and corrections

The standard connection uses [Nintendo Store play activity](https://en-americas-support.nintendo.com/app/answers/detail/a_id/68647/). Activity can take a day to appear. Switchlog saves the dates Nintendo supplies and keeps older saved days as new reports arrive. It never estimates a missing date from lifetime totals.

Extended History uses a separate connection to [Nintendo Switch Parental Controls](https://www.nintendo.com/au/support/articles/how-to-check-the-play-time-and-usage-activity/). It saves per-game minutes for the selected profile, skips unfinished daily reports and ignores household totals and menu time. Store records take precedence. A later Store sync can replace an imported day. The legacy export script and authenticated import endpoint remain for compatibility outside the dashboard.

Nintendo can return monthly reports that it omits from the list. Switchlog checks gaps between known reports and uses the library’s earliest first-play date, when available, to extend the search through the last full month. The search goes back no further than March 2017. Empty results for unlisted months are tracked separately so a later listing triggers a new check. Existing connections pick up gaps on their next sync.

For implementation details, see [nintendo-go](https://github.com/robtme/nintendo-go) and the [Parental Controls client](https://github.com/pantherale0/pynintendoparental). The [daily fixture](https://raw.githubusercontent.com/pantherale0/pynintendoparental/main/tests/fixtures/device_daily_summaries.json) shows `players[].playedGames[].playingTime`. The [monthly fixture](https://raw.githubusercontent.com/pantherale0/pynintendoparental/main/tests/fixtures/device_monthly_summary.json) shows `summary.dailyStats[].games[applicationId].totalTime` and game metadata.

### Database connections and caching

Standard direct Neon endpoints are converted to pooled hostnames. Each warm instance shares a node-postgres pool with up to four connections, a five-second idle timeout and [Vercel’s attachDatabasePool](https://vercel.com/kb/guide/connection-pooling-with-functions). See [Neon connection pooling](https://neon.com/docs/connect/connection-pooling).

Neon stores the last successful snapshot. No Upstash credentials are required. The dashboard and API use private, no-store responses. The service worker caches public assets and a static offline page. The library requires a connection.

## Data and access

- **Email.** [Better Auth magic links](https://www.better-auth.com/docs/plugins/magic-link) expire after ten minutes and work once. Each sign-in email also carries a [6-digit code](https://www.better-auth.com/docs/plugins/email-otp) with the same expiry, for the iOS Home Screen app, which can’t open email links. A code works once, a newer email replaces it, and it stops working after three wrong attempts. Using the code doesn’t cancel the link, or the reverse. The verification table stores digests of the token and code. While a sign-in is pending, the browser keeps the email address in local storage so a reload returns to the code form. Deleting an account requires a separate emailed code.
- **Nintendo Store.** The My Nintendo sign-in flow can request email, linked IDs and Mii details. Switchlog checks the return scheme, session owner, state and PKCE verifier. It saves a digest of the Nintendo ID to prevent duplicate links, an encrypted session, the nickname, the profile image URL and play records. The account image can differ from the console icon.
- **Extended History.** The console permission includes administration access beyond play reports. Switchlog reads console and profile information and summaries without changing settings. Setup uses a single-use cookie and a ten-minute expiry per step. The server encrypts the session and selected console and profile IDs.
- **Operator access.** Anyone with both the database and `SWITCHLOG_KEY` can use the saved Nintendo sessions. Protect them separately. Keep request bodies, cookies, return links, verification codes and Nintendo payloads out of logs.

| Action | What happens |
| --- | --- |
| Sign out | Ends the current Switchlog session. Scheduled updates continue. |
| Disconnect Extended History | Removes the extra session and its saved days. Store records and separate manual imports remain. |
| Disconnect Nintendo | Removes the Nintendo connection, profile data, library and calendar, including Extended History. The email account remains. |
| Delete Switchlog account | Removes the account and linked data after email confirmation. |

## Troubleshooting

- **Sign-in email missing** — Check the Resend sending domain, key permissions, sender address and delivery logs. Request a fresh email if the previous one expired.
- **Signed in on Safari but not the iOS Home Screen app** — The two keep separate sessions, and email links always open in the browser. Request a sign-in email from the app and enter its code there.
- **Library unavailable** — Look for `Switchlog request failed` in Vercel logs. The stage and error code help distinguish session problems from database failures. Check that migrations ran against the same database the app uses.
- **Reconnect requested** — Sign in again for the affected Nintendo connection. Nintendo can revoke a session or change an interface.
- **Sync delayed** — Check the last successful sync and retry window before forcing a new request. Review cron results for failed or remaining jobs.
