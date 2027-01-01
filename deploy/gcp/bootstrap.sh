#!/usr/bin/env bash
set -euo pipefail

# Idempotent GCP Always Free bootstrap script for Discord Channel Rewind.
# Run in Google Cloud Shell (zero local installs) or locally with gcloud CLI authenticated.
#
# Usage:
#   PROJECT_ID=my-rewind-project ./deploy/gcp/bootstrap.sh
# Optional overrides:
#   REGION=us-central1 PUBLIC_BASE_URL=https://my-rewind-project.web.app REWIND_TIMEZONE=UTC

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
REGION="${REGION:-us-central1}"
PUBLIC_BASE_URL="${PUBLIC_BASE_URL:-https://${PROJECT_ID}.web.app}"
REWIND_YEAR="${REWIND_YEAR:-2026}"
REWIND_TIMEZONE="${REWIND_TIMEZONE:-UTC}"
INCLUDE_THREADS="${INCLUDE_THREADS:-true}"

if [ -z "$PROJECT_ID" ] || [ "$PROJECT_ID" = "(unset)" ]; then
  echo "Error: Set PROJECT_ID (e.g. PROJECT_ID=my-project ./deploy/gcp/bootstrap.sh)." >&2
  exit 1
fi

CACHE_BUCKET="${PROJECT_ID}-rewind-cache"
PUBLIC_BUCKET="${PROJECT_ID}-rewind-public"
AR_REPO="rewind"
SA_NAME="rewind-runner"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
SERVICE_NAME="rewind-interactions"
JOB_NAME="rewind-collector-job"
IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPO}/bot:latest"

echo "==> Configuring project ${PROJECT_ID} in ${REGION} (Always Free region)..."
gcloud config set project "$PROJECT_ID" >/dev/null

echo "==> Enabling required GCP APIs..."
gcloud services enable \
  run.googleapis.com \
  artifactregistry.googleapis.com \
  storage.googleapis.com \
  secretmanager.googleapis.com \
  cloudbuild.googleapis.com \
  iam.googleapis.com

echo "==> Ensuring dedicated Service Account (${SA_EMAIL})..."
if ! gcloud iam service-accounts describe "$SA_EMAIL" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$SA_NAME" \
    --display-name="Discord Channel Rewind Runner"
fi

echo "==> Creating private cache bucket (gs://${CACHE_BUCKET})..."
if ! gcloud storage buckets describe "gs://${CACHE_BUCKET}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${CACHE_BUCKET}" \
    --location="$REGION" \
    --uniform-bucket-level-access
fi
gcloud storage buckets update "gs://${CACHE_BUCKET}" \
  --lifecycle-file="$SCRIPT_DIR/lifecycle-cache.json"
gcloud storage buckets add-iam-policy-binding "gs://${CACHE_BUCKET}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/storage.objectAdmin" >/dev/null

echo "==> Creating public unlisted snapshots bucket (gs://${PUBLIC_BUCKET})..."
if ! gcloud storage buckets describe "gs://${PUBLIC_BUCKET}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${PUBLIC_BUCKET}" \
    --location="$REGION" \
    --uniform-bucket-level-access
fi
gcloud storage buckets update "gs://${PUBLIC_BUCKET}" \
  --cors-file="$SCRIPT_DIR/cors.json" \
  --lifecycle-file="$SCRIPT_DIR/lifecycle-public.json"
# roles/storage.legacyObjectReader grants storage.objects.get ONLY (no bucket listing!)
gcloud storage buckets add-iam-policy-binding "gs://${PUBLIC_BUCKET}" \
  --member="allUsers" \
  --role="roles/storage.legacyObjectReader" >/dev/null
gcloud storage buckets add-iam-policy-binding "gs://${PUBLIC_BUCKET}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/storage.objectAdmin" >/dev/null

echo "==> Creating Artifact Registry repo (${AR_REPO}) with 2-image cleanup policy..."
if ! gcloud artifacts repositories describe "$AR_REPO" --location="$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$AR_REPO" \
    --repository-format=docker \
    --location="$REGION" \
    --description="Discord Channel Rewind container images"
fi
gcloud artifacts repositories set-cleanup-policies "$AR_REPO" \
  --location="$REGION" \
  --policy="$SCRIPT_DIR/ar-cleanup-policy.json"

