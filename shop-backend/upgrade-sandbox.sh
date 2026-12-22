#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT=ccbg-digital-shop
BUCKET=ccbg-digital-shop.firebasestorage.app
ACCOUNT="shop-runtime@${PROJECT}.iam.gserviceaccount.com"
resource="projects/_/buckets/${BUCKET}/objects/private-shop-test/shared/download-test.zip"
gcloud projects describe "$PROJECT" --format='value(projectId)' | grep -Fx "$PROJECT"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
python3 - "$tmp/download-test.zip" <<'PY'
import io, math, struct, sys, wave, zipfile
with zipfile.ZipFile(sys.argv[1],"w",compression=zipfile.ZIP_DEFLATED) as z:
    for i,freq in enumerate((440,660),1):
        out=io.BytesIO()
        with wave.open(out,"wb") as wav:
            wav.setparams((1,2,16000,0,"NONE","not compressed"))
            wav.writeframes(b"".join(struct.pack("<h",int(2200*math.sin(2*math.pi*freq*n/16000)*min(1,n/800,(16000-n)/800))) for n in range(16000)))
        z.writestr(f"0{i} - Synthetic Test.wav",out.getvalue())
    assert z.testzip() is None
PY
file="gs://$BUCKET/private-shop-test/shared/download-test.zip"
if ! gcloud storage objects describe "$file" >/dev/null 2>&1; then
 gcloud storage cp "$tmp/download-test.zip" "$file" --content-type=application/zip --cache-control='private, no-store' --if-generation-match=0
fi
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$ACCOUNT" --role=roles/storage.objectViewer --condition="title=ccbg-sandbox-zip-fixture,expression=resource.name == '${resource}'"
firebase deploy --config firebase.shop.json --project "$PROJECT" --only functions:digital-shop
