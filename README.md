# 🔔 TubeBell

[![Test and deploy](https://github.com/CodemTube/tubebell/actions/workflows/deploy.yml/badge.svg)](https://github.com/CodemTube/tubebell/actions/workflows/deploy.yml)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

**A Telegram bot that alerts you the moment a YouTube channel uploads.**

👉 **Use it now: [@TubeBellBot](https://t.me/TubeBellBot)**. Free, no sign-up, nothing to install.

1. Open the bot and press **Start**.
2. Send a channel: its name like `@CodemTube`, a channel link, or any video link from that channel.
3. Get an alert with the thumbnail as soon as the channel posts.

## Features

- ⚡ **Instant**: YouTube pushes new uploads to the bot (WebSub), so there's no waiting for the next check
- 🔗 **Any link works**: channel name like `@CodemTube`, channel URL, `/c/` and `/user/` URLs, channel ID, or a video / Short link
- 📥 **Import all your subscriptions**: send the bot your [Google Takeout](https://takeout.google.com/) export (the .zip or its `subscriptions.csv`). Works even when your subscriptions are private, no API key needed. Public subscriptions can also be imported with `/import @you`
- 📢 **Auto-post to your Telegram channel**: make the bot an admin of your channel and post `/add @YourYouTubeChannel` there. New videos are posted automatically; the setup command and the bot's answer delete themselves after a minute, so readers only see the videos
- 🔎 **Keyword filter**: `/keywords python, tutorial` to only get videos about what you care about
- 🎛 **Buttons under every alert**: ▶️ Watch · 🎧 Listen on YouTube Music · ⏰ Remind me later (1 h / 3 h / tomorrow) · 🔕 Mute channel (with undo)
- 🩳 **Shorts aware**: Shorts are labelled and can be switched off in /settings
- 👥 **Works in groups**: add the bot to a group to share alerts with a team
- ✖️ **Easy to undo**: `/remove @channel`, or tap a channel in `/list`
- 🌐 **English and Uzbek**, picked from your Telegram language
- 🛡 **Never spams**: existing videos are not announced, and every video is sent at most once
- 🔁 **Reliable**: a backup RSS check catches anything a push missed, and failed sends are retried
- 💸 **Runs on Cloudflare's free plan**: no server, no YouTube API key

## How it works

```mermaid
flowchart LR
    U[Telegram user] -- "/start, @CodemTube, /list" --> W
    subgraph CF[Cloudflare Worker]
      W[Webhook handler]
      P[WebSub endpoint]
      C[Cron · every minute]
      D[(D1 database)]
    end
    W -- resolve channel, read RSS --> YT[YouTube]
    W -- subscribe channel --> H[YouTube WebSub hub]
    H -- "new upload (signed push)" --> P
    P --> D
    C -- renew leases · backup RSS check · retry sends --> D
    D -- alert queue --> T[Telegram Bot API] --> U
```

1. When a user adds a channel, the bot reads its public RSS feed. The videos already there are stored as *seen*, then the bot subscribes the channel at YouTube's WebSub hub.
2. When the channel uploads, the hub sends a signed push to the Worker. The signature is checked, the video is recorded once, and one alert per subscriber is queued and sent.
3. A cron job runs every minute. It renews hub subscriptions before they expire, re-reads a few RSS feeds as a backup, retries failed sends and removes channels nobody tracks.

All outgoing requests are counted, so a single invocation never exceeds the free plan's subrequest limit.

## Self-hosting

You can run your own copy for free in about 10 minutes, all from the browser.

1. **Fork** this repository.
2. **Create a bot** with [@BotFather](https://t.me/BotFather) (`/newbot`) and copy the token.
3. **Create a Cloudflare account** at [dash.cloudflare.com](https://dash.cloudflare.com). Open **Workers & Pages** once so your `workers.dev` subdomain is created.
4. **Create a Cloudflare API token**: **My Profile → API Tokens → Create Token** → template **Edit Cloudflare Workers**. Then add the permission **Account → D1 → Edit**.
5. **Add three repository secrets** under **Settings → Secrets and variables → Actions**:

   | Secret | Value |
   |---|---|
   | `TELEGRAM_BOT_TOKEN` | token from BotFather |
   | `CLOUDFLARE_API_TOKEN` | token from step 4 |
   | `CLOUDFLARE_ACCOUNT_ID` | the ID in your dashboard URL: `dash.cloudflare.com/<account-id>/…` |
   | `ADMIN_CHAT_ID` *(optional)* | your Telegram chat ID: enables `/stats` and monitoring alerts. Send `/stats` to the bot to see it |
   | `YOUTUBE_API_KEY` *(optional)* | a YouTube Data API v3 key from Google Cloud: enables `/import @name` for public subscriptions (Takeout import works without it) |

6. **Run** **Actions → Test and deploy → Run workflow**.

The workflow creates the database, deploys the Worker, uploads the bot token and connects the Telegram webhook. Every later push to `main` redeploys automatically.

## Monitoring

With `ADMIN_CHAT_ID` set, the admin gets:

- `/stats`: users, channels, alerts sent, queue, errors and the most followed channels
- a Telegram message when something breaks: channels without a push subscription, delayed alerts, repeated errors, or Telegram failing to reach the webhook
- an hourly outside check (`.github/workflows/health.yml`) that calls `/health` and alerts you if the Worker or its cron job stops

## Development

```bash
npm install
npm test           # vitest: SQLite-backed D1 and a fake YouTube / hub / Telegram
npm run typecheck
```

```
src/
  index.ts      routes: Telegram webhook, WebSub callback, /setup, cron entry
  bot.ts        commands, adding channels, list and settings, Telegram channels
  takeout.ts    Google Takeout import: zip and CSV reading
  youtube.ts    link parsing, channel resolving, RSS/Atom parsing, Shorts check
  websub.ts     hub subscribe/unsubscribe, verification, signed notifications
  alerts.ts     new-video detection, keyword filter, alert queue, buttons, delivery with retries
  admin.ts      /stats, /health and monitoring alerts
  cron.ts       lease renewal, backup polling, cleanup
  db.ts         D1 queries
  texts.ts      English and Uzbek messages
migrations/     D1 schema
test/           test suite
```

## Related

[youtube-tracker](https://github.com/CodemTube/youtube-tracker) is the single-user version that runs entirely on GitHub Actions.

## Need something similar?

I build Python and TypeScript automations, YouTube tools and Telegram/Discord bots for creators.
YouTube: [@CodemTube](https://youtube.com/@CodemTube) · Email: codem.tube@gmail.com

## License

MIT
