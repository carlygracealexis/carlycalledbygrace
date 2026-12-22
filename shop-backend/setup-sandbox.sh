#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT=ccbg-digital-shop
BUCKET=ccbg-digital-shop.firebasestorage.app
ACCOUNT="shop-runtime@${PROJECT}.iam.gserviceaccount.com"
SECRET=PAYPAL_SANDBOX_CLIENT_SECRET
resource="projects/_/buckets/${BUCKET}/objects/"
command -v gcloud >/dev/null
command -v firebase >/dev/null
command -v python3 >/dev/null

gcloud projects describe "$PROJECT" --format='value(projectId)' | grep -Fx "$PROJECT"
gcloud services enable cloudfunctions.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com run.googleapis.com secretmanager.googleapis.com iam.googleapis.com --project "$PROJECT"
if ! gcloud iam service-accounts describe "$ACCOUNT" --project "$PROJECT" >/dev/null; then
 gcloud iam service-accounts create shop-runtime --display-name "CCBG Sandbox delivery" --project "$PROJECT"
fi
for role in roles/storage.objectViewer roles/storage.objectCreator; do
 gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$ACCOUNT" --role="$role" --condition="title=ccbg-sandbox-state,expression=resource.name.startsWith('${resource}shop-state/sandbox/')"
done
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$ACCOUNT" --role=roles/storage.objectViewer --condition="title=ccbg-sandbox-fixtures,expression=resource.name == '${resource}private-shop-test/shared/download-test.wav'"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
python3 - "$tmp/test.wav" <<'PY'
import math, struct, sys, wave
with wave.open(sys.argv[1], "wb") as f:
    f.setparams((1,2,16000,0,"NONE","not compressed"))
    f.writeframes(b"".join(struct.pack("<h", int(2600*math.sin(2*math.pi*440*i/16000)*min(1,i/800,(16000-i)/800))) for i in range(16000)))
PY
file="gs://$BUCKET/private-shop-test/shared/download-test.wav"
if ! gcloud storage objects describe "$file" >/dev/null 2>&1; then
 gcloud storage cp "$tmp/test.wav" "$file" --content-type=audio/wav --if-generation-match=0
fi
if ! gcloud secrets versions list "$SECRET" --project "$PROJECT" --filter='state=ENABLED' --limit=1 --format='value(name)' | grep -q .; then
 echo "Enter only your PayPal Sandbox app Secret at Firebase’s secure prompt."
 firebase functions:secrets:set "$SECRET" --config firebase.shop.json --project "$PROJECT"
fi
gcloud secrets add-iam-policy-binding "$SECRET" --project "$PROJECT" --member="serviceAccount:$ACCOUNT" --role=roles/secretmanager.secretAccessor
firebase deploy --config firebase.shop.json --project "$PROJECT" --only functions:digital-shop
