#!/usr/bin/env bash
# OFF-only; never creates/captures a PayPal order or enables live purchases.
set +x
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
ROOT=$PWD
PROJECT=ccbg-digital-shop
BUCKET=ccbg-digital-shop.firebasestorage.app
REGION=us-central1
SA="shop-live-runtime@$PROJECT.iam.gserviceaccount.com"
MEMBER="serviceAccount:$SA"
STATE_ROLE="projects/$PROJECT/roles/ccbgLiveStateReadCreate"
FIX_ROLE="projects/$PROJECT/roles/ccbgLiveSyntheticRead"
SIGN_ROLE="projects/$PROJECT/roles/ccbgLiveSignBlob"
PREFIX="projects/_/buckets/$BUCKET/objects/"
STATE_EXPR="resource.name.startsWith('${PREFIX}shop-state/live/')"
FIX_EXPR="resource.name == '${PREFIX}private-music/CCBG-MUS-9998/master.mp3' || resource.name == '${PREFIX}private-music/CCBG-MUS-9999/collection.zip'"
PROOF="gs://$BUCKET/shop-state/live-off-proof/off-v1-smoke-passed.json"
ENDPOINT="https://us-central1-$PROJECT.cloudfunctions.net/shopLive"
OFF=ccbg-off-v1
SRC="$ROOT/shop-backend/functions"
MODE="${1:---check}"
[[ "$MODE" == "--check" || "$MODE" == "--apply-off" ]] || { echo "Use --check or --apply-off only; this script cannot activate sales.";exit 1; }
[[ "${CCBG_PAYPAL_LIVE_CLIENT_ID:-}" =~ ^[A-Za-z0-9_-]{40,120}$ && "${CCBG_PAYPAL_LIVE_MERCHANT_ID:-}" =~ ^[A-Z0-9]{6,24}$ ]] || { echo "Set approved public live Client ID and independent merchant ID first.";exit 1; }
export CCBG_PAYPAL_LIVE_CLIENT_ID CCBG_PAYPAL_LIVE_MERCHANT_ID
for c in gcloud node python3 jq; do command -v "$c" >/dev/null; done
[[ "$(gcloud projects describe "$PROJECT" --format='value(projectId)')" == "$PROJECT" ]]
echo "Checking private bucket and live credentials. No order or payment."
gcloud storage buckets describe "gs://$BUCKET" --format=json |
 jq -e '((.uniform_bucket_level_access==true) or (.iamConfiguration.uniformBucketLevelAccess.enabled==true) or (.iam_configuration.uniform_bucket_level_access.enabled==true)) and ((.public_access_prevention=="enforced") or (.iamConfiguration.publicAccessPrevention=="enforced") or (.iam_configuration.public_access_prevention=="enforced"))' >/dev/null
