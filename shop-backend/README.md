# CCBG secure Sandbox delivery

This deployment targets **ccbg-digital-shop** only. It does not deploy Hosting, change Storage rules, alter public access prevention, or touch the planner. The public checkout remains unchanged until the server-backed Sandbox path passes an actual test.

- The server creates each PayPal Sandbox order from the SKU and its catalog price, never a price supplied by the browser.
- It verifies the approved order using PayPal directly, captures with a stable idempotency key, and requires a completed capture with matching order, merchant, SKU, currency and amount. A denied, mismatched, or pending capture cannot issue a download.
- A random browser claim binds it to that order. The private state bucket stores only the claim hash and receipt details; replay cannot renew the 15-minute lifetime. The browser submits the claim in a POST body, not a public URL. The server streams the private object as an attachment and does not expose a persistent storage URL.
- A simulated purchase can deliver **only a synthetic one-second WAV** from the private test prefix. It cannot deliver the real song, and the Sandbox runtime service account has no access to the paid-song prefix. Keep the existing real track in `private-music/CCBG-MUS-0001/Break the Jar.mp3` with no Firebase download token. Live purchases must be a separately approved launch with independent PayPal credentials and delivery access.
- Sandbox automatic delivery happens in the same browser after checkout, with a retry button before expiry. The new `?shopTest=2` pilot independently saves a recovery credential and uses the dedicated recovery page. The email sender is prepared but disabled pending authorization; see EMAIL-SETUP.md.

## Deploy and validate

Use a Google identity authorized on the shop project (not the planner project). Install the Google Cloud and Firebase CLIs if needed, then run `gcloud auth login` and `firebase login` locally. Do not share passwords, access tokens, or a PayPal Client Secret in chat or GitHub. The Sandbox public Client ID is already configured.

1. With permission to provision the shop service account and IAM bindings, run `bash shop-backend/setup-sandbox.sh` from the repo. The script creates only the test WAV, narrowly scoped runtime permissions, and the Sandbox function. If the Sandbox PayPal app Secret isn’t already configured, paste it **only** at the Firebase Secret Manager prompt. The script does not create service account keys or change billing settings.
2. Confirm the private WAV and the real song still deny anonymous bucket access. Confirm that the function refuses an unauthorized origin, missing claim, unverified order, and expired claim. Run `cd shop-backend/functions && npm ci && npm test` for the local security checks.
3. Once the function is deployed and responds at `https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopSandbox`, enable the Sandbox delivery feature flag in `gothic-ipod-delivery.js` on a test branch or in an approved homepage deployment. Use a Sandbox Personal test buyer to verify the $1.99 payment and synthetic file delivery. Re-test the expiry and confirm the actual Break the Jar file remains unavailable. Do not add the live hosted button ID or live PayPal credentials.

The function has no always-on instances, allows one maximum instance, and applies a small per-IP rate limit. Budget alerts notify; they are not a spending cap. For long-running use, set a bucket lifecycle rule only for `shop-state/sandbox/` after selecting a desired retention period; never apply test cleanup to `private-music/`.

## Add a product

For the owner, the handoff is the title, price, and a sample for the public player, plus a private master upload when needed. The operator can handle the rest in one catalog row:

1. Put the exported short sample in `audio/<slug>-preview.mp3`. Do not commit full recordings. Keep the master in private Storage under `private-music/<SKU>/<filename>.mp3` without a public token.
2. Add one SKU row to `functions/products.json` with title, artist, price in integer cents, USD, and the preview path. Run `node shop-backend/functions/public-catalog.cjs` from the repository root to build the public metadata. The player matches existing previews by path and appends new ones automatically. Commit the generated file alongside the catalog after running the tests. Deploy the updated Sandbox backend before publishing a changed price. No per-song PayPal button, IAM change, or test WAV is needed. Every Sandbox SKU uses the same private synthetic fixture.

A local regression test adds a second synthetic SKU at $3.49 without publishing it. During deployment acceptance, confirm a second temporary Sandbox-only SKU and actual file saves on desktop and phone, including retry and expiry. Do not call this production-ready until there is a way for verified buyers to recover a paid download after reload or expiry; the current claim is held in the page only.

## Staged next-phase changes

`upgrade-sandbox.sh` updates the existing Sandbox function, with an additional exact-object grant for a small synthetic ZIP; it does not create a new service or API secret. See `LAUNCH-CHECKLIST.md` and `PRODUCT-PUBLISHING.md`. The second song is a Sandbox-only $3.49 illustrative catalog, not an approved real price. The site should publish only the new frontend subset after the Sandbox endpoint is updated; do not merge stale index.html over the current site. A production adapter/preflight is staged only. No live function, live SDK, email provider, or paid service is activated.
