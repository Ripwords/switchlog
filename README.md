# Switchlog

A private Nintendo Switch and Switch 2 play journal for anyone who registers. Nuxt 4 renders the dashboard. Better Auth handles email/password accounts, sessions, rate limiting, sign-out and account deletion. Each player can link one Nintendo Account, browse artwork, see first and last play dates, total minutes and days played, and view Nintendo's most recent 30 recorded play days available in the database.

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
| SYNC_WINDOW_MINUTES | Defaults to 360. Accepts integers from 5 to 1440. |

Run `bun run db:migrate` and restart `bun run dev`. Migrations create Better Auth's tables followed by two application tables. The Vercel production build runs these migrations automatically after the Nuxt build. Preview deployments skip migrations. Use a separate database branch and secrets for nonproduction work.

Signed-out visits skip session and library queries when the browser has no Better Auth session cookie. A standard direct Neon endpoint is converted to its pooled hostname automatically. For a session or library error, check the Vercel function logs for `Switchlog request failed` and the stage and error code. No credentials are included in this diagnostic.

## Nintendo connection

1. Register for Switchlog and accept the connection disclosure. Choose **Start connection** and open Nintendo's sign-in page.
2. Sign in on Nintendo's site. Copy the link on **Select this person** back into the one-time return field in the same browser within ten minutes. Only use a deployment you trust. Keep the link private.
3. The server checks the return scheme, state, logged-in user and PKCE verifier. It requests the account identity from Nintendo, stores a digest of the Nintendo ID to prevent duplicate connections and stores the encrypted Nintendo session. Switchlog never needs the Nintendo password.
4. Use **Account settings** to disconnect and erase the saved connection, library and activity. Deleting the Switchlog account also cascades to these records. Signing out leaves scheduled updates enabled.

This is an unofficial integration with the [Nintendo Store Play Activity interface](https://github.com/robtme/nintendo-go). The connection uses the My Nintendo app's account flow and can request access to additional profile information such as email, linked IDs and Mii data. Switchlog only persists the identity digest, encrypted credential and activity data from Nintendo. An operator with both the database and encryption key can use the Nintendo session. Never log request bodies or cookies. Review Nintendo's terms and obtain appropriate authorization before operating this for other people. A supported partner login would be preferable for public distribution.

Nintendo can change this interface or revoke a session. Live authorization needs verification on a real account. [Nintendo explains](https://en-americas-support.nintendo.com/app/answers/detail/a_id/68647/) that activity can take a day to appear. The initial history and recent daily breakdown depend on what Nintendo returns. Empty or malformed responses keep the previous snapshot and set a retry delay. A revoked session prompts the player to reconnect. Email verification and password reset delivery are currently unconfigured.

## Sync and hosting

Each authenticated visit looks up only the session owner's data. A conditional SQL update grants one refresh lease per player. No database connection remains checked out while waiting on Nintendo. A successful update saves the game list and daily records atomically. Repeated days are updated in place. A transient failure retains the previous data and delays retry for 15 minutes.

[Vercel Cron](https://vercel.com/docs/cron-jobs/manage-cron-jobs) calls `/api/cron` at 22:00 UTC daily, around 06:00 Malaysia time. It processes due accounts four at a time, stopping new batches after 225 seconds in a 300-second function. Monitor failures or remaining work as registrations grow. Visits independently check the same rolling window.

The project targets Singapore. Choose a nearby Neon region. Following [Neon pooling guidance](https://neon.com/docs/connect/connection-pooling) and [Vercel's Fluid Compute guidance](https://vercel.com/kb/guide/connection-pooling-with-functions), one shared node-postgres pool per instance uses up to four connections, a five-second idle timeout and attachDatabasePool. Private responses use no-store. Neon is already the durable cache, so there is no Upstash dependency.

## Checks and deployment

- `bun run test` runs the authentication, isolation, Nintendo fixture, lease and deployment guard tests against local PGlite where applicable.
- `bun run typecheck` checks Nuxt types. `bun run test:production` builds the Vercel bundle and tests its actual HTTP handlers in process with two accounts, a temporary PostgreSQL engine and simulated Nintendo responses.
- `bun run check:accounts` verifies the live GitHub and Vercel identities and an owned Ripwords team. The script stops if it cannot verify the requested account.
- `bun run deploy:first` is for the first publication from a clean unlinked Git repository. It verifies accounts, migrates the configured database, creates and links the scoped Switchlog project, sets production secrets, creates a private GitHub repository, connects Git and deploys. It does not provision Neon. For an existing deployment use the linked Git workflow. Keep secrets outside Git.
