#!/usr/bin/env bash
# Operator-only: register genuine Sandbox completed-capture webhook, deploy the existing function only.
# No live payments/API, new secret versions or persistent functions.
set +x
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
ROOT=$PWD; PROJECT=ccbg-digital-shop; REGION=us-central1
SRC="$ROOT/shop-backend/functions"
SA="shop-runtime@$PROJECT.iam.gserviceaccount.com"
ENDPOINT="https://us-central1-$PROJECT.cloudfunctions.net/shopSandbox"
[[ "$(gcloud projects describe "$PROJECT" --format='value(projectId)')" == "$PROJECT" ]]
w=$(mktemp -d);trap 'rm -rf "$w"' EXIT
gcloud functions describe shopSandbox --v2 --region "$REGION" --project "$PROJECT" --format=json > "$w/existing.json"
jq -e --arg s "$SA" '.serviceConfig.serviceAccountEmail==$s and .serviceConfig.environmentVariables.CCBG_SANDBOX_EMAIL_ENABLED=="true"' "$w/existing.json" >/dev/null
INBOX=$(jq -r '.serviceConfig.environmentVariables.CCBG_SANDBOX_RECEIPT_TO // ""' "$w/existing.json")
[[ "$INBOX" =~ ^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "Existing authorized Sandbox test inbox is not configured. No changes.";exit 1; }
# No real charge, but deployment can invoke existing metered Blaze usage. No extra plan.
[[ "${CCBG_ACK_EXISTING_BLAZE_COSTS:-}" == YES ]] || { echo "Existing metered Blaze build usage must be approved; no account or subscription changes.";exit 1; }
# Exact Sandbox URL registration, no duplicate, no real transaction list.
gcloud secrets versions access latest --secret=PAYPAL_SANDBOX_CLIENT_SECRET --project "$PROJECT" | node "$SRC/register-sandbox-webhook.cjs" "$w/webhook-id"
hook=$(cat "$w/webhook-id");[[ "$hook" =~ ^[A-Z0-9]{10,32}$ ]]
ticket=$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')
digest=$(printf '%s' "$ticket" | sha256sum | cut -d' ' -f1)
[[ "$ticket" =~ ^[A-Za-z0-9_-]{43}$ && "$digest" =~ ^[a-f0-9]{64}$ ]]
# Copy only the existing function's requested source and manifest, no hidden files or credentials.
mkdir -p "$w/shop-backend/functions"
for f in package.json package-lock.json products.json checkout.cjs confirmation-email.cjs http.cjs index.cjs paypal.cjs sandbox-webhook.cjs; do cp "$SRC/$f" "$w/shop-backend/functions/";done
cp "$ROOT/firebase.shop.json" "$w/"
jq -e '.functions|length==1 and .[0].codebase=="digital-shop" and .[0].source=="shop-backend/functions"' "$w/firebase.shop.json" >/dev/null
cat > "$w/shop-backend/functions/.env.$PROJECT" <<ENV
CCBG_SANDBOX_EMAIL_ENABLED=true
CCBG_SANDBOX_RECEIPT_TO=$INBOX
CCBG_SANDBOX_WEBHOOK_ID=$hook
CCBG_SANDBOX_WEBHOOK_PARITY_ENABLED=true
CCBG_SANDBOX_WEBHOOK_TICKET_HASH=$digest
ENV
(cd "$w/shop-backend/functions" && npm ci --omit=dev --no-audit --no-fund >/dev/null)
(cd "$w" && firebase deploy --config firebase.shop.json --project "$PROJECT" --only functions:digital-shop --non-interactive)
gcloud functions describe shopSandbox --v2 --region "$REGION" --project "$PROJECT" --format=json |
 jq -e --arg s "$SA" --arg h "$hook" --arg d "$digest" '.serviceConfig.serviceAccountEmail==$s and (.serviceConfig.environmentVariables|.CCBG_SANDBOX_EMAIL_ENABLED=="true" and .CCBG_SANDBOX_WEBHOOK_ID==$h and .CCBG_SANDBOX_WEBHOOK_PARITY_ENABLED=="true" and .CCBG_SANDBOX_WEBHOOK_TICKET_HASH==$d)' >/dev/null
# Fake unsigned webhook must fail. Never call a create or capture endpoint here.
code=$(curl -sS --max-time 30 -o "$w/result.json" -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"event_type":"PAYMENT.CAPTURE.COMPLETED"}' "$ENDPOINT/webhook")
[[ "$code" == "403" ]]
echo "Ready: one simulated Sandbox test only. No real payment or new service."
echo "Open this PRIVATE one-use test page in your browser. No need to share the link:"
printf 'https://carlycalledbygrace.com/shop-webhook-test.html#%s\n' "$ticket"
