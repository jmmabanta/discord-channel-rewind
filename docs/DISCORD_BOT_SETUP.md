# Discord Bot Setup Guide (Local Hosting)

This guide walks through creating an official Discord Bot, granting minimal permissions, and running **Discord Channel Rewind** locally with `/generate-rewind`.

---

## 1. Create a Discord Application & Bot

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**.
2. Give it a name (e.g., `Channel Rewind`) and click **Create**.
3. Open the **Bot** tab on the left:
   - Click **Reset Token** (or **Add Bot**) and copy your **Bot Token**. Keep it secret — never commit it to git!
   - Scroll down to **Privileged Gateway Intents** and toggle **Message Content Intent** **ON**, then click **Save Changes**.
   - _(You do **not** need Server Members Intent or Presence Intent.)_

---

## 2. Invite the Bot to Your Server

1. Open **OAuth2 -> URL Generator** in the left sidebar.
2. Under **Scopes**, check:
   - `bot`
   - `applications.commands`
3. Under **Bot Permissions**, check:
   - `View Channels`
   - `Read Message History`
   - `Send Messages`
   - `Embed Links`
   - _(Optional: `Manage Threads` only if you also want private archived threads included; otherwise private archived threads are skipped gracefully.)_
4. Copy the generated URL at the bottom, open it in your browser, select your server, and authorize the bot.

---

## 3. Copy Your Server & Channel IDs

1. In Discord, open **User Settings -> Advanced** and enable **Developer Mode**.
2. Right-click your server icon -> **Copy Server ID** (for `DISCORD_GUILD_ID` — makes `/generate-rewind` appear in ~1 second instead of waiting up to 1 hour for global registration).
3. Right-click a text channel -> **Copy Channel ID** (for `DISCORD_CHANNEL_ID`, used by `./start.sh check-bot` and CLI `./start.sh collect`).

---

## 4. Configure `.env`

Copy `.env.example` to `.env` (already gitignored) and fill in your values:

```bash
cp .env.example .env
```

Minimum fields to fill in:

- `DISCORD_BOT_TOKEN=<your-bot-token>`
- `DISCORD_CHANNEL_ID=<your-channel-id>`
- `DISCORD_GUILD_ID=<your-server-id>`
- `REWIND_YEAR=2026` (or `2025`, etc.)
- `REWIND_TIMEZONE=America/Chicago` (or your preferred IANA timezone)
- _(Optional)_ Set `BOT_DEFAULT_EPHEMERAL=true` while testing `localhost` links so only you see the reply.

---

## 5. Verify Bot Access & Run Locally

1. Run the preflight check:

   ```bash
   ./start.sh check-bot
   ```

   Confirm it reports `Read Message History: OK` and no Message Content Intent warning.

2. Launch both the local web server (`http://localhost:5173`) and the `/generate-rewind` Discord bot together:

   ```bash
   ./start.sh live
   ```

3. In any text channel the bot can see, run:

   ```
   /generate-rewind
   ```

   Optional parameters:
   - `channel`: Target text channel to summarize (defaults to the current channel)
   - `year`: Target calendar year (defaults to `REWIND_YEAR`)
   - `refresh`: Set `true` to re-scan the full year and update older reaction counts (default `false` uses your local cache + incremental top-up)
   - `include_threads`: Override `INCLUDE_THREADS`
   - `private`: Show the link only to you

4. Click the unlisted `http://localhost:5173/?r=<token>` link returned by the bot!
   - Native Discord videos stream directly from fresh Discord CDN URLs (valid for ~24 hours).
   - Running `/generate-rewind` again later finishes in seconds from cache, refreshes expiring video URLs, and updates the same unlisted link.
