# Serverless GCP Always Free Hosting Guide

Host **Discord Channel Rewind** (both the static slideshow website and the `/generate-rewind` Discord bot) 24/7 with **zero PC uptime required** on Google Cloud Platform's **Always Free** tier (`us-central1`).

---

## Architecture Overview ($0/Month Always Free)

- **Cloud Run Service (`rewind-interactions`)**: Receives Discord `/generate-rewind` HTTPS webhooks, verifies Ed25519 signatures, acquires an atomic GCS channel lock, triggers the collector job, and replies within `<1s` (scales to 0 when idle).
- **Cloud Run Job (`rewind-collector-job`)**: Pulls the gzipped `.cache/` from a private GCS bucket, runs `@rewind/collector`, streams progress to Discord, pushes the updated cache, and publishes unlisted snapshots (`rewinds/<token>/`) to a public no-list GCS bucket.
- **Cloud Storage (2 `us-central1` buckets, 5 GB total & 100 GB/mo free egress)**:
  - `<project>-rewind-cache` (strictly private): gzipped channel caches, `tokens.json`, and 1-day auto-expiring locks.
  - `<project>-rewind-public` (`roles/storage.legacyObjectReader` = `GET` only, **no bucket listing**): unlisted Rewind snapshots with a **90-day auto-delete lifecycle rule** so storage never outgrows the 5 GB free tier.
- **Firebase Hosting (Spark Free Plan — separate unbilled project)**: Serves the static React bundle at `https://<firebase-spark-project>.web.app` with free HTTPS and a hard $0 cap.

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
3. Re-run the bootstrap script to build the slim container and deploy both Cloud Run Service & Cloud Run Job (pass `PUBLIC_BASE_URL` pointing to your separate Firebase Spark project URL from Step 4, or update it afterward):
   ```bash
   PROJECT_ID="your-gcp-project-id" \
   PUBLIC_BASE_URL="https://your-firebase-spark-project-id.web.app" \
     ./deploy/gcp/bootstrap.sh
   ```
   _(If you already ran `bootstrap.sh` before creating your Firebase Spark project, update the Cloud Run Job URL anytime with:)_
   ```bash
   gcloud run jobs update rewind-collector-job \
     --region=us-central1 \
     --update-env-vars="PUBLIC_BASE_URL=https://your-firebase-spark-project-id.web.app"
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

## Step 4: Deploy the Static Website to Firebase Hosting (Separate Spark Free Project)

Because Firebase requires a project to have **no Cloud Billing account linked** to stay on the hard-capped $0 **Spark Plan**, host the static website in a **separate** Firebase project (e.g. `discord-channel-rewind-web`). It fetches snapshots over HTTPS from your GCP project's public GCS bucket.

1. Open the [Firebase Console](https://console.firebase.google.com/), click **Add project**, and create a **new** project (e.g. `your-firebase-spark-project-id`) — **do not link a Cloud Billing account**.
2. In **Build -> Hosting**, click **Get started** (Spark Free Plan).
3. On your local machine, copy `.firebaserc.example` to `.firebaserc` (gitignored) and set your Spark project ID:
   ```json
   {
     "projects": {
       "default": "your-firebase-spark-project-id"
     }
   }
   ```
4. Build `web/dist` pointing at your **GCP project's** public GCS bucket (use `env` inside `./start.sh exec` so `VITE_DATA_BASE_URL` and optional `VITE_DISCORD_APPLICATION_ID` reach Vite inside the devcontainer), then log in and deploy:
   ```bash
   ./start.sh exec env \
     VITE_DATA_BASE_URL="https://storage.googleapis.com/your-gcp-project-id-rewind-public" \
     VITE_DISCORD_APPLICATION_ID="your-discord-application-id" \
     pnpm --filter @rewind/web build
   npx firebase-tools login
   npx firebase-tools deploy --only hosting
   ```
5. Visit `https://your-firebase-spark-project-id.web.app/` — you should see the unlisted landing screen!
6. Run `/generate-rewind` in Discord and open the returned `https://your-firebase-spark-project-id.web.app/?r=<token>` link.

---

## Step 5 (Optional): GitHub Actions Auto-Deploy

Two workflows are included under `.github/workflows/`:

- `deploy-web.yml`: Rebuilds and deploys `web/dist` to Firebase Hosting on push to `main`.
- `deploy-bot.yml`: Rebuilds the shared Docker image and updates Cloud Run Service + Job on push to `main`.

