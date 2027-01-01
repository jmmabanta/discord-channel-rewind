# Serverless GCP Always Free Hosting Guide

Host **Discord Channel Rewind** (both the static slideshow website and the `/generate-rewind` Discord bot) 24/7 with **zero PC uptime required** on Google Cloud Platform's **Always Free** tier (`us-central1`).

---

## Architecture Overview ($0/Month Always Free)

- **Cloud Run Service (`rewind-interactions`)**: Receives Discord `/generate-rewind` HTTPS webhooks, verifies Ed25519 signatures, acquires an atomic GCS channel lock, triggers the collector job, and replies within `<1s` (scales to 0 when idle).
- **Cloud Run Job (`rewind-collector-job`)**: Pulls the gzipped `.cache/` from a private GCS bucket, runs `@rewind/collector`, streams progress to Discord, pushes the updated cache, and publishes unlisted snapshots (`rewinds/<token>/`) to a public no-list GCS bucket.
- **Cloud Storage (2 `us-central1` buckets, 5 GB total & 100 GB/mo free egress)**:
  - `<project>-rewind-cache` (strictly private): gzipped channel caches, `tokens.json`, and 1-day auto-expiring locks.
  - `<project>-rewind-public` (`roles/storage.legacyObjectReader` = `GET` only, **no bucket listing**): unlisted Rewind snapshots with a **90-day auto-delete lifecycle rule** so storage never outgrows the 5 GB free tier.
- **Firebase Hosting (Spark Free Plan)**: Serves the static React bundle at `https://<project>.web.app` with free HTTPS.

---

## Step 1: Create a GCP Project & Billing Safety Guardrails

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and create a new project (e.g. `discord-channel-rewind`).
2. Link a Cloud Billing account (required for Always Free Cloud Run & Cloud Storage).
3. **Set a Billing Budget Alert immediately** (GCP has no hard auto-cutoff):
   - Go to **Billing -> Budgets & alerts -> Create budget**.
   - Set target amount to **$1.00** (or **$5.00**) with email alerts at 50%, 90%, and 100%.
4. _(Optional)_ If you have a **Google AI Pro (Gemini Pro)** subscription, you can claim your **$10/month** developer credit via Google AI Studio / Google Developer Program. This architecture is designed to stay at **$0/month** on Always Free even without using promo credits.

---

## Step 2: Provision GCP Resources (Zero Local Installs via Cloud Shell)

You can run the bootstrap script directly inside **Google Cloud Shell** (click the `>_` icon in the top-right of Google Cloud Console) or locally if you have `gcloud` installed:

1. Clone your repo in Cloud Shell and run the bootstrap script once to create buckets, IAM, Artifact Registry (with 2-image cleanup policy), and empty secrets:
   ```bash
   PROJECT_ID="your-gcp-project-id" ./deploy/gcp/bootstrap.sh
   ```
2. Add your two Discord secrets to **Secret Manager** (copy **Public Key** from Discord Developer Portal -> _General Information_, and **Bot Token** from _Bot_):
   ```bash
   printf '%s' 'YOUR_DISCORD_BOT_TOKEN' | gcloud secrets versions add DISCORD_BOT_TOKEN --data-file=-
   printf '%s' 'YOUR_DISCORD_PUBLIC_KEY' | gcloud secrets versions add DISCORD_PUBLIC_KEY --data-file=-
   ```
3. Re-run the bootstrap script to build the slim container and deploy both Cloud Run Service & Cloud Run Job:
   ```bash
   PROJECT_ID="your-gcp-project-id" ./deploy/gcp/bootstrap.sh
   ```
4. Copy the printed **Interactions Endpoint URL** (`https://rewind-interactions-....a.run.app/interactions`).

---

## Step 3: Connect Discord to Cloud Run

1. Register the `/generate-rewind` slash command once (globally, or to `DISCORD_GUILD_ID` if set in `.env`):
   ```bash
   ./start.sh register-commands
   ```
2. Open the [Discord Developer Portal](https://discord.com/developers/applications) -> your App -> **General Information**.
3. Paste your Cloud Run `https://.../interactions` URL into **Interactions Endpoint URL** and click **Save Changes**.
   - Discord immediately sends a signed `PING` request; Cloud Run verifies the Ed25519 signature and replies `PONG`.

---

## Step 4: Deploy the Static Website to Firebase Hosting (Free Spark Plan)

1. Open the [Firebase Console](https://console.firebase.google.com/), click **Add project**, and select your existing GCP project (`your-gcp-project-id`).
2. In **Build -> Hosting**, click **Get started** (Spark Free Plan).
3. Copy `.firebaserc.example` to `.firebaserc` (gitignored) and set your project ID.
4. Build and deploy `web/dist` pointing at your public GCS bucket:
   ```bash
   VITE_DATA_BASE_URL="https://storage.googleapis.com/your-gcp-project-id-rewind-public" \
     ./start.sh exec pnpm --filter @rewind/web build
   npx firebase-tools deploy --only hosting
   ```
5. Visit `https://your-gcp-project-id.web.app/` — you should see the unlisted landing screen!
6. Run `/generate-rewind` in Discord and open the returned `https://your-gcp-project-id.web.app/?r=<token>` link.

---

## Step 5 (Optional): GitHub Actions Auto-Deploy

Two workflows are included under `.github/workflows/`:

- `deploy-web.yml`: Rebuilds and deploys `web/dist` to Firebase Hosting on push to `main`.
- `deploy-bot.yml`: Rebuilds the shared Docker image and updates Cloud Run Service + Job on push to `main`.

Configure these GitHub Repository **Variables** and **Secrets** (_Settings -> Secrets and variables -> Actions_):

- **Variables**:
  - `GCP_PROJECT_ID`: Your GCP project ID
  - `GCP_REGION`: `us-central1`
  - `GCS_PUBLIC_BUCKET`: `<project>-rewind-public`
  - `GCP_WIF_PROVIDER`: Your Workload Identity Federation provider resource name
  - `GCP_WIF_SERVICE_ACCOUNT`: Your deployer service account email
- **Secrets**:
  - `FIREBASE_SERVICE_ACCOUNT`: Firebase Hosting deployer service account JSON (generated via `npx firebase-tools init hosting:github`)

---

## Local Development After Hosting

Once your production Discord App has an **Interactions Endpoint URL** set, Discord routes its slash commands to Cloud Run instead of Gateway.

- **Test `/generate-rewind` locally without touching prod**: Create a second free Discord App (`Channel Rewind Dev`), leave its Interactions Endpoint URL blank, put its token in `.env`, and run `./start.sh live`.
- **Test real collection + UI locally**: Run `./start.sh collect --from-cache` and `./start.sh dev` (or `./start.sh sample` for `http://localhost:5173/?r=sample`).
- **Test the Cloud Run HTTP server locally**: Run `./start.sh bot-http` (`http://localhost:8080/healthz` and `POST /interactions`).
