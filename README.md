<p align="center">
  <img src="./public/mark.svg" width="84" height="84" alt="Switchlog logo">
</p>

<h1 align="center">Switchlog</h1>

<p align="center">
  A self-hosted play journal for Nintendo Switch and Nintendo Switch 2.<br>
  See where your hours went, from your most-played game to a single day on the calendar.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#connect-your-account">Connect your account</a> ·
  <a href="./docs/hosting.md">Hosting guide</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#disclaimer">Disclaimer</a>
</p>

> **Unofficial project.** Switchlog is an independent, non-commercial project for personal use. It is not affiliated with, sponsored by, or endorsed by Nintendo.

## Explore your play history

| View | What you can do |
| --- | --- |
| **Overview** | See your total hours, average per game and top three games. Time comparisons and game highlights shuffle automatically in light and dark mode. Pause to read or skip to the next fact. |
| **Library** | Search by title, switch between covers and a list, or open a game to see first and last play dates and its share of your total hours. |
| **Insights** | Compare 7 or 30 days of play, see when you started each game, and filter your library by hours or console generation. |
| **Activity** | Browse your last 30 recorded play days with cover art and daily totals. Tap a date to jump to the calendar. |
| **Calendar** | Explore a monthly heatmap and select a day for a per-game breakdown. |

For up to 15 minutes after a successful sync, **Last played** leads the rotation when your most recent game qualifies.

- With **Extended History**, the highlight shows the selected player's time in that game today (MYT). It takes at least 15 minutes of play today to qualify. The highlight disappears at midnight and stays hidden if Nintendo hasn't supplied a fresh per-game total.
- Without Extended History, the highlight shows time added since the previous sync, with the same 15-minute minimum.

Both totals can include several sessions. Switchlog skips the highlight on first sync, when timestamps tie, or when the latest play predates the previous sync or is more than a day old. A short play never promotes an older game.

The daily chart covers consecutive calendar days ending on your latest recorded play date. Activity skips gaps, so its 30 play days can span several months.

With **Extended History** connected, Play overview shows your current and longest gaming streaks across the full saved calendar. Each day with recorded play counts once, regardless of how many games you played. A streak through yesterday stays active until midnight MYT. Missing days break a streak, and syncing older reports can fill those gaps. Select a streak’s dates or a checked day to open the calendar.

## Quick start

Use **Node.js 24** and **Bun 1.4.4**. From the repository root, run the following commands.

```sh
bun install --frozen-lockfile
bun run dev
```

Open [localhost:3000](http://localhost:3000). With `DATABASE_URL` unset, development starts with a sample library. You can try the dashboard without a Nintendo account, a database or email credentials. Production never displays sample data.

To use your own history, follow the [hosting guide](./docs/hosting.md) to configure Neon, Resend and the server secrets. Then run the migration and restart the development server.

```sh
bun run db:migrate
bun run dev
```

> **Personal deployments** — Anyone who can reach the sign-in form and receive a sign-in email can create an account by default. Restrict access to the deployed site if you want it to yourself. Repository visibility only controls access to the source code.

## Connect your account

1. Enter your email, then open the one-time link or enter the 6-digit code from the email within ten minutes. In the iPhone or iPad Home Screen app, use the code. Your first sign-in creates your Switchlog account.
2. Review the access notice and choose **Start connection**. Sign in on Nintendo’s site. Nintendo may identify the requesting app as **My Nintendo**.
3. Copy the link behind **Select this person** and paste it into the one-time return field in the same browser. Choose **Link and sync games**. Keep that link private.

Switchlog reads play activity directly from Nintendo. The standard connection works without Parental Controls. A visit checks for new data when your last successful sync is at least six hours old by default. Vercel Cron also checks once a day.

Select **Sync now** (the refresh icon in the header) to fetch the latest playtime and any connected Extended History immediately. On a touchscreen, pull down from the top of the dashboard and release when you see **Release to sync**. You can sync manually once per minute across all your devices. Nintendo may still be processing your most recent play session.

With Extended History connected, pulling to sync or tapping **Sync now** checks up to three monthly reports. New reports and unchecked gaps come first. Any remaining slots retry previously empty months in rotation.

### Optional Extended History

Open **Calendar → Extended History** to look for older days. Your console must be [paired with Nintendo Switch Parental Controls](https://www.nintendo.com/au/support/articles/how-to-check-the-play-time-and-usage-activity/). You can leave the playtime limit set to **No Limit**.

Use the separate Nintendo sign-in, choose the console, then select your own player profile. Switchlog checks Nintendo’s listed reports first, then looks for missing months in batches of three. It uses the earliest first-play date in your library to look further back. Use **Check month** to retry a specific month or look for an even older report.

A blank day means Switchlog has no record for that date. Nintendo may no longer have the report, and lifetime totals cannot tell you which days you played. [How sync and missing days work](./docs/hosting.md#sync-and-history)

## Install and personalise

On the HTTPS site, choose **Install Switchlog** in the footer when your browser offers it. On iPhone, open the site in Safari and choose **Share → Add to Home Screen**. The Home Screen app signs in separately from Safari, and links in emails open in Safari. Enter the code from the sign-in email in the app instead. Sign-in, sync and your library require an internet connection.

Switchlog follows your device theme by default. Use the sun or moon in the header to switch themes. To follow your device again, choose **Account settings → Appearance → Use device setting**.

## Privacy

- **Sign-in** uses Better Auth and Resend. Nintendo handles your Nintendo password. Only paste the return link into a deployment you trust.
- **Automatic sync** requires a reusable Nintendo session. Switchlog encrypts it in Neon. An operator with both the database and the encryption key can use that session.
- **Extended History** can reveal household profiles during setup. Choose only a profile whose reports you’re authorised to access. Switchlog saves playtime for the selected player.
- **Signing out** leaves scheduled sync enabled. Disconnect Extended History to remove its connection and the dates it supplied. Disconnect Nintendo to erase the linked library and calendar. Account deletion also removes your Switchlog account.

See the [data and access notes](./docs/hosting.md#data-and-access) for stored fields, permissions and deletion behaviour.

## Development

Switchlog uses Nuxt 4, Nuxt UI, Better Auth, Resend, Neon Postgres and Vercel Cron. The installable app uses [Vite PWA for Nuxt](https://vite-pwa-org.netlify.app/frameworks/nuxt).

```sh
bun run typecheck
bun run test
python3 -m unittest discover -s tests
bun run test:production
```

The production suite builds the Vercel output and exercises the HTTP handlers with a temporary database and simulated Nintendo and Resend responses. See [deployment and CI](./docs/hosting.md#deployment-and-ci) for migration behaviour.

## Disclaimer

Switchlog uses unofficial interfaces. Nintendo may change them, restrict access or revoke sessions at any time. Review the terms applicable to your Nintendo account and region before connecting. Only use accounts and reports you have permission to access.

Nintendo and Nintendo Switch are trademarks of Nintendo. Game titles, artwork, logos and other third-party materials belong to their respective owners. This repository grants no rights to those materials.