Configure these GitHub Repository **Variables** and **Secrets** (_Settings -> Secrets and variables -> Actions_):

- **Variables**:
  - `GCP_PROJECT_ID`: Your GCP project ID (hosting Cloud Run & GCS)
  - `FIREBASE_PROJECT_ID`: Your separate Firebase Spark project ID (hosting the static website)
  - `GCP_REGION`: `us-central1`
  - `GCS_PUBLIC_BUCKET`: `<gcp-project-id>-rewind-public`
  - `DISCORD_APPLICATION_ID`: _(Optional)_ Your Discord App's public Application ID (from Discord Developer Portal -> _General Information_) to show the **Add to Discord** button on the root landing page
  - `GCP_WIF_PROVIDER`: `projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/github/providers/github-oidc` (must use the numeric `PROJECT_NUMBER`, not `PROJECT_ID`)
  - `GCP_WIF_SERVICE_ACCOUNT`: Your deployer service account email (e.g. `github-deployer@<gcp-project-id>.iam.gserviceaccount.com`)
- **Secrets**:
  - `FIREBASE_SERVICE_ACCOUNT`: Firebase Hosting deployer service account JSON (generated via `npx firebase-tools init hosting:github`)

### Setting Up Workload Identity Federation (for `deploy-bot.yml`)

Run these commands once in Cloud Shell (replace `PROJECT_ID` and `GITHUB_REPO` with your exact case-sensitive `owner/repo`):

```bash
PROJECT_ID="your-gcp-project-id"
GITHUB_REPO="your-github-username/your-repo-name"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
DEPLOYER_SA="github-deployer@${PROJECT_ID}.iam.gserviceaccount.com"

# 1. Enable IAM Credentials & STS APIs required for WIF token exchange
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com --project="$PROJECT_ID"

# 2. Create Workload Identity Pool and GitHub OIDC Provider
gcloud iam workload-identity-pools create "github" \
  --project="$PROJECT_ID" \
  --location="global" \
  --display-name="GitHub Actions Pool"

gcloud iam workload-identity-pools providers create-oidc "github-oidc" \
  --project="$PROJECT_ID" \
  --location="global" \
  --workload-identity-pool="github" \
  --display-name="GitHub OIDC Provider" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.actor=assertion.actor,attribute.repository=assertion.repository,attribute.repository_owner=assertion.repository_owner" \
  --attribute-condition="assertion.repository == '${GITHUB_REPO}'"

# 3. Create deployer Service Account and allow this GitHub repo to impersonate it
gcloud iam service-accounts create "github-deployer" \
  --project="$PROJECT_ID" \
  --display-name="GitHub Actions Deployer"

gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER_SA" \
  --project="$PROJECT_ID" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository/${GITHUB_REPO}"

# 4. Grant permissions needed by deploy-bot.yml (push images + update Cloud Run service & job)
gcloud artifacts repositories add-iam-policy-binding "rewind" \
  --project="$PROJECT_ID" \
  --location="us-central1" \
  --member="serviceAccount:${DEPLOYER_SA}" \
  --role="roles/artifactregistry.writer"

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${DEPLOYER_SA}" \
  --role="roles/run.developer"

# Required for Cloud Run to attach the runtime rewind-runner SA on new revisions (iam.serviceAccounts.actAs)
gcloud iam service-accounts add-iam-policy-binding "rewind-runner@${PROJECT_ID}.iam.gserviceaccount.com" \
  --project="$PROJECT_ID" \
  --role="roles/iam.serviceAccountUser" \
  --member="serviceAccount:${DEPLOYER_SA}"

echo "GCP_WIF_PROVIDER=projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/providers/github-oidc"
echo "GCP_WIF_SERVICE_ACCOUNT=${DEPLOYER_SA}"
```

---

## Local Development After Hosting

Once your production Discord App has an **Interactions Endpoint URL** set, Discord routes its slash commands to Cloud Run instead of Gateway.

- **Test `/generate-rewind` locally without touching prod**: Create a second free Discord App (`Channel Rewind Dev`), leave its Interactions Endpoint URL blank, put its token in `.env`, and run `./start.sh live`.
- **Test real collection + UI locally**: Run `./start.sh collect --from-cache` and `./start.sh dev` (or `./start.sh sample` for `http://localhost:5173/?r=sample`).
- **Test the Cloud Run HTTP server locally**: Run `./start.sh bot-http` (`http://localhost:8080/healthz` and `POST /interactions`).
