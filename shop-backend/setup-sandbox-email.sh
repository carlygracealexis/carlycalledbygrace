#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT=ccbg-digital-shop
ACCOUNT="shop-runtime@${PROJECT}.iam.gserviceaccount.com"
SECRET=CCBG_RESEND_API_KEY
TEST_INBOX="${1:-}"
if [[ ! "$TEST_INBOX" =~ ^[a-zA-Z0-9._+%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$ ]]; then
 echo "Supply your authorized Sandbox receipt inbox as the first argument."
 exit 1
fi
gcloud projects describe "$PROJECT" --format='value(projectId)' | grep -Fx "$PROJECT"
gcloud secrets versions list "$SECRET" --project "$PROJECT" --filter='state=ENABLED' --limit=1 --format='value(name)' | grep -q .
gcloud secrets add-iam-policy-binding "$SECRET" --project "$PROJECT" --member="serviceAccount:$ACCOUNT" --role=roles/secretmanager.secretAccessor
umask 077
envfile=shop-backend/functions/.env.ccbg-digital-shop
printf 'CCBG_SANDBOX_EMAIL_ENABLED=true\nCCBG_SANDBOX_RECEIPT_TO=%s\n' "$TEST_INBOX" > "$envfile"
trap 'rm -f "$envfile"' EXIT
firebase deploy --config firebase.shop.json --project "$PROJECT" --only functions:digital-shop