gcloud secrets versions access latest --secret=PAYPAL_LIVE_CLIENT_SECRET --project "$PROJECT" | node "$SRC/configure-live-off-paypal.cjs" check
if [[ "$MODE" == "--check" ]]; then echo "Read-only checks passed; no resources changed.";exit 0; fi
[[ "${CCBG_ACK_EXISTING_BLAZE_COSTS:-}" == "YES" ]] || { echo "STOP: approve existing metered Blaze usage first. No new subscriptions, but builds/storage/egress/secret access may incur charges. A five-dollar alert is not a spending cap.";exit 1; }
for c in npm curl; do command -v "$c" >/dev/null; done
[[ -f "$SRC/package.json" && -f "$SRC/package-lock.json" && -f "$ROOT/ccbg-live-api.js" ]]
node -e 'const c=require("./shop-backend/functions/products.json");if(c["CCBG-MUS-9998"]||c["CCBG-MUS-9999"])process.exit(1)'
WORK=$(mktemp -d)
FIX_GRANTED=0
OPERATOR_GRANTED=0
SERVICE=""
OPERATOR=""
SMOKE_REV=""
declare -a CREATED_OBJECTS=()
cleanup(){
 status=$?
 set +e
 if [[ "$FIX_GRANTED" == 1 ]]; then
  gcloud storage buckets remove-iam-policy-binding "gs://$BUCKET" --member="$MEMBER" --role="$FIX_ROLE" --condition-from-file="$WORK/fixture-condition.json" --quiet >/dev/null 2>&1 || echo "WARNING: fixture permission cleanup failed; do not activate."
 fi
 if [[ "$OPERATOR_GRANTED" == 1 && -n "$SERVICE" ]]; then
  gcloud run services remove-iam-policy-binding "$SERVICE" --region "$REGION" --project "$PROJECT" --member="user:$OPERATOR" --role=roles/run.invoker --condition=None --quiet >/dev/null 2>&1 || echo "WARNING: operator smoke invoker cleanup needs review."
 fi
 for object in "${CREATED_OBJECTS[@]}"; do
  # Exact generation created by this invocation only, never a preexisting master.
  gcloud storage rm "$object" --quiet >/dev/null 2>&1 || echo "NOTE: temporary synthetic object cleanup needs review."
 done
 rm -rf "$WORK"
 if [[ "$status" != 0 ]]; then echo "Setup stopped safely; live sales remain OFF. Report only the error/status, never credentials or signed URLs."; fi
 exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
OLD_PHASE=""
OLD_WEBHOOK=""
# Only a marked OFF revision may be updated, never an existing real/unknown production function.
if gcloud functions describe shopLive --v2 --region "$REGION" --project "$PROJECT" --format=json > "$WORK/existing.json" 2>/dev/null; then
 jq -e --arg sa "$SA" --arg off "$OFF" '.serviceConfig.serviceAccountEmail==$sa and
  (.serviceConfig.environmentVariables| .CCBG_LIVE_SETUP==$off and .CCBG_LIVE_SALES_ENABLED=="false" and .CCBG_LAUNCH_APPROVED=="false" and
  (.CCBG_LIVE_PHASE=="smoke" or .CCBG_LIVE_PHASE=="disabled"))' "$WORK/existing.json" >/dev/null ||
  { echo "STOP: existing shopLive is not our disabled revision; no overwrite.";exit 1; }
 OLD_PHASE=$(jq -r '.serviceConfig.environmentVariables.CCBG_LIVE_PHASE' "$WORK/existing.json")
 OLD_WEBHOOK=$(jq -r '.serviceConfig.environmentVariables.CCBG_PAYPAL_WEBHOOK_ID // ""' "$WORK/existing.json")
else
 gcloud functions list --v2 --regions="$REGION" --project "$PROJECT" --format=json > "$WORK/functions.json"
 jq -e '[.[]|select(.name|endswith("/functions/shopLive"))]|length==0' "$WORK/functions.json" >/dev/null
fi
gcloud services enable iamcredentials.googleapis.com --project "$PROJECT" --quiet >/dev/null
if ! gcloud iam service-accounts describe "$SA" --project "$PROJECT" >/dev/null 2>&1; then
 gcloud iam service-accounts create shop-live-runtime --project "$PROJECT" --display-name="CCBG disabled live shop runtime" --quiet >/dev/null
fi
gcloud iam service-accounts keys list --iam-account="$SA" --managed-by=user --project "$PROJECT" --format=json | jq -e 'length==0' >/dev/null
gcloud projects get-iam-policy "$PROJECT" --format=json | jq -e --arg m "$MEMBER" '[.bindings[]?|select((.members//[])|index($m))]|length==0' >/dev/null
ensure_role(){
 local rid="$1" title="$2" perms="$3"
 if ! gcloud iam roles describe "$rid" --project "$PROJECT" --format=json > "$WORK/role.json" 2>/dev/null; then
  gcloud iam roles create "$rid" --project "$PROJECT" --title="$title" --permissions="$perms" --stage=GA --quiet >/dev/null
  gcloud iam roles describe "$rid" --project "$PROJECT" --format=json > "$WORK/role.json"
 fi
 jq -e --arg p "$perms" '(.includedPermissions|sort)==($p|split(",")|sort) and (.deleted!=true)' "$WORK/role.json" >/dev/null
}
ensure_role ccbgLiveStateReadCreate "CCBG live state get/create only" "storage.objects.get,storage.objects.create"
ensure_role ccbgLiveSyntheticRead "CCBG temporary synthetic fixture read" "storage.objects.get"
ensure_role ccbgLiveSignBlob "CCBG signer signBlob only" "iam.serviceAccounts.signBlob"
jq -n --arg e "$STATE_EXPR" '{title:"ccbg-live-state-only",expression:$e}' > "$WORK/state-condition.json"
jq -n --arg e "$FIX_EXPR" '{title:"ccbg-live-off-synthetic-only",expression:$e}' > "$WORK/fixture-condition.json"
audit_bucket(){
 gcloud storage buckets get-iam-policy "gs://$BUCKET" --format=json |
 jq -e --arg m "$MEMBER" --arg state "$STATE_ROLE" --arg sr "$STATE_EXPR" --arg fix "$FIX_ROLE" --arg fr "$FIX_EXPR" --arg allow "$1" '
 [.bindings[]? | select((.members//[])|index($m)) |
 select(((.role==$state and .condition.expression==$sr) or ($allow=="yes" and .role==$fix and .condition.expression==$fr))|not)]|length==0' >/dev/null
}
audit_bucket yes
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="$MEMBER" --role="$STATE_ROLE" --condition-from-file="$WORK/state-condition.json" --quiet >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$PROJECT" --member="$MEMBER" --role="$SIGN_ROLE" --condition=None --quiet >/dev/null
gcloud iam service-accounts get-iam-policy "$SA" --project "$PROJECT" --format=json |
 jq -e --arg m "$MEMBER" --arg r "$SIGN_ROLE" '[.bindings[]?|select((.members//[])|index($m))|select(.role!=$r)]|length==0' >/dev/null
mkdir -p "$WORK/functions"
for f in package.json package-lock.json products.json checkout.cjs confirmation-email.cjs delivery-assets.cjs production-preflight.cjs production-paypal.cjs production-checkout.cjs production-entry.cjs; do cp "$SRC/$f" "$WORK/functions/"; done
jq -e '.main=="index.cjs"' "$WORK/functions/package.json" >/dev/null
# Conventional entry file as a compatibility bridge; package.main stays pinned to index.cjs.
printf '%s\n' 'module.exports = require("./index.cjs");' > "$WORK/functions/index.js"
# Google Cloud directly deploys the exact shopLive resource. No Firebase CLI discovery.
# Runtime source is only the reviewed package and CJS modules, never the environment file.
cat > "$WORK/functions/.gcloudignore" <<'IGNORE'
.gcloudignore
.git
.gitignore
node_modules/
.env
.env.*
*.local
test/
IGNORE
(cd "$WORK/functions" && npm ci --prefer-offline --omit=dev --no-audit --no-fund >/dev/null)
write_env(){
 local phase="$1" webhook="${2:-}"
 # JSON is valid YAML. Every value is a runtime string; no credentials or receipt keys.
 jq -n --arg off "$OFF" --arg phase "$phase" --arg client "$CCBG_PAYPAL_LIVE_CLIENT_ID" --arg merchant "$CCBG_PAYPAL_LIVE_MERCHANT_ID" --arg webhook "$webhook" '{
 CCBG_LIVE_SETUP:$off,CCBG_LIVE_PHASE:$phase,CCBG_LIVE_SALES_ENABLED:"false",CCBG_LAUNCH_APPROVED:"false",
 CCBG_PAYPAL_LIVE_CLIENT_ID:$client,CCBG_PAYPAL_LIVE_MERCHANT_ID:$merchant,CCBG_PAYPAL_WEBHOOK_ID:$webhook
 }' > "$WORK/live-env.yaml"
}
deploy(){
 local phase="$1" source="$2" webhook="${3:-}"
 local concurrency
 local -a access_args
 case "$phase:$source" in
  smoke:production-off-smoke.cjs)
   [[ -z "$webhook" ]];concurrency=1;access_args=(--no-allow-unauthenticated --clear-secrets);;
  disabled:production-off-index.cjs)
   [[ -z "$webhook" || "$webhook" =~ ^[A-Z0-9]{10,32}$ ]];concurrency=8
   access_args=(--allow-unauthenticated --set-secrets=PAYPAL_LIVE_CLIENT_SECRET=PAYPAL_LIVE_CLIENT_SECRET:latest,CCBG_RESEND_API_KEY=CCBG_RESEND_API_KEY:latest,CCBG_LIVE_RECOVERY_KEY_V1=CCBG_LIVE_RECOVERY_KEY_V1:latest);;
  *) echo "STOP: unexpected OFF phase/source; no deploy.";return 1;;
 esac
 cp "$SRC/$source" "$WORK/functions/index.cjs";write_env "$phase" "$webhook"
 (cd "$WORK/functions" && node -e 'const e=require("./index.cjs");if(Object.keys(e).length!==1||typeof e.shopLive!=="function"||e.shopLive.__endpoint?.platform!=="gcfv2"||!e.shopLive.__endpoint.httpsTrigger)throw Error("Expected only shopLive gen2 HTTPS export");console.log("Verified isolated shopLive export")')
 # The function name is fixed; no broad Firebase filter/force, no other deploy target.
 # Source contains no .env or secrets; runtime Secret Manager references are bound only in hard-OFF phase.
 gcloud functions deploy shopLive --gen2 --region "$REGION" --project "$PROJECT" \
   --runtime=nodejs22 --source="$WORK/functions" --entry-point=shopLive --trigger-http \
   --service-account="$SA" --min-instances=0 --max-instances=1 --memory=256Mi --cpu=1 --concurrency="$concurrency" --timeout=60s \
   --serve-all-traffic-latest-revision --env-vars-file="$WORK/live-env.yaml" --ignore-file="$WORK/functions/.gcloudignore" \
   --update-labels=firebase-functions-codebase=digital-shop-live "${access_args[@]}" --quiet
 gcloud functions describe shopLive --v2 --region "$REGION" --project "$PROJECT" --format=json |
  jq -e --arg s "$SA" --arg p "$phase" --arg off "$OFF" --arg w "$webhook" '.serviceConfig.serviceAccountEmail==$s and .buildConfig.entryPoint=="shopLive" and .labels["firebase-functions-codebase"]=="digital-shop-live" and
   (.serviceConfig.environmentVariables| .CCBG_LIVE_SETUP==$off and .CCBG_LIVE_PHASE==$p and
   .CCBG_LIVE_SALES_ENABLED=="false" and .CCBG_LAUNCH_APPROVED=="false" and (.CCBG_PAYPAL_WEBHOOK_ID//"")==$w)' >/dev/null
}
SMOKE_PASSED=0
if gcloud storage cp "$PROOF" "$WORK/prior-proof.json" --quiet >/dev/null 2>&1; then
 jq -e '.version=="ccbg-off-v1" and .verified==true and (.manifest|length)==2' "$WORK/prior-proof.json" >/dev/null
 SMOKE_PASSED=1
fi
if [[ "$OLD_PHASE" == "disabled" && "$SMOKE_PASSED" != 1 ]]; then echo "STOP: disabled endpoint exists but smoke proof absent.";exit 1;fi
if [[ "$SMOKE_PASSED" != 1 ]]; then
 echo "Testing exact synthetic MP3 and ZIP fixtures on IAM-private smoke revision."
 python3 "$ROOT/shop-backend/smoke-live-off.py" generate "$WORK/fixtures"
 for sku in CCBG-MUS-9998 CCBG-MUS-9999; do
  name=$(jq -r --arg s "$sku" '.[$s].name' "$WORK/fixtures/manifest.json")
  mime=$(jq -r --arg s "$sku" '.[$s].mime' "$WORK/fixtures/manifest.json")
  hash=$(jq -r --arg s "$sku" '.[$s].sha256' "$WORK/fixtures/manifest.json")
  object="gs://$BUCKET/private-music/$sku/$name"
  if gcloud storage objects describe "$object" --format=json > "$WORK/object.json" 2>/dev/null; then
   jq -e --arg h "$hash" '((.metadata//.custom_metadata//{})["ccbg-smoke-version"]=="ccbg-off-v1") and ((.metadata//.custom_metadata//{})["ccbg-smoke-sha256"]==$h)' "$WORK/object.json" >/dev/null ||
    { echo "STOP: reserved synthetic name already occupied; nothing overwritten.";exit 1; }
  else
   gcloud storage cp "$WORK/fixtures/$name" "$object" --content-type="$mime" --cache-control='private, no-store' --custom-metadata="ccbg-smoke-version=$OFF,ccbg-smoke-sha256=$hash" --if-generation-match=0 --quiet >/dev/null
   gen=$(gcloud storage objects describe "$object" --format='value(generation)')
   [[ "$gen" =~ ^[1-9][0-9]{0,24}$ ]]
   CREATED_OBJECTS+=("$object#$gen")
  fi
 done
 gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="$MEMBER" --role="$FIX_ROLE" --condition-from-file="$WORK/fixture-condition.json" --quiet >/dev/null
 FIX_GRANTED=1
 if [[ "$OLD_PHASE" == "smoke" ]]; then
  # Reuse only the exact reviewed source from GCF's immutable deployment archive,
  # never an unknown private revision. No extra build for the previous smoke failure.
  jq -e --arg s "$SA" --arg c "$CCBG_PAYPAL_LIVE_CLIENT_ID" --arg m "$CCBG_PAYPAL_LIVE_MERCHANT_ID" '
   .state=="ACTIVE" and .buildConfig.entryPoint=="shopLive" and
   .buildConfig.runtime=="nodejs22" and .labels["firebase-functions-codebase"]=="digital-shop-live" and
   .serviceConfig.serviceAccountEmail==$s and (.serviceConfig.secretEnvironmentVariables//[]|length)==0 and
   (.serviceConfig.environmentVariables|.CCBG_PAYPAL_LIVE_CLIENT_ID==$c and .CCBG_PAYPAL_LIVE_MERCHANT_ID==$m and (.CCBG_PAYPAL_WEBHOOK_ID//"")=="")' "$WORK/existing.json" >/dev/null
  source_archive=$(jq -er '(.buildConfig.sourceProvenance.resolvedStorageSource // .buildConfig.source.storageSource) |
    select((.bucket|type)=="string" and (.object|type)=="string" and ((.generation|tostring)|test("^[1-9][0-9]+$"))) |
    "gs://"+.bucket+"/"+.object+"#"+(.generation|tostring)' "$WORK/existing.json")
  # GCF owns this source archive; copy its exact generation privately into the temporary directory.
  gcloud storage cp "$source_archive" "$WORK/deployed-source.zip" --quiet >/dev/null 2>&1 ||
    { echo "STOP: existing smoke deployment source cannot be independently verified. No redeploy.";exit 1; }
  cp "$SRC/production-off-smoke.cjs" "$WORK/functions/index.cjs"
  python3 - "$WORK/deployed-source.zip" "$WORK/functions" <<'PYTHON'
import pathlib,sys,zipfile,hashlib
try:
    with zipfile.ZipFile(sys.argv[1]) as archive:
        root=pathlib.Path(sys.argv[2])
        expected={p.name for p in root.iterdir() if p.is_file() and p.name!=".gcloudignore"}
        actual={i.filename for i in archive.infolist() if not i.is_dir()}
        if actual != expected: raise ValueError()
        if any(hashlib.sha256(archive.read(n)).digest()!=hashlib.sha256((root/n).read_bytes()).digest() for n in expected): raise ValueError()
except Exception:
    sys.exit("STOP: previous smoke source differs from the reviewed source. No redeploy.")
print("Verified exact previous OFF smoke source; reusing it without rebuilding.")
PYTHON
 else
  deploy smoke production-off-smoke.cjs ""
 fi
 OPERATOR=$(gcloud auth list --filter=status:ACTIVE --format='value(account)')
 [[ "$OPERATOR" =~ ^[^[:space:]]+@[^[:space:]]+$ && "$OPERATOR" != *.gserviceaccount.com ]]
 SERVICE=$(gcloud functions describe shopLive --v2 --region "$REGION" --project "$PROJECT" --format='value(serviceConfig.service)')
 SERVICE="${SERVICE##*/}";[[ "$SERVICE" == shoplive || "$SERVICE" == shopLive ]]
 SMOKE_REV=$(gcloud run services describe "$SERVICE" --region "$REGION" --project "$PROJECT" --format="value(status.latestReadyRevisionName)")
 [[ "$SMOKE_REV" == "$SERVICE"-* ]]
 if ! gcloud run services get-iam-policy "$SERVICE" --region "$REGION" --project "$PROJECT" --format=json |
 jq -e --arg m "user:$OPERATOR" '[.bindings[]?|select(.role=="roles/run.invoker" and ((.members//[])|index($m)))]|length>0' >/dev/null; then
  gcloud run services add-iam-policy-binding "$SERVICE" --region "$REGION" --project "$PROJECT" --member="user:$OPERATOR" --role=roles/run.invoker --condition=None --quiet >/dev/null
  OPERATOR_GRANTED=1
 fi
 python3 "$ROOT/shop-backend/smoke-live-off.py" verify "$WORK/fixtures" "$ROOT/ccbg-live-api.js"
 gcloud storage cp "$WORK/fixtures/smoke-passed.json" "$PROOF" --content-type=application/json --cache-control='private, no-store' --if-generation-match=0 --quiet >/dev/null
fi
# Revoke temporary fixture read before replacing private smoke with public listener.
if gcloud storage buckets get-iam-policy "gs://$BUCKET" --format=json |
 jq -e --arg m "$MEMBER" --arg r "$FIX_ROLE" --arg e "$FIX_EXPR" '[.bindings[]?|select(.role==$r and .condition.expression==$e and ((.members//[])|index($m)))]|length>0' >/dev/null; then
 gcloud storage buckets remove-iam-policy-binding "gs://$BUCKET" --member="$MEMBER" --role="$FIX_ROLE" --condition-from-file="$WORK/fixture-condition.json" --quiet >/dev/null
fi
FIX_GRANTED=0
audit_bucket no
if [[ "$OPERATOR_GRANTED" == 1 ]]; then
 gcloud run services remove-iam-policy-binding "$SERVICE" --region "$REGION" --project "$PROJECT" --member="user:$OPERATOR" --role=roles/run.invoker --condition=None --quiet >/dev/null
 OPERATOR_GRANTED=0
fi
# Reuse existing send-only Resend secret and live PayPal secret. Recovery key generated only once, never displayed.
if ! gcloud secrets describe CCBG_LIVE_RECOVERY_KEY_V1 --project "$PROJECT" >/dev/null 2>&1; then
 python3 -c 'import secrets;print(secrets.token_urlsafe(32),end="")' | gcloud secrets create CCBG_LIVE_RECOVERY_KEY_V1 --project "$PROJECT" --replication-policy=automatic --data-file=- --quiet >/dev/null
fi
for secret in PAYPAL_LIVE_CLIENT_SECRET CCBG_RESEND_API_KEY CCBG_LIVE_RECOVERY_KEY_V1; do
 gcloud secrets versions list "$secret" --project "$PROJECT" --filter='state=ENABLED' --limit=1 --format='value(name)' | grep -q .
 gcloud secrets add-iam-policy-binding "$secret" --project "$PROJECT" --member="$MEMBER" --role=roles/secretmanager.secretAccessor --condition=None --quiet >/dev/null
done
# Public revision has no smoke method and hard-disables every browser operation except /config.
if [[ "$OLD_PHASE" != "disabled" ]]; then deploy disabled production-off-index.cjs ""; fi
gcloud secrets versions access latest --secret=PAYPAL_LIVE_CLIENT_SECRET --project "$PROJECT" |
 node "$SRC/configure-live-off-paypal.cjs" register "$WORK/webhook-id"
WEBHOOK=$(cat "$WORK/webhook-id");[[ "$WEBHOOK" =~ ^[A-Z0-9]{10,32}$ ]]
if [[ "$OLD_WEBHOOK" != "$WEBHOOK" || "$OLD_PHASE" != "disabled" ]]; then deploy disabled production-off-index.cjs "$WEBHOOK"; fi
curl -fsS --max-time 30 -X POST -H 'Origin: https://carlycalledbygrace.com' -H 'Content-Type: application/json' -d '{}' "$ENDPOINT/config" |
 jq -e '.mode=="production" and .enabled==false and (has("clientId")|not)' >/dev/null
# These empty POSTs must be rejected by the hard-disabled entrypoint, before any PayPal order action.
for route in create capture recover download smoke; do
 code=$(curl -sS --max-time 30 -o "$WORK/http-response.json" -w '%{http_code}' -X POST -H 'Origin: https://carlycalledbygrace.com' -H 'Content-Type: application/json' -d '{}' "$ENDPOINT/$route")
 [[ "$code" == 503 ]] || { echo "Unexpected OFF response; stop.";exit 1; }
done
audit_bucket no
# Smoke was the same function, not a persistent extra function. Verify traffic only on final
# OFF revision and remove the exact private smoke revision created by this setup.
if [[ -n "$SMOKE_REV" ]]; then
 gcloud run services describe "$SERVICE" --region "$REGION" --project "$PROJECT" --format=json > "$WORK/run.json"
 jq -e --arg smoke "$SMOKE_REV" '.status.latestReadyRevisionName!=$smoke and
  (.status.traffic|length)==1 and .status.traffic[0].percent==100 and
  .status.traffic[0].revisionName!=$smoke and (.status.traffic[0].tag//"")==""' "$WORK/run.json" >/dev/null
 gcloud run revisions delete "$SMOKE_REV" --region "$REGION" --project "$PROJECT" --quiet >/dev/null
fi
echo "OFF setup verified: OAuth, filtered Disputes, private synthetic signing, exact webhook registration, disabled endpoint. No sales or real masters enabled."
