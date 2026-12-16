# CCBG secure Sandbox delivery

This deployment targets **ccbg-digital-shop** only. It does not deploy Hosting, change Storage rules, alter public access prevention, or touch the planner. The public checkout remains unchanged until the server-backed Sandbox path passes an actual test.

- The server creates each PayPal Sandbox order from the SKU and its catalog price, never a price supplied by the browser.
- It verifies the approved order using PayPal directly, captures with a stable idempotency key, and requires a completed capture with matching order, merchant, SKU, currency and amount. A denied, mismatched, or pending capture cannot issue a download.
- A random browser claim binds it to that order. The private state bucket stores only the claim hash and receipt details; replay cannot renew the 15-minute lifetime. The browser submits the claim in a POST body, not a public URL. The server streams the private object as an attachment and does not expose a persistent storage URL.
- A simulated purchase can deliver **only a synthetic one-second WAV** from the private test prefix. It cannot deliver the real song, and the Sandbox runtime service account has no access to the paid-song prefix. Keep the existing real track in `private-music/CCBG-MUS-0001/Break the Jar.mp3` with no Firebase download token. Live purchases must be a separately approved launch with independent PayPal credentials and delivery access.
- The app does not collect emails or mail receipts. Sandbox automatic delivery happens in the same browser after checkout, with a retry button before expiry.

## Deploy and validate

Use a Google identity authorized on the shop project (not the planner project). Install the Google Cloud and Firebase CLIs if needed, then run `gcloud auth login` and `firebase login` locally. Do not share passwords, access tokens, or a PayPal Client Secret in chat or GitHub. The Sandbox public Client ID is already configured.

1. With permission to provision the shop service account and IAM bindings, run `bash shop-backend/setup-sandbox.sh` from the repo. The script creates only the test WAV, narrowly scoped runtime permissions, and the Sandbox function. If the Sandbox PayPal app Secret isn’t already configured, paste it **only** at the Firebase Secret Manager prompt. The script does not create service account keys or change billing settings.
2. Confirm the private WAV and the real song still deny anonymous bucket access. Confirm that the function refuses an unauthorized origin, missing claim, unverified order, and expired claim. Run `cd shop-backend/functions && npm ci && npm test` for the local security checks.
3. Once the function is deployed and responds at `https://us-central1-ccbg-digital-shop.cloudfunctions.net/shopSandbox`, enable the Sandbox delivery feature flag in `gothic-ipod-delivery.js` on a test branch or in an approved homepage deployment. Use a Sandbox Personal test buyer to verify the $1.99 payment and synthetic file delivery. Re-test the expiry and confirm the actual Break the Jar file remains unavailable. Do not add the live hosted button ID or live PayPal credentials.

The function has no always-on instances, allows one maximum instance, and applies a small per-IP rate limit. Budget alerts notify; they are not a spending cap. For long-running use, set a bucket lifecycle rule only for `shop-state/sandbox/` after selecting a desired retention period; never apply test cleanup to `private-music/`.

## Add a product

Use one row in `functions/products.json` for each SKU (title, artist, and price in cents). Upload its final audio under `private-music/<SKU>/<filename>.mp3` privately, without generating public URLs, and place a short synthetic WAV at `private-shop-test/<SKU>/download-test.wav` for Sandbox delivery. Existing prefix permissions cover new SKUs; no custom IAM or payment code is needed per track. The homepage can keep using public preview MP3s independently. With the Sandbox delivery flag enabled, add SKU and priceCents to that track row and the same button flow is reused. Only Break the Jar is currently configured.
