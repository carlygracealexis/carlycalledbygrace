# Publish a track or collection

**Carly's handoff:** title, price, cover image, short preview, and the private master files. For collections, add the track order. Everything else uses the same catalog and checkout. Do not put a full recording, ZIP, PayPal secret, Firebase download token, or service account key in the website repository.

## One track

1. Make a short MP3 (listen to it before publishing) and a JPG, PNG, or WebP. Put only these public assets in `audio/<slug>-preview.mp3` and `artwork/<slug>.webp`.
2. Assign the next unused SKU; add one row to `shop-backend/functions/products.json`:

   ```json
   "CCBG-MUS-0002": {
     "title": "Devil Knows Scripture",
     "artist": "CarlyGraceAlexis",
     "priceCents": 349,
     "currency": "USD",
     "kind": "track",
     "preview": "./audio/devil-knows-scripture-preview.mp3",
     "artwork": "./artwork/devil-knows-scripture.webp"
   }
   ```

   The price above is an example only, not an approved selling price. Artwork is optional in the catalog; omit it until the image is ready. For the second Sandbox acceptance test, use that existing preview, omit artwork if unavailable, and add `"sandboxOnly": true`; the actual checkout uses the same synthetic test file, not the song master.
3. Upload the actual MP3 privately as `private-music/<SKU>/master.mp3` in the existing shop bucket using an authorized Cloud Storage session. Use an immutable object for each SKU: do not overwrite an object referenced by prior paid orders. Existing Break the Jar uses its legacy object name and needs a server-side override. Verify the object is not anonymously readable and has no Firebase download token. Keep bucket public access prevention and uniform access enabled.
4. Regenerate public shop metadata and verify:

   ```sh
   node shop-backend/functions/public-catalog.cjs
   node shop-backend/functions/public-catalog.cjs --check
   node --test shop-backend/functions/test/*.test.cjs
   ```

   The generator requires ffprobe, checks each preview is MP3 and at most 60.2 seconds (allowing MP3 frame padding), and verifies local cover raster signatures. It does not determine whether a cover or a preview is yours to publish. Commit only the approved public assets, the catalog row, and the generated JS. Deploy and verify the back end before exposing an updated price. Never activate live checkout as part of a product update.

For an authorized operator using Cloud Shell or an already authenticated terminal, upload a new master with a create-only precondition:

```sh
gcloud storage cp --if-generation-match=0 --content-type=audio/mpeg \
  --cache-control='private, no-store' "$PRIVATE_FOLDER/$SKU/master.mp3" \
  "gs://ccbg-digital-shop.firebasestorage.app/private-music/$SKU/master.mp3"
```

A failed create-only precondition means the SKU already has an object. Do not remove the guard or overwrite it. The ZIP command is identical except for `application/zip` and `collection.zip`.

## One collection or set

1. Add a new collection SKU row with `"kind": "collection"`, its own short public preview/cover, and `"tracks": ["CCBG-MUS-0001", "CCBG-MUS-0002"]` in listening order. Each listed SKU must be a real catalog track (not another collection); production collections cannot include Sandbox-only tracks.
2. On a computer with Python 3.10+ and ffprobe, keep the source masters in an existing private folder **outside every Git working tree**, with each track copied to `<private folder>/<track SKU>/master.mp3`. No master is uploaded by the packager.

   ```sh
   python3 shop-backend/package-collection.py CCBG-MUS-0003 /path/to/private-folder
   ```

   The tool verifies MP3 format, creates `<private folder>/CCBG-MUS-0003/collection.zip` without overwriting, checks ZIP integrity, and numbers the filenames by catalog order. The combined masters may not exceed 250 MiB. Run its tests with `python3 -m unittest discover -s shop-backend/tests -v`.
3. Upload the ZIP privately as `private-music/<collection SKU>/collection.zip`, with content type `application/zip` and cache metadata `private, no-store` (also use that cache metadata for MP3s). Keep its storage generation immutable; don't enable public access for it. Confirm a signed-out request fails.
4. After approval, production delivery verifies the captured payment against the exact collection SKU/price and issues a **five-minute-or-shorter Cloud Storage GET URL for the specific object generation**, not a permanent token or an HTTP Function file stream. A recovered download uses the same verified entitlement and a newly scoped expiry. Firebase Gen 2 streaming caps responses at 10 MB; real ZIPs are not suited to the existing test stream.

## Before release

- Confirm the Sandbox-only song and collection are each displayed only in the opted-in test checkout; production ignores every `sandboxOnly` row regardless of UI.
- Try the second song without changing PayPal apps, secrets, merchant, or Firebase rules. Verify the exact new price, receipt line item, test file, expiry and recovery.
- A Sandbox collection can stream a tiny synthetic ZIP from the test-only prefix, using the existing authorized set of fixture objects (the runtime may need an exact-object grant for the additional synthetic ZIP). Never let a Sandbox order authorize a paid master or real collection.
- Test private-production ZIP metadata and signed delivery with non-customer synthetic data in a non-live environment. Confirm raw/unsigned URL denied, wrong SKU/amount/order denied, and fresh grant needed after expiry. Keep production control off until Carly approves.
- Cloud Storage and checkout volume can accrue usage charges. Do not deploy new billable resources or enroll a paid service without consulting Carly.
