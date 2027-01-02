# Discord Channel Rewind

Generate a year-in-review "Greatest Hits" slideshow website for any Discord text channel. Built with the official Discord Bot API, a static React slideshow viewer, and shareable per-channel links.

## Use the Hosted Bot

1. Visit [https://discord-channel-rewind-web.web.app/](https://discord-channel-rewind-web.web.app/) and click **View Sample** to preview a Rewind, or **Add to Discord** to invite the bot to your server.
2. In any text channel the bot can read, run `/generate-rewind`.
   - Optional flags: `channel`, `year`, `refresh`, `include_threads`, and `private`.
3. Open the Rewind link the bot replies with and share it with your channel.

## Run Locally

Development runs inside a devcontainer via `./start.sh` (requires a Docker-compatible container engine and the `devcontainer` CLI).

### 1. Preview with Sample Data (No Discord Setup Needed)

```bash
./start.sh sample
```

Open `http://localhost:5173/?r=sample` to explore a sample Rewind.

### 2. Run with Your Own Discord Bot

1. Create a Discord bot and enable the **Message Content Intent** (see [docs/DISCORD_BOT_SETUP.md](docs/DISCORD_BOT_SETUP.md)).
2. Copy the environment template and fill in your credentials:

   ```bash
   cp .env.example .env
   ```

   Set `DISCORD_BOT_TOKEN` (and `DISCORD_CHANNEL_ID` if using the CLI collector).

3. Verify your bot token and channel permissions:

   ```bash
   ./start.sh check-bot
   ```

4. Launch the local bot and web viewer together:

   ```bash
   ./start.sh live
   ```

   Or run a one-off CLI collection and start the web server:

   ```bash
   ./start.sh collect
   ./start.sh
   ```

### Useful Commands

- `./start.sh check` — run build, typecheck, lint, format check, and tests
- `./start.sh collect --refresh` — re-scan the full year to update reaction counts
- `./start.sh --help` — list all available commands

## Self-Hosting

To deploy your own serverless instance on GCP Cloud Run + Firebase Hosting, see [docs/GCP_HOSTING_SETUP.md](docs/GCP_HOSTING_SETUP.md).