echo "==> Ensuring Secret Manager secrets exist (DISCORD_BOT_TOKEN, DISCORD_PUBLIC_KEY)..."
for SECRET_NAME in DISCORD_BOT_TOKEN DISCORD_PUBLIC_KEY; do
  if ! gcloud secrets describe "$SECRET_NAME" >/dev/null 2>&1; then
    gcloud secrets create "$SECRET_NAME" --replication-policy="automatic"
  fi
  gcloud secrets add-iam-policy-binding "$SECRET_NAME" \
    --member="serviceAccount:${SA_EMAIL}" \
    --role="roles/secretmanager.secretAccessor" >/dev/null
done

# Verify secret versions exist before deploying Cloud Run
MISSING_SECRETS=0
for SECRET_NAME in DISCORD_BOT_TOKEN DISCORD_PUBLIC_KEY; do
  if ! gcloud secrets versions access latest --secret="$SECRET_NAME" >/dev/null 2>&1; then
    echo "NOTE: Secret '${SECRET_NAME}' has no value yet."
    echo "  Add it with: printf '%s' '<value>' | gcloud secrets versions add ${SECRET_NAME} --data-file=-"
    MISSING_SECRETS=1
  fi
done

if [ "$MISSING_SECRETS" -eq 1 ]; then
  echo ""
  echo "Add the missing secret version(s) above, then re-run this script to build & deploy Cloud Run."
  exit 0
fi

echo "==> Building shared container image via Cloud Build (${IMAGE_URI})..."
gcloud builds submit "$REPO_ROOT" --tag "$IMAGE_URI"

echo "==> Deploying Cloud Run Job (${JOB_NAME})..."
gcloud run jobs deploy "$JOB_NAME" \
  --image="$IMAGE_URI" \
  --region="$REGION" \
  --service-account="$SA_EMAIL" \
  --command="node" \
  --args="bot/dist/job.js" \
  --cpu=1 \
  --memory=512Mi \
  --task-timeout=14m \
  --max-retries=0 \
  --set-env-vars="GCS_CACHE_BUCKET=${CACHE_BUCKET},GCS_PUBLIC_BUCKET=${PUBLIC_BUCKET},PUBLIC_BASE_URL=${PUBLIC_BASE_URL},REWIND_YEAR=${REWIND_YEAR},REWIND_TIMEZONE=${REWIND_TIMEZONE},INCLUDE_THREADS=${INCLUDE_THREADS}" \
  --set-secrets="DISCORD_BOT_TOKEN=DISCORD_BOT_TOKEN:latest"

echo "==> Granting Service Account permission to trigger ${JOB_NAME} with env overrides..."
gcloud run jobs add-iam-policy-binding "$JOB_NAME" \
  --region="$REGION" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/run.developer" >/dev/null

echo "==> Deploying Cloud Run HTTP Interactions Service (${SERVICE_NAME})..."
gcloud run deploy "$SERVICE_NAME" \
  --image="$IMAGE_URI" \
  --region="$REGION" \
  --service-account="$SA_EMAIL" \
  --cpu=1 \
  --memory=256Mi \
  --min-instances=0 \
  --max-instances=3 \
  --allow-unauthenticated \
  --set-env-vars="GCP_PROJECT_ID=${PROJECT_ID},GCP_REGION=${REGION},CLOUD_RUN_JOB_NAME=${JOB_NAME},GCS_CACHE_BUCKET=${CACHE_BUCKET},REWIND_YEAR=${REWIND_YEAR},INCLUDE_THREADS=${INCLUDE_THREADS}" \
  --set-secrets="DISCORD_PUBLIC_KEY=DISCORD_PUBLIC_KEY:latest"

SERVICE_URL="$(gcloud run services describe "$SERVICE_NAME" --region="$REGION" --format='value(status.url)')"

echo ""
echo "=================================================================="
echo "Deployment complete!"
echo "  Interactions Endpoint URL: ${SERVICE_URL}/interactions"
echo "  Public GCS Bucket:         ${PUBLIC_BUCKET}"
echo "  Firebase Hosting URL:      ${PUBLIC_BASE_URL}"
echo ""
echo "Next steps:"
echo "  1. Paste '${SERVICE_URL}/interactions' into Discord Developer Portal -> General Information -> Interactions Endpoint URL"
echo "  2. Run './start.sh register-commands' (or register /generate-rewind once)"
echo "  3. Deploy web/dist to Firebase Hosting with VITE_DATA_BASE_URL=https://storage.googleapis.com/${PUBLIC_BUCKET}"
echo "=================================================================="
